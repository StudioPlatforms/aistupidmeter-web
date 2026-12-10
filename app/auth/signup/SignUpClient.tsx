'use client';

import { useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import Link from 'next/link';
import AuthShell from '@/components/auth/AuthShell';
import JoinShell from '@/components/auth/JoinShell';
import { isPaidPlan, type Interval } from '@/components/auth/PlanChooser';
import PlanShowcase, { InviteShowcase, PlanSummary, ProviderShowcase } from '@/components/auth/PlanShowcase';
import { GitHubIcon, GoogleIcon } from '@/components/auth/OAuthIcons';
import { safeReturnPath, withReturn } from '@/lib/return-path';
import { signupKind } from '@/lib/account-gate';
import { planPrice } from '@/lib/plan-highlights';
import { planName } from '@/lib/pricing-display';
import type { Plan } from '@/lib/entitlements';

/** Where a new provider account starts (Phase 3 plan §2.1). Provider accounts stay free. */
const PROVIDER_START = '/account/provider/new';

/** The raw return path from the URL, if it is a same-site path. */
function rawReturn(): string {
  if (typeof window === 'undefined') return '/';
  const sp = new URLSearchParams(window.location.search);
  return safeReturnPath(sp.get('callbackUrl') || sp.get('next'));
}

/** If they arrived from a plan's checkout ("Get Pro" on /pricing), the plan + interval chosen there. */
function planFromReturn(ret: string): { plan: Plan | null; interval: Interval } {
  try {
    const u = new URL(ret, 'https://aistupidlevel.info');
    if (u.pathname === '/api/stripe/checkout') {
      const p = u.searchParams.get('plan');
      const i = u.searchParams.get('interval');
      return { plan: isPaidPlan(p) ? p : null, interval: i === 'annual' ? 'annual' : 'monthly' };
    }
  } catch { /* not a checkout return */ }
  return { plan: null, interval: 'monthly' };
}

/**
 * `providerSignup`: whether the API has provider accounts open to new sign-ups (the server page
 * asks it). Until it says so the page is the ordinary sign-up page with no provider switch.
 *
 * Paid-only sign-up (owner, 2026-11-26): a regular account chooses a plan here and pays before it
 * can sign in. A provider account is still free, with no card — the switch sends them down that path.
 *
 * Pay first (owner, 2026-12-09): a regular sign-up goes from this page straight to payment, by
 * password or by Google/GitHub alike, and has no account until the payment is made
 * (lib/pending-signup.ts). A password account then confirms its email and signs in. Monthly is
 * preselected: it is the smallest first payment, and yearly stays one click away.
 */
export default function SignUpClient({ providerSignup = false }: { providerSignup?: boolean }) {
  const [formData, setFormData] = useState({ email: '', password: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // What the account is for. Preset by ?as=provider; shown only where provider sign-ups are open.
  const [as, setAs] = useState<'use' | 'provider'>('use');
  // The chosen paid plan for a regular sign-up. Pro by default (the entry plan); overridden if they
  // arrived from a specific plan's checkout.
  const [plan, setPlan] = useState<Plan>('pro');
  const [interval, setInterval] = useState<Interval>('monthly');
  // Where an invited workspace member is heading (their /account/invite link): they join their
  // team's plan, so this page shows them no plan and sends them to no payment. Until 2026-12-09
  // the invitation's "Create an account" button landed on the plans like everybody else.
  const [invite, setInvite] = useState<string | null>(null);
  // Set once the account exists: the address the confirmation link went to.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const ret = rawReturn();
    setInvite(signupKind(ret) === 'member' ? ret : null);
    const fromPlan = planFromReturn(ret);
    // ?as=provider preselects the provider flow, unless they arrived on the way to a specific plan.
    const preProvider = providerSignup && sp.get('as') === 'provider' && fromPlan.plan === null;
    setAs(preProvider ? 'provider' : 'use');
    if (fromPlan.plan) { setPlan(fromPlan.plan); setInterval(fromPlan.interval); }
  }, [providerSignup]);

  const asProvider = providerSignup && as === 'provider' && !invite;
  // Neither a provider nor an invited member buys a plan here.
  const free = asProvider || !!invite;
  // What the chosen plan costs, for the line under the button.
  const price = planPrice(plan, interval);

  /**
   * Where the account goes once it exists. A provider account goes to provider set-up (free). A
   * regular account goes to checkout for the chosen plan — it pays before it can sign in.
   */
  const finalReturn = (): string =>
    asProvider ? PROVIDER_START : invite ?? `/api/stripe/checkout?plan=${plan}&interval=${interval}`;
  // Where the sign-in / "already confirmed" links point.
  const retForLinks = finalReturn();

  const validatePassword = (password: string): string | null => {
    if (password.length < 8) return 'Password must be at least 8 characters long';
    if (!/[A-Z]/.test(password)) return 'Password must contain at least one uppercase letter';
    if (!/[a-z]/.test(password)) return 'Password must contain at least one lowercase letter';
    if (!/[0-9]/.test(password)) return 'Password must contain at least one number';
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    const passwordError = validatePassword(formData.password);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email, password: formData.password, callbackUrl: finalReturn() }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Failed to create account');
        setLoading(false);
        return;
      }
      // A regular sign-up pays first: on to secure payment for the chosen plan. The button stays
      // busy while the browser leaves for Stripe.
      if (typeof data.payUrl === 'string') { window.location.href = data.payUrl; return; }
      // A provider account is finished by confirming the email: the welcome email carries the link.
      setSentTo(formData.email);
      setResendState('idle');
      setLoading(false);
    } catch {
      setError('An error occurred during registration');
      setLoading(false);
    }
  };

  const handleOAuthSignIn = (provider: 'google' | 'github') => {
    // A regular Google/GitHub sign-up pays first: its callbackUrl is checkout for the chosen plan,
    // and auth.ts sends a new address there with no account and no session until it has paid.
    // A provider sign-up heads to provider set-up and stays free.
    signIn(provider, { callbackUrl: finalReturn() });
  };

  /** Mail a fresh confirmation link. Rate-limited server-side; the button is a convenience. */
  const resendConfirmation = async () => {
    if (!sentTo) return;
    setResendState('sending');
    try {
      const r = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: sentTo, callbackUrl: finalReturn() }),
      });
      setResendState(r.ok ? 'sent' : 'failed');
    } catch {
      setResendState('failed');
    }
  };

  if (sentTo) {
    return (
      <AuthShell mode="signup">
        <h1 className="au-title">Check your inbox</h1>
        <p className="au-sub">
          We sent a confirmation link to <b>{sentTo}</b>. Open it to confirm your email
          {asProvider ? ' and finish setting up your provider account.' : ', then sign in to accept your invitation.'}
          {' '}The link is valid for 24 hours.
        </p>
        <div className="au-stack" style={{ marginTop: 24 }}>
          {resendState === 'sent' ? (
            <div className="au-note au-note-good" role="status" style={{ marginTop: 0 }}>
              A new link is on its way. It can take a minute; check your spam folder too.
            </div>
          ) : (
            <button type="button" className="au-btn au-btn-ghost au-btn-block" onClick={resendConfirmation} disabled={resendState === 'sending'}>
              {resendState === 'sending' ? 'Sending…' : 'Send the link again'}
            </button>
          )}
          {resendState === 'failed' && (
            <div className="au-note au-note-warn" role="alert" style={{ marginTop: 0 }}>That did not work. Please wait a minute and try again.</div>
          )}
          <Link href={withReturn('/auth/signin', retForLinks)} className="au-btn au-btn-primary au-btn-block">I have confirmed, continue</Link>
        </div>
        <p className="au-alt">
          Wrong address?{' '}
          <button type="button" className="au-text-btn" onClick={() => { setSentTo(null); setFormData({ email: '', password: '', confirmPassword: '' }); }}>
            Start again
          </button>
          <br />
          Nothing after a few minutes? Check your spam folder. Some email providers block new senders;{' '}
          <Link href="/contact">contact us</Link> and we will sort it out.
        </p>
      </AuthShell>
    );
  }

  // The offer beside (or, on a narrow screen, above) the account card: the plans to choose from, or
  // what listing gives a provider. A provider account is free, so it shows no plan and no price.
  const pane = asProvider
    ? <ProviderShowcase />
    : invite
      ? <InviteShowcase />
      : <PlanShowcase plan={plan} onPlan={setPlan} interval={interval} onInterval={setInterval} disabled={loading} />;

  // "What will you use AI Stupid Level for?" — shown only where provider sign-ups are open.
  const modeSwitch = providerSignup && !invite ? (
    <div className="au-mode" role="radiogroup" aria-label="What will you use AI Stupid Level for?">
      <label className={`au-mode-opt${as === 'use' ? ' is-on' : ''}`}>
        <input type="radio" name="au-as" value="use" checked={as === 'use'} onChange={() => setAs('use')} disabled={loading} />
        <span>Use AI Stupid Level</span>
      </label>
      <label className={`au-mode-opt${as === 'provider' ? ' is-on' : ''}`}>
        <input type="radio" name="au-as" value="provider" checked={as === 'provider'} onChange={() => setAs('provider')} disabled={loading} />
        <span>List models as a provider</span>
      </label>
    </div>
  ) : undefined;

  return (
    <JoinShell pane={pane} top={modeSwitch}>
      {asProvider ? (
        <>
          <h1 className="au-title">Create your provider account</h1>
          <p className="au-sub">Free, with no card. After you confirm your email you add your company, your endpoint and your API key.</p>
        </>
      ) : invite ? (
        <>
          <h1 className="au-title">Create your account</h1>
          <p className="au-sub">No plan and no card: use the address your invitation was sent to, and you come straight back to accept it.</p>
        </>
      ) : (
        <>
          <h1 className="au-title">Create your account</h1>
          <p className="au-sub">Choose a plan, pay, and you are in. Risk-free for 7 days.</p>
          <PlanSummary plan={plan} interval={interval} />
        </>
      )}

      {/* Google and GitHub first: no password to set and no email to confirm. */}
      <div className="au-stack au-oauth">
        <button type="button" className="au-btn au-btn-ghost au-btn-block" onClick={() => handleOAuthSignIn('google')} disabled={loading}><GoogleIcon />Continue with Google</button>
        <button type="button" className="au-btn au-btn-ghost au-btn-block" onClick={() => handleOAuthSignIn('github')} disabled={loading}><GitHubIcon />Continue with GitHub</button>
      </div>
      <p className="au-oauth-hint">
        {asProvider ? 'One click, then straight to your provider set-up.' : invite ? 'One click, then straight back to your invitation.' : price ? <>One click, no password: you go straight to secure payment of <b>{price.today} {price.period}</b>.</> : 'One click, no password: you go straight to secure payment.'}
      </p>

      <div className="au-or">or with email</div>

      {error && <div className="au-note au-note-bad" role="alert">{error}</div>}

      <form className="au-form" onSubmit={handleSubmit}>
        <div className="au-field">
          <label className="au-label" htmlFor="au-email">Email address</label>
          <input id="au-email" className="au-input" type="email" autoComplete="email" value={formData.email}
            onChange={e => setFormData({ ...formData, email: e.target.value })} placeholder="you@company.com" required disabled={loading} />
        </div>
        <div className="au-row2">
          <div className="au-field">
            <label className="au-label" htmlFor="au-password">Password</label>
            <input id="au-password" className="au-input" type="password" autoComplete="new-password" value={formData.password}
              onChange={e => setFormData({ ...formData, password: e.target.value })} placeholder="8+ characters" required disabled={loading} />
          </div>
          <div className="au-field">
            <label className="au-label" htmlFor="au-confirm">Confirm password</label>
            <input id="au-confirm" className="au-input" type="password" autoComplete="new-password" value={formData.confirmPassword}
              onChange={e => setFormData({ ...formData, confirmPassword: e.target.value })} placeholder="Type it again" required disabled={loading} />
          </div>
          <span className="au-hint">At least 8 characters, with an uppercase letter, a lowercase letter and a number.</span>
        </div>
        <button type="submit" className="au-btn au-btn-primary au-btn-block" disabled={loading}>
          {loading ? (free ? 'Creating your account…' : 'Taking you to secure payment…') : asProvider ? 'Create provider account' : invite ? 'Create account' : 'Continue to secure payment'}
        </button>
        {!free && price && (
          <p className="au-next">
            Next: pay <b>{price.today} {price.period}</b> for <b>{planName(plan)}</b> by card, then confirm your email. Full refund for 7 days.
          </p>
        )}
      </form>

      <p className="au-alt">Already have an account? <Link href={withReturn('/auth/signin', retForLinks)}>Sign in</Link></p>
    </JoinShell>
  );
}
