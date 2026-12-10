import { NextRequest, NextResponse } from 'next/server';
import { findUserByEmail } from '@/lib/db-client';
import { verifyPassword } from '@/lib/password';
import { needsSubscription } from '@/lib/account-gate';
import { withWorkspace } from '@/lib/workspace-plan';
import { signPayTicket } from '@/lib/pay-ticket';
import { clientIp, limited } from '@/lib/ip-rate-limit';

/**
 * Resume a paid-only sign-up's payment (owner, 2026-11-26).
 *
 * A new regular account that confirmed its email but did not finish paying is refused a session at
 * sign-in (auth.ts throws `needs_subscription`). This endpoint is the "finish your subscription"
 * button on that message: it re-checks the password — proving control of the account, exactly as a
 * real sign-in would — and, if the account still owes payment, returns a one-use pay ticket URL so
 * they can pay WITHOUT a session. It never issues a session itself.
 *
 * It answers the same whether the account is unknown, the password wrong, or the account is OAuth-
 * only, so it leaks nothing a sign-in attempt would not.
 */
export async function POST(request: NextRequest) {
  // Same budget as the other credential forms: enough for a real person, not a password spray.
  if (limited(`resume-pay:${clientIp(request)}`, 10, 15 * 60_000)) {
    return NextResponse.json({ error: 'Too many attempts from this network. Please wait a few minutes.' }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const email = typeof body?.email === 'string' ? body.email : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!email || !password) {
    return NextResponse.json({ error: 'Enter your email and password.' }, { status: 400 });
  }

  const user = findUserByEmail(email);
  const ok = user?.password_hash ? await verifyPassword(password, user.password_hash) : false;
  if (!ok || !user) {
    return NextResponse.json({ error: 'That email and password did not match.' }, { status: 401 });
  }

  // Paid in the meantime (or never actually gated): nothing to resume — a normal sign-in works now.
  if (!needsSubscription(withWorkspace(user.id, user))) {
    return NextResponse.json({ ready: true });
  }

  const ticket = await signPayTicket({ userId: user.id });
  return NextResponse.json({ url: `/subscribe?ticket=${encodeURIComponent(ticket)}` });
}
