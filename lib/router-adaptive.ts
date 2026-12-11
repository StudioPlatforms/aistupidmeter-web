import type { KeysSent, ModelSwitching, PreviewConversation, PreviewDetails, RecentRequest, StrategyScope, TieBreak, UserPreferences } from './api-client';

/**
 * Router release A2 on the web (adaptive-routing plan §5.1–5.5, §7.5; owner decisions D11–D14, D23, D28): Match each
 * request, Apply this strategy to and Model switching, with the preview's sample request and the request lists'
 * "Ranked on" and Kept / Switched.
 *
 * The API sends the four settings in GET /router/preferences (and a project's in its policy) only where the features
 * apply to the account, staff first. Every page detects them (hasAdaptive) and renders exactly as before without them,
 * and sends them back only when it read them. No announcement (D23): the options simply exist where they apply. Every
 * plan (D28). Copy states only what the API does: never "#1". Code is written between
 * backticks here; the pages render it as code (components/router/AdaptiveSettings Rich).
 */

export interface AdaptiveSettings {
  requestMatching: boolean;
  strategyScope: StrategyScope;
  modelSwitching: ModelSwitching;
  switchCostCapUsd: number | null;
}

/** The defaults, which Reset sends (plan §5.5). */
export const ADAPTIVE_DEFAULTS: AdaptiveSettings = { requestMatching: false, strategyScope: 'auto', modelSwitching: 'conversation', switchCostCapUsd: 0.5 };

/**
 * Every strategy id a saved preference or X-AISM-Strategy can name (plan §7.6): the saved ones, the effective ones
 * (best_agentic_coding, the value variants), custom_split, and pinned for a request that named its model. Moved here from
 * app/router/RouterDashboard.tsx (router release AW3) so the dashboard and the model changes (components/router/
 * ModelChanges.tsx) name a strategy alike.
 */
export const STRATEGY_NAME: Readonly<Record<string, string>> = {
  best_overall: 'Best overall', best_coding: 'Best for coding', best_reasoning: 'Best for reasoning', best_tooling: 'Best for tool use',
  best_agentic_coding: 'Best for agentic coding',
  best_value: 'Best value overall', best_value_coding: 'Best value for coding', best_value_reasoning: 'Best value for reasoning',
  best_value_tooling: 'Best value for tool use', fastest_quality: 'Fastest good model', best_consistent: 'Most consistent',
  fastest: 'Fastest response', cheapest: 'Lowest list price', match_task: 'Match each request', custom_split: 'Your traffic split',
  pinned: 'Named model',
};

/** The A2 settings are there: the features apply to this account (or this project's workspace). */
export const hasAdaptive = (p: object | null | undefined): boolean => !!p && 'modelSwitching' in p;

/** Facts GET /router/preferences adds with A2. Not settings: kept apart and never sent back. */
export interface AdaptiveFacts {
  /** The drift exit is active: One model per conversation also moves at the next message after a drift alert. */
  driftExit: boolean;
  /** The account's own move cost at its median request (≥ 20 routed requests in 30 days), else null. */
  switchCostExample: { medianTokensIn: number; fromModel: string; toModel: string; extraUsd: number } | null;
  /** The last 7 days' routed requests: how many, how many were sent as `auto`, and the mode most of them named. */
  routedLast7d: { routed: number; sentAsAuto: number; topMode: string | null } | null;
}
export const NO_FACTS: AdaptiveFacts = { driftExit: false, switchCostExample: null, routedLast7d: null };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** The facts, read field by field: anything malformed is left out. */
export function adaptiveFactsOf(raw: { driftExit?: unknown; switchCostExample?: unknown; routedLast7d?: unknown }): AdaptiveFacts {
  const ex = raw.switchCostExample as Record<string, unknown> | null | undefined;
  const r7 = raw.routedLast7d as Record<string, unknown> | null | undefined;
  return {
    driftExit: raw.driftExit === true,
    switchCostExample: ex && typeof ex === 'object' && num(ex.medianTokensIn) && ex.medianTokensIn > 0 && str(ex.fromModel) && str(ex.toModel) && num(ex.extraUsd) && ex.extraUsd >= 0
      ? { medianTokensIn: ex.medianTokensIn, fromModel: ex.fromModel, toModel: ex.toModel, extraUsd: ex.extraUsd }
      : null,
    routedLast7d: r7 && typeof r7 === 'object' && num(r7.routed) && num(r7.sentAsAuto)
      ? { routed: r7.routed, sentAsAuto: r7.sentAsAuto, topMode: str(r7.topMode) ? r7.topMode : null }
      : null,
  };
}

