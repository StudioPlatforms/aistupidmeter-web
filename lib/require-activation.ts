import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { wallPath } from '@/lib/account-gate';

/**
 * Hold a gated session at the wall (owner, 2026-11-26: no free accounts).
 *
 * Call at the top of a signed-in "paid product" server component — the router dashboard, the
 * watchlist, the account overview. A gated account (a new sign-up with no plan) is sent to
 * /subscribe, or to provider set-up if it signed up as a provider; everyone else passes. The
 * session is returned so the caller can reuse it instead of calling auth() twice. A signed-out
 * request is left alone: those surfaces have their own sign-in redirect (middleware for /router,
 * the page itself elsewhere).
 *
 * Password sign-ups for a plan are already stopped at sign-in (auth.ts), so this is the wall for
 * the Google/GitHub case, which cannot be blocked before its session exists, and for a provider
 * sign-up, which is allowed to sign in so that it can set up its provider account.
 */
export async function requireActivated() {
  const session = await auth().catch(() => null);
  if (session?.user && (session.user as any).gated) redirect(wallPath(session.user as any));
  return session;
}
