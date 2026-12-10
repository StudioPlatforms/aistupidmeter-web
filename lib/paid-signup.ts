/**
 * The moment a paid sign-up becomes an account (owner, 2026-12-09; lib/pending-signup.ts has the why).
 *
 * lib/paid-start.ts calls this when a paid subscription names an account number that has no row
 * yet: the sign-up that reserved the number gets its account now, and whoever wrote the row sends
 * the welcome. A password account is told to confirm its email (it cannot sign in before it does);
 * a Google or GitHub account is told it can sign in.
 */
import { createEmailVerificationToken, type User } from '@/lib/db-client';
import { recordActivation } from '@/lib/activation';
import { sendWelcomeEmail } from '@/lib/email-service';
import { verificationLink } from '@/lib/return-path';
import { claimPaidSignup } from '@/lib/pending-signup';

const BASE = () => process.env.NEXT_PUBLIC_APP_URL || 'https://aistupidlevel.info';

/** The confirmation link a password account opens to finish. Null when the token could not be issued. */
export function confirmationLinkFor(userId: number): string | null {
  const issued = createEmailVerificationToken(userId);
  return issued ? verificationLink(BASE(), issued.token) : null;
}

/**
 * The account for a paid subscription whose account number has no row yet: made from the sign-up
 * that reserved the number, or null when no sign-up did (an account that was deleted, a number
 * nobody reserved). Never throws: a welcome that does not send is not a reason to lose the plan.
 */
export async function openPaidAccount(reservedUserId: number): Promise<User | null> {
  const claim = claimPaidSignup(reservedUserId);
  if (!claim.ok) {
    // no_signup is the ordinary answer for a deleted account's late event; the others need a person.
    if (claim.reason !== 'no_signup') {
      console.error(`[paid-signup] the sign-up that reserved account ${reservedUserId} did not become an account: ${claim.reason}${claim.error ? ` (${claim.error})` : ''}`);
    }
    return null;
  }
  if (!claim.created) return claim.user;

  const user = claim.user;
  console.log(`[paid-signup] account ${user.id} opened by its first payment (${claim.via})`);
  recordActivation(user.id, 'account_created', 'free', { via: claim.via, paidFirst: true });
  try {
    if (claim.via === 'password') {
      // Without a link the email would have nothing to confirm with: the "confirm your email" page
      // and the sign-in form both send a fresh one on request.
      const link = confirmationLinkFor(user.id);
      if (link) await sendWelcomeEmail(user.email, user.name, link, 'paid');
      else console.error(`[paid-signup] no confirmation link could be issued for account ${user.id}`);
    } else {
      await sendWelcomeEmail(user.email, user.name, null, 'paid');
    }
  } catch (err) {
    console.error(`[paid-signup] welcome for account ${user.id} not sent:`, err instanceof Error ? err.message : err);
  }
  return user;
}