/** The four settings of a preferences or policy object, or null when the API did not send them. */
export function adaptiveOf(p: Partial<AdaptiveSettings> | null | undefined): AdaptiveSettings | null {
  if (!p || !hasAdaptive(p)) return null;
  return {
    requestMatching: p.requestMatching === true,
    strategyScope: p.strategyScope === 'all' ? 'all' : 'auto',
    modelSwitching: p.modelSwitching === 'message' || p.modelSwitching === 'request' ? p.modelSwitching : 'conversation',
    switchCostCapUsd: p.switchCostCapUsd === null ? null : num(p.switchCostCapUsd) ? p.switchCostCapUsd : ADAPTIVE_DEFAULTS.switchCostCapUsd,
  };
}

/** Matching changes what a strategy ranks on only for Best overall and Best value (plan §4.5). */
export const MATCHABLE: ReadonlySet<string> = new Set(['best_overall', 'best_value']);
/** The Best quality cards that always rank on their own benchmark. */
export const OWN_BENCHMARK: ReadonlySet<string> = new Set(['best_coding', 'best_reasoning', 'best_tooling']);
/** Matching applies to requests sent as `auto` with these settings. */
export const matchingApplies = (p: Pick<UserPreferences, 'routingStrategy' | 'requestMatching'>): boolean =>
  p.requestMatching === true && MATCHABLE.has(p.routingStrategy);

/** The move-cost limits offered (D13: $0.50 by default); any other stored value is shown as it is. */
export const SWITCH_CAPS: ReadonlyArray<number | null> = [0.1, 0.5, 2, null];
export const capLabel = (v: number | null): string => (v === null ? 'No limit' : usd(v));
/** The limits to offer: the four, plus a stored value that is none of them, in order of size, No limit last. */
export function capOptions(stored: number | null): Array<number | null> {
  const out = [...SWITCH_CAPS];
  if (stored !== null && !out.includes(stored)) out.splice(out.findIndex(v => v === null || v > stored), 0, stored);
  return out;
}

/** "$0.22", "$2.00"; under a cent "$0.004". */
export function usd(v: number): string {
  return v > 0 && v < 0.01 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`;
}
/** 91,430 tokens → "91K"; under a thousand as the number. */
export function tokensShort(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000).toLocaleString('en-US')}K` : String(Math.round(n));
}

/* ── Routing preferences: the copy (plan §5.2, word for word; D11's names) ─────────────────────────────── */

/** The page lead once the A2 settings are there. */
export const PAGE_LEAD = 'How the Smart Router picks a model for your requests. Requests sent as `model: "auto"` use the strategy below; a request that names a mode, such as `auto-coding`, uses that mode unless you apply your strategy to every routed request. Model switching, the tie-break, limits and exclusions apply to every routed request. Every change is previewed live against your own keys before you save, and the preview spends nothing.';

/** The Routing strategy pane's sub. */
export const STRATEGY_SUB = 'What the router ranks models on.';

/**
 * "Your own rules" without its "Match each request" card, whose job is the toggle: the group note's "Decide per
 * request" would point at a card that is not there. Not in plan §5.2 (AW2-report: for the coordinator).
 */
export const OWN_RULES_NOTE = 'Split traffic between models yourself.';

export const MATCH = {
  label: 'Match each request',
  sub: 'Rank each request on the benchmark that tests its kind of work.',
  body: 'Requests with tools are ranked on tool use, or on coding when the tools work on files, code or a terminal. Code without tools is ranked on coding. Design and planning requests are ranked on reasoning, and so is a conversation that is already eight or more messages long when it first reaches the router. Anything else is ranked on the overall score. The routing reason names the rule that matched.',
  scope: 'Applies to Best overall and Best value, and so to `auto`, `auto-best`, `auto-value` and `auto-task`. A mode that names a benchmark, such as `auto-coding` or `auto-value-tooling`, is used as sent.',
  /** Shown whenever the tie-break is not Highest score. */
  tieHint: 'Matching picks the benchmark; the tie-break picks among the models that benchmark cannot separate. To get the top-scoring model on each request\'s benchmark, choose Highest score under When models are tied.',
  /** The Best quality card chosen is one that ranks on its own benchmark. */
  ownBenchmark: 'Best coding, Best reasoning and Best tool use always rank on their own benchmark.',
  /** Both new panes hidden under Model source "Only my endpoints". */
  onlyEndpoints: 'Match each request and Model switching choose among the models we benchmark, so they are off while Model source is Only my endpoints.',
} as const;

