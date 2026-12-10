import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import Stripe from 'stripe';
import { redirectToPath } from '@/lib/safe-redirect';
import { withReturn } from '@/lib/return-path';
import { recordActivation } from '@/lib/activation';
import { findUserById } from '@/lib/db-client';
import { ownPlanFor } from '@/lib/entitlements';
import { verifyPayTicket } from '@/lib/pay-ticket';
import {
  isSellablePlan, isInterval, priceIdFor, PAID_START,
  type SellablePlan, type Interval,
} from '@/lib/stripe-plans';
import { isFirstSubscription, submitMessage } from '@/lib/paid-start';
import { emailHasAccount, findPendingSignup, reserveAccountId } from '@/lib/pending-signup';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2025-09-30.clover',
});

function resolveSelection(searchParams: URLSearchParams, body?: Record<string, unknown>) {
  const rawPlan = body?.plan ?? searchParams.get('plan') ?? 'pro';
  const rawInterval = body?.interval ?? searchParams.get('interval') ?? 'monthly';
  if (!isSellablePlan(rawPlan)) return { error: `Unknown plan: ${String(rawPlan)}` } as const;
  if (!isInterval(rawInterval)) return { error: `Unknown interval: ${String(rawInterval)}` } as const;
  return { plan: rawPlan as SellablePlan, interval: rawInterval as Interval } as const;
}

/** Which upgrade prompt sent this buyer (e.g. "board-insights"); recorded with checkout_started, never trusted for anything else. */
function sourceOf(searchParams: URLSearchParams): string | null {
  const v = searchParams.get('from');
  return v && /^[a-z0-9-]{1,40}$/.test(v) ? v : null;
}

/** A promotion code named in the link (`offer=DEV30`), when it is well formed. */
function offerOf(searchParams: URLSearchParams, body?: Record<string, unknown>): string | null {
  const v = body?.offer ?? searchParams.get('offer');
  return typeof v === 'string' && /^[A-Za-z0-9]{3,30}$/.test(v) ? v.toUpperCase() : null;
}

/**
 * The promotion code to apply, when the offer named in the link is live and covers this plan.
 * An offer link (an email campaign, 2026-10-22) applies its code without the buyer typing it;
 * anything else — an expired code, a code for another plan — falls back to a normal checkout,
 * where codes can still be entered by hand.
 */
async function liveOffer(code: string, priceId: string): Promise<string | null> {
  try {
    const found = await stripe.promotionCodes.list({ code, active: true, limit: 1 });
    const promo = found.data[0];
    if (!promo || (promo.expires_at && promo.expires_at * 1000 < Date.now())) return null;
    const couponRef = promo.promotion?.coupon;
    const couponId = typeof couponRef === 'string' ? couponRef : couponRef?.id;
    if (!couponId) return null;
    const [coupon, price] = await Promise.all([
      stripe.coupons.retrieve(couponId, { expand: ['applies_to'] }),
      stripe.prices.retrieve(priceId),
    ]);
    const product = typeof price.product === 'string' ? price.product : price.product.id;
    const only = coupon.applies_to?.products;
    if (!coupon.valid || (only?.length && !only.includes(product))) return null;
    return promo.id;
  } catch (err) {
    console.error('[Stripe checkout] could not check offer', code, err);
    return null;
  }
}

const TOS_MESSAGE = 'I agree to the [Terms](https://aistupidlevel.info/terms) and ask you to start my plan now.';

