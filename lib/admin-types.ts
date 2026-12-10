/**
 * What /api/admin/overview and /api/admin/accounts return, shared by the routes and the admin
 * page. Types only, so the client bundle imports nothing from the server-side modules.
 *
 * Money is in cents. "Monthly" amounts normalise annual prices to a twelfth.
 */
import type { Plan } from '@/lib/entitlements';
import type { SubscriptionStatus } from '@/lib/db-client';

export type { Plan, SubscriptionStatus };

export interface AdminAccount {
  id: number;
  email: string;
  name: string | null;
  createdAt: string;
  /** 'google' | 'github' | 'password', or another OAuth provider's name. */
  method: string;
  verified: boolean;
  /** Signed up with a password since 2026-10-04 and has not confirmed the address yet. */
  pendingVerification: boolean;
  /** The account's own plan right now (lib/entitlements ownPlanFor). */
  plan: Plan;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  canceledAt: string | null;
  endsAt: string | null;
  lastPaymentAt: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  role: string;
  /** One of our own accounts (admins, the system user, the demo account): left out of totals. */
  internal: boolean;
  watchedModels: number;
  /**
   * Held at the pay wall (lib/account-gate.ts): opened since 26 November 2026, on no plan, and not a
   * workspace or provider member. 'plan' is a regular sign-up that has not paid; 'provider' a provider
   * sign-up that has not finished its provider account. Such an account reads 'free' in `plan` like
   * anyone who is not paying, but it is not on the Free plan: it can use nothing until it subscribes.
   */
  wall: 'plan' | 'provider' | null;
  /** The checkout a walled account started last and has not completed, if it started one. */
  checkout: { plan: Plan | null; interval: string | null; at: string } | null;
}

export interface AdminSubscription {
  id: string;
  customerId: string;
  /** The account it belongs to, from its metadata, our customer id, or the customer's email. */
  userId: number | null;
  email: string | null;
  status: string;
  plan: Plan | null;
  /** List price per billing interval, in cents. */
  amount: number;
  interval: string;
  monthly: number;
  startedAt: string;
  periodEnd: string | null;
  trialEnd: string | null;
  cancelAt: string | null;
  endedAt: string | null;
  /** Carries a discount, so the list price overstates what it collects. */
  discounted: boolean;
  /** The account's own record points at this subscription (others on the customer are leftovers). */
  linked: boolean;
  invoice?: { attempts: number; nextAttemptAt: string | null; amountDue: number; open?: boolean };
}

export type AttentionKind =
  | 'past_due' | 'duplicate' | 'unpaid_access' | 'unlinked' | 'trial_ending' | 'legacy_anniversary'
  // Paid start and the refund window (lib/paid-start.ts), from 2026-11-13.
  | 'refund_window' | 'refund_unfinished' | 'refund_failed' | 'upgrade_pending' | 'paid_start_trial';

export interface AttentionItem {
  kind: AttentionKind;
  tone: 'bad' | 'warn' | 'accent';
  title: string;
  detail: string;
  userId?: number;
  email?: string;
  links?: Array<{ label: string; href: string }>;
}

export interface PlanRow {
  plan: Plan;
  label: string;
  accounts: number;
  byStatus: Record<SubscriptionStatus, number>;
  /** Monthly list-price revenue from this plan's active Stripe subscriptions, in cents. */
  mrr: number;
}

export interface RouterUser {
  userId: number;
  email: string;
  internal: boolean;
  /** The plan the allowance comes from, a workspace's included (as the API enforces it). */
  plan: Plan;
  status: SubscriptionStatus;
  /** Successful requests this calendar month: what the allowance counts. */
  used: number;
  failedThisMonth: number;
  /** Monthly allowance; -1 is unlimited. */
  limit: number;
  credits: number;
  /** Allowance left plus prepaid credits; null when unlimited. */
  remaining: number | null;
  today: number;
  last7: number;
  last30: number;
  last30Success: number;
  total: number;
  firstAt: string | null;
  lastAt: string | null;
  keysActive: number;
  keysTotal: number;
  keyLastUsedAt: string | null;
  providers: string[];
  providerKeysFailing: number;
  /** Requests refused because no provider key was saved, ever. */
  noProviderKey: number;
  /** `label` (M8): a listed host, "<Host> · <model> (listed host)". */
  topModel: { provider: string; model: string; requests: number; label?: string } | null;
  topMode: string | null;
  tokens30: number;
  /** Estimated provider cost of the last 30 days' successful requests, in dollars (paid to the providers). */
  cost30: number;
  latency30: number | null;
  /**
   * What the Smart Router saved the account, in dollars, as its own dashboard shows it: its routed requests'
   * tokens on the top-scoring model each could have used, less what they cost. Null when the API did not say,
   * or sends a figure that compares with something else (an API from before that rule).
   */
  saved: number | null;
  /** The routed requests that figure counts; null with it. */
  savedRequests: number | null;
}

