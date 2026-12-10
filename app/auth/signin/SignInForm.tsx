'use client';

import { useState } from 'react';
import { signIn } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import AuthShell from '@/components/auth/AuthShell';
import { safeReturnPath } from '@/lib/return-path';
import { GitHubIcon, GoogleIcon } from '@/components/auth/OAuthIcons';

/**
 * What each sign-in failure code (auth.ts, SignInFailure) means to the person.
 * NextAuth only passes the code; the sentence is ours.
 */
const FAILURE: Record<string, string> = {
  missing: 'Enter your email address and password.',
  no_account: 'No account uses this email address. Check it for typos, or create an account below: an account is opened when its plan is paid.',
  wrong_password: 'Incorrect password. Try again, or use “Forgot password?” to choose a new one.',
  use_google: 'This account signs in with Google. Use “Continue with Google” below.',
  use_github: 'This account signs in with GitHub. Use “Continue with GitHub” below.',
  use_social: 'This account signs in with Google or GitHub. Use one of the buttons below.',
  use_sso: 'Your organisation signs in with single sign-on. Use “Continue with SSO” below with your work email.',
};

/**
 * Where to go after signing in: the page that sent them here, if it is on this site; otherwise the
 * leaderboard, which is what an account unlocks.
 */
export { safeReturnPath };