async function buildSession(
  plan: SellablePlan, interval: Interval, userId: string, userEmail: string, cancelPath: string,
  existingCustomerId?: string | null, from?: string | null, offer?: string | null,
  // Where the buyer ends up after paying: a signed-in buyer at the router; a pre-login buyer
  // (paid-only sign-up, no session yet) at sign-in — they are allowed in now that they have paid.
  // Stripe sends both through app/api/stripe/return first, which puts the plan on the account
  // before the browser arrives, so nobody who has just paid meets the wall while the webhook is
  // still on its way.
  after: 'router' | 'signin' = 'router',
  // A sign-up paying before it has an account (lib/pending-signup.ts): `userId` is then the
  // account number reserved for it, which its payment opens.
  signupId: number | null = null,
) {
  const priceId = priceIdFor(plan, interval);
  if (!priceId) {
    throw Object.assign(new Error(`No Stripe price configured for ${plan}/${interval}`), { code: 'unconfigured' });
  }

  // The 7-day refund is for an account's first subscription (owner, 2026-11-13; lib/paid-start.ts):
  // nobody who has subscribed before, trial or paid, is offered it, and Checkout's text says which applies.
  const refundWindow = await isFirstSubscription(Number(userId), existingCustomerId);
  const promotionCode = offer ? await liveOffer(offer, priceId) : null;
  // No account yet for a sign-up, so its event carries the sign-up instead (the events table
  // refers to accounts that exist).
  recordActivation(signupId ? null : Number(userId), 'checkout_started', plan, {
    interval, start: 'paid', refundWindow, ...(from ? { from } : {}), ...(offer ? { offer, offerApplied: !!promotionCode } : {}),
    ...(signupId ? { signup: signupId } : {}),
  });

  const metadata = {
    userId, plan, interval, asl_start: PAID_START, asl_refund: refundWindow ? '7d' : 'none',
    ...(signupId ? { asl_signup: String(signupId) } : {}),
  };
  // Only with the lawyer's wording approved and the Terms URL set in Stripe's Public details:
  // Stripe refuses a session that asks for consent without one.
  const tosConsent = process.env.CHECKOUT_TOS_CONSENT === 'on';
  return stripe.checkout.sessions.create({
    mode: 'subscription',
    // One or the other — Stripe rejects both together. Reusing the known
    // customer keeps a returning buyer's invoices, cards and history on one
    // record instead of creating a parallel one keyed off the same address.
    ...(existingCustomerId ? { customer: existingCustomerId } : { customer_email: userEmail }),
    line_items: [{ price: priceId, quantity: 1 }],
    // Cards only, so a completed session always means the money was taken: no method that
    // settles days later, after the plan has started.
    payment_method_types: ['card'],
    success_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/stripe/return?session_id={CHECKOUT_SESSION_ID}&to=${after}`,
    cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}${cancelPath}`,
    metadata,
    // No trial_period_days, trial_end or trial_settings: Checkout charges the first period now.
    subscription_data: { metadata },
    custom_text: {
      submit: { message: submitMessage(interval, refundWindow) },
      ...(tosConsent ? { terms_of_service_acceptance: { message: TOS_MESSAGE } } : {}),
    },
    ...(tosConsent ? { consent_collection: { terms_of_service: 'required' as const } } : {}),
    // A live offer is applied outright; otherwise the buyer may type a code. Stripe rejects both.
    ...(promotionCode ? { discounts: [{ promotion_code: promotionCode }] } : { allow_promotion_codes: true }),
  });
}

/**
 * Next.js fetches a link's target before it is clicked (prefetch) and fetches it again as React
 * Server Component data on a client-side navigation. Neither is someone asking to pay, but each
 * used to open a Stripe Checkout Session — three at a time for a page showing three plans (90 on
 * /pricing on 2026-10-15 alone), which also inflated the checkout_started count. Answered empty,
 * the router falls back to a normal page load of this URL, and that request opens the session.
 */
function isRouterFetch(request: NextRequest): boolean {
  const h = request.headers;
  return h.get('rsc') === '1' || h.get('next-router-prefetch') === '1'
    || /prefetch/i.test(h.get('purpose') ?? h.get('sec-purpose') ?? '');
}

/**
 * An account already paying for a live subscription changes plan on the billing page
 * (/api/stripe/change-plan) instead. A second checkout would open a second subscription and
 * bill it twice, which is how two legacy subscribers came to pay twice from April 2026. A
 * cancelled subscription still running to its end does not count: that customer may buy again.
 */
function alreadySubscribed(user: ReturnType<typeof findUserById>): boolean {
  if (!user?.stripe_subscription_id || ownPlanFor(user) === 'free') return false;
  return ['active', 'trial', 'past_due'].includes(user.subscription_status);
}