export interface DataApiAccount {
  userId: number;
  email: string;
  internal: boolean;
  plan: Plan;
  activeKeys: number;
  today: number;
  totalRequests: number;
  lastUsedAt: string | null;
}

/** Somebody who started signing up and has not paid: no account exists for them. */
export interface AdminUnfinishedSignup {
  id: number;
  email: string;
  via: 'password' | 'google' | 'github';
  plan: string | null;
  interval: string | null;
  /** How many times Stripe's payment page was opened for it. */
  checkouts: number;
  lastCheckoutAt: string | null;
  startedAt: string;
  seenAt: string;
}

export interface AdminOverview {
  generatedAt: string;
  internalAccounts: number;
  accounts: {
    total: number;
    today: number;
    week: number;
    month: number;
    verified: number;
    pendingVerification: number;
    methods: Array<{ method: string; count: number }>;
    signupsDaily: Array<{ date: string; count: number }>;
    recent: AdminAccount[];
    /** Accounts held at the pay wall: signed up since 26 November 2026 and on no plan. In no plan's row. */
    atWall: number;
    /**
     * Sign-ups that have not paid. From 9 December 2026 a regular sign-up has no account until its
     * first payment (lib/pending-signup.ts), so these are not accounts and are counted nowhere above.
     * `reachedPayment`: of the last 30 days' sign-ups, how many opened Stripe's payment page.
     */
    unfinished: { week: number; month: number; reachedPayment: number; recent: AdminUnfinishedSignup[] };
  };
  plans: PlanRow[];
  billing: {
    /** Null when Stripe could not be read; every figure below is then zero. */
    error: string | null;
    fetchedAt: string | null;
    mrr: number;
    /** Active subscriptions that will not renew (cancellation scheduled). */
    ending: number;
    /** Past-due subscriptions: billed, not collected. */
    atRisk: number;
    /** Trials not cancelled: what they add if they convert. */
    trialPipeline: number;
    /** Paid starts still inside their 7-day refund window: how many, and what they collected (cents). */
    refundWindow: { count: number; cents: number };
    payingCustomers: number;
    trialing: number;
    pastDue: number;
    collected30: number;
    invoicesPaid30: number;
    discounted: number;
    subscriptions: AdminSubscription[];
    /** What the billing watch (lib/billing-watch.ts) has done, newest first. */
    notices: Array<{ createdAt: string; kind: string; userId: number | null; email: string | null; ref: string; detail: string | null }>;
    legacy: {
      live: number;
      /** Each legacy subscriber's 12-month mark, from their first $4.99 subscription. */
      anniversaries: Array<{ userId: number; email: string; firstStart: string; anniversary: string }>;
    };
  };
  attention: AttentionItem[];
  router: {
    error: string | null;
    month: string;
    totals: {
      today: number; last7: number; last30: number; last30Success: number;
      monthSuccess: number; monthFailed: number;
      active7: number; active30: number; activeMonth: number;
      tokens30: number; cost30: number; latency30: number | null; fallback30: number;
      /** Saved by customers (our own accounts left out); null when the API did not say (see RouterUser.saved). */
      saved: number | null;
      /** The day the figure counts from, YYYY-MM-DD; null with it. */
      savedSince: string | null;
    };
    funnel: Array<{ step: string; count: number }>;
    daily: Array<{ date: string; ok: number; failed: number }>;
    models: Array<{ provider: string; model: string; requests: number; label?: string }>;
    modes: Array<{ mode: string; requests: number }>;
    failures: Array<{ cause: string; requests: number }>;
    users: RouterUser[];
  };
  dataApi: {
    keys: number;
    activeKeys: number;
    accounts: number;
    today: number;
    totalRequests: number;
    top: DataApiAccount[];
  };
  engagement: {
    watchlistAccounts: number;
    watchedModels: number;
    driftAlertsOn: number;
    digestOn: number;
    emailOptedOut: number;
    workspaces: number;
    workspaceMembers: number;
    forumTopics: number;
    forumPosts: number;
    forumPosts7: number;
    contact30: number;
    checkouts30: number;
    subscriptionsStarted30: number;
    cancellations30: number;
    paywallHits30: number;
  };
}

// ── The Operations tab (/api/admin/ops) ─────────────────────────────────────────────────────────
// Read-only. The API supplies every label and description; this app adds the price comparison.

