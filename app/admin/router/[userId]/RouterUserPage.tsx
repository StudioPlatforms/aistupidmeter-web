'use client';

/**
 * One Smart Router account (/admin/router/<id>, opened from the admin dashboard's Smart Router tab),
 * answer first: who it is, four numbers (this month against the allowance, answered, saved, cost),
 * anything that needs attention in plain words, then three tabs — Overview (use by day, models,
 * strategies, savings, problems, months), Requests (each one, opened for its details) and Setup
 * (account, settings, provider keys, API keys, and the rarer records folded away). Metadata only:
 * a prompt's text is never sent to this page. Read-only.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { PageHead, Pane, Stats, Stat, Meter, ProviderMark, Tag, Note, Empty, Loader } from '@/components/studio';
import { useModelNames } from '@/components/studio/route-snap';
import { isUnlimited } from '@/lib/entitlements';
import { STRATEGY_NAME } from '@/lib/router-adaptive';
import { MODES, type ModeId } from '@/lib/integrations';
import { notCountedParts, savingsSince } from '@/lib/router-savings';
import type { AdminRouterUser, RouterUserDetail, RouterUserRequest } from '@/lib/admin-types';
import { ExternalLink, Fold, Mark, StatusPill, type Level } from '../../bits';
import { ChartPane, DayColumns } from '../../AdminCharts';
import { ROUTED } from '../../OverviewTab';
import {
  ago, compact, day, fine, fullDate, num, planLabel, secs, share, stamp, stripeUrl, wallLabel,
  FAILURE_CAUSE, METHOD_LABEL, PROVIDER_NAME,
} from '../../format';
import '@/styles/landing.css';
import '@/styles/studio-account.css';
import '@/styles/studio-admin.css';

type Load = 'loading' | 'ok' | 'signin' | 'forbidden' | 'missing' | 'error';
type Tab = 'overview' | 'requests' | 'setup';
const TABS: Array<[Tab, string]> = [['overview', 'Overview'], ['requests', 'Requests'], ['setup', 'Setup']];

const PREF_LABEL: Record<string, string> = {
  routingStrategy: 'Strategy', tieBreak: 'When models tie', modelSource: 'Models it may use',
  excludedProviders: 'Providers left out', excludedProvidersSaved: 'Providers left out (kept aside)', excludedModels: 'Models left out',
  fallbackEnabled: 'Fallback', fallbackOrder: 'Fallback order', avoidDrifting: 'Avoid drifting models',
  requireToolCalling: 'Needs tool calling', requireStreaming: 'Needs streaming',
  maxCostPer1kTokens: 'Most per 1K tokens', maxLatencyMs: 'Slowest allowed', trafficSplit: 'Traffic split',
  requestMatching: 'Match each request', strategyScope: 'Strategy applies to', modelSwitching: 'Model switching',
  switchCostCapUsd: 'Switch cost cap', sameModelCheaperHost: 'Same model, cheaper host',
  listedSeenAt: 'Saw listed hosts', updatedAt: 'Last saved',
};
const BOOL = new Set(['fallbackEnabled', 'avoidDrifting', 'requireToolCalling', 'requireStreaming', 'requestMatching', 'sameModelCheaperHost']);
const TIE: Record<string, string> = { cheaper: 'Cheaper', faster: 'Faster', higher: 'Highest score', highest: 'Highest score' };
const SOURCE: Record<string, string> = { request: 'named in each request', preferences: 'their saved setting', preference: 'their saved setting', saved: 'their saved setting', project: "the project's setting", key: "the key's setting", default: 'the default' };

function prefValue(k: string, v: unknown): ReactNode {
  if (v === null || v === undefined || v === '') return <span className="ad-o-dim">Not set</span>;
  if (BOOL.has(k)) return Number(v) ? 'On' : 'Off';
  if (k === 'routingStrategy') return STRATEGY_NAME[String(v)] ?? String(v);
  if (k === 'tieBreak') return TIE[String(v)] ?? String(v);
  if (k === 'maxLatencyMs') return secs(Number(v));
  if (k === 'maxCostPer1kTokens' || k === 'switchCostCapUsd') return fine(Number(v));
  if (k === 'updatedAt' || k === 'listedSeenAt') return fullDate(String(v)) || String(v);
  if (Array.isArray(v)) return v.length ? v.map(x => PROVIDER_NAME[String(x)] ?? String(x)).join(', ') : <span className="ad-o-dim">None</span>;
  if (typeof v === 'object') {
    const e = Object.entries(v as Record<string, unknown>);
    return e.length ? e.map(([a, b]) => `${a}: ${typeof b === 'object' ? JSON.stringify(b) : String(b)}`).join(' · ') : <span className="ad-o-dim">None</span>;
  }
  const s = String(v);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const cause = (c: string | null) => (c ? FAILURE_CAUSE[c] ?? c : 'Failed');
const strategy = (s: string | null) => (s ? STRATEGY_NAME[s] ?? s : 'Not recorded');

/** A share saved: one decimal under 10%. */
const pctText = (p: number) => `${Math.abs(p) < 10 ? p.toFixed(1) : Math.round(p)}%`;

/* ── Names ─────────────────────────────────────────────────────────────────────────────────── */

type Names = Record<string, string>;

function modelName(names: Names, model: string | null, label?: string): string {
  if (label) return label;
  if (!model) return 'No model';
  return names[model] ?? model;
}

