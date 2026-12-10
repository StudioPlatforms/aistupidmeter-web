/**
 * A signed note that says "this account has just paid and still has to confirm its email".
 *
 * The buyer comes back from Stripe with no session (a sign-up pays before it has an account, and a
 * password account cannot sign in until its email is confirmed). The return route hands the browser
 * this note, and /auth/confirm-email reads it to show which address the link went to and to send
 * another without making the buyer type the address again.
 *
 * It names an account and nothing more. It grants no session and no access: the most its holder
 * can do is ask for the confirmation email again, which the public resend form allows anyway (at
 * most one email a minute per address either way). It lasts a day, like the link it talks about.
 */
import { SignJWT, jwtVerify } from 'jose';

const SECRET = new TextEncoder().encode(
  process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET || 'insecure-development-secret'
);

export async function signConfirmNote(userId: number): Promise<string> {
  return new SignJWT({ uid: userId, typ: 'confirm' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(SECRET);
}

/** The account the note names, or null for anything malformed, expired or of another type. */
export async function readConfirmNote(token: string | null | undefined): Promise<number | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, SECRET);
    if (payload.typ !== 'confirm') return null;
    const userId = Number(payload.uid);
    return Number.isInteger(userId) && userId > 0 ? userId : null;
  } catch {
    return null;
  }
}
