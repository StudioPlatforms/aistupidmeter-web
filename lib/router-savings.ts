import type { CostSavings } from './api-client';

/**
 * What the Smart Router's "saved" figure is, in one place for every page that shows it.
 *
 * For each request the router routed, the API notes the top-scoring model the account's provider keys and
 * preferences allowed for it, on the benchmark the request was ranked on. The request's own tokens at that
 * model's list price (its cache price for cached input), less what the request cost, is what it saved.
 * Not counted: a request that named its model, the account's own traffic split, an answer from its own
 * endpoint or a hosted model, and requests from before the comparison was recorded.
 *
 * An API that does not carry the comparison yet (`basis` absent) is shown no figure at all: the figure it
 * sends compares with a fixed model's price and is no longer shown.
 */
export const SAVINGS_BASELINE = 'the top-scoring model your settings allowed for each request';
/** The short form, for a label beside the figure. */
export const SAVINGS_BASELINE_SHORT = 'On the top-scoring model';

export interface SavingsView {
  /** comparison − actual, in dollars. Negative when the models that answered cost more. */
  saved: number;
  /** saved as a share of the comparison, in per cent. */
  pct: number;
  actual: number;
  comparison: number;
  /** Routed requests that are counted. */
  requests: number;
  /** The day counting began, as "10 December 2026"; '' when the API gave none. */
  since: string;
  comparedWith: Array<{ model: string; requests: number }>;
  /** Answered requests that are not counted, in words: "2 that named their model", ... Empty when none. */
  notCounted: string[];
}

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

/** "10 December 2026" from 2026-12-10 (UTC); '' for anything else. */
export function savingsSince(day: string | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The parts of "not counted", in words, largest first. `whose`: "your" on the account's own pages, "their" in the admin. */
export function notCountedParts(nc: CostSavings['notCounted'], since: string, whose: 'your' | 'their' = 'your'): string[] {
  if (!nc) return [];
  const parts: Array<[number, string]> = [
    [n(nc.unrecorded), since ? `from before ${since}` : 'from before the comparison was recorded'],
    [n(nc.named), 'that named their model'],
    [n(nc.split), `on ${whose} own traffic split`],
    [n(nc.endpoints), `answered by ${whose} own endpoints or hosted models`],
  ];
  return parts.filter(([count]) => count > 0).sort((a, b) => b[0] - a[0]).map(([count, what]) => `${count.toLocaleString()} ${what}`);
}

/** The figure as the pages show it, or null when the API does not carry the comparison. */
export function savingsView(cs: CostSavings | null | undefined): SavingsView | null {
  if (!cs || cs.basis !== 'top_model') return null;
  const since = savingsSince(cs.since);
  return {
    saved: n(cs.savings),
    pct: n(cs.savingsPercentage),
    actual: n(cs.actualCost),
    comparison: n(cs.comparisonCost),
    requests: n(cs.requests ?? cs.totalRequests),
    since,
    comparedWith: (cs.comparedWith ?? []).map(c => ({ model: c.model, requests: n(c.requests) })),
    notCounted: notCountedParts(cs.notCounted, since),
  };
}