/** What a request asked for, in words: a routing mode or a named model. */
function askedName(names: Names, asked: string | null): string {
  if (!asked) return 'Not recorded';
  if (asked === 'auto') return 'Automatic, their saved strategy';
  const mode = MODES[asked as ModeId];
  if (mode) return `Automatic, ${mode.label.toLowerCase()}`;
  if (asked.startsWith('auto-')) return `Automatic, ${asked.slice(5).replace(/-/g, ' ')}`;
  return `${names[asked] ?? asked} (named)`;
}

function Model({ names, provider, model, label }: { names: Names; provider: string | null; model: string | null; label?: string }) {
  return <span className="ad-model">{provider && <ProviderMark provider={provider} />}{modelName(names, model, label)}</span>;
}

/* ── What needs attention ──────────────────────────────────────────────────────────────────── */

interface Line { level: Level; text: ReactNode }

function notesFor(data: AdminRouterUser): Line[] {
  const { detail: d, account: a, allowance: al } = data;
  const out: Line[] = [];
  const failing = d.providerKeys.filter(k => k.active && k.validationError);
  for (const k of failing) {
    out.push({ level: 'bad', text: <>Their <b>{PROVIDER_NAME[k.provider] ?? k.provider}</b> key fails: “{k.validationError}”. Requests that need it cannot be answered until they replace it.</> });
  }
  if (d.apiKeys.some(k => !k.revoked) && !d.providerKeys.some(k => k.active)) {
    out.push({ level: 'bad', text: <>No working provider key is saved, so every request is refused until they add one.</> });
  }
  const t30 = d.totals.last30;
  const noKey = d.failures.find(f => f.cause === 'no_provider_key')?.requests ?? 0;
  if (noKey > 0) out.push({ level: 'warn', text: <>{num(noKey)} {noKey === 1 ? 'request was' : 'requests were'} refused in the last 30 days for want of a provider key.</> });
  const other = d.failures.filter(f => f.cause !== 'no_provider_key');
  const failed = other.reduce((n, f) => n + f.requests, 0);
  if (t30.requests >= 20 && failed / t30.requests >= 0.02) {
    const top = [...other].sort((x, y) => y.requests - x.requests)[0];
    out.push({
      level: failed / t30.requests >= 0.05 ? 'bad' : 'warn',
      text: <>{num(failed)} of {num(t30.requests)} requests failed in the last 30 days ({share(failed / t30.requests)}), mostly “{cause(top.cause)}”. See Overview, Problems.</>,
    });
  }
  if (!isUnlimited(al.limit) && al.limit > 0 && al.used / al.limit >= 0.9) {
    out.push({ level: al.used >= al.limit ? 'bad' : 'warn', text: <>They have used {share(al.used / al.limit)} of this month&apos;s {num(al.limit)} requests.</> });
  }
  const wall = a ? wallLabel(a) : null;
  if (wall) out.push({ level: 'warn', text: <>{wall.tag}: {wall.note}</> });
  const unseen = d.budgetAlerts.filter(b => !b.acknowledged).length;
  if (unseen > 0) out.push({ level: 'info', text: <>{num(unseen)} budget {unseen === 1 ? 'alert' : 'alerts'} they have not opened yet.</> });
  const last = d.totals.all.lastAt;
  if (last && Date.now() - Date.parse(last) > 14 * 86_400_000) out.push({ level: 'info', text: <>No request for {ago(last).replace('d', ' days').replace('mo', ' months')}: the last was {day(last)}.</> });
  return out;
}

function Notes({ data }: { data: AdminRouterUser }) {
  const list = notesFor(data);
  if (!data.detail.known) {
    return <Note title="No Smart Router record">This account has no router settings, keys or requests yet.</Note>;
  }
  if (!list.length) {
    return (
      <div className="ad-u-ok"><Mark level="ok" /> Nothing needs attention: its provider keys work and its requests are answered.</div>
    );
  }
  return (
    <section className="ad-o-status ad-u-notes" aria-label="Needs attention">
      <ul className="ad-o-lines is-plain">
        {list.map((l, i) => <li key={i}><Mark level={l.level} /><span>{l.text}</span></li>)}
      </ul>
    </section>
  );
}

/* ── Overview ──────────────────────────────────────────────────────────────────────────────── */

