import { NextRequest, NextResponse } from 'next/server';
import { consumeEmailVerificationToken, findUserByEmail } from '@/lib/db-client';
import { auth } from '@/auth';
import { safeReturnPath } from '@/lib/return-path';
import { isProviderSetup, needsSubscription } from '@/lib/account-gate';
import { withWorkspace } from '@/lib/workspace-plan';
import { signPayTicket } from '@/lib/pay-ticket';

/**
 * Consume a verification link.
 *
 * GET is a mutation here, which is normally wrong — but a confirmation link in an
 * email has to work by being clicked, and the token is single-use and unguessable.
 * The mitigation is that consuming it twice is harmless: the second visit simply
 * reports that it is already done.
 *
 * Where it lands:
 *  - A paid-only sign-up (owner, 2026-11-26) that still owes payment goes STRAIGHT TO /subscribe
 *    with a one-use pay ticket: it confirmed its email, and now pays before it can sign in. This
 *    is the "pay before any login" bridge (lib/pay-ticket.ts) — the account has no session yet and
 *    the sign-in gate would refuse it one until it has paid.
 *  - Everyone else (grandfathered accounts, provider and Teams-invite sign-ups, anyone already
 *    paying) is signed out and goes to the sign-in page, which says the address is confirmed (or
 *    that the link expired, with a way to get a new one). A sign-up that started somewhere (a plan,
 *    a model page) carries that path as `next`; sign-in then continues there.
 *  - Someone already signed in, confirming from Settings, goes back there.
 */
function planHint(next: string): string {
  // If the sign-up started from a plan's checkout, carry that plan to /subscribe so it opens with
  // that plan chosen. Everything else: no hint, and /subscribe shows the plan picker.
  try {
    const u = new URL(next, 'https://aistupidlevel.info');
    if (u.pathname !== '/api/stripe/checkout') return '';
    const q = new URLSearchParams();
    const plan = u.searchParams.get('plan');
    const interval = u.searchParams.get('interval');
    if (plan && /^[a-z]{2,20}$/.test(plan)) q.set('plan', plan);
    if (interval && /^[a-z]{2,20}$/.test(interval)) q.set('interval', interval);
    const s = q.toString();
    return s ? `&${s}` : '';
  } catch {
    return '';
  }
}

export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams;
  const token = params.get('token') ?? '';
  const next = safeReturnPath(params.get('next'));
  const base = process.env.NEXT_PUBLIC_APP_URL || 'https://aistupidlevel.info';
  const result = consumeEmailVerificationToken(token);
  const ok = !!result;
  const session = await auth().catch(() => null);

  // Already signed in (confirming a change of address from Settings): back to Settings.
  if (session?.user) {
    return NextResponse.redirect(`${base}/account/settings?verified=${ok ? '1' : '0'}`);
  }

  // Confirmed, and the account still owes payment: on to checkout with a pay ticket, no sign-in.
  if (ok && result) {
    const user = findUserByEmail(result.email);
    // A provider sign-up is not sent to pay: it signs in and goes on to provider set-up.
    if (user && needsSubscription(withWorkspace(user.id, user)) && !isProviderSetup(user)) {
      const ticket = await signPayTicket({ userId: user.id });
      return NextResponse.redirect(`${base}/subscribe?ticket=${encodeURIComponent(ticket)}${planHint(next)}`);
    }
  }

  const back = next === '/' ? '' : `&callbackUrl=${encodeURIComponent(next)}`;
  return NextResponse.redirect(`${base}/auth/signin?verified=${ok ? '1' : 'expired'}${back}`);
}