/** GET — create a session and redirect straight to Stripe. */
export async function GET(request: NextRequest) {
  if (isRouterFetch(request)) return new NextResponse(null, { status: 204 });
  try {
    const params = new URL(request.url).searchParams;
    const sel = resolveSelection(params);
    if ('error' in sel) return redirectToPath(request, '/pricing?error=unknown_plan');
    const from = sourceOf(params);
    const offer = offerOf(params);

    const session = await auth();
    let buyer = session?.user?.id ? findUserById(Number(session.user.id)) : null;
    let buyerEmail = session?.user?.email ?? buyer?.email ?? null;
    let payFrom = from;
    let fromTicket = false;

    // Pre-login payment (paid-only sign-up, owner 2026-11-26): a signed pay ticket stands in for a
    // session, so a new account can pay before it is allowed to sign in (lib/pay-ticket.ts). The
    // plan is still taken from the query — the person chose it on /subscribe — and the ticket only
    // proves which account is paying.
    if (!buyer || !buyerEmail) {
      const rawTicket = params.get('ticket');
      const ticket = await verifyPayTicket(rawTicket);
      // A sign-up with no account yet (2026-12-09): it pays first, and the payment opens the
      // account. The ticket names the sign-up; Checkout is opened for the account number reserved
      // for it, so everything that follows a payment finds its buyer the usual way.
      if (ticket?.signupId) {
        const signup = findPendingSignup(ticket.signupId);
        if (!signup) return redirectToPath(request, '/auth/signup');
        // Paid already (a second click, the Back button): the account exists, so sign in.
        if (signup.user_id) return redirectToPath(request, '/auth/signin?paid=1');
        // Somebody holds this address by now: it is theirs to sign in to, not to buy again.
        if (emailHasAccount(signup.email)) return redirectToPath(request, '/auth/signin');
        const reserved = reserveAccountId(signup.id, sel.plan, sel.interval);
        if (!reserved) return redirectToPath(request, '/auth/signin?paid=1');
        const back = `/subscribe?ticket=${encodeURIComponent(rawTicket!)}&plan=${sel.plan}&interval=${sel.interval}`;
        const signupSession = await buildSession(
          sel.plan, sel.interval, String(reserved), signup.email, back, null, ticket.from ?? from, offer, 'signin', signup.id,
        );
        return NextResponse.redirect(signupSession.url!);
      }
      if (ticket?.userId) {
        buyer = findUserById(ticket.userId);
        buyerEmail = buyer?.email ?? null;
        payFrom = ticket.from ?? from;
        fromTicket = true;
      }
    }

    if (!buyer || !buyerEmail) {
      // Someone who picked a plan before having an account (every "Get <plan>" on the
      // landing page and /pricing for a visitor) makes one, then comes straight back here with
      // the same plan. Sign-up, the confirmation email and sign-in all carry callbackUrl.
      // request.url carries the internal localhost origin behind nginx, so an absolute URL built
      // from it points nowhere the browser can reach — see lib/safe-redirect.ts. Stripe's
      // success/cancel URLs below must stay absolute; Stripe resolves those from outside.
      // An email offer goes to people who already have an account: sign-in, not sign-up.
      const authPage = from?.startsWith('email') ? '/auth/signin' : '/auth/signup';
      return redirectToPath(request, withReturn(authPage,
        `/api/stripe/checkout?plan=${sel.plan}&interval=${sel.interval}${from ? `&from=${from}` : ''}${offer ? `&offer=${offer}` : ''}`));
    }

    if (alreadySubscribed(buyer)) {
      // Already paying: a signed-in buyer changes plan on the billing page; a pre-login buyer has
      // nothing left to do but sign in — their account is active now.
      return redirectToPath(request, fromTicket ? '/auth/signin?paid=1' : '/account/billing#change-plan');
    }
    const checkoutSession = await buildSession(
      sel.plan, sel.interval, String(buyer.id), buyerEmail, fromTicket ? '/subscribe' : '/pricing',
      buyer.stripe_customer_id, payFrom, fromTicket ? null : offer,
      fromTicket ? 'signin' : 'router',
    );
    return NextResponse.redirect(checkoutSession.url!);
  } catch (error: any) {
    console.error('Stripe checkout error:', error);
    if (error?.code === 'unconfigured') {
      return redirectToPath(request, '/pricing?error=plan_unavailable');
    }
    return redirectToPath(request, '/?error=checkout_failed');
  }
}

/** POST — return the session so the client can redirect itself. */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id || !session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const sel = resolveSelection(new URL(request.url).searchParams, body);
    if ('error' in sel) return NextResponse.json({ error: sel.error }, { status: 400 });

    const buyer = findUserById(Number(session.user.id));
    if (alreadySubscribed(buyer)) {
      return NextResponse.json({ error: 'already_subscribed', url: '/account/billing#change-plan' }, { status: 409 });
    }
    const checkoutSession = await buildSession(
      sel.plan, sel.interval, session.user.id, session.user.email, '/pricing',
      buyer?.stripe_customer_id, null, offerOf(new URL(request.url).searchParams, body)
    );
    return NextResponse.json({ sessionId: checkoutSession.id, url: checkoutSession.url });
  } catch (error: any) {
    console.error('Stripe checkout error:', error);
    const status = error?.code === 'unconfigured' ? 400 : 500;
    return NextResponse.json(
      { error: error.message || 'Failed to create checkout session' },
      { status }
    );
  }
}