export interface OpsSwitch {
  name: string;
  group: string;
  label: string;
  what: string;
  value: string;
  /** What the current value means, for switches with named values. */
  meaning: string | null;
  values: string[] | null;
  /** The value a missing or unreadable row reads as. */
  safe: string | null;
  /** As the answering server applies it (router settings only). */
  inForce: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface OpsWindow {
  from: string;
  to: string;
  requests: number;
  ok: number;
  failed: number;
  fallbacks: number;
  cost: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  longReplies: number;
  maxTokensOut: number | null;
  slow: number;
  outputLimitRefusals: number;
  fasterTies: number;
  failures: Array<{ cause: string; requests: number }>;
}

export interface OpsHealth {
  /** The last change of a switch by a person; null when none is recorded. */
  since: string | null;
  change: Array<{ name: string; value: string; by: string | null }>;
  after: OpsWindow | null;
  /** The 7 days before the change. */
  before: OpsWindow | null;
  models: Array<{ provider: string; model: string; label?: string; requests: number; ok: number; avgTokensOut: number | null; maxTokensOut: number | null; avgCost: number | null; avgLatencyMs: number | null }>;
  refusals: Array<{ at: string; provider: string | null; model: string | null; status: number | null; error: string }>;
  lastRequestAt: string | null;
  thresholds: { longReplyTokens: number; slowMs: number };
}

export interface OpsRelease {
  id: string;
  dist: string;
  builtAt: string | null;
  liveAt: string | null;
  live: boolean;
  /** Still on the server, so it can be rolled back to. */
  kept: boolean;
  description: string | null;
  changed: string[];
  added: string[];
  removed: string[];
  exceptions: Array<{ path: string; proof: string[] }>;
}

export interface OpsRecheck {
  release: string;
  state: 'passed' | 'failed' | 'scheduled' | 'none';
  at: string | null;
  next: string | null;
  units: Array<{ unit: string; exit: number }>;
}

export interface OpsProof {
  name: string;
  kind: 'release' | 'switch' | 'diagnostic';
  subject: string;
  at: string;
  flags: string[];
  checks: Array<{ check: string; label: string; result: 'identical' | 'different' }>;
  result: 'identical' | 'different' | 'unknown';
  deployed: boolean;
}

export interface OpsPriceRow {
  provider: string;
  model: string;
  name: string;
  /** USD per 1M tokens, as the router uses them now. */
  input: number;
  output: number;
  cacheRead: number | null;
  cacheWrite: number | null;
  /** What this website's own price table shows for the model. */
  site: { input: number; output: number };
  /** The two tables disagree on input or output. */
  differs: boolean;
}

export interface OpsUpcoming {
  date: string;
  provider: string;
  model: string;
  change: string;
  action: string;
  source: string;
  daysLeft: number;
}

export interface AdminOps {
  generatedAt: string;
  server: { pid: number; startedAt: string; dist: string | null };
  switches: OpsSwitch[];
  health: OpsHealth;
  releases: { live: OpsRelease | null; history: OpsRelease[]; rechecks: OpsRecheck[] };
  proofs: OpsProof[];
  prices: {
    correctionsOn: boolean;
    longContext: Array<{ vendor: string; models: string; aboveInputTokens: number; inputMultiplier: number; outputMultiplier: number }>;
    models: OpsPriceRow[];
  };
  upcoming: OpsUpcoming[];
}

// ── One Smart Router account (/api/admin/router-user/<id>) ──────────────────────────────────────
// Metadata only: the API never returns a prompt's text or a key's secret.

export interface RouterUserTotals {
  requests: number;
  ok: number;
  failed: number;
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  fallbacks: number;
  longReplies: number;
  avgLatencyMs: number | null;
  rated: number;
  firstAt: string | null;
  lastAt: string | null;
}

/** A routed request, as the user page lists it. */
export interface RouterUserRequest {
  id: number;
  at: string;
  apiKeyId: number | null;
  keyName: string | null;
  keyPrefix: string | null;
  asked: string | null;
  provider: string | null;
  model: string | null;
  label?: string;
  strategy: string | null;
  strategySource: string | null;
  reason: string | null;
  category: string | null;
  language: string | null;
  complexity: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  cost: number | null;
  latencyMs: number | null;
  routingMs: number | null;
  ttfbMs: number | null;
  ttftMs: number | null;
  success: number;
  failureClass: string | null;
  error: string | null;
  usedFallback: number | null;
  fallbackFrom: string | null;
  attempts: number | null;
  rating: number | null;
  projectId: number | null;
  orgId: number | null;
  keySource: string | null;
  benchmark: string | null;
  requestKind: string | null;
  turnKind: string | null;
  switching: string | null;
  conversation: string | null;
  switchedFrom: string | null;
  replySignal: string | null;
  switchCostEst: number | null;
  scoresAgeH: number | null;
  scoresCurrent: number | null;
  pickPrev: string | null;
  pickCause: string | null;
  /** 1 when the request's prompt is stored (its text is never sent here). */
  promptStored: number;
}

/**
 * What the Smart Router saved one account over a period: its answered requests that the router routed and a
 * cloud model answered, against the top-scoring model each could have used.
 */
export interface RouterUserSavings {
  requests: number;
  /** What those requests cost. */
  actual: number;
  /** The same tokens on the top-scoring model each request could have used, at list price. */
  comparison: number;
  /** comparison − actual: the figure the account's own dashboard shows. Negative when the answers cost more. */
  saved: number;
  pct: number | null;
}

export interface RouterUserDetail {
  userId: number;
  generatedAt: string;
  month: string;
  from30: string;
  known: boolean;
  preferences: Record<string, unknown> | null;
  providerKeys: Array<{ id: number; provider: string; alias: string | null; active: number; lastValidatedAt: string | null; validationError: string | null; createdAt: string | null; updatedAt: string | null }>;
  apiKeys: Array<{
    id: number; prefix: string; name: string | null; createdAt: string | null; lastUsedAt: string | null; revoked: number; expiresAt: string | null;
    department: string | null; assignedTo: string | null; tags: unknown; budgetLimitMonthly: number | null; budgetHardLimit: number | null;
    budgetAlertThreshold: number | null; currentMonthSpend: number | null; currentMonthKey: string | null; promptLogging: string | null;
    projectId: number | null; orgId: number | null; createdBy: number | null; requests: number; requests30: number; lastAt: string | null;
  }>;
  totals: { all: RouterUserTotals; month: RouterUserTotals; last30: RouterUserTotals };
  /**
   * Absent from an older API. `basis.kind` is 'top_model' when the figure compares with the top-scoring model each
   * request could have used; without it the API sends an older figure, which the page does not show.
   */
  savings?: {
    basis: { kind?: 'top_model'; since?: string };
    all: RouterUserSavings;
    last30: RouterUserSavings;
    /** Answered requests that are not counted, by why. */
    notCounted?: { named: number; split: number; endpoints: number; unrecorded: number };
    /** The models the counted requests were compared with, most requests first. */
    comparedWith?: Array<{ model: string; requests: number; comparison: number; actual: number }>;
    endpointRequests: number;
  };
  speed30: { p50LatencyMs: number | null; p95LatencyMs: number | null; p50TtfbMs: number | null; p50RoutingMs: number | null; slowest: number | null };
  daily: Array<{ date: string; ok: number; failed: number; cost: number; tokens: number }>;
  monthly: Array<{ month: string; requests: number; ok: number; failed: number; tokens: number; cost: number }>;
  models: Array<{ provider: string | null; model: string | null; label?: string; requests: number; ok: number; failed: number; tokensIn: number; tokensOut: number; cost: number; avgLatencyMs: number | null; lastAt: string }>;
  asked: Array<{ asked: string; requests: number; ok: number }>;
  strategies: Array<{ strategy: string | null; source: string | null; requests: number }>;
  categories: Array<{ category: string | null; requests: number }>;
  failures: Array<{ cause: string; requests: number; lastAt: string; lastError: string | null }>;
  fallbacks: Array<{ from: string | null; to: string | null; requests: number }>;
  conversations: Array<{ conversation: string | null; turnKind: string | null; switching: string | null; requests: number }>;
  projects: Array<{ projectId: number | null; orgId: number | null; requests: number; cost: number; lastAt: string }>;
  attemptFailures: Array<{ id: number; at: string; provider: string; model: string; failureClass: string; status: number | null; latencyMs: number | null; apiKeyId: number | null; error: string | null }>;
  picks: Array<{ scope: string; strategy: string; tieBreak: string | null; model: string | null; basis: string | null; pickedAt: string; projectId: number | null }>;
  budgetAlerts: Array<{ id: number; apiKeyId: number; month: string; type: string; thresholdPct: number | null; spent: number; budgetLimit: number; acknowledged: number; at: string }>;
  toolTurns: { total: number; native: number; lastAt: string | null };
  shadow: { last30: number; differs30: number; lastAt: string | null };
  promptAccess: { views: number; deletes: number; lastAt: string | null };
  recent: RouterUserRequest[];
  nextBefore: number | null;
}

/** The user page: the API's record joined with who the account is. */
export interface AdminRouterUser {
  detail: RouterUserDetail;
  /** Null when the account no longer exists. */
  account: AdminAccount | null;
  /** The plan the allowance comes from (a workspace's included), and what is left this month. */
  allowance: { plan: Plan; limit: number; used: number; credits: number; remaining: number | null };
  workspaces: Array<{ orgId: number; name: string; role: string; plan: string | null; owner: boolean; active: boolean }>;
  /** Names of the projects the account belongs to or routed through. */
  projects: Array<{ projectId: number; orgId: number; name: string; role: string | null }>;
}
