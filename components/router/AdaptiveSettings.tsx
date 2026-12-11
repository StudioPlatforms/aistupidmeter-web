import { Fragment } from 'react';
import Pane from '@/components/studio/Pane';
import { Tag } from '@/components/studio/Bits';
import type { ModelSwitching, StrategyScope, TieBreak } from '@/lib/api-client';
import {
  MATCH, OWN_BENCHMARK, SAMPLE, SCOPE, SENT, SWITCHING, capLabel, capOptions, costExampleLine, sentGroups, switchingOptions, type AdaptiveFacts, type SentRow,
} from '@/lib/router-adaptive';

/**
 * Routing preferences' A2 settings (adaptive-routing plan §5.2; lib/router-adaptive holds the words): Match each
 * request, Apply this strategy to, the Model switching pane and the preview's sample request. Rendered by
 * app/router/preferences only when GET /router/preferences carries the settings, and never under Model source
 * "Only my endpoints" (Match and Model switching), so without them the page is as before.
 *
 * Each extends a control the page already has: the toggle is the page's st-toggle; Apply this strategy to is the
 * tie-break pane's segmented control with the chosen option described under it; Model switching is the Model source
 * pane's list of choices (sr-src-list, one row per choice); the cost limits are a segmented control again.
 */

/** Words with code between backticks, the code in the studio's inline-code style. */
export function Rich({ text }: { text: string }) {
  return <>{text.split('`').map((part, i) => <Fragment key={i}>{i % 2 ? <code className="st-ic">{part}</code> : part}</Fragment>)}</>;
}

/**
 * Match each request, under the Best overall and Best value cards. Always available while requests sent as `auto`
 * use the strategy (it also decides `auto-best`, `auto-value` and `auto-task`); with "Every routed request" it can
 * change nothing unless the strategy is Best overall or Best value, so it is disabled then.
 */
export function MatchBlock({ on, strategy, scope, tieBreak, onChange }: {
  on: boolean; strategy: string; scope: StrategyScope; tieBreak: TieBreak; onChange: (on: boolean) => void;
}) {
  const inert = scope === 'all' && strategy !== 'best_overall' && strategy !== 'best_value';
  return (
    <div className={`sr-match${inert ? ' is-inert' : ''}`}>
      <label className="st-toggle">
        <input type="checkbox" className="st-check" checked={on} disabled={inert} onChange={e => onChange(e.target.checked)} />
        <span>
          <b>{MATCH.label}</b>
          <span>{MATCH.sub}</span>
        </span>
      </label>
      <div className="sr-match-body">
        <p className="st-hint">{MATCH.body}</p>
        <p className="st-hint"><Rich text={MATCH.scope} /></p>
        {OWN_BENCHMARK.has(strategy) && <p className="sr-note-line">{MATCH.ownBenchmark}</p>}
        {tieBreak !== 'highest' && <p className="sr-note-line">{MATCH.tieHint}</p>}
      </div>
    </div>
  );
}

/**
 * Apply this strategy to: requests sent as `auto`, or every routed request. Under it, what the account's keys sent in
 * the last 7 days, grouped by what that does with the strategy chosen on the page (`rows`, lib/router-adaptive
 * sentRows and sentGroups): the requests the selection does not reach first, then those that follow it, then those
 * sent to a named model. A tool that names its own mode is said here, where the strategy is picked.
 */
