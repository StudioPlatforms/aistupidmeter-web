/**
 * A pre-login "pay ticket": lets an account that has proved control of itself (it clicked the
 * email-confirmation link, or typed the right password at sign-in) open Stripe Checkout WITHOUT a
 * session.
 *
 * WHY THIS EXISTS
 * ---------------
 * New regular accounts must pay before they can sign in (owner, 2026-11-26). The sign-in gate in
 * auth.ts refuses them a session until they have an active subscription — so they cannot reach the
 * ordinary, session-authenticated /api/stripe/checkout to pay. This ticket is the bridge: it names
 * one userId, is signed and short-lived, and /subscribe + the checkout route accept it in place of a
 * session.
 *
 * WHAT IT CARRIES — identity only
 * -------------------------------
 * Just the userId. The plan and interval are chosen by the person on /subscribe and travel in the
 * checkout request, because choosing them is theirs to do; tampering only changes what they buy for
 * their own account. So the ticket needs to prove nothing but "this is that account".
 *
 * WHY A SIGNED JWT, NOT A ONE-USE DB TICKET (like lib/sso.ts)
 * ----------------------------------------------------------
 * An SSO ticket redeems into a *session*, so it must be single-use — a replay is a stolen login.
 * A pay ticket redeems into nothing but a Stripe Checkout Session for the user's own account; it
 * grants no account access at all. Replaying it only re-opens a checkout for that same person, and
 * the checkout route's own `alreadySubscribed` guard refuses a second subscription once one is live.
 * So a signed, expiring token is enough and needs no table or migration. The worst a leaked ticket
 * allows is paying for that account's subscription, which harms no one and still yields no way in.
 *
 * A SIGN-UP WITH NO ACCOUNT YET (2026-12-09)
 * ------------------------------------------
 * A regular sign-up now pays before it has an account (lib/pending-signup.ts). Its ticket names the
 * pending sign-up instead of an account, and is handed to the browser that just typed the email and
 * password, or just came back from Google or GitHub. It opens a Checkout Session for that sign-up
 * and nothing else; paying is what makes the account. It lasts two days, so the way back from
 * Stripe's page (a Checkout Session lives 24 hours) still finds the plans.
 */
import { SignJWT, jwtVerify } from 'jose';

const SECRET = new TextEncoder().encode(
  process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET || 'insecure-development-secret'
);

/** How long a pay ticket stays valid. Long enough to read a confirmation email and pay. */
const TTL = '1h';
/** A sign-up's ticket outlives the Checkout Session it opens (24 hours), so the way back still works. */
const SIGNUP_TTL = '48h';

/**
 * Who is paying: an account that exists (`userId`), or a sign-up that has no account yet
 * (`signupId`, a pending_signups row). Exactly one of the two is set.
 */
export interface PayTicket {
  userId?: number;
  signupId?: number;
  /** Which upgrade prompt or campaign sent them here, carried through to checkout_started. */
  from?: string | null;
}

/** Mint a signed pay ticket. Only ever called server-side, after proving control of the account or the sign-up. */
export async function signPayTicket(t: PayTicket): Promise<string> {
  const signup = !t.userId && !!t.signupId;
  return new SignJWT({ ...(signup ? { sid: t.signupId } : { uid: t.userId }), from: t.from ?? null, typ: 'pay' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(signup ? SIGNUP_TTL : TTL)
    .sign(SECRET);
}

/** Verify a pay ticket. Returns null for anything malformed, expired, or of the wrong type. */
export async function verifyPayTicket(token: string | null | undefined): Promise<PayTicket | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, SECRET);
    if (payload.typ !== 'pay') return null;
    const from = typeof payload.from === 'string' && /^[a-z0-9-]{1,40}$/.test(payload.from) ? payload.from : null;
    const whole = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
    // One or the other, never both: a ticket for an account is not one for a sign-up.
    if (payload.uid !== undefined) {
      const userId = whole(payload.uid);
      return userId && payload.sid === undefined ? { userId, from } : null;
    }
    const signupId = whole(payload.sid);
    return signupId ? { signupId, from } : null;
  } catch {
    return null;
  }
}
