import { PLANS, type Plan } from '@/lib/entitlements';
import type { SubscriptionStatus } from '@/lib/admin-types';

export const num = (n: number) => Math.round(n).toLocaleString('en-US');

/** Cents as dollars: $1,234.56, or $1,234 when `whole`. */
export const money = (cents: number, whole = false) =>
  `$${(cents / 100).toLocaleString('en-US', whole
    ? { maximumFractionDigits: 0 }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const usd = (dollars: number) =>
  `$${dollars.toLocaleString('en-US', { maximumFractionDigits: dollars >= 100 ? 0 : 2 })}`;

/** 950 · 1.2K · 76.3M */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${Math.round(n / 1e3)}K`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

export const pct = (part: number, whole: number) => {
  if (!whole) return '—';
  const p = (part / whole) * 100;
  // One decimal at either end, so 548 of 549 reads 99.8%, not a rounded 100%.
  return `${(p > 0 && p < 1) || (p > 99 && p < 100) ? p.toFixed(1) : Math.round(p)}%`;
};

/** One short token: "now", "12m", "3h", "5d", "4mo", "2y". */
export function ago(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 86_400 * 60) return `${Math.floor(s / 86_400)}d`;
  if (s < 86_400 * 730) return `${Math.floor(s / (86_400 * 30))}mo`;
  return `${Math.floor(s / (86_400 * 365))}y`;
}

/** "22 Oct", or "22 Oct 2025" outside the current year. */
export function day(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

export const fullDate = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
};

export const clock = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
};

/** Plan names as the admin needs them: the legacy plan is named for what it is. */
export const planLabel = (plan: Plan | null | undefined) =>
  !plan ? '—' : plan === 'legacy_pro' ? 'Pro · legacy $4.99' : PLANS[plan].label;

export const STATUS: Record<SubscriptionStatus, { label: string; tone?: 'good' | 'warn' | 'bad' | 'accent' }> = {
  active: { label: 'Paying', tone: 'good' },
  trial: { label: 'Trial', tone: 'accent' },
  past_due: { label: 'Past due', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'warn' },
  complimentary: { label: 'Complimentary' },
  free: { label: 'Free' },
};

/**
 * An account held at the pay wall is on no plan, so it is never called Free: what it is, the tag
 * beside it, and the sentence behind both. (lib/admin-types.ts AdminAccount.wall.)
 */
export function wallLabel(a: { wall: 'plan' | 'provider' | null; checkout: { plan: Plan | null; interval: string | null; at: string } | null }): { tag: string; note: string } | null {
  if (!a.wall) return null;
  if (a.wall === 'provider') {
    return { tag: 'provider set-up', note: 'Signed up as a provider and has not finished its provider account. It can use nothing of the product until it does.' };
  }
  const started = a.checkout
    ? `Started a ${planLabel(a.checkout.plan)}${a.checkout.interval === 'annual' ? ' yearly' : a.checkout.interval === 'monthly' ? ' monthly' : ''} checkout on ${fullDate(a.checkout.at)} and has not paid. `
    : '';
  return {
    tag: a.checkout ? 'checkout started' : 'at the pay wall',
    note: `${started}Signed up since 26 November 2026 and is on no plan: it can use nothing until it subscribes.`,
  };
}

/** A Stripe subscription status, for the subscriptions table. */
export function stripeStatus(status: string, cancelAt: string | null): { label: string; tone?: 'good' | 'warn' | 'bad' | 'accent' } {
  if (status === 'canceled' || status === 'incomplete_expired') return { label: 'Ended' };
  if (cancelAt && (status === 'active' || status === 'trialing')) return { label: `Cancels ${day(cancelAt)}`, tone: 'warn' };
  switch (status) {
    case 'active': return { label: 'Active', tone: 'good' };
    case 'trialing': return { label: 'Trial', tone: 'accent' };
    case 'past_due': return { label: 'Past due', tone: 'bad' };
    case 'unpaid': return { label: 'Unpaid', tone: 'bad' };
    default: return { label: status.replace(/_/g, ' '), tone: 'warn' };
  }
}

export const METHOD_LABEL: Record<string, string> = { google: 'Google', github: 'GitHub', password: 'Email and password' };

export const PROVIDER_NAME: Record<string, string> = {
  openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', xai: 'xAI', deepseek: 'DeepSeek', kimi: 'Kimi', glm: 'GLM',
};

export const stripeUrl = (kind: 'subscriptions' | 'customers', id: string) => `https://dashboard.stripe.com/${kind}/${id}`;

/** What a failed routed request's cause means (the API names them): the Smart Router tab, Operations and the user page. */
export const FAILURE_CAUSE: Record<string, string> = {
  no_provider_key: 'No provider key saved',
  // M8: an automatic request from an account whose only routes are listed hosts, under Model source All.
  no_auto_candidates: 'Automatic routing with listed hosts only',
  client_auth: 'Provider rejected the key',
  client_request: 'Provider rejected the request',
  client_quota: 'Provider account out of credit',
  client_rate_limit: 'Provider rate-limited the key',
  refusal: 'Model declined the request',
  model: 'Model did not answer',
  unknown: 'Unknown provider error',
  unclassified: 'Unclassified',
};

/** Milliseconds as seconds: "0.8 s", "12 s". */
export const secs = (ms: number | null | undefined) =>
  (ms == null ? '—' : ms >= 10_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`);

/**
 * Dollars down to a hundredth of a cent: one request's cost, a price per 1M tokens, a saving.
 * Whole dollars as "$12"; under a cent to two significant digits ("$0.006"); otherwise cents always
 * shown ("$0.20", "$12.50", "$0.215"). A negative amount reads "−$1.20".
 */
export const fine = (n: number | null | undefined): string => {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 0) return `−${fine(-n)}`;
  if (Number.isInteger(n)) return `$${n.toLocaleString('en-US')}`;
  if (n < 0.01) return `$${n.toLocaleString('en-US', { maximumSignificantDigits: 2 })}`;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 3 : 2 })}`;
};

/** "today 21:13", "yesterday 19:54", "27 Nov 06:43", in the reader's time. */
export function stamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const t = clock(iso);
  if (d.toDateString() === now.toDateString()) return `today ${t}`;
  if (d.toDateString() === new Date(now.getTime() - 86_400_000).toDateString()) return `yesterday ${t}`;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })} ${t}`;
}

/** A share as a percentage: "99.2%", "0.05%", "12%". */
export const share = (n: number | null | undefined) =>
  (n == null || !Number.isFinite(n) ? '—' : `${(n * 100).toFixed(n > 0 && n < 0.001 ? 2 : 1).replace(/\.0+$/, '')}%`);
