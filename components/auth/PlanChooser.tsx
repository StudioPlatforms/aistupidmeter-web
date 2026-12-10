'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Plan } from '@/lib/entitlements';
import { chooserHighlights, money, planPrice, tagline, type BillingInterval } from '@/lib/plan-highlights';
import { planName } from '@/lib/pricing-display';

export type Interval = BillingInterval;
export const PLAN_ORDER: Plan[] = ['pro', 'developer', 'teams'];
export const isPaidPlan = (v: string | null | undefined): v is Plan =>
  v === 'pro' || v === 'developer' || v === 'teams';

/** The plan /pricing features ("Most complete"); the chooser says the same. */
const FEATURED: Plan = 'teams';

const Check = () => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * A number on its way to `target`: a short ease-out roll when the billing period changes, so the
 * price visibly moves instead of blinking. Jumps straight there for visitors who ask for less motion.
 */
function useRolled(target: number): number {
  const [shown, setShown] = useState(target);
  const at = useRef(target);
  useEffect(() => {
    const start = at.current;
    if (start === target) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { at.current = target; setShown(target); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 340);
      const v = k === 1 ? target : start + (target - start) * (1 - Math.pow(1 - k, 3));
      at.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}

/** "$10 /mo": whole dollars while it rolls, the exact figure once it lands. */
function Price({ plan, interval }: { plan: Plan; interval: Interval }) {
  const price = planPrice(plan, interval);
  const shown = useRolled(price?.perMonth ?? 0);
  if (!price) return null;
  return (
    <>
      <b>{shown === price.perMonth ? price.amount : money(Math.round(shown))}</b>
      <small>/mo</small>
    </>
  );
}

/** Annual / Monthly, with what annual gives. The label follows the plan table. */
export function BillingToggle({ interval, onInterval }: { interval: Interval; onInterval: (i: Interval) => void }) {
  const gain = planPrice('pro', 'annual')?.gain;
  return (
    <div className="au-bill" role="group" aria-label="Billing period">
      <button type="button" aria-pressed={interval === 'annual'} onClick={() => onInterval('annual')}>
        Annual{gain && <em>{gain}</em>}
      </button>
      <button type="button" aria-pressed={interval === 'monthly'} onClick={() => onInterval('monthly')}>Monthly</button>
    </div>
  );
}

/**
 * The paid-plan chooser of the sign-up page and the /subscribe wall, so both show the plans the
 * same way. Prices and wording come from the plan table through lib/plan-highlights.ts, which the
 * pricing cards use too. Free is deliberately not here: new accounts are paid-only (owner, 2026-11-26).
 *
 * One markup, two layouts (styles/auth.css): `rows` is a compact radio list that opens the chosen
 * plan's highlights; `cards` is the pricing page's look, three across, and falls back to the rows
 * on a narrow screen.
 */
export default function PlanChooser({
  plan, onPlan, interval, layout = 'rows', disabled = false,
}: {
  plan: Plan;
  onPlan: (p: Plan) => void;
  interval: Interval;
  layout?: 'rows' | 'cards';
  disabled?: boolean;
}) {
  const group = useId();
  return (
    <div className={`au-plans is-${layout}`} role="radiogroup" aria-label="Plan">
      {PLAN_ORDER.map((p, i) => {
        const price = planPrice(p, interval);
        const h = chooserHighlights(p);
        const on = plan === p;
        return (
          <label key={p} className={`au-plan${on ? ' is-on' : ''}${p === FEATURED ? ' is-pop' : ''}`} style={{ ['--i' as string]: i }}>
            <input type="radio" name={`plan-${group}`} value={p} checked={on} onChange={() => onPlan(p)} disabled={disabled} />
            <span className="au-plan-tick" aria-hidden="true"><Check /></span>
            <span className="au-plan-n">
              {planName(p)}
              {p === FEATURED && <span className="au-plan-badge">Most complete</span>}
            </span>
            <span className="au-plan-price"><Price plan={p} interval={interval} /></span>
            {price && (
              <span className="au-plan-sub">
                {price.perSeat && <span className="au-plan-seat">{price.perSeat} per editor</span>}
                {price.billed}
                {price.gain && <> · <em>{price.gain}</em></>}
              </span>
            )}
            <span className="au-plan-d">{tagline(p)}</span>
            <span className="au-plan-more">
              <span className="au-plan-more-in" role="list">
                <span className="au-plan-l">{h.lead ?? 'Includes'}</span>
                {h.items.map(item => (
                  <span key={item} className="au-plan-i" role="listitem"><Check /><span>{item}</span></span>
                ))}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