/** Rows with a share bar: name, bar, figures. */
function Bars({ rows, empty }: { rows: Array<{ key: string; name: ReactNode; share: number; figures: ReactNode }>; empty: string }) {
  if (!rows.length) return <p className="ad-o-p is-dim ad-u-pad">{empty}</p>;
  return (
    <ul className="ad-u-bars">
      {rows.map(r => (
        <li key={r.key}>
          <span className="ad-u-bars-name">{r.name}</span>
          <span className="ad-u-bars-fig">{r.figures}</span>
          <span className="ad-u-bar" aria-hidden="true"><i style={{ width: `${Math.max(1.5, r.share * 100)}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

/** The account's savings when the API compares with the top-scoring model each request could have used; an older API's figure is not shown. */
const savingsOf = (d: RouterUserDetail) => (d.savings && d.savings.basis.kind === 'top_model' ? d.savings : undefined);

function Savings({ d }: { d: RouterUserDetail }) {
  const sv = savingsOf(d);
  if (!sv) return null;
  const since = savingsSince(sv.basis.since);
  const left = notCountedParts(sv.notCounted, since, 'their');
  const lessOrMore = (p: number | null, tail: string) => p !== null && <span className="ad-o-dim"> · {pctText(Math.abs(p))} {p >= 0 ? 'less' : 'more'}{tail}</span>;
  return (
    <Pane title="What the Smart Router saved them" sub={`Their routed requests against the top-scoring model each could have used${since ? `, counted from ${since}` : ''}. This is the figure their own dashboard shows.`} ruled>
      {sv.all.requests === 0
        ? <p className="ad-o-p is-dim">No routed request to compare yet{left.length > 0 ? `. Not counted: ${left.join('; ')}` : ''}.</p>
        : (
          <>
            <dl className="ad-o-kv">
              <div><dt>Saved so far</dt><dd><b className="ad-u-big">{fine(sv.all.saved)}</b>{lessOrMore(sv.all.pct, ' than the top-scoring model would have cost')}</dd></div>
              <div><dt>Last 30 days</dt><dd>{fine(sv.last30.saved)}{lessOrMore(sv.last30.pct, '')}</dd></div>
              <div><dt>They paid</dt><dd>{fine(sv.all.actual)} <span className="ad-o-dim">instead of {fine(sv.all.comparison)}, for {num(sv.all.requests)} routed request{sv.all.requests === 1 ? '' : 's'}</span></dd></div>
              {sv.comparedWith && sv.comparedWith.length > 0 && (
                <div><dt>Compared with</dt><dd>{sv.comparedWith.map(c => `${c.model} (${num(c.requests)})`).join(', ')}</dd></div>
              )}
              {left.length > 0 && <div><dt>Not counted</dt><dd><span className="ad-o-dim">{left.join('; ')}</span></dd></div>}
            </dl>
            <Fold summary="How this is worked out">
              <p className="ad-o-p">
                For each request the router routed, it notes the best-scoring model their provider keys and preferences allowed, on the benchmark the request was ranked on.
                The request&apos;s own tokens are priced at that model&apos;s list price (its cache price for cached input), and what the request really cost is taken off.
                Nothing is saved when that model itself answered, and a request kept on a dearer model counts against the total.
              </p>
              <p className="ad-o-p">
                Left out: a request that named its model and their own traffic split (the router did not choose), and answers from their own endpoints or hosted models
                (there is no list price to compare).{since && <> Requests from before {since} are left out too: the comparison was not recorded then.</>}
              </p>
            </Fold>
          </>
        )}
    </Pane>
  );
}

function Problems({ d, names }: { d: RouterUserDetail; names: Names }) {
  const t30 = d.totals.last30;
  const failed = d.failures.reduce((n, f) => n + f.requests, 0);
  const none = failed === 0 && t30.fallbacks === 0 && d.attemptFailures.length === 0;
  return (
    <Pane title="Problems" sub="The last 30 days." ruled>
      {none
        ? <p className="ad-o-p"><Mark level="ok" /> No failed request and no fallback in the last 30 days.</p>
        : (
          <>
            <ul className="ad-o-rows ad-u-probs">
              <li className="is-head">
                <span>Failed</span>
                <span className="ad-o-num">{failed === 0 ? 'None' : <>{num(failed)} of {num(t30.requests)} · {share(t30.requests ? failed / t30.requests : null)}</>}</span>
              </li>
              {d.failures.map(f => (
                <li key={f.cause} className="is-sub">
                  <span>{cause(f.cause)}<span className="ad-o-err">last {stamp(f.lastAt)}{f.lastError && <>: “{f.lastError}”</>}</span></span>
                  <span className="ad-o-num">{num(f.requests)}</span>
                </li>
              ))}
              <li className="is-head">
                <span>Answered by a fallback<span className="ad-o-hint">The first model failed and the next one answered</span></span>
                <span className="ad-o-num">{t30.fallbacks === 0 ? 'None' : num(t30.fallbacks)}</span>
              </li>
              {d.fallbacks.map(f => (
                <li key={`${f.from}/${f.to}`} className="is-sub">
                  <span>{modelName(names, f.from)} → {modelName(names, f.to)}</span>
                  <span className="ad-o-num">{num(f.requests)}</span>
                </li>
              ))}
            </ul>
            {d.attemptFailures.length > 0 && (
              <Fold summary={<>Recent failed attempts <span className="ad-o-count">the newest {num(d.attemptFailures.length)}, of any date, including ones a fallback then answered</span></>}>
                <ul className="ad-o-rows is-stack">
                  {d.attemptFailures.map(f => (
                    <li key={f.id}>
                      <span><b>{modelName(names, f.model)}</b> · {stamp(f.at)} · {cause(f.failureClass)}{f.status ? ` · status ${f.status}` : ''}</span>
                      {f.error && <span className="ad-o-err">{f.error}</span>}
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </>
        )}
    </Pane>
  );
}

function Overview({ d, names }: { d: RouterUserDetail; names: Names }) {
  const t30 = d.totals.last30;
  const modelRows = d.models.map(m => ({
    key: `${m.provider}/${m.model}`,
    name: <Model names={names} provider={m.provider} model={m.model} label={m.label} />,
    share: t30.requests ? m.requests / t30.requests : 0,
    figures: <><b>{num(m.requests)}</b> · {share(m.requests ? m.ok / m.requests : null)} answered · {secs(m.avgLatencyMs)} · {fine(m.cost)}</>,
  }));
  const stratTotal = d.strategies.reduce((n, s) => n + s.requests, 0);
  const stratRows = d.strategies.map(s => ({
    key: `${s.strategy}/${s.source}`,
    name: <span>{strategy(s.strategy)}{s.source && <span className="ad-o-hint">{SOURCE[s.source] ?? s.source}</span>}</span>,
    share: stratTotal ? s.requests / stratTotal : 0,
    figures: <b>{num(s.requests)}</b>,
  }));
  const askedTotal = d.asked.reduce((n, x) => n + x.requests, 0);
  return (
    <>
      <ChartPane title="Requests by day" sub="The last 30 days" dates={d.daily.map(x => x.date)} series={ROUTED} values={[d.daily.map(x => x.ok), d.daily.map(x => x.failed)]}>
        <DayColumns dates={d.daily.map(x => x.date)} series={ROUTED} values={[d.daily.map(x => x.ok), d.daily.map(x => x.failed)]} unit="requests" />
      </ChartPane>

      <div className="st-grid">
        <Pane title="Where its requests go" sub="Models that answered, the last 30 days: requests, share answered, average time and cost." ruled flush>
          <Bars rows={modelRows} empty="No requests in the last 30 days." />
        </Pane>
        <Pane title="How it routes" sub="The strategy that chose the model, the last 30 days." ruled flush delay={0.06}>
          <Bars rows={stratRows} empty="No requests in the last 30 days." />
          {d.asked.length > 0 && (
            <div className="ad-o-folds">
              <Fold summary={<>What the requests asked for <span className="ad-o-count">{num(d.asked.length)} {d.asked.length === 1 ? 'kind' : 'kinds'}</span></>}>
                <ul className="ad-o-rows">
                  {d.asked.map(x => (
                    <li key={x.asked}><span>{askedName(names, x.asked)} <code className="ad-code">{x.asked}</code></span><span className="ad-o-num">{num(x.requests)} · {share(askedTotal ? x.requests / askedTotal : null)}</span></li>
                  ))}
                </ul>
              </Fold>
            </div>
          )}
        </Pane>
      </div>

      <div className="st-grid">
        <Savings d={d} />
        <Problems d={d} names={names} />
      </div>

      <Pane title="Month by month" sub="The last 12 months." ruled flush>
        <div className="st-table-wrap">
          <table className="st-table">
            <thead><tr><th>Month</th><th className="is-num">Requests</th><th className="is-num">Answered</th><th className="is-num">Tokens</th><th className="is-num">Provider cost</th></tr></thead>
            <tbody>
              {d.monthly.length === 0 && <tr><td colSpan={5} className="ad-o-dim">No requests in the last 12 months.</td></tr>}
              {[...d.monthly].reverse().map(m => (
                <tr key={m.month}>
                  <td>{new Date(`${m.month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</td>
                  <td className="is-num">{num(m.requests)}</td>
                  <td className="is-num">{share(m.requests ? m.ok / m.requests : null)}</td>
                  <td className="is-num">{compact(m.tokens)}</td>
                  <td className="is-num">{fine(m.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Pane>
    </>
  );
}

/* ── Requests ──────────────────────────────────────────────────────────────────────────────── */

function RequestDetail({ r, names, projectName }: { r: RouterUserRequest; names: Names; projectName: Map<number, string> }) {
  const conv = r.conversation === 'new' ? 'A new conversation' : r.conversation === 'stayed' ? 'Continued a conversation on the same model' : r.conversation ? `Conversation: ${r.conversation}` : null;
  const turn = r.turnKind === 'tool_result' ? 'with a tool result' : r.turnKind === 'new_message' ? 'with a new message' : r.turnKind ? r.turnKind.replace(/_/g, ' ') : null;
  const tech = [
    `request #${r.id}`,
    r.scoresAgeH != null && `scores ${r.scoresAgeH} h old${r.scoresCurrent === 0 ? ' (not current)' : ''}`,
    r.pickCause && `pick: ${r.pickCause}${r.pickPrev ? ` (before: ${r.pickPrev})` : ''}`,
    r.requestKind && `kind: ${r.requestKind}`,
    r.category && `prompt: ${[r.category, r.language, r.complexity].filter(Boolean).join(', ')}`,
    r.promptStored ? 'prompt stored (never shown here)' : null,
    r.switching && `switching: ${r.switching}`,
    r.switchedFrom && `switched from ${r.switchedFrom}`,
    r.replySignal && `reply: ${r.replySignal}`,
    r.switchCostEst != null && `switch cost ${fine(r.switchCostEst)}`,
    r.benchmark && `benchmark ${r.benchmark}`,
    r.keySource && `provider key: ${r.keySource}`,
    r.rating != null && `rated ${r.rating}`,
  ].filter(Boolean).join(' · ');
  return (
    <div className="ad-u-detail">
      {r.reason && <p className="ad-o-p"><b>Why this model:</b> {r.reason}{r.reason.length >= 600 ? '…' : ''}</p>}
      <dl className="ad-o-kv">
        <div><dt>Asked for</dt><dd>{askedName(names, r.asked)}{r.strategy && <span className="ad-o-dim"> · strategy {strategy(r.strategy)}{r.strategySource ? `, ${SOURCE[r.strategySource] ?? r.strategySource}` : ''}</span>}</dd></div>
        <div><dt>Result</dt><dd>{r.success ? 'Answered' : <span className="ad-o-bad">{cause(r.failureClass)}</span>}{r.usedFallback ? <> · by a fallback, after {modelName(names, r.fallbackFrom)} failed</> : null}{r.attempts && r.attempts > 1 ? ` · ${r.attempts} attempts` : ''}{r.error && <span className="ad-o-err">“{r.error}”</span>}</dd></div>
        <div><dt>Tokens</dt><dd>{num(r.tokensIn ?? 0)} in{r.cacheRead ? ` (${num(r.cacheRead)} from the cache)` : ''} · {num(r.tokensOut ?? 0)} out{r.cacheWrite ? ` · ${num(r.cacheWrite)} written to the cache` : ''}</dd></div>
        <div><dt>Cost</dt><dd>{fine(r.cost)}</dd></div>
        <div><dt>Time</dt><dd>{secs(r.latencyMs)} in all · first byte {secs(r.ttfbMs)} · choosing the model {r.routingMs == null ? '—' : `${num(r.routingMs)} ms`}</dd></div>
        {(conv || turn) && <div><dt>Conversation</dt><dd>{[conv, turn].filter(Boolean).join(', ')}</dd></div>}
        <div><dt>API key</dt><dd>{r.keyName ?? 'Unnamed'}{r.keyPrefix && <span className="ad-o-dim"> · {r.keyPrefix}…</span>}</dd></div>
        {r.projectId && <div><dt>Project</dt><dd>{projectName.get(r.projectId) ?? `#${r.projectId}`}</dd></div>}
      </dl>
      {tech && <p className="ad-o-tech">{tech}</p>}
    </div>
  );
}

function Requests({ d, names, projectName, recent, next, more, onOlder }: {
  d: RouterUserDetail; names: Names; projectName: Map<number, string>;
  recent: RouterUserRequest[]; next: number | null; more: boolean; onOlder: () => void;
}) {
  const [show, setShow] = useState<'all' | 'failed' | 'fallback'>('all');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const list = recent.filter(r => show === 'all' || (show === 'failed' ? !r.success : !!r.usedFallback));
  const toggle = (id: number) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const failedN = recent.filter(r => !r.success).length;
  const fbN = recent.filter(r => r.usedFallback).length;
  return (
    <Pane
      title="Requests"
      sub={`Newest first: ${num(recent.length)} of ${num(d.totals.all.requests)}. Open one to see why that model was chosen and every detail recorded.`}
      actions={
        <div className="st-seg" role="group" aria-label="Which requests">
          <button type="button" aria-pressed={show === 'all'} onClick={() => setShow('all')}>All</button>
          <button type="button" aria-pressed={show === 'failed'} onClick={() => setShow('failed')}>Failed · {failedN}</button>
          <button type="button" aria-pressed={show === 'fallback'} onClick={() => setShow('fallback')}>Fallback · {fbN}</button>
        </div>
      }
      ruled flush
    >
      <ul className="ad-u-reqs">
        {list.length === 0 && <li className="ad-u-none">{show === 'all' ? 'No requests.' : 'None among the requests shown.'}</li>}
        {list.map(r => {
          const isOpen = open.has(r.id);
          return (
            <li key={r.id} className={isOpen ? 'is-open' : undefined}>
              <button type="button" className="ad-u-req" aria-expanded={isOpen} onClick={() => toggle(r.id)}>
                <span className="ad-u-req-when" title={fullDate(r.at)}>{stamp(r.at)}</span>
                <span className="ad-u-req-model">
                  <Model names={names} provider={r.provider} model={r.model} label={r.label} />
                  <span className="ad-o-hint">{askedName(names, r.asked)}</span>
                </span>
                <span className="ad-u-req-res">
                  {r.success ? <Tag tone="good">Answered</Tag> : <Tag tone="bad">{cause(r.failureClass)}</Tag>}
                  {r.usedFallback ? <Tag tone="warn">Fallback</Tag> : null}
                </span>
                <span className="ad-u-req-fig">{compact(r.tokensIn ?? 0)} in · {compact(r.tokensOut ?? 0)} out</span>
                <span className="ad-u-req-fig">{fine(r.cost)}</span>
                <span className="ad-u-req-fig">{secs(r.latencyMs)}</span>
              </button>
              {isOpen && <RequestDetail r={r} names={names} projectName={projectName} />}
            </li>
          );
        })}
      </ul>
      {next && (
        <div className="ad-o-pad ad-u-more">
          <button type="button" className="st-btn" onClick={onOlder} disabled={more}>{more ? 'Loading…' : 'Show 100 older requests'}</button>
        </div>
      )}
    </Pane>
  );
}

/* ── Setup ─────────────────────────────────────────────────────────────────────────────────── */

function Setup({ data, names, projectName }: { data: AdminRouterUser; names: Names; projectName: Map<number, string> }) {
  const { detail: d, account: a, allowance: al, workspaces, projects } = data;
  const unlimited = isUnlimited(al.limit);
  const prefs = d.preferences ? Object.entries(d.preferences).filter(([k]) => k !== 'updatedAt' && k !== 'listedSeenAt') : [];
  const t30 = d.totals.last30;
  return (
    <>
      <div className="st-grid">
        <Pane title="Account" ruled>
          <dl className="ad-o-kv">
            <div><dt>Email</dt><dd>{a?.email ?? '—'}</dd></div>
            <div><dt>Name</dt><dd>{a?.name || <span className="ad-o-dim">Not given</span>}</dd></div>
            <div><dt>Signed up</dt><dd>{a ? <>{fullDate(a.createdAt)} with {METHOD_LABEL[a.method] ?? a.method}{a.verified ? '' : <span className="ad-o-bad"> · email not confirmed</span>}</> : '—'}</dd></div>
            <div><dt>Plan</dt><dd>{a ? <>{planLabel(a.plan)} {a.plan !== 'free' && <StatusPill status={a.status} />}</> : '—'}{a && al.plan !== a.plan && <span className="ad-o-dim"> · allowance from a workspace: {planLabel(al.plan)}</span>}</dd></div>
            <div><dt>Allowance</dt><dd>{unlimited ? 'No limit' : `${num(al.limit)} answered requests a month`}{al.credits > 0 && ` + ${num(al.credits)} prepaid`}</dd></div>
            {a?.lastPaymentAt && <div><dt>Last payment</dt><dd>{fullDate(a.lastPaymentAt)}</dd></div>}
            {a?.trialEndsAt && <div><dt>Trial ends</dt><dd>{fullDate(a.trialEndsAt)}</dd></div>}
            {a?.endsAt && <div><dt>Plan ends</dt><dd>{fullDate(a.endsAt)}</dd></div>}
            {(a?.stripeCustomerId || a?.stripeSubscriptionId) && (
              <div><dt>Stripe</dt><dd className="ad-u-links">
                {a.stripeCustomerId && <ExternalLink href={stripeUrl('customers', a.stripeCustomerId)}>Customer</ExternalLink>}
                {a.stripeSubscriptionId && <ExternalLink href={stripeUrl('subscriptions', a.stripeSubscriptionId)}>Subscription</ExternalLink>}
              </dd></div>
            )}
            <div><dt>Workspaces</dt><dd>{workspaces.length ? workspaces.map(w => `${w.name} (${w.owner ? 'owner' : w.role}${w.plan ? `, ${w.plan}` : ''}${w.active ? '' : ', inactive'})`).join(' · ') : <span className="ad-o-dim">None</span>}</dd></div>
            <div><dt>Projects</dt><dd>{projects.length ? projects.map(p => `${p.name}${p.role ? ` (${p.role})` : ''}`).join(' · ') : <span className="ad-o-dim">None</span>}</dd></div>
            <div><dt>Account number</dt><dd>{d.userId}{a && a.role !== 'user' ? ` · role ${a.role}` : ''}</dd></div>
          </dl>
        </Pane>

        <Pane title="Router settings" sub={!d.preferences ? 'Never saved: the defaults apply' : d.preferences.updatedAt ? `Last saved ${stamp(String(d.preferences.updatedAt))}` : 'Their saved settings'} ruled delay={0.06}>
          {prefs.length === 0
            ? <p className="ad-o-p is-dim">No saved settings.</p>
            : <dl className="ad-o-kv">{prefs.map(([k, v]) => <div key={k}><dt>{PREF_LABEL[k] ?? k}</dt><dd>{prefValue(k, v)}</dd></div>)}</dl>}
        </Pane>
      </div>

      <div className="st-grid">
        <Pane title="Provider keys" sub="Their own keys to each provider; the keys themselves are never shown." ruled flush>
          <ul className="ad-u-keys">
            {d.providerKeys.length === 0 && <li className="ad-u-none">No provider key saved.</li>}
            {d.providerKeys.map(k => (
              <li key={k.id}>
                <span className="ad-model"><ProviderMark provider={k.provider} /><b>{PROVIDER_NAME[k.provider] ?? k.provider}</b>{k.alias && <span className="ad-o-dim">{k.alias}</span>}</span>
                <span>{!k.active ? <Tag tone="line">Off</Tag> : k.validationError ? <Tag tone="bad">Fails</Tag> : <Tag tone="good">Works</Tag>}</span>
                <span className="ad-o-dim ad-u-keys-meta">checked {stamp(k.lastValidatedAt)} · added {day(k.createdAt)}</span>
                {k.validationError && <span className="ad-o-err ad-u-keys-err">“{k.validationError}”</span>}
              </li>
            ))}
          </ul>
        </Pane>

        <Pane title="API keys" sub="The keys they call the router with." ruled flush delay={0.06}>
          <ul className="ad-u-keys">
            {d.apiKeys.length === 0 && <li className="ad-u-none">No API key.</li>}
            {d.apiKeys.map(k => {
              const expired = !!k.expiresAt && Date.parse(k.expiresAt) < Date.now();
              return (
                <li key={k.id}>
                  <span className="ad-u-keyname"><b>{k.name || 'Unnamed key'}</b><span className="ad-o-dim">{k.prefix}…{k.projectId ? ` · ${projectName.get(k.projectId) ?? `project #${k.projectId}`}` : ''}</span></span>
                  <span>{k.revoked ? <Tag tone="line">Revoked</Tag> : expired ? <Tag tone="warn">Expired</Tag> : <Tag tone="good">Active</Tag>}</span>
                  <span className="ad-o-dim ad-u-keys-meta">
                    {k.requests === 0 ? 'never used' : <>{num(k.requests30)} requests in 30 days · {num(k.requests)} in all · last {stamp(k.lastAt ?? k.lastUsedAt)}</>}
                    {k.budgetLimitMonthly ? <> · budget {fine(k.currentMonthSpend ?? 0)} of {fine(k.budgetLimitMonthly)} this month{k.budgetHardLimit ? ', a hard limit' : ''}</> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </Pane>
      </div>

      <Pane title="More details" sub="Rarer records, kept here for when you need them." ruled flush>
        <div className="ad-o-folds">
          <Fold summary="Usage records">
            <dl className="ad-o-kv">
              <div><dt>All time</dt><dd>{num(d.totals.all.requests)} requests · {compact(d.totals.all.tokensIn)} tokens in, {compact(d.totals.all.tokensOut)} out · {fine(d.totals.all.cost)} provider cost</dd></div>
              <div><dt>Prompt cache, 30 days</dt><dd>{compact(t30.cacheRead)} tokens read from it · {compact(t30.cacheWrite)} written</dd></div>
              <div><dt>Long replies, 30 days</dt><dd>{num(t30.longReplies)} over 24,000 tokens</dd></div>
              <div><dt>Speed, 30 days</dt><dd>median {secs(d.speed30.p50LatencyMs)} · slowest 5% over {secs(d.speed30.p95LatencyMs)} · slowest {secs(d.speed30.slowest)} · first byte {secs(d.speed30.p50TtfbMs)}</dd></div>
              <div><dt>Kinds of prompt</dt><dd>{d.categories.length ? d.categories.map(c => `${(c.category ?? 'unclassified').replace(/_/g, ' ')} ${num(c.requests)}`).join(' · ') : '—'}</dd></div>
              <div><dt>Projects, 30 days</dt><dd>{d.projects.some(p => p.projectId) ? d.projects.filter(p => p.projectId).map(p => `${projectName.get(p.projectId!) ?? `#${p.projectId}`} ${num(p.requests)}`).join(' · ') : 'Personal requests only'}</dd></div>
              <div><dt>Ratings</dt><dd>{num(d.totals.all.rated)} requests rated</dd></div>
            </dl>
          </Fold>
          <Fold summary="Conversations">
            <ul className="ad-o-rows">
              {d.conversations.length === 0 && <li><span className="ad-o-dim">None recorded.</span></li>}
              {d.conversations.map(c => (
                <li key={`${c.conversation}/${c.turnKind}/${c.switching}`}>
                  <span>{c.conversation === 'new' ? 'New conversation' : c.conversation === 'stayed' ? 'Stayed on the same model' : c.conversation ?? 'Not tracked'}{c.turnKind && <span className="ad-o-dim">, {c.turnKind === 'tool_result' ? 'a tool result' : c.turnKind === 'new_message' ? 'a new message' : c.turnKind.replace(/_/g, ' ')}</span>}</span>
                  <span className="ad-o-num">{num(c.requests)}</span>
                </li>
              ))}
            </ul>
          </Fold>
          <Fold summary="Remembered picks and comparisons">
            <dl className="ad-o-kv">
              {d.picks.map(p => <div key={`${p.scope}/${p.strategy}/${p.tieBreak}`}><dt>{strategy(p.strategy)}{p.tieBreak ? `, ${(TIE[p.tieBreak] ?? p.tieBreak).toLowerCase()}` : ''}</dt><dd>{modelName(names, p.model)} · kept since {stamp(p.pickedAt)}</dd></div>)}
              {d.picks.length === 0 && <div><dt>Picks</dt><dd>None remembered</dd></div>}
              <div><dt>Compared per request</dt><dd>{num(d.shadow.last30)} in 30 days, {num(d.shadow.differs30)} of which would have gone to another model</dd></div>
              <div><dt>Tool calls remembered</dt><dd>{num(d.toolTurns.total)}{d.toolTurns.total > 0 && ` · ${num(d.toolTurns.native)} native · last ${stamp(d.toolTurns.lastAt)}`}</dd></div>
              <div><dt>Stored prompts</dt><dd>{num(d.promptAccess.views)} viewed and {num(d.promptAccess.deletes)} deleted by them{d.promptAccess.lastAt && ` · last ${stamp(d.promptAccess.lastAt)}`}</dd></div>
            </dl>
          </Fold>
          <Fold summary={<>Budget alerts <span className="ad-o-count">{num(d.budgetAlerts.length)}</span></>}>
            <ul className="ad-o-rows">
              {d.budgetAlerts.length === 0 && <li><span className="ad-o-dim">None.</span></li>}
              {d.budgetAlerts.map(b => (
                <li key={b.id}>
                  <span>{stamp(b.at)} · {String(b.type).replace(/_/g, ' ')}{b.thresholdPct != null && ` at ${b.thresholdPct}%`}{b.acknowledged ? '' : <span className="ad-o-dim"> · not opened</span>}</span>
                  <span className="ad-o-num">{fine(b.spent)} of {fine(b.budgetLimit)}</span>
                </li>
              ))}
            </ul>
          </Fold>
        </div>
      </Pane>
    </>
  );
}

/* ── The page ──────────────────────────────────────────────────────────────────────────────── */

export default function RouterUserPage({ userId }: { userId: string }) {
  const [state, setState] = useState<Load>('loading');
  const [data, setData] = useState<AdminRouterUser | null>(null);
  const [error, setError] = useState('');
  const [recent, setRecent] = useState<RouterUserRequest[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const names = useModelNames();

  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (TABS.some(([k]) => k === h)) setTab(h as Tab); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const pick = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, '', `#${t}`);
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/router-user/${encodeURIComponent(userId)}`, { cache: 'no-store' });
      if (r.status === 401) { setState('signin'); return; }
      if (r.status === 403) { setState('forbidden'); return; }
      if (r.status === 400) { setState('missing'); return; }
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) { setError(j?.error || `The account did not load (${r.status}).`); setState(s => (s === 'ok' ? s : 'error')); return; }
      setData(j.data);
      setRecent(j.data.detail.recent);
      setNext(j.data.detail.nextBefore);
      setError('');
      setState('ok');
    } catch {
      setError('Could not reach the server.');
      setState(s => (s === 'ok' ? s : 'error'));
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const older = async () => {
    if (!next) return;
    setMore(true);
    try {
      const r = await fetch(`/api/admin/router-user/${encodeURIComponent(userId)}?before=${next}&limit=100`, { cache: 'no-store' });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.success) {
        setRecent(list => list.concat(j.data.detail.recent));
        setNext(j.data.detail.nextBefore);
      } else setError(j?.error || `Older requests did not load (${r.status}).`);
    } catch {
      setError('Could not reach the server.');
    } finally {
      setMore(false);
    }
  };

  const projectName = useMemo(() => new Map((data?.projects ?? []).map(p => [p.projectId, p.name])), [data]);

  const back = <Link href="/admin#router" className="st-btn is-quiet">Back to Smart Router</Link>;

  if (state === 'loading') return <div data-page-loading><Loader label="Loading the account" minHeight={420} /></div>;
  if (state !== 'ok' || !data) {
    return (
      <>
        <PageHead kicker="Admin · Smart Router" title="Smart Router account" actions={back} />
        <div className="st-body">
          {state === 'signin' && <Empty title="Sign in to see this page" actions={<Link href={`/auth/signin?callbackUrl=${encodeURIComponent(`/admin/router/${userId}`)}`} className="st-btn is-primary">Sign in</Link>} />}
          {state === 'forbidden' && <Empty title="This page is for administrators only">Your account does not have the admin role.</Empty>}
          {state === 'missing' && <Empty title="No such account">The address does not name an account.</Empty>}
          {state === 'error' && <Note tone="bad" title="The account did not load">{error} <button type="button" className="st-more ad-linkbtn" onClick={() => { setState('loading'); load(); }}>Try again</button></Note>}
        </div>
      </>
    );
  }

  const { detail: d, account: a, allowance: al } = data;
  const t30 = d.totals.last30;
  const ta = d.totals.all;
  const unlimited = isUnlimited(al.limit);
  const wall = a ? wallLabel(a) : null;
  const sv = savingsOf(d);
  const answered30 = t30.requests ? t30.ok / t30.requests : null;

  return (
    <>
      <PageHead
        kicker="Admin · Smart Router"
        title={a?.email ?? `Account ${d.userId} (deleted)`}
        lead={a
          ? <>{planLabel(a.plan)}{a.plan !== 'free' && <> <StatusPill status={a.status} /></>}{wall && <> <Tag tone="warn" title={wall.note}>{wall.tag}</Tag></>}{a.internal && <> <Tag tone="line">Internal</Tag></>} · customer since {day(a.createdAt)} · {ta.lastAt ? <>last request {stamp(ta.lastAt)}</> : 'no request yet'}</>
          : 'The account no longer exists; its router records remain.'}
        actions={<>
          <button type="button" className="st-btn" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</button>
          {back}
        </>}
      />

      <div className="st-body">
        <div className="ad-panel">
          {error && <Note tone="bad" title="The last refresh failed">{error} What you see is from {fullDate(d.generatedAt)}.</Note>}

          <Stats columns={4}>
            <Stat
              value={num(al.used)}
              unit={unlimited ? undefined : `of ${compact(al.limit)}`}
              label="Requests this month"
              sub={unlimited ? `${planLabel(al.plan)}: no limit` : <><Meter used={al.used} limit={al.limit} /><span className="ad-u-meter-sub">{al.remaining === null ? 'No limit' : `${num(al.remaining)} left`}{al.credits > 0 ? `, ${num(al.credits)} prepaid included` : ''}</span></>}
              tone="accent"
            />
            <Stat value={share(answered30)} label="Answered, last 30 days" sub={t30.requests ? `${num(t30.ok)} of ${num(t30.requests)} requests` : 'No requests in 30 days'} />
            <Stat
              value={sv && sv.all.requests > 0 ? fine(sv.all.saved) : '—'}
              label="Saved so far"
              sub={!sv ? 'Not reported yet' : sv.all.requests === 0 ? 'No routed request to compare yet' : sv.all.pct !== null ? `${pctText(Math.abs(sv.all.pct))} ${sv.all.pct >= 0 ? 'less' : 'more'} than the top-scoring model` : ''}
              tone={sv && sv.all.saved > 0 ? 'good' : undefined}
            />
            <Stat value={fine(t30.cost)} label="Provider cost, 30 days" sub="Paid by them to their providers" />
          </Stats>

          <Notes data={data} />

          <div className="ad-u-tabs">
            <div className="st-seg" role="tablist" aria-label="Sections">
              {TABS.map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => pick(k)}>
                  {label}{k === 'requests' ? ` · ${compact(ta.requests)}` : ''}
                </button>
              ))}
            </div>
            <span className="ad-u-tabs-meta">Read {stamp(d.generatedAt)} · prompts are never shown here</span>
          </div>

          {tab === 'overview' && <Overview d={d} names={names} />}
          {tab === 'requests' && <Requests d={d} names={names} projectName={projectName} recent={recent} next={next} more={more} onOlder={older} />}
          {tab === 'setup' && <Setup data={data} names={names} projectName={projectName} />}
        </div>
      </div>
    </>
  );
}