export function ScopeControl({ value, rows = [], more, nameOf, onChange }: {
  value: StrategyScope; onChange: (v: StrategyScope) => void;
  rows?: SentRow[];
  /** Names and keys the API counted but did not list. */
  more?: { names: number; keys: number };
  /** A model id as its display name (for "answered mostly by"). */
  nameOf?: (model: string) => string;
}) {
  const current = SCOPE.options.find(o => o.id === value) ?? SCOPE.options[0];
  const groups = sentGroups(rows);
  const rest = [more?.names ? SENT.moreNames(more.names) : '', more?.keys ? SENT.moreKeys(more.keys) : ''].filter(Boolean).join(', ').replace(/, and /, ' and ');
  return (
    <div className="sr-scope">
      <p className="st-label" id="sr-scope-l">{SCOPE.label}</p>
      <div className="st-seg is-scroll" role="group" aria-labelledby="sr-scope-l">
        {SCOPE.options.map(o => (
          <button type="button" key={o.id} aria-pressed={current.id === o.id} onClick={() => onChange(o.id)}>{o.name}</button>
        ))}
      </div>
      <p className="st-hint"><Rich text={current.desc} /></p>
      {groups.length > 0 && (
        <div className="sr-sent" aria-live="polite">
          <p className="st-label"><span>{SENT.label}</span><span>{SENT.window}</span></p>
          {groups.map(g => (
            <div key={g.id} className={`sr-sent-group is-${g.id}`}>
              <b className="sr-sent-t">{g.title}</b>
              <ul>
                {g.rows.map(r => (
                  <li key={`${r.keyId}:${r.name}`} className="sr-sent-row">
                    <span className="sr-sent-what">
                      <b>{r.key}</b> sends <code className="st-ic">{r.name}</code>{r.uses && <>: uses <b>{r.uses}</b></>}
                    </span>
                    <small>
                      {r.requests.toLocaleString()} request{r.requests === 1 ? '' : 's'}
                      {r.own && r.answeredBy ? `, answered mostly by ${nameOf ? nameOf(r.answeredBy) : r.answeredBy}` : ''}
                      {r.modeUnused ? ` · ${SENT.modeUnused}` : ''}
                    </small>
                  </li>
                ))}
              </ul>
              <p className="sr-sent-note"><Rich text={g.note} /></p>
            </div>
          ))}
          {rest && <p className="sr-sent-more">{rest.charAt(0).toUpperCase() + rest.slice(1)}.</p>}
        </div>
      )}
    </div>
  );
}

/** The Model switching pane, after Routing strategy. */
export function SwitchingPane({ value, cap, matching, facts, nameOf, onSwitching, onCap }: {
  value: ModelSwitching; cap: number | null; matching: boolean; facts: AdaptiveFacts; nameOf: (model: string) => string;
  onSwitching: (v: ModelSwitching) => void; onCap: (v: number | null) => void;
}) {
  const options = switchingOptions({ driftExit: facts.driftExit, matching });
  const personal = costExampleLine(facts.switchCostExample, nameOf);
  return (
    <Pane title={SWITCHING.title} sub={SWITCHING.sub}>
      <div className="sr-src sr-switch">
        <div className="sr-src-list" role="radiogroup" aria-label={SWITCHING.title}>
          {options.map(o => (
            <button type="button" role="radio" key={o.id} aria-checked={value === o.id} className="sr-src-opt" onClick={() => onSwitching(o.id)}>
              <span className="sr-src-tick" aria-hidden="true" />
              <span className="sr-src-txt">
                <b>{o.name}{o.tag && <> <Tag tone="solid">{o.tag}</Tag></>}</b>
                <span>{o.desc}</span>
              </span>
            </button>
          ))}
        </div>
        {value !== 'conversation' && (
          <div className="sr-switch-cost">
            <p className="st-hint">{SWITCHING.costIntro}</p>
            <div className="sr-switch-cap">
              <span id="sr-cap-l">{SWITCHING.costBefore}</span>
              <div className="st-seg" role="group" aria-labelledby="sr-cap-l">
                {capOptions(cap).map(v => (
                  <button type="button" key={v === null ? 'none' : String(v)} aria-pressed={cap === v} onClick={() => onCap(v)}>{capLabel(v)}</button>
                ))}
              </div>
              <span>{SWITCHING.costAfter}</span>
            </div>
            {personal && <p className="st-hint">{personal}</p>}
          </div>
        )}
        <p className="sr-note-line">{SWITCHING.note}</p>
      </div>
    </Pane>
  );
}

export interface SampleState {
  hasTools: boolean;
  toolNames: string;
  conversationModel: string;
  turnKind: 'new_message' | 'tool_result';
  /** The name the sample request carries in `model`: '' for `auto`, or a mode one of the account's keys sent. */
  sentAs?: string;
}
export const SAMPLE_EMPTY: SampleState = { hasTools: false, toolNames: '', conversationModel: '', turnKind: 'new_message' };

/**
 * The preview's first question, asked only when one of the account's keys sent a mode in the last 7 days (`options`,
 * lib/router-adaptive sentAsOptions): which name the request carries, `auto` or that mode, so the preview shows where
 * that tool's request really goes.
 */
export function SentAsInput({ value, options, onChange }: {
  value: string; options: Array<{ value: string; name: string; keys: string[] }>; onChange: (v: string) => void;
}) {
  if (!options.length) return null;
  // A name chosen earlier that no key sends any more stays listed, so the box never shows a blank.
  const listed = options.some(o => o.value === value) ? options : [...options, { value, name: value, keys: [] }];
  return (
    <div className="st-field sr-sample-sent">
      <label className="st-field-label" htmlFor="rp-sent">{SENT.sentAs}</label>
      <select id="rp-sent" className="st-select" value={value} onChange={e => onChange(e.target.value)}>
        {listed.map(o => <option key={o.value} value={o.value}>{o.name}{SENT.sendsThis(o.keys)}</option>)}
      </select>
      <p className="st-hint"><Rich text={SENT.sentAsHint} /></p>
    </div>
  );
}