export const SCOPE = {
  label: 'Apply this strategy to',
  options: [
    { id: 'auto' as const, name: 'Requests sent as auto', desc: 'A request that names a mode, such as `auto-best` or `auto-coding`, uses that mode. Set your app\'s model to `auto` to control routing from this page.' },
    { id: 'all' as const, name: 'Every routed request', desc: '`auto` and every `auto-*` name use this strategy, so you can change routing here without changing your apps. A request that names a model, such as `gpt-6.1-sol`, still goes to that model.' },
  ],
} as const;

/* ── Who decides the strategy: what each key sends (API R19) ─────────────────────────────────────────── */

/**
 * A tool chooses a strategy too, by the name it puts in `model`: `auto` follows this page, a mode such as
 * `auto-cheapest` is its own strategy unless the scope is Every routed request, and a model id is not ranked at all.
 * The page says which of these each key does (GET /router/preferences/keys-sent), where the strategy is chosen, so a
 * choice made in a tool is visible here and nobody changes a strategy that their tool overrides.
 */
export const SENT = {
  label: 'What your keys send',
  window: 'last 7 days',
  /** The three things a key's requests can do with the strategy chosen on this page, each said once over its rows. */
  groups: {
    own: {
      title: 'Not following this page',
      note: 'These requests name their own mode, so the strategy selected below is not used for them, and a change here does not reach them. To change that, choose Every routed request above, or set the tool’s model to `auto`.',
    },
    page: { title: 'Following this page', note: 'These requests use the strategy selected below.' },
    model: { title: 'Sent to a named model', note: 'These requests go straight to the model they name. No strategy applies.' },
  },
  /** After a mode's name while the scope is Every routed request. */
  modeUnused: 'the mode it names is not used while this page applies to every routed request',
  moreNames: (n: number) => `and ${n} other name${n === 1 ? '' : 's'}`,
  moreKeys: (n: number) => `and ${n} more key${n === 1 ? '' : 's'}`,
  /** The preview's first question, asked when a key has sent a mode. */
  sentAs: 'This request is sent as',
  sentAsHint: 'The name your tool puts in `model`.',
  sendsThis: (keys: string[]) => (keys.length ? ` · ${namesList(keys)} send${keys.length === 1 ? 's' : ''} this` : ''),
} as const;

/** "Key_01", "Key_01 and App", "Key_01 and 2 more keys". */
export function namesList(keys: string[]): string {
  if (keys.length <= 1) return keys[0] ?? '';
  return keys.length === 2 ? `${keys[0]} and ${keys[1]}` : `${keys[0]} and ${keys.length - 1} more keys`;
}

/** One name one key sent, with what it means under the page's (unsaved) scope and selection. */
export interface SentRow {
  keyId: number;
  key: string;
  /** The name sent in `model`. */
  name: string;
  kind: 'auto' | 'mode' | 'model';
  /** own: a mode, while the scope is Requests sent as auto (the request chose). page: the page's strategy. model: a model id. */
  group: 'own' | 'page' | 'model';
  /** The requests chose their own strategy (group own). */
  own: boolean;
  /** The strategy in force for these requests: the mode's own, the page's, or null for a model id. */
  strategy: string | null;
  /** group own: the name of the strategy the mode stands for ("Lowest list price"). */
  uses: string | null;
  /** A mode that is not used, because the scope is Every routed request. */
  modeUnused: boolean;
  requests: number;
  answeredBy: string | null;
}

const sentKindOf = (kind: string): SentRow['kind'] => (kind === 'auto' || kind === 'mode' ? kind : 'model');

/**
 * Every name every listed key sent, in the API's order (most recently used key first, its most used name first).
 * `selected` is the strategy chosen on the page, `strategyName` a strategy's card name.
 */
