import { NextResponse } from 'next/server';
import { SUBSCRIBE_PATH } from '@/lib/account-gate';

/** What a form shows when the wall refuses it. */
const WALL_MESSAGE = 'A plan is needed for this. Choose one to continue.';

/**
 * The paid-only wall for server routes that act for a signed-in account (2026-11-26: there are no
 * free accounts).
 *
 * A page guard (lib/require-activation.ts) keeps a walled account — a new sign-up that has not
 * subscribed — out of the product's pages. That alone leaves the routes behind those pages open to
 * anyone who calls them without the page, so each of them asks here first.
 *
 * Returns the 402 to send, or null when the session may go on. `session.user.gated` is decided in
 * one place, the session callback (auth.ts): paying accounts, accounts from before the change,
 * provider members and invited workspace members are never gated.
 */
export function subscriptionRequired(session: { user?: unknown } | null | undefined): NextResponse | null {
  if (!session?.user || !(session.user as { gated?: boolean }).gated) return null;
  return NextResponse.json(
    {
      success: false,
      // `error` and `message` are shown as they are by the forms that call these routes; `code` is
      // what a client acts on (lib/walled-client.ts sends the browser to `subscribe`).
      error: WALL_MESSAGE,
      message: WALL_MESSAGE,
      code: 'subscription_required',
      subscribe: SUBSCRIBE_PATH,
    },
    { status: 402, headers: { 'Cache-Control': 'no-store' } },
  );
}

/**
 * What a walled account may still change through the account proxy (app/api/account): the two ways
 * past the wall that are not a payment — setting up a provider account, accepting an invitation —
 * and its own housekeeping (deleting the account, its display and email preferences). Reading stays
 * open, so the pages it can still reach (billing, settings) render; every other write is refused.
 */
const WALLED_MAY_WRITE = /^(?:provider(?:\/|$)|org\/invites\/|delete$|ui-preferences$|alert-preferences$)/;

export function walledAccountMay(path: string[], method: string): boolean {
  if (method === 'GET') return true;
  return WALLED_MAY_WRITE.test(path.join('/'));
}