/**
 * The preview's sample request beyond its prompt: whether it offers tools and their names (what Match each request
 * reads), and the conversation it continues (what Model switching acts on).
 *
 * The conversation is asked in plain steps: a new conversation or an ongoing one; for an ongoing one, the model that
 * has been answering it (`models`: the ones the account can use now, best first; `firstChoice` is skipped for the
 * default, so the first thing shown is a conversation on another model); and what it now sends, asked only where the
 * answer depends on it (`switching` At each new message: the other two settings treat both turns alike).
 */
export function SampleInputs({ value, onChange, showMatch, showConversation, models, nameOf, switching = 'conversation', firstChoice = null }: {
  value: SampleState; onChange: (v: SampleState) => void; showMatch: boolean; showConversation: boolean;
  models: string[]; nameOf: (model: string) => string; switching?: ModelSwitching; firstChoice?: string | null;
}) {
  const set = (patch: Partial<SampleState>) => onChange({ ...value, ...patch });
  const ongoing = !!value.conversationModel;
  const startOn = models.find(m => m !== firstChoice) ?? models[0] ?? '';
  // A model picked earlier that these settings can no longer use stays listed, so the box never shows a blank.
  const listed = ongoing && !models.includes(value.conversationModel) ? [...models, value.conversationModel] : models;
  return (
    <div className="sr-sample-more">
      {showMatch && (
        <>
          <label className="st-toggle sr-sample-tools">
            <input type="checkbox" className="st-check" checked={value.hasTools} onChange={e => set({ hasTools: e.target.checked })} />
            <span><b>{SAMPLE.hasTools}</b></span>
          </label>
          {value.hasTools && (
            <div className="st-field">
              <label className="st-field-label" htmlFor="rp-tools">{SAMPLE.toolNames} <small>optional</small></label>
              <input id="rp-tools" className="st-input" maxLength={8000} placeholder={SAMPLE.toolNamesHint}
                value={value.toolNames} onChange={e => set({ toolNames: e.target.value })} />
            </div>
          )}
        </>
      )}
      {showConversation && (
        <div className="sr-sample-conv">
          <div className="st-field">
            <span className="st-field-label" id="rp-kind-label">{SAMPLE.kind}</span>
            <div className="st-seg sr-seg2" role="group" aria-labelledby="rp-kind-label">
              <button type="button" aria-pressed={!ongoing} onClick={() => set({ conversationModel: '' })}>{SAMPLE.kindNew}</button>
              <button type="button" aria-pressed={ongoing} disabled={!ongoing && !startOn} onClick={() => { if (!ongoing) set({ conversationModel: startOn }); }}>{SAMPLE.kindOngoing}</button>
            </div>
            {!ongoing && <p className="st-hint">{SAMPLE.kindHint}</p>}
          </div>
          {ongoing && (
            <div className="st-field">
              <label className="st-field-label" htmlFor="rp-conv">{SAMPLE.conversation}</label>
              <select id="rp-conv" className="st-select" value={value.conversationModel} onChange={e => set({ conversationModel: e.target.value })}>
                {listed.map(m => <option key={m} value={m}>{nameOf(m)}{models.includes(m) ? '' : ` (${SAMPLE.notUsable})`}</option>)}
              </select>
              <p className="st-hint">{SAMPLE.conversationHint}</p>
            </div>
          )}
          {ongoing && switching === 'message' && (
            <div className="st-field">
              <span className="st-field-label" id="rp-turn-label">{SAMPLE.turnKind}</span>
              <div className="st-seg sr-seg2" role="group" aria-labelledby="rp-turn-label">
                <button type="button" aria-pressed={value.turnKind === 'new_message'} onClick={() => set({ turnKind: 'new_message' })}>{SAMPLE.turnNew}</button>
                <button type="button" aria-pressed={value.turnKind === 'tool_result'} onClick={() => set({ turnKind: 'tool_result' })}>{SAMPLE.turnTool}</button>
              </div>
              <p className="st-hint">{value.turnKind === 'tool_result' ? SAMPLE.turnToolHint : SAMPLE.turnNewHint}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
