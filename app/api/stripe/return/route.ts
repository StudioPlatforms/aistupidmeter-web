import { NextRequest, NextResponse } from 'next/server';
import { redirectToPath } from '@/lib/safe-redirect';
import { confirmCheckout } from '@/lib/paid-start';
import { findUserById } from '@/lib/db-client';
import { signConfirmNote } from '@/lib/confirm-note';

/**
 * Where Stripe Checkout sends a buyer who has just paid for a plan (app/api/stripe/checkout).
 *
 * The plan used to arrive only by webhook, which can land a moment after the browser does: an
 * account that had just paid could be shown the Subscribe wall, or refused at sign-in, in that
 * moment. This route asks Stripe about the session and puts the plan on the account first
 * (lib/paid-start.ts confirmCheckoutSession, the same idempotent activation the webhook runs),
 * then sends the buyer on:
 *   to=router   a signed-in buyer, to the router dashboard, as before;
 *   to=signin   a buyer with no session. From 2026-12-09 that is every new sign-up: it pays before
 *               it has an account, and this payment has just opened it (lib/pending-signup.ts).
 *               A password account still has to confirm its email, so it goes to the page that
 *               says so (/auth/confirm-email); a Google or GitHub account, and any account that
 *               has confirmed, goes to sign-in, which says the payment arrived.
 *
 * Nothing here trusts the browser: the session id is checked with Stripe, and the account that gets
 * the plan is the one the session was bought for. If Stripe cannot be asked, the buyer is sent on
 * exactly as before this route existed and the webhook finishes the job.
 */
export const dynamic = 'force-dynamic';

const SESSION_ID = /^cs_(?:live|test)_[A-Za-z0-9]+$/;

/** A prefetch or a client-router fetch is not the buyer arriving; only a real navigation is. */
function isRouterFetch(request: NextRequest): boolean {
  const h = request.headers;
  return h.get('rsc') === '1' || h.get('next-router-prefetch') === '1'
    || /prefetch/i.test(h.get('purpose') ?? h.get('sec-purpose') ?? '');
}

export async function GET(request: NextRequest) {
  if (isRouterFetch(request)) return new NextResponse(null, { status: 204 });
  const params = new URL(request.url).searchParams;
  const sessionId = params.get('session_id') ?? '';
  const toSignin = params.get('to') === 'signin';
  if (!SESSION_ID.test(sessionId)) return redirectToPath(request, toSignin ? '/auth/signin' : '/router');

  let state: 'active' | 'unpaid' | 'pending' | 'unknown' = 'unknown';
  let buyerId: number | null = null;
  try {
    const confirmed = await confirmCheckout(sessionId);
    state = confirmed.state;
    buyerId = confirmed.userId;
  } catch (err) {
    if ((err as { code?: string } | null)?.code === 'resource_missing') {
      // Stripe knows no such session: an address somebody typed, not a buyer coming back.
      state = 'unpaid';
    } else {
      // Stripe could not be asked. Checkout only sends a buyer here after a payment, so carry on as
      // before; the webhook (and, behind it, the billing watch) puts the plan on the account.
      console.error('[checkout return] could not confirm the session:', err instanceof Error ? err.message : err);
    }
  }
  // Stripe says this session was never completed and paid: there is no payment to announce.
  if (state === 'unpaid') return redirectToPath(request, toSignin ? '/auth/signin' : '/pricing');
  if (!toSignin) return redirectToPath(request, `/router?session_id=${sessionId}`);

  // No session: say what is left to do. The account is read only to choose the page; nothing
  // about it is put in the address but a signed note naming it (lib/confirm-note.ts).
  const buyer = buyerId ? findUserById(buyerId) : null;
  if (buyer && buyer.password_hash && buyer.verification_required && !buyer.email_verified) {
    return redirectToPath(request, `/auth/confirm-email?n=${encodeURIComponent(await signConfirmNote(buyer.id))}`);
  }
  const via = buyer?.oauth_provider === 'google' || buyer?.oauth_provider === 'github' ? `&via=${buyer.oauth_provider}` : '';
  return redirectToPath(request, `/auth/signin?paid=1${via}`);
}