export function SignInForm() {
  const searchParams = useSearchParams();
  const verified = searchParams.get('verified');
  // Back from paying (app/api/stripe/return): the account its payment opened signs in with the
  // provider it signed up with, so that button is the one to press.
  const paid = searchParams.get('paid') === '1';
  const paidVia = paid ? searchParams.get('via') : null;
  // Auth.js sends a Google or GitHub sign-in that did not finish (a cancelled consent screen, most
  // often) back here with ?error=…; until 2026-12-09 the page said nothing about it.
  const providerError = searchParams.get('error');
  const returnTo = safeReturnPath(searchParams.get('callbackUrl'));
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [unverified, setUnverified] = useState(false);
  // A new paid-only account that confirmed its email but has not paid yet (auth.ts throws
  // `needs_subscription`): it is shown a "finish your subscription" note with a button that resumes
  // payment without a session (owner, 2026-11-26).
  const [needsSub, setNeedsSub] = useState(false);
  const [resumeState, setResumeState] = useState<'idle' | 'sending' | 'failed'>('idle');
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setUnverified(false);
    setNeedsSub(false);
    setLoading(true);

    try {
      const result = await signIn('credentials', {
        email: formData.email,
        password: formData.password,
        redirect: false,
      });

      if (result?.error) {
        if (result.code === 'unverified') {
          setUnverified(true);
          setResendState('idle');
        } else if (result.code === 'needs_subscription') {
          setNeedsSub(true);
          setResumeState('idle');
        } else {
          setError(FAILURE[result.code ?? ''] ?? 'Sign-in failed. Please try again in a moment.');
        }
        setLoading(false);
        return;
      }

      // A hard redirect, so the next page loads with the new session.
      window.location.href = returnTo;
    } catch {
      setError('Sign-in failed. Please try again in a moment.');
      setLoading(false);
    }
  };

  /**
   * Resume a paid-only sign-up's payment. The password was just typed into the form and proved
   * correct (the gate fires only after it does), so /api/auth/resume-payment re-checks it and hands
   * back a one-use pay-ticket URL. No session is created until the subscription is paid.
   */
  const resumePayment = async () => {
    setResumeState('sending');
    try {
      const r = await fetch('/api/auth/resume-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email, password: formData.password }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && typeof data?.url === 'string') { window.location.href = data.url; return; }
      // Paid in the meantime: a normal sign-in works now.
      if (r.ok && data?.ready) {
        const res = await signIn('credentials', { email: formData.email, password: formData.password, redirect: false });
        if (!res?.error) { window.location.href = returnTo; return; }
      }
      setResumeState('failed');
    } catch {
      setResumeState('failed');
    }
  };

  /** Mail a fresh confirmation link to the address typed above. */
  const resendConfirmation = async () => {
    setResendState('sending');
    try {
      const r = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email, callbackUrl: returnTo }),
      });
      setResendState(r.ok ? 'sent' : 'failed');
    } catch {
      setResendState('failed');
    }
  };

  const handleOAuthSignIn = (provider: 'google' | 'github') => {
    signIn(provider, { callbackUrl: returnTo });
  };

  const quiet = !unverified && !error && !needsSub;
  const signupHref = returnTo === '/' ? '/auth/signup' : `/auth/signup?callbackUrl=${encodeURIComponent(returnTo)}`;

  return (
    <AuthShell mode="signin">
      <h1 className="au-title">Sign in</h1>
      <p className="au-sub">Your leaderboard, watchlist, alerts and Smart Router — all in one account.</p>

      {searchParams.get('deleted') === '1' && quiet && (
        <div className="au-note au-note-good" role="status">
          Your account has been deleted. We have sent a confirmation to your email address.
        </div>
      )}
      {verified === '1' && quiet && (
        <div className="au-note au-note-good" role="status">
          Your email is confirmed. Sign in to start using your account.
        </div>
      )}
      {paid && quiet && (
        <div className="au-note au-note-good" role="status">
          <b>Payment received.</b> Your account is active.{' '}
          {paidVia === 'google' ? 'Continue with Google below to open it.'
            : paidVia === 'github' ? 'Continue with GitHub below to open it.'
            : 'Sign in to get started.'}
        </div>
      )}
      {providerError && quiet && !paid && (
        <div className="au-note au-note-warn" role="status">
          {providerError === 'OAuthAccountNotLinked'
            ? 'This address already has an account that signs in another way. Use the method you signed up with.'
            : 'That sign-in was not completed, and nothing was changed. Try again below.'}
        </div>
      )}
      {searchParams.get('sso') === 'required' && quiet && (
        <div className="au-note au-note-warn" role="status">
          Your organisation signs in with single sign-on. Use &ldquo;Continue with SSO&rdquo; below with your work email.
        </div>
      )}
      {verified === 'expired' && quiet && (
        <div className="au-note au-note-warn" role="status">
          That confirmation link has expired or was already used. If you have already confirmed, just sign in.
          If not, sign in and we will offer you a new link.
        </div>
      )}

      {unverified && (
        <div className="au-note au-note-warn" role="alert">
          <b>Confirm your email first.</b> We sent a confirmation link to <b>{formData.email}</b> when you signed up.
          Open it, then sign in here.
          <div>
            {resendState === 'sent' ? (
              <p style={{ marginTop: 10 }}>A new link is on its way. It can take a minute; check your spam folder too.</p>
            ) : (
              <button type="button" className="au-btn au-btn-ghost au-btn-sm" onClick={resendConfirmation} disabled={resendState === 'sending'}>
                {resendState === 'sending' ? 'Sending…' : 'Send a new link'}
              </button>
            )}
            {resendState === 'failed' && <p style={{ marginTop: 8 }}>That did not work. Please wait a minute and try again.</p>}
          </div>
          <p style={{ marginTop: 10, fontSize: 13 }}>
            Still nothing? Some email providers block new senders. <Link href="/contact">Contact us</Link> and we will sort it out.
          </p>
        </div>
      )}

      {needsSub && (
        <div className="au-note au-note-warn" role="alert">
          <b>One step left: start your subscription.</b> Your email is confirmed. AI Stupid Level is a paid
          service — choose a plan and pay to activate your account, then sign in here.
          <div style={{ marginTop: 10 }}>
            <button type="button" className="au-btn au-btn-primary au-btn-sm" onClick={resumePayment} disabled={resumeState === 'sending'}>
              {resumeState === 'sending' ? 'One moment…' : 'Continue to payment'}
            </button>
            {resumeState === 'failed' && <p style={{ marginTop: 8 }}>That did not work. Please try again in a moment.</p>}
          </div>
        </div>
      )}

      {error && <div className="au-note au-note-bad" role="alert">{error}</div>}

      <form className="au-form" onSubmit={handleSubmit}>
        <div className="au-field">
          <label className="au-label" htmlFor="au-email">Email address</label>
          <input id="au-email" className="au-input" type="email" autoComplete="email" value={formData.email}
            onChange={e => setFormData({ ...formData, email: e.target.value })} placeholder="you@company.com" required disabled={loading} />
        </div>
        <div className="au-field">
          <span className="au-label"><label htmlFor="au-password">Password</label><Link href="/auth/forgot-password">Forgot password?</Link></span>
          <input id="au-password" className="au-input" type="password" autoComplete="current-password" value={formData.password}
            onChange={e => setFormData({ ...formData, password: e.target.value })} placeholder="Your password" required disabled={loading} />
        </div>
        <button type="submit" className="au-btn au-btn-primary au-btn-block" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</button>
      </form>

      <div className="au-or">or</div>
      <div className="au-stack">
        <button type="button" className={`au-btn ${paidVia === 'google' ? 'au-btn-primary' : 'au-btn-ghost'} au-btn-block`} onClick={() => handleOAuthSignIn('google')} disabled={loading}><GoogleIcon />Continue with Google</button>
        <button type="button" className={`au-btn ${paidVia === 'github' ? 'au-btn-primary' : 'au-btn-ghost'} au-btn-block`} onClick={() => handleOAuthSignIn('github')} disabled={loading}><GitHubIcon />Continue with GitHub</button>
        <Link href="/auth/sso" className="au-btn au-btn-ghost au-btn-block">Continue with SSO</Link>
      </div>

      <p className="au-alt">New to AI Stupid Level? <Link href={signupHref}>Create an account</Link></p>
    </AuthShell>
  );
}
