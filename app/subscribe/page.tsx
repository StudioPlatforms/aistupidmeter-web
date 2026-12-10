import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { findUserById } from '@/lib/db-client';
import { verifyPayTicket } from '@/lib/pay-ticket';
import { needsSubscription } from '@/lib/account-gate';
import { isFirstSubscription } from '@/lib/paid-start';
import { emailHasAccount, findPendingSignup } from '@/lib/pending-signup';
import { withWorkspace } from '@/lib/workspace-plan';
import SubscribeClient from './SubscribeClient';

export const metadata: Metadata = {
  title: 'Choose your plan',
  robots: { index: false, follow: false },
};

/** Per-account, cookie- and ticket-dependent: never prerendered. */
export const dynamic = 'force-dynamic';

/**
 * The paid-only activation wall (owner, 2026-11-26).
 *
 * Reached four ways:
 *  - with a sign-up's pay ticket (signed out; from 2026-12-09): somebody who has started signing up
 *    and has no account yet (lib/pending-signup.ts). They came back from Stripe's page without
 *    paying, or pressed "Continue with Google" on the sign-in page with an address that has no
 *    account. Paying here is what creates the account.
 *  - with an account's pay ticket (signed out): an account from before that change that confirmed
 *    its email, or clicked "resume payment" at sign-in. It pays here before it is allowed a session.
 *  - signed in but gated: an account that signed up with Google/GitHub and has not paid yet, or one
 *    whose plan has ended (it is told so, and is not offered the first-subscription refund again).
 *    A provider sign-up with no provider account yet may pay here too; it also gets the way back to
 *    provider set-up.
 *  - by a signed-in account that owes nothing, or signed out with no ticket: sent away.
 */
export default async function SubscribePage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await props.searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === 'string' ? v : null);
  const ticketParam = str(sp.ticket);
  const presetPlan = str(sp.plan);
  const presetInterval = str(sp.interval);

  const session = await auth().catch(() => null);
  if (session?.user) {
    // Paid, grandfathered, or a provider member: nothing to do here.
    if (!(session.user as any).gated) redirect('/');
    const me = findUserById(Number(session.user.id));
    return (
      <SubscribeClient
        ticket={null}
        presetPlan={presetPlan}
        presetInterval={presetInterval}
        email={session.user.email ?? null}
        canSignOut
        returning={me ? !(await isFirstSubscription(me.id, me.stripe_customer_id)) : false}
        providerSetup={!!(session.user as any).providerSetup}
      />
    );
  }

  // Signed out: only a valid pay ticket gets in. Anything else starts at sign-up.
  const ticket = await verifyPayTicket(ticketParam);
  if (!ticket) redirect('/auth/signup');

  // A sign-up with no account yet: it chooses a plan and pays, and the payment opens the account.
  if (ticket.signupId) {
    const signup = findPendingSignup(ticket.signupId);
    if (!signup) redirect('/auth/signup');
    // Paid since (the account exists now), or the address has an account by another route: sign in.
    if (signup.user_id) redirect('/auth/signin?paid=1');
    if (emailHasAccount(signup.email)) redirect('/auth/signin');
    return (
      <SubscribeClient
        ticket={ticketParam}
        presetPlan={presetPlan ?? signup.plan}
        presetInterval={presetInterval ?? signup.interval}
        email={signup.email}
        canSignOut={false}
        returning={false}
        providerSetup={false}
        fresh
      />
    );
  }

  const user = ticket.userId ? findUserById(ticket.userId) : null;
  if (!user) redirect('/auth/signup');
  // A reused ticket for an account that has since paid: just sign in.
  if (!needsSubscription(withWorkspace(user.id, user))) redirect('/auth/signin?paid=1');

  return (
    <SubscribeClient
      ticket={ticketParam}
      presetPlan={presetPlan}
      presetInterval={presetInterval}
      email={user.email}
      canSignOut={false}
      returning={!(await isFirstSubscription(user.id, user.stripe_customer_id))}
      providerSetup={false}
    />
  );
}