export function sentRows(sent: KeysSent | null | undefined, scope: StrategyScope, selected: string, strategyName: (id: string) => string): SentRow[] {
  const out: SentRow[] = [];
  for (const k of sent?.keys ?? []) {
    for (const n of k.sent ?? []) {
      const kind = sentKindOf(n.kind);
      const own = kind === 'mode' && scope !== 'all' && str(n.strategy);
      out.push({
        keyId: k.keyId, key: k.keyName, name: n.model, kind, own,
        group: kind === 'model' ? 'model' : own ? 'own' : 'page',
        strategy: kind === 'model' ? null : own ? (n.strategy as string) : selected,
        uses: own ? strategyName(n.strategy as string) : null,
        modeUnused: kind === 'mode' && !own,
        requests: n.requests, answeredBy: n.answeredBy ?? null,
      });
    }
  }
  return out;
}

/** The rows by what they do with the page's strategy, the ones it does not reach first; empty groups are left out. */
export function sentGroups(rows: SentRow[]): Array<{ id: SentRow['group']; title: string; note: string; rows: SentRow[] }> {
  return (['own', 'page', 'model'] as const)
    .map(id => ({ id, title: SENT.groups[id].title, note: SENT.groups[id].note, rows: rows.filter(r => r.group === id) }))
    .filter(g => g.rows.length > 0);
}

/**
 * Strategy id → the keys that choose it themselves, by naming its mode ("Key_01 sends this" on its card). Keys that
 * follow the page are not listed: they use whatever is selected.
 */
export function ownChoices(rows: SentRow[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    if (!r.own || !r.strategy) continue;
    const list = (out[r.strategy] ??= []);
    if (!list.includes(r.key)) list.push(r.key);
  }
  return out;
}

/** "Key_01 sends this" / "Key_01 and App send this". */
export const sendThis = (keys: string[]): string => `${namesList(keys)} send${keys.length === 1 ? 's' : ''} this`;

/**
 * The names the preview can be sent as: `auto` first, then each mode a key sent, the most recently sent first, with
 * the keys that send it and the strategy it names. Empty when no key sent a mode: the question is not asked then.
 */
export function sentAsOptions(sent: KeysSent | null | undefined): Array<{ value: string; name: string; strategy: string | null; keys: string[] }> {
  const modes = new Map<string, { strategy: string | null; keys: string[]; lastAt: string }>();
  const auto: string[] = [];
  for (const k of sent?.keys ?? []) {
    for (const n of k.sent ?? []) {
      if (n.kind === 'auto') { if (!auto.includes(k.keyName)) auto.push(k.keyName); continue; }
      if (n.kind !== 'mode' || !str(n.strategy)) continue;
      const m = modes.get(n.model) ?? { strategy: n.strategy, keys: [], lastAt: '' };
      if (!m.keys.includes(k.keyName)) m.keys.push(k.keyName);
      if (String(n.lastAt) > m.lastAt) m.lastAt = String(n.lastAt);
      modes.set(n.model, m);
    }
  }
  if (!modes.size) return [];
  return [
    { value: '', name: 'auto', strategy: null, keys: auto },
    ...[...modes.entries()].sort((a, b) => b[1].lastAt.localeCompare(a[1].lastAt) || a[0].localeCompare(b[0])).map(([value, m]) => ({ value, name: value, strategy: m.strategy, keys: m.keys })),
  ];
}

/** What the preview starts as: the name sent most recently by any key when that is a mode, else `auto` (''). */
export function defaultSentAs(sent: KeysSent | null | undefined): string {
  let best: { model: string; kind: string; lastAt: string } | null = null;
  for (const k of sent?.keys ?? []) {
    for (const n of k.sent ?? []) {
      if (n.kind !== 'auto' && n.kind !== 'mode') continue;
      if (!best || String(n.lastAt) > best.lastAt) best = { model: n.model, kind: n.kind, lastAt: String(n.lastAt) };
    }
  }
  return best && best.kind === 'mode' ? best.model : '';
}

/**
 * What the preview says of a request sent under a mode's name (API R19: details.sentAs and strategySource): the
 * request's own mode routed it, or the page's strategy did because the scope is Every routed request. Nothing when
 * it was sent as `auto`, when the API did not echo the name, or when the mode is the strategy selected on the page.
 */
