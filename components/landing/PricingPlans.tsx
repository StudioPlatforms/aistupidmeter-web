'use client';

import { useState, type ReactNode } from 'react';
import { PLANS, ROUTER_CREDITS, DATA_API_LIMITS, type Plan } from '@/lib/entitlements';
import { PITCH, highlights, planPrice } from '@/lib/plan-highlights';
import { upgradeHref } from '@/lib/checkout-url';
import { planName } from '@/lib/pricing-display';

export type Interval = 'monthly' | 'annual';
// Paid plans only — new accounts are paid-only (owner, 2026-11-26), so there is no Free card.
const CARDS: Plan[] = ['pro', 'developer', 'teams'];
/** The plan /pricing features ("Most complete"); the two pages say the same thing. */
const FEATURED: Plan = 'teams';

const Check = () => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The plan cards, read from the plan table (lib/entitlements.ts) and the shared card text
 * (lib/plan-highlights.ts), so the landing page and /pricing always match. Monthly first (owner,
 * 2026-12-09): the price on the card is the one charged; annual is one click away on the switch.
 *
 * On the landing page a paid plan without a Stripe price (`buyable`) links to /pricing. On
 * /pricing itself (`onPricingPage`) it says it is not open yet instead of linking to the page
 * it is on, and the page drives the billing period, because its comparison table shows prices too.
 */
export default function PricingPlans({
  buyable, interval: controlled, onIntervalChange, onPricingPage = false, heading,
}: {
  buyable: string[];
  /** @deprecated Unused since the Free column was removed; kept so callers need no change. */
  signUpHref?: string;
  interval?: Interval;
  onIntervalChange?: (i: Interval) => void;
  onPricingPage?: boolean;
  /** The heading beside the billing switch; the landing page's own by default. */
  heading?: ReactNode;
}) {
  const [own, setOwn] = useState<Interval>('monthly');
  const interval = controlled ?? own;
  const setInterval = (i: Interval) => { setOwn(i); onIntervalChange?.(i); };
  const annual = interval === 'annual';
  const ent = PLANS.enterprise;

  return (
    <>
      <div className="lp-pricing-top lp-up">
        {heading ?? (
          <div className="lp-head">
            <p className="lp-kicker">Pricing</p>
            <h2 className="lp-h2">Pick a plan. Cancel any time.</h2>
          </div>
        )}
        <div className="lp-bill" role="group" aria-label="Billing period">
          <button type="button" aria-pressed={annual} onClick={() => setInterval('annual')}>Annual <em>2 months free</em></button>
          <button type="button" aria-pressed={!annual} onClick={() => setInterval('monthly')}>Monthly</button>
        </div>
      </div>
      <div className="lp-plans lp-up">
        {CARDS.map(p => {
          const h = highlights(p);
          // The price per month leads (lib/plan-highlights planPrice): an annual plan then says what
          // it is billed at and how many months that makes free; Teams also says what an editor costs.
          const pr = planPrice(p, interval);
          const yearly = planPrice(p, 'annual');
          const price: React.ReactNode = pr ? <>{pr.amount}<small>/ month</small></> : null;
          const sub: React.ReactNode = !pr ? null : (
            <>
              {pr.perSeat && <>{pr.perSeat} per editor · </>}
              {annual
                ? <>{pr.billed}{pr.gain && <> · <em>{pr.gain}</em></>}</>
                : <>billed monthly{yearly?.gain && <> · <em>{yearly.gain}</em> on annual</>}</>}
            </>
          );
          const open = buyable.includes(p);
          const href = open ? upgradeHref(p, interval) : '/pricing';
          const label = open ? `Get ${planName(p)}` : onPricingPage ? 'Available shortly' : 'See plan details';
          const btn = `lp-btn ${p === FEATURED ? 'lp-btn-primary' : 'lp-btn-ghost'}`;
          return (
            <div key={p} className={`lp-plan${p === FEATURED ? ' is-pop' : ''}`}>
              <p className="lp-plan-n">{planName(p)}{p === FEATURED && <span className="lp-badge">Most complete</span>}</p>
              <p className="lp-plan-p">{price}</p>
              <p className="lp-plan-sub">{sub}</p>
              <p className="lp-plan-pitch">{PITCH[p]}</p>
              {!open && onPricingPage
                ? <span className={`${btn} is-off`} title="This plan is not open for sign-up yet">{label}</span>
                : <a className={btn} href={href}>{label}</a>}
              <p className="lp-plan-l">{h.lead ?? 'Includes'}</p>
              <ul>{h.items.map(i => <li key={i}><Check /><span>{i}</span></li>)}</ul>
            </div>
          );
        })}
      </div>
      <div className="lp-ent lp-up">
        <p><b>Enterprise</b><span>{PITCH.enterprise} {DATA_API_LIMITS[ent.dataApiTier].daily.toLocaleString('en-US')} Data API calls a day.</span></p>
        <a className="lp-btn lp-btn-ghost" href={upgradeHref('enterprise', interval)}>Talk to us</a>
      </div>
      <p className="lp-credits lp-up">
        Past your router allowance? Top up credits from ${ROUTER_CREDITS.minimumUsd} — {ROUTER_CREDITS.requestsPerUsd.toLocaleString('en-US')} requests per $1, no expiry.
        Providers bill your tokens directly; we never add to them.{' '}
        <a className="lp-more" href={onPricingPage ? '#compare' : '/pricing'}>Compare every plan</a>
      </p>
    </>
  );
}
