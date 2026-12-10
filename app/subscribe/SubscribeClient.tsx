'use client';

import { useState } from 'react';
import { signOut } from 'next-auth/react';
import Link from 'next/link';
import JoinShell from '@/components/auth/JoinShell';
import { isPaidPlan, type Interval } from '@/components/auth/PlanChooser';
import PlanShowcase, { PlanSummary } from '@/components/auth/PlanShowcase';
import { planPrice } from '@/lib/plan-highlights';
import { planName } from '@/lib/pricing-display';
import type { Plan } from '@/lib/entitlements';

/**
 * Choose a plan and pay. The one place a new paid-only account becomes usable.
 *
 * Three entries:
 *  - a sign-up with no account yet (`fresh`; owner, 2026-12-09): it pays first and the payment
 *    creates the account (lib/pending-signup.ts). Its ticket names the sign-up.
 *  - a pre-login pay ticket (signed out, from the confirmation email or the resume button) of an
 *    account from before that change: the "Continue to payment" link carries the ticket so
 *    /api/stripe/checkout can open Stripe without a session (lib/pay-ticket.ts).
 *  - a signed-in account walled here because it signed up with Google/GitHub and has not paid: no
 *    ticket is needed — the checkout route uses its session.
 */
export default function SubscribeClient({
  ticket, presetPlan, presetInterval, email, canSignOut, returning = false, providerSetup = false, fresh = false,
}: {
  ticket: string | null;
  presetPlan: string | null;
  presetInterval: string | null;
  email: string | null;
  canSignOut: boolean;
  /** The account has subscribed before (its plan ended): the 7-day refund is for a first subscription only. */
  returning?: boolean;
  /** A provider sign-up with no provider account yet: it is offered the way back to provider set-up. */
  providerSetup?: boolean;
  /** A sign-up that has no account yet: paying here is what creates it. */
  fresh?: boolean;
}) {
  // Monthly unless they chose yearly themselves: the smallest first payment is the one preselected,
  // so the amount on the payment page is the one the plan was headlined with (2026-12-09).
  const [interval, setInterval] = useState<Interval>(presetInterval === 'annual' ? 'annual' : 'monthly');
  const [plan, setPlan] = useState<Plan>(isPaidPlan(presetPlan) ? presetPlan : 'pro');

  // A full navigation (not a prefetch) to the checkout route, which opens the Stripe session and
  // redirects on. A plain <a> keeps Next's prefetch off it; the route answers any prefetch 204 anyway.
  const checkoutHref = `/api/stripe/checkout?plan=${plan}&interval=${interval}${ticket ? `&ticket=${encodeURIComponent(ticket)}` : ''}`;
  const price = planPrice(plan, interval);

  return (
    <JoinShell pane={<PlanShowcase plan={plan} onPlan={setPlan} interval={interval} onInterval={setInterval} refund={!returning} />}>
      {returning ? (
        <>
          <h1 className="au-title">Start your plan again</h1>
          <p className="au-sub">
            Your account, watchlist and settings are as you left them{email ? <>, <b>{email}</b></> : null}. Everything is unlocked again the moment you pay.
          </p>
        </>
      ) : fresh ? (
        <>
          <h1 className="au-title">Choose your plan</h1>
          <p className="au-sub">
            {email ? <><b>{email}</b> has no account yet. It </> : 'Your account '}is created the moment you pay, with full access from the first minute, risk-free for 7 days.
          </p>
        </>
      ) : (
        <>
          <h1 className="au-title">Activate your account</h1>
          <p className="au-sub">
            You are one step from full access{email ? <> for <b>{email}</b></> : null}. Everything is unlocked the moment you pay, risk-free for 7 days.
          </p>
        </>
      )}

      <PlanSummary plan={plan} interval={interval} />

      <a className="au-btn au-btn-primary au-btn-block" href={checkoutHref} style={{ marginTop: 18 }}>
        Continue to secure payment
      </a>
      {price && (
        <p className="au-next" style={{ marginTop: 12 }}>
          <b>{planName(plan)}</b> for <b>{price.today} {price.period}</b>, paid by card through Stripe. {returning ? 'Cancel any time.' : 'Full refund for 7 days, cancel any time.'}
        </p>
      )}

      <p className="au-alt">
        <Link href="/pricing">Compare all plans</Link>{' · '}<Link href="/contact">Enterprise? Talk to us</Link>
      </p>
      {fresh && (
        <p className="au-alt">
          Not the right address? <Link href="/auth/signup">Start again</Link>{' · '}Already have an account? <Link href="/auth/signin">Sign in</Link>
        </p>
      )}
      {providerSetup && (
        <p className="au-alt">
          Here to list your models? <Link href="/account/provider/new">Continue your provider set-up</Link>, which is free.
        </p>
      )}
      {canSignOut && (
        <p className="au-alt">
          <button type="button" className="au-text-btn" onClick={() => signOut({ callbackUrl: '/' })}>Sign out</button>
        </p>
      )}
    </JoinShell>
  );
}