export function sentAsResult(
  d: Pick<PreviewDetails, 'sentAs' | 'strategySource'> | null | undefined,
  ctx: { named: string | null; selected: string },
  strategyName: (id: string) => string,
): ConversationResult | null {
  if (!d || !str(d.sentAs) || d.sentAs === 'auto' || !str(ctx.named)) return null;
  if (d.strategySource === 'request') {
    if (ctx.named === ctx.selected) return null;
    return {
      headline: `Routed by ${strategyName(ctx.named)}, the mode this request names`,
      detail: `The strategy selected on this page, ${strategyName(ctx.selected)}, applies to requests sent as \`auto\`. To make this page decide for this request too, choose Every routed request under Routing strategy.`,
    };
  }
  if (d.strategySource === 'preferences') {
    return {
      headline: `Routed by this page’s strategy, ${strategyName(ctx.selected)}`,
      detail: `This request names \`${d.sentAs}\`, but this page applies to every routed request, so the mode it names is not used.`,
    };
  }
  return null;
}

export const SWITCHING = {
  title: 'Model switching',
  sub: 'Whether a conversation that is under way can move to another model. A new conversation always starts on the current pick. Applies to every routed request, whatever mode it names.',
  /** The re-send cost, before the limits; the limits sit between `before` and `after`. */
  costIntro: 'A move re-sends the whole conversation to a model that has not cached it, at your provider\'s full input price.',
  costBefore: 'Skip a move that would cost more than',
  costAfter: 'to re-send.',
  note: 'Moves on scores alone are rare: replayed over 18 days of real results, this rule released a conversation\'s model 0 to 2 times per strategy. Most moves come from a message of a different kind, or a model that can no longer serve it.',
} as const;

/** The three options, as worded for these settings: the drift sentence when the API reports the drift exit active, and
 * "on the benchmark that matches it" when Match each request is on. */
export function switchingOptions(opts: { driftExit: boolean; matching: boolean }): Array<{ id: ModelSwitching; name: string; tag?: string; desc: string }> {
  return [
    {
      id: 'conversation', name: 'One model per conversation', tag: 'Recommended for agents',
      desc: `The model that answered keeps the conversation while you can still use it. It keeps its own reasoning between steps, and your provider keeps the conversation in its prompt cache, so long conversations and agent loops cost the least. This is how routing has always worked.${opts.driftExit ? ' It also moves at your next message if that model gets a drift alert.' : ''}`,
    },
    {
      // The rule per strategy family (plan §4.6; review W3): 2.58 standard errors for the quality strategies, the 5-point
      // bar for the value and contender ones, membership for a split; with the drift exit, a drift alert (held by the
      // cost limit like any move: continuity.ts decideContinuity).
      id: 'message', name: 'At each new message',
      desc: `Each new message you send is ranked again${opts.matching ? ', on the benchmark that matches it' : ''}. The conversation moves only when its model is no longer a good fit for your strategy and the move costs less than your limit below, or when its model can no longer serve it. For Best overall, Best coding, Best reasoning and Best tool use, that means another model leads it by more than 2.58 standard errors (a wider margin than the one that defines a tie). For the Best value strategies, Most consistent and Fastest good model, it has fallen more than 5 points behind the best score. For a traffic split, it is no longer in the split.${opts.driftExit ? ' A drift alert on its model also makes it no longer a good fit.' : ''} Tool calls and their results stay on the model that made them.`,
    },
    {
      // A drift alert moves a conversation only with the drift exit active (router.drift_exit).
      id: 'request', name: 'At every request',
      desc: `The same check at every request, tool results included, so a model can change in the middle of an agent loop. Inside a loop the benchmark rarely changes, so this mostly lets a loop react to new results${opts.driftExit ? ', a drift alert' : ''} or a failure one step sooner. The new model starts without the previous model's hidden reasoning.`,
    },
  ];
}

/** The personal line under the cost limits, from the account's own requests; null without the API's example. */
export function costExampleLine(ex: AdaptiveFacts['switchCostExample'], nameOf: (model: string) => string): string | null {
  if (!ex) return null;
  return `At your median request of ${tokensShort(ex.medianTokensIn)} tokens, a move to ${nameOf(ex.toModel)} would cost about ${usd(ex.extraUsd)} more than staying.`;
}

/**
 * When models are tied, the hint after each tie-break's description once Model switching exists (plan §5.2): across
 * conversations the keep of Cheaper and Faster (lib/router-scoring, as before), within one Model switching. "Highest
 * score" keeps no pick under v1 and states its v2 keep in its own description, so its hint is the second sentence.
 */
