'use client';

import Link from 'next/link';
import type { Plan } from '@/lib/entitlements';
import { planPrice } from '@/lib/plan-highlights';
import { planName } from '@/lib/pricing-display';
import PlanChooser, { BillingToggle, type Interval } from './PlanChooser';

const Check = () => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The left pane of the sign-up page and the /subscribe wall on a wide screen: the plans as the
 * pricing page shows them, to choose from. Narrower screens show the same chooser as rows inside
 * the form card instead (styles/auth.css decides which one is on screen).
 */
export default function PlanShowcase({
  plan, onPlan, interval, onInterval, disabled = false, refund = true,
}: {
  plan: Plan;
  onPlan: (p: Plan) => void;
  interval: Interval;
  onInterval: (i: Interval) => void;
  disabled?: boolean;
  /** Whether the 7-day refund applies to this buyer: it is for an account's first subscription. */
  refund?: boolean;
}) {
  return (
    <div className="au-show">
      <p className="au-kicker">Choose your plan</p>
      <div className="au-show-head">
        <h2 className="au-show-h">Know which model <em>is best today.</em></h2>
        <BillingToggle interval={interval} onInterval={onInterval} />
      </div>
      <p className="au-show-sub">
        Every plan opens the live leaderboard, drift alerts and the Smart Router on your own provider keys.
      </p>
      <PlanChooser plan={plan} onPlan={onPlan} interval={interval} layout="cards" disabled={disabled} />
      <ul className="au-trust">
        {refund && <li><Check /><span><b>Risk-free for 7 days</b>: a full refund on your first subscription</span></li>}
        <li><Check /><span><b>0% markup</b> on provider tokens</span></li>
        <li><Check /><span><b>Cancel any time</b></span></li>
      </ul>
    </div>
  );
}

/** The same pane for a provider sign-up: listing is free, so there is no plan and no price here. */
export function ProviderShowcase() {
  return (
    <div className="au-show">
      <p className="au-kicker">For inference providers</p>
      <div className="au-show-head">
        <h2 className="au-show-h">List your models. <em>It is free.</em></h2>
      </div>
      <p className="au-show-sub">
        No plan and no card. We benchmark your own endpoint, publish what we measure, and the Smart Router can send
        you requests from people who bring your key.
      </p>
      <ul className="au-points au-show-steps">
        <li><b>Benchmarked like every model</b> — our coding, reasoning and tool-use suites and an hourly probe, on your endpoint.</li>
        <li><b>Published as measured</b> — your own page, your logo, and your place among the listed providers.</li>
        <li><b>You choose when it starts</b> — you see the monthly estimate first and set a spending cap.</li>
      </ul>
      <p className="au-show-more"><Link href="/inference-providers">How listing works</Link></p>
    </div>
  );
}

/** The same pane for somebody invited to a team's workspace: the team's plan covers them, so there is nothing to choose or pay. */
export function InviteShowcase() {
  return (
    <div className="au-show">
      <p className="au-kicker">You have been invited</p>
      <div className="au-show-head">
        <h2 className="au-show-h">Join your team. <em>Nothing to pay.</em></h2>
      </div>
      <p className="au-show-sub">
        Your seat comes with the team&apos;s workspace. Create your account with the address the invitation was sent to,
        confirm your email, and accept the invitation.
      </p>
      <ul className="au-points au-show-steps">
        <li><b>The team&apos;s watchlist</b> — the models your team tracks, and the alerts on them.</li>
        <li><b>Its projects</b> — each with its own router keys, rules and budget.</li>
        <li><b>No plan and no card</b> — the workspace&apos;s owner pays for the plan.</li>
      </ul>
    </div>
  );
}

/**
 * The chosen plan in the form card, beside the showcase: what it is, what it costs a month, how it
 * is billed. Re-keyed on every change so the new figures ease in rather than blink.
 */
export function PlanSummary({ plan, interval }: { plan: Plan; interval: Interval }) {
  const price = planPrice(plan, interval);
  if (!price) return null;
  return (
    <div className="au-sum" aria-live="polite">
      <span className="au-sum-k">Your plan</span>
      <span className="au-sum-in" key={`${plan}-${interval}`}>
        <span className="au-sum-n">{planName(plan)}</span>
        <span className="au-sum-p"><b>{price.amount}</b><small>/mo</small></span>
        <span className="au-sum-s">
          {price.perSeat && <>{price.perSeat} per editor · </>}
          {price.billed}
          {price.gain && <> · <em>{price.gain}</em></>}
        </span>
      </span>
    </div>
  );
}
