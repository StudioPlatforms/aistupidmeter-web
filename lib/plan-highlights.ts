import { PLANS, DATA_API_LIMITS, isUnlimited, type Plan } from '@/lib/entitlements';

/**
 * What each plan card says, shared by the pricing page and the landing page so the two can never
 * describe a plan differently. Derived from the plan table (lib/entitlements.ts): change a limit
 * there and both pages follow.
 */

const fmt = (n: number) => (isUnlimited(n) ? 'Unlimited' : n.toLocaleString('en-US'));

/** Price to two decimals only when it needs them — "$7.50", but "$9" and "$1,290". */
export const money = (n: number) => (Number.isInteger(n)
  ? `$${n.toLocaleString('en-US')}`
  : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** One-line summary of what a plan is for. */
export const PITCH: Record<Plan, string> = {
  free: 'The public evidence, plus a watchlist of three models with email alerts and a weekly summary.',
  pro: 'The drift monitor and the full leaderboard analysis, full history, calibration and substitute analysis, exports and custom alerts.',
  developer: 'For running the Smart Router in production: ten times the requests, API monitoring and 30-day decision logs.',
  teams: 'Five editors, each with the full Teams plan, three projects with their own router keys, budgets and spend reports, plus webhooks, single sign-on and an audit trail.',
  enterprise: 'Contracted scope, unlimited seats and requests, 365-day decision logs and invoicing.',
  legacy_pro: '',
};

/**
 * A plan in a handful of words, for a compact chooser row (sign-up, /subscribe). What you get, said
 * as a gain, with every number from the plan table.
 */
export function tagline(p: Plan): string {
  const e = PLANS[p];
  switch (p) {
    case 'pro': return `The live leaderboard in full, with alerts on ${fmt(e.watchedModels)} models`;
    case 'developer': return `The Smart Router in production: ${fmt(e.routerRequestsPerMonth)} requests every month`;
    case 'teams': return `${fmt(e.seats)} editors, ${fmt(e.projects)} projects, single sign-on and an audit trail`;
    default: return PITCH[p];
  }
}

export type BillingInterval = 'monthly' | 'annual';

/**
 * How a plan's price is shown everywhere a plan is offered (the pricing cards, the sign-up chooser,
 * /subscribe), so the surfaces can never quote different figures. The rule (2026-11-26): say
 * what the customer gains. The headline is the price per month; an annual plan then says what it is
 * billed at and how many months that makes free. `today` is what the card is charged at checkout.
 */
export interface PlanPrice {
  /** "$10": the monthly price, or the annual price spread over twelve months. */
  amount: string;
  /** Monthly figure as a number, for an animated change between billing periods. */
  perMonth: number;
  /** "billed $120 a year" | "billed monthly". */
  billed: string;
  /** "2 months free" on an annual plan (or "save $24" when the saving is not whole months). */
  gain: string | null;
  /** What is charged at checkout: "$120" or "$12". */
  today: string;
  /** "a year" | "a month": the period `today` covers. */
  period: string;
  /** Teams: the monthly price per included editor, e.g. "$21.50". Null for single-seat plans. */
  perSeat: string | null;
}

export function planPrice(p: Plan, interval: BillingInterval): PlanPrice | null {
  const e = PLANS[p];
  if (e.priceMonthly === null || e.priceMonthly === 0) return null;
  const annual = interval === 'annual' && e.priceAnnual !== null && e.priceAnnual > 0;
  const perMonth = annual ? (e.priceAnnual as number) / 12 : e.priceMonthly;
  let gain: string | null = null;
  if (annual) {
    const saving = e.priceMonthly * 12 - (e.priceAnnual as number);
    const months = saving / e.priceMonthly;
    if (saving > 0) gain = Number.isInteger(months) ? `${months} months free` : `save ${money(saving)}`;
  }
  return {
    amount: money(perMonth),
    perMonth,
    billed: annual ? `billed ${money(e.priceAnnual as number)} a year` : 'billed monthly',
    gain,
    today: money(annual ? (e.priceAnnual as number) : e.priceMonthly),
    period: annual ? 'a year' : 'a month',
    perSeat: !isUnlimited(e.seats) && e.seats > 1 ? money(perMonth / e.seats) : null,
  };
}

/**
 * The four lines a plan chooser shows (sign-up, /subscribe): the same sentences as the pricing
 * card, picked so the Smart Router allowance is always among them. The indices are positions in
 * highlights(p).items below: reorder that list and re-check these.
 */
const CHOOSER_PICKS: Partial<Record<Plan, number[]>> = {
  pro: [0, 1, 2, 7],
  developer: [0, 1, 2, 3],
  teams: [0, 1, 3, 7],
};
export function chooserHighlights(p: Plan): { lead?: string; items: string[] } {
  const h = highlights(p);
  const picks = CHOOSER_PICKS[p];
  return { lead: h.lead, items: picks ? picks.map(i => h.items[i]).filter(Boolean) : h.items.slice(0, 4) };
}

/** What each card lists, derived from the plan table so a changed limit shows up here too. */
export function highlights(p: Plan): { lead?: string; items: string[] } {
  const e = PLANS[p];
  const api = DATA_API_LIMITS[e.dataApiTier];
  const router = isUnlimited(e.routerRequestsPerMonth) ? 'Unlimited Smart Router requests' : `Smart Router: ${fmt(e.routerRequestsPerMonth)} requests a month`;
  const dataApi = `Data API: ${fmt(api.daily)} requests a day`;
  switch (p) {
    case 'free': return { items: [
      `${fmt(e.watchedModels)} tracked models, with email alerts`, `${e.historyDays} days of history`, 'Every category ranking', router, dataApi,
    ] };
    case 'pro': return { items: [
      'Every category ranking, with the newest run the moment it finishes',
      `${fmt(e.watchedModels)} tracked models and custom alert thresholds`, 'The drift monitor, quick answers, heatmap, radar and price-performance',
      'Full history and the drift diagnosis behind every change',
      'Calibration and cheaper-substitute analysis', 'Context-rot pilot: long-context accuracy up to 1M tokens',
      'Routing analytics and CSV/JSON exports', router, dataApi,
    ] };
    case 'developer': return { lead: 'Everything in Pro, plus', items: [
      router, 'API monitoring: per-key logs, costs, prompt auditing and budget limits', `${e.routerDiagnosticDays}-day decision logs`, dataApi,
      'A workspace with one project and a shared watchlist; viewers free',
    ] };
    case 'teams': return { lead: 'Everything in Developer, plus', items: [
      `${fmt(e.seats)} editors, each with the full Teams plan`,
      `${fmt(e.projects)} projects, each with its own router keys, rules, budget and spend report`,
      'A team watchlist with alerts to everyone', router, `${e.routerDiagnosticDays}-day decision logs`, dataApi,
      'Webhooks for regressions and budgets', 'Single sign-on (OIDC or SAML), SCIM and an audit trail',
    ] };
    case 'enterprise': return { items: [
      'Unlimited editor seats and projects', router, dataApi, `${e.routerDiagnosticDays}-day decision logs`, 'Contract and invoicing',
    ] };
    default: return { items: [] };
  }
}