export function tieHintAdaptive(id: TieBreak): string {
  return id === 'highest'
    ? 'Within a conversation, Model switching decides.'
    : 'Across conversations, a model you were already routed to stays while it is still within the margin, so the pick does not change with every new run. Within a conversation, Model switching decides.';
}

/** The preview's split note once a conversation keeps its model (plan §5.2). */
export const splitNote = (shares: string): string => `Split: ${shares}. Each new conversation draws its model in these proportions.`;

/** §2.9: the preview's score label under estimator v2. */
export const ROUTER_SCORE_V2 = 'Router score: weighted mean of recent results, newest weighted most (the leaderboard shows the latest single result).';

/* ── The preview's sample request and its results ─────────────────────────────────────────────────────── */

/**
 * The preview's sample request, said as a short story: "This request is part of an ongoing conversation. Its last
 * answer came from GLM-5.3. It now sends a tool's result." The turn is asked only where it changes the outcome (At each
 * new message): One model per conversation keeps the model either way, and At every request re-checks both.
 */
export const SAMPLE = {
  hasTools: 'It offers tools',
  toolNames: 'Tool names',
  toolNamesHint: 'e.g. read_file, write_to_file, execute_command',
  kind: 'This request is part of',
  kindNew: 'A new conversation',
  kindOngoing: 'An ongoing conversation',
  kindHint: 'Choose An ongoing conversation to see what Model switching does with a conversation that is already under way.',
  conversation: 'Its last answer came from',
  conversationHint: 'Pick a model other than your first choice to see whether the conversation stays with it or moves.',
  notUsable: 'not usable with these settings',
  turnKind: 'It now sends',
  turnNew: 'Your next message',
  turnTool: 'A tool’s result',
  turnNewHint: 'You wrote something new.',
  turnToolHint: 'An agent in the middle of a task sends back what a tool returned, such as a file it read or a command’s output.',
  chainLabel: 'A new conversation goes to',
} as const;

/** The tool names typed in the sample box, as the API takes them: at most 64 names of at most 100 characters. */
export function toolNamesOf(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const name = raw.trim().slice(0, 100);
    if (name && !out.includes(name)) out.push(name);
    if (out.length === 64) break;
  }
  return out;
}

/** A benchmark in a sentence ("ranked on the tool-use benchmark") and as a label ("Ranked on: Tool use"). */
export const BENCHMARK_WORD: Readonly<Record<string, string>> = {
  overall: 'combined', coding: 'coding', reasoning: 'reasoning', tool_use: 'tool-use', agentic_coding: 'coding and tool-use',
};
export const BENCHMARK_LABEL: Readonly<Record<string, string>> = {
  overall: 'Combined', coding: 'Coding', reasoning: 'Reasoning', tool_use: 'Tool use', agentic_coding: 'Coding + tool use',
};

/**
 * What the matched request "reads as", by the rule (details.requestKind). The API's phrases are written for the routing
 * reason ("the request offers tools"), and do not read after "reads as"; these say the same of each rule. A rule the
 * page does not know reads as the API's phrase. (AW2-report: for the coordinator.)
 */
const KIND_READS_AS: Readonly<Record<string, string>> = {
  tools_code: 'a request whose tools work on code',
  tools: 'a request that offers tools',
  long_session: 'a long session',
  planning: 'a design or planning request',
  code: 'a coding request',
  general: 'a general request',
};

/** "This request reads as a request that offers tools, so it is ranked on the tool-use benchmark." null when matching did not apply. */
export function matchedLine(d: Pick<PreviewDetails, 'requestKind' | 'matchPhrase' | 'benchmark'> | null | undefined): string | null {
  if (!d || !d.benchmark || !BENCHMARK_WORD[d.benchmark] || (!d.requestKind && !str(d.matchPhrase))) return null;
  let reads = d.requestKind ? KIND_READS_AS[d.requestKind] : undefined;
  // long_session carries its count in the API's phrase: "long session (12 messages)".
  const count = d.requestKind === 'long_session' && typeof d.matchPhrase === 'string' ? /\((\d+) messages\)/.exec(d.matchPhrase) : null;
  if (reads && count) reads = `${reads} (${count[1]} messages)`;
  if (!reads) reads = (d.matchPhrase as string).trim();
  return `This request reads as ${reads}, so it is ranked on the ${BENCHMARK_WORD[d.benchmark]} benchmark.`;
}

/** What the preview's sample conversation does with this request: where it goes, and why in one or two sentences. */
export interface ConversationResult {
  /** "This request stays on GLM-5.3" / "This request moves to GPT-6.1 Sol". */
  headline: string;
  /** The reason; null when the API gave none and the page has no rule of its own settings to state. */
  detail: string | null;
}

/**
 * The preview's answer for a request that continues a conversation (plan §5.2; review W2), from the API's facts.
 * The headline is where the request goes (`to`: the conversation's model for a keep, the model moved to otherwise).
 * The reason is the API's own clause (`sentence`), exact for every cause, shown as it is. A conversation that simply
 * stays carries no clause, so the page states the rule of the setting it sent: the model is also the first choice
 * (`same`), One model per conversation keeps it, or At each new message does not re-check a tool's result
 * (`not_rechecked`). `why` is a code and is never shown; nothing is claimed for a cause the page does not know.
 * null for a new conversation.
 */
export function conversationResult(
  c: PreviewConversation | null | undefined,
  ctx: { mode: ModelSwitching; turnKind: 'new_message' | 'tool_result'; firstChoice: string | null },
  nameOf: (model: string) => string,
): ConversationResult | null {
  if (!c || c.event === 'new' || !str(c.from)) return null;
  const clause = str(c.sentence) ? c.sentence.trim() : null;
  if (c.event === 'switched' || c.event === 'moved') {
    return str(c.to) && c.to !== c.from ? { headline: `This request moves to ${nameOf(c.to)}`, detail: clause } : null;
  }
  if (c.event !== 'stayed' && c.event !== 'kept' && c.event !== 'kept_cost') return null;
  const headline = `This request stays on ${nameOf(c.from)}`;
  if (clause || c.event !== 'stayed') return { headline, detail: clause };
  // `firstChoice` is null where a new conversation has no single first choice to name (a traffic split, an own endpoint first).
  if (c.why === 'same') return { headline, detail: str(ctx.firstChoice) ? 'It is also the first choice for a new conversation.' : null };
  if (c.why === 'not_rechecked' && ctx.mode === 'conversation') {
    const elsewhere = str(ctx.firstChoice) && ctx.firstChoice !== c.from ? ` A new conversation would start on ${nameOf(ctx.firstChoice)}.` : '';
    return { headline, detail: `Model switching is set to One model per conversation, so a conversation keeps the model that answered it while you can still use that model.${elsewhere}` };
  }
  if (c.why === 'not_rechecked' && ctx.mode === 'message' && ctx.turnKind === 'tool_result') {
    return { headline, detail: 'A tool’s result continues a step that is under way, so the model is not checked again. At each new message checks it when you send your next message.' };
  }
  return { headline, detail: null };
}

/* ── Recent requests (/router, /router/analytics): Ranked on, and Kept / Switched (plan §7.5) ─────────── */

/**
 * Strategies that rank on no benchmark (review W1): Lowest list price sorts on price, Fastest response on latency, a
 * split is a weighted draw, and a named model is not ranked. A1 still records `benchmark = 'overall'` for the first three.
 */
const NO_BENCHMARK: ReadonlySet<string> = new Set(['cheapest', 'fastest', 'custom_split', 'pinned']);

/**
 * The benchmark a request was ranked on, as a label: only when its strategy ranks on one (not cheapest, fastest,
 * custom_split or pinned, and not when no strategy was recorded); null otherwise, and for older rows.
 */
export function rankedOn(req: Pick<RecentRequest, 'benchmark' | 'strategy'>): string | null {
  if (typeof req.strategy !== 'string' || !req.strategy.trim() || NO_BENCHMARK.has(req.strategy)) return null;
  return typeof req.benchmark === 'string' ? BENCHMARK_LABEL[req.benchmark] ?? null : null;
}

/**
 * Kept: Model switching re-checked a conversation and kept its model (within the noise, or by the cost limit).
 * Switched: it moved the conversation on scores. A move because the model could no longer serve it (`moved`, since A1)
 * and every other value carry no tag, as before.
 */
export function conversationTag(req: Pick<RecentRequest, 'conversation'>): 'Kept' | 'Switched' | null {
  return req.conversation === 'kept' || req.conversation === 'kept_cost' ? 'Kept' : req.conversation === 'switched' ? 'Switched' : null;
}
