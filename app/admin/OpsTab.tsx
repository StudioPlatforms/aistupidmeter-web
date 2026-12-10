'use client';

/**
 * The Operations tab, answer first: is everything all right, what changed lately, and what is coming.
 * It opens with a status list in plain words (live version, Smart Router since the last switch change,
 * prices, provider changes, switches); each line jumps to its section. The sections compare rates, not
 * counts over windows of different length, and keep codes, file lists, check folders and notes inside
 * each item's details. Read-only: labels and descriptions come from the API (/api/admin/ops).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pane, Tag, Note, Loader, ProviderMark } from '@/components/studio';
import type { AdminOps, OpsProof, OpsRecheck, OpsRelease, OpsSwitch, OpsUpcoming, OpsWindow } from '@/lib/admin-types';
import { Fold, Mark, type Level } from './bits';
import { clock, fine, fullDate, num, secs, share, stamp as when, FAILURE_CAUSE as CAUSE } from './format';
const inDays = (n: number) => (n > 1 ? `in ${n} days` : n === 1 ? 'tomorrow' : n === 0 ? 'today' : `${-n} ${n === -1 ? 'day' : 'days'} ago`);
const ownerSaid = (by: string | null | undefined) => !!by && /^owner\b/i.test(by);
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A switch's value in words: On, Off, Not set, or the value itself. */
function valueText(v: string | null | undefined): string {
  if (v == null) return '—';
  if (v === '') return 'Not set';
  if (v === 'on' || v === 'off') return v === 'on' ? 'On' : 'Off';
  return /^[a-z][a-z]/.test(v) ? v.charAt(0).toUpperCase() + v.slice(1) : v;
}

/**
 * A release's description in a few words, and the request it answered. Descriptions open with
 * "R12 (who, when: 'the owner's words'): what it does, ..." — the summary is the first clause after
 * that opening; anything else falls back to the first clause of the text.
 */
function releaseText(desc: string | null): { summary: string | null; asked: string | null } {
  if (!desc) return { summary: null, asked: null };
  let s = desc.trim();
  let asked: string | null = null;
  const open = s.match(/^[A-Z][\w-]*\s*\(/);
  if (open) {
    let depth = 0;
    let i = open[0].length - 1;
    for (; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')' && --depth === 0) break;
    }
    const inner = s.slice(open[0].length, i);
    const q = inner.match(/:\s*'([\s\S]+)'\s*$/);
    asked = q ? q[1].replace(/\s+/g, ' ').trim() : null;
    s = s.slice(i + 1).replace(/^\s*:\s*/, '');
  } else {
    s = s.replace(/^[A-Z][\w-]*\s*:\s*/, '');
  }
  const cut = s.search(/[.;:]\s|,\s|\s\(/);
  let summary = (cut > 0 ? s.slice(0, cut) : s).trim();
  if (summary.length > 120) summary = `${summary.slice(0, 117).trimEnd()}…`;
  return { summary: summary ? summary.charAt(0).toUpperCase() + summary.slice(1) : null, asked };
}

/* ── The status list ─────────────────────────────────────────────────────────────────────────── */

interface Line { id: string; label: string; level: Level; text: ReactNode }

function jump(id: string) {
  document.getElementById(`ops-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function lines(ops: AdminOps): Line[] {
  const out: Line[] = [];
  const live = ops.releases.live;
  const rc = live ? ops.releases.rechecks.find(r => r.release === live.id) : undefined;

  if (!live) {
    out.push({ id: 'changes', label: 'Live version', level: 'bad', text: 'The live version could not be read.' });
  } else {
    const check = rc?.state === 'passed' ? ' and passed its one-hour check'
      : rc?.state === 'failed' ? '. Its one-hour check failed'
      : rc?.state === 'scheduled' ? `. Its one-hour check runs ${rc.next ? `at ${clock(rc.next)}` : 'within the hour'}`
      : '';
    out.push({ id: 'changes', label: 'Live version', level: rc?.state === 'failed' ? 'bad' : 'ok', text: <>{live.id} has been live since {when(live.liveAt)}{check}.</> });
  }

  const h = ops.health;
  if (!h.since || !h.after || !h.before) {
    out.push({ id: 'health', label: 'Smart Router', level: 'info', text: 'No switch has been changed by hand yet, so there is nothing to compare.' });
  } else if (h.after.requests === 0) {
    out.push({ id: 'health', label: 'Smart Router', level: 'info', text: <>No request since the last change ({when(h.since)}). The last one was {when(h.lastRequestAt)}.</> });
  } else {
    const a = h.after.ok / h.after.requests;
    const b = h.before.requests ? h.before.ok / h.before.requests : null;
    const drop = b == null ? 0 : b - a;
    const odd = h.after.outputLimitRefusals + h.after.slow;
    const oddText = [
      h.after.outputLimitRefusals > 0 && `${num(h.after.outputLimitRefusals)} refused over the output limit`,
      h.after.slow > 0 && `${num(h.after.slow)} took close to the time limit`,
    ].filter(Boolean).join(' and ');
    const level: Level = drop >= 0.05 && h.after.requests >= 30 ? 'bad' : (drop >= 0.01 && h.after.requests >= 30) || odd > 0 ? 'warn' : 'ok';
    out.push({
      id: 'health', label: 'Smart Router', level,
      text: <>{share(a)} of {num(h.after.requests)} requests answered since the last change{b != null && <> (the week before: {share(b)})</>}{oddText && <>; {oddText}</>}.</>,
    });
  }

  const differ = ops.prices.models.filter(m => m.differs);
  out.push(differ.length
    ? { id: 'prices', label: 'Prices', level: 'bad', text: <>The router and the website disagree on {differ.length === 1 ? 'one model' : `${differ.length} models`}: {differ.map(m => m.name).join(', ')}.</> }
    : { id: 'prices', label: 'Prices', level: 'ok', text: <>The router and the website agree on all {num(ops.prices.models.length)} model prices.</> });

  const soon = ops.upcoming.filter(u => u.daysLeft >= -3).sort((x, y) => x.daysLeft - y.daysLeft);
  if (!soon.length) {
    out.push({ id: 'upcoming', label: 'Provider changes', level: 'ok', text: 'Nothing announced that touches a model we route.' });
  } else {
    const n = soon[0];
    out.push({
      id: 'upcoming', label: 'Provider changes',
      level: n.daysLeft <= 0 ? 'bad' : n.daysLeft <= 3 ? 'warn' : 'info',
      text: <>{nameOf(ops, n)}: a change {inDays(n.daysLeft)} ({dayOf(n.date)}){soon.length > 1 && <>, and {soon.length - 1} more after it</>}.</>,
    });
  }

  const wrong = ops.switches.filter(s => s.inForce !== null && s.inForce !== s.value);
  const moved = ops.switches.filter(s => s.safe !== null && s.value !== s.safe).length;
  out.push(wrong.length
    ? { id: 'switches', label: 'Switches', level: 'bad', text: <>The server applies another value than the one set for {wrong.map(s => s.label).join(', ')}.</> }
    : {
      id: 'switches', label: 'Switches', level: 'ok',
      text: <>{num(ops.switches.length)} switches; {moved === 0 ? 'all at their safe setting' : `${num(moved)} set away from their safe setting`}.{h.since && <> Last change {when(h.since)}{h.change.some(c => ownerSaid(c.by)) ? ', by you' : ''}.</>}</>,
    });
  return out;
}

const dayOf = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function nameOf(ops: AdminOps, u: OpsUpcoming): string {
  return ops.prices.models.find(m => m.model === u.model)?.name ?? u.model;
}

function Status({ ops, onRead, reading }: { ops: AdminOps; onRead: () => void; reading: boolean }) {
  const list = lines(ops);
  const bad = list.filter(l => l.level === 'bad').length;
  const warn = list.filter(l => l.level === 'warn').length;
  const level: Level = bad ? 'bad' : warn ? 'warn' : 'ok';
  const headline = bad ? (bad === 1 ? 'One thing needs your attention' : `${bad} things need your attention`)
    : warn ? (warn === 1 ? 'One thing to keep an eye on' : `${warn} things to keep an eye on`)
    : 'Everything looks normal';
  return (
    <section className={`ad-o-status is-${level}`} aria-label="Status">
      <div className="ad-o-status-head">
        <Mark level={level} big />
        <div>
          <h2>{headline}</h2>
          <p>
            Checked {when(ops.generatedAt)}.{' '}
            <button type="button" className="ad-o-link" onClick={onRead} disabled={reading}>{reading ? 'Checking…' : 'Check again'}</button>
          </p>
        </div>
      </div>
      <ul className="ad-o-lines">
        {list.map(l => (
          <li key={l.id}>
            <Mark level={l.level} />
            <b>{l.label}</b>
            <span>{l.text}</span>
            <button type="button" className="ad-o-link ad-o-see" onClick={() => jump(l.id)}>See</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Smart Router since the last change ──────────────────────────────────────────────────────── */

type Better = 'up' | 'down';

interface Measure { label: string; hint?: string; a: number | null; b: number | null; fmt: (n: number) => string; better?: Better; kind: 'rate' | 'time' | 'money' | 'count' }

/** Better, worse or about the same: a rate must move by half a point, a time or cost by 15%, on 30 requests or more. */
function verdict(m: Measure, enough: boolean): 'better' | 'worse' | null {
  if (!m.better || !enough || m.a == null || m.b == null) return null;
  const diff = m.a - m.b;
  const big = m.kind === 'rate' ? Math.abs(diff) >= 0.005 : m.b === 0 ? m.a !== 0 : Math.abs(diff) / Math.abs(m.b) >= 0.15;
  if (!big) return null;
  return (diff > 0) === (m.better === 'up') ? 'better' : 'worse';
}

function Health({ ops }: { ops: AdminOps }) {
  const h = ops.health;
  const label = new Map(ops.switches.map(s => [s.name, s.label]));
  if (!h.since || !h.after || !h.before) {
    return (
      <Pane title="Smart Router since the last change" ruled>
        <p className="ad-o-p">No switch has been changed by hand yet, so there is nothing to compare.</p>
      </Pane>
    );
  }
  const a: OpsWindow = h.after;
  const b: OpsWindow = h.before;
  const per = (w: OpsWindow, n: number) => (w.requests ? n / w.requests : null);
  const long = num(h.thresholds.longReplyTokens);
  const slow = Math.round(h.thresholds.slowMs / 1000);
  const rows: Measure[] = [
    { label: 'Requests', a: a.requests, b: b.requests, fmt: num, kind: 'count' },
    { label: 'Answered', a: per(a, a.ok), b: per(b, b.ok), fmt: n => share(n), better: 'up', kind: 'rate' },
    { label: 'Answered by a fallback model', hint: 'The first model failed and the next one answered', a: per(a, a.fallbacks), b: per(b, b.fallbacks), fmt: n => share(n), better: 'down', kind: 'rate' },
    { label: 'Average answer time', a: a.avgLatencyMs, b: b.avgLatencyMs, fmt: secs, better: 'down', kind: 'time' },
    { label: 'Slowest 5% took over', a: a.p95LatencyMs, b: b.p95LatencyMs, fmt: secs, better: 'down', kind: 'time' },
    { label: `Took ${slow} s or more`, hint: 'Close to the time limit', a: per(a, a.slow), b: per(b, b.slow), fmt: n => share(n), better: 'down', kind: 'rate' },
    { label: 'Refused over the output limit', a: per(a, a.outputLimitRefusals), b: per(b, b.outputLimitRefusals), fmt: n => share(n), better: 'down', kind: 'rate' },
    { label: `Replies over ${long} tokens`, a: per(a, a.longReplies), b: per(b, b.longReplies), fmt: n => share(n), kind: 'rate' },
    { label: 'Provider cost per answer', a: a.ok ? a.cost / a.ok : null, b: b.ok ? b.cost / b.ok : null, fmt: fine, better: 'down', kind: 'money' },
  ];
  const enough = a.requests >= 30;
  const causes = Array.from(new Set([...a.failures.map(f => f.cause), ...b.failures.map(f => f.cause)]));
  const of = (w: OpsWindow, c: string) => w.failures.find(f => f.cause === c)?.requests ?? 0;
  const byYou = h.change.some(c => ownerSaid(c.by));

  return (
    <Pane
      title="Smart Router since the last change"
      sub={<>
        {cap(when(h.since))}{byYou ? ', you' : ''} set {h.change.map((c, i) => (
          <span key={c.name}>{i > 0 && (i === h.change.length - 1 ? ' and ' : ', ')}<b>{label.get(c.name) ?? c.name}</b> to {valueText(c.value).toLowerCase()}</span>
        ))}. All requests since then, beside the 7 days before.
      </>}
      ruled flush
    >
      {a.requests === 0 && (
        <div className="ad-o-pad">
          <Note title="No request has been routed since the change">
            The last request was {when(h.lastRequestAt)}. Until the next ones arrive, here is the week before the change on its own.
          </Note>
        </div>
      )}
      {a.requests > 0 && !enough && (
        <div className="ad-o-pad"><p className="ad-o-p is-dim">Only {num(a.requests)} {a.requests === 1 ? 'request' : 'requests'} so far: too few to call anything better or worse.</p></div>
      )}
      <div className="st-table-wrap">
        <table className="st-table ad-o-cmp">
          <thead>
            {a.requests === 0
              ? <tr><th>Measure</th><th className="is-num">7 days before the change</th></tr>
              : <tr><th>Measure</th><th className="is-num">Since the change</th><th className="is-num">7 days before</th><th className="ad-o-col-v">Change</th></tr>}
          </thead>
          <tbody>
            {rows.map(m => {
              const v = verdict(m, enough);
              return (
                <tr key={m.label}>
                  <td>{m.label}{m.hint && <span className="ad-o-hint">{m.hint}</span>}</td>
                  {a.requests > 0 && <td className="is-num">{m.a == null ? '—' : m.fmt(m.a)}</td>}
                  <td className={`is-num${a.requests > 0 ? ' is-dim' : ''}`}>{m.b == null ? '—' : m.fmt(m.b)}</td>
                  {a.requests > 0 && <td className="ad-o-col-v">{v ? <span className={`ad-o-v is-${v}`}>{v === 'better' ? 'Better' : 'Worse'}</span> : <span className="ad-o-v">—</span>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="ad-o-folds">
        {causes.length > 0 && (
          <Fold summary={<>Why requests failed <span className="ad-o-count">{num(a.failed)} since · {num(b.failed)} the week before</span></>}>
            <ul className="ad-o-rows">
              {causes.map(c => (
                <li key={c}><span>{CAUSE[c] ?? c}</span><span className="ad-o-num">{num(of(a, c))} since</span><span className="ad-o-num is-dim">{num(of(b, c))} before</span></li>
              ))}
            </ul>
          </Fold>
        )}
        {h.models.length > 0 && (
          <Fold summary={<>By model since the change <span className="ad-o-count">{num(h.models.length)} {h.models.length === 1 ? 'model' : 'models'}</span></>}>
            <div className="st-table-wrap">
              <table className="st-table">
                <thead><tr><th>Model</th><th className="is-num">Requests</th><th className="is-num">Answered</th><th className="is-num">Average time</th><th className="is-num">Average cost</th><th className="is-num">Longest reply</th></tr></thead>
                <tbody>
                  {h.models.map(m => (
                    <tr key={`${m.provider}/${m.model}`}>
                      <td><span className="ad-model"><ProviderMark provider={m.provider} />{m.label ?? m.model}</span></td>
                      <td className="is-num">{num(m.requests)}</td>
                      <td className="is-num">{share(m.requests ? m.ok / m.requests : null)}</td>
                      <td className="is-num">{secs(m.avgLatencyMs)}</td>
                      <td className="is-num">{fine(m.avgCost)}</td>
                      <td className="is-num">{m.maxTokensOut == null ? '—' : `${num(m.maxTokensOut)} tokens`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )}
        {h.refusals.length > 0 && (
          <Fold summary={<>Refused over the output limit <span className="ad-o-count">{num(h.refusals.length)} {h.refusals.length === 1 ? 'attempt' : 'attempts'}</span></>}>
            <ul className="ad-o-rows is-stack">
              {h.refusals.map((r, i) => (
                <li key={`${r.at}-${i}`}>
                  <span><b>{r.model ?? 'Unknown model'}</b> · {when(r.at)}{r.status ? ` · status ${r.status}` : ''}</span>
                  <span className="ad-o-err">{r.error}</span>
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </div>
    </Pane>
  );
}

/* ── Recent changes: releases and switch changes on one timeline ────────────────────────────────── */

interface Event { key: string; at: string; title: ReactNode; text?: ReactNode; chips: ReactNode[]; details: ReactNode }

function ChecksList({ proof }: { proof: OpsProof }) {
  return (
    <ul className="ad-o-rows">
      {proof.checks.map(c => (
        <li key={c.check}>
          <span>{c.label}</span>
          {c.result === 'identical' ? <span className="ad-o-v is-better">Unchanged</span> : <span className={`ad-o-v ${proof.kind === 'release' ? 'is-worse' : ''}`}>Changed</span>}
        </li>
      ))}
    </ul>
  );
}

function recheckChip(r: OpsRecheck | undefined): ReactNode {
  if (!r || r.state === 'none') return null;
  if (r.state === 'passed') return <Tag key="rc" tone="good" title={r.at ? fullDate(r.at) : undefined}>Checked after an hour ✓</Tag>;
  if (r.state === 'failed') return <Tag key="rc" tone="bad" title={r.units.filter(u => u.exit !== 0).map(u => u.unit).join(', ')}>Hour check failed</Tag>;
  return <Tag key="rc" tone="accent">Hour check {r.next ? `at ${clock(r.next)}` : 'pending'}</Tag>;
}

function releaseEvent(r: OpsRelease, rc: OpsRecheck | undefined, proofs: OpsProof[]): Event {
  const { summary, asked } = releaseText(r.description);
  const atDeploy = proofs.find(p => p.deployed) ?? null;
  const tries = proofs.filter(p => !p.deployed).length;
  const chips: ReactNode[] = [];
  if (r.live) chips.push(<Tag key="live" tone="good">Live</Tag>);
  if (atDeploy) chips.push(atDeploy.result === 'different' ? <Tag key="pre" tone="bad">Tested: differences</Tag> : <Tag key="pre" tone="line">Tested before release ✓</Tag>);
  const rcChip = recheckChip(rc);
  if (rcChip) chips.push(rcChip);
  const files = r.changed.length + r.added.length + r.removed.length;
  return {
    key: `rel-${r.dist}`,
    at: r.liveAt ?? r.builtAt ?? '',
    title: <>Released {r.id}</>,
    text: summary ? <>{summary}{asked && <span className="ad-o-asked"> · you asked: “{asked}”</span>}</> : undefined,
    chips,
    details: (
      <div className="ad-o-detail">
        <dl className="ad-o-kv">
          <div><dt>Went live</dt><dd>{r.liveAt ? fullDate(r.liveAt) : '—'}</dd></div>
          <div><dt>Files</dt><dd>{files ? [r.changed.length && `${r.changed.length} changed`, r.added.length && `${r.added.length} added`, r.removed.length && `${r.removed.length} removed`].filter(Boolean).join(', ') : 'Not recorded'}</dd></div>
          <div><dt>Roll back</dt><dd>{r.kept ? 'Possible: its build is still on the server' : 'Not possible: its build was removed'}</dd></div>
          {rc && rc.units.length > 0 && <div><dt>Hour check</dt><dd>{rc.units.map(u => `${u.unit} ${u.exit === 0 ? '✓' : `failed (${u.exit})`}`).join(' · ')}</dd></div>}
          {tries > 0 && <div><dt>Test runs</dt><dd>{tries} before the one at release</dd></div>}
        </dl>
        {atDeploy && (
          <>
            <p className="ad-o-label">What the test before release compared, old version against new on copies of production</p>
            <ChecksList proof={atDeploy} />
          </>
        )}
        {r.description
          ? <Fold summary="Full release notes"><p className="ad-o-p">{r.description}</p></Fold>
          : <p className="ad-o-p is-dim">No notes were kept for this release.</p>}
        {files > 0 && (
          <Fold summary="Files">
            <ul className="ad-o-files">
              {[...r.changed.map(f => ['changed', f]), ...r.added.map(f => ['added', f]), ...r.removed.map(f => ['removed', f])].map(([k, f]) => (
                <li key={`${k}-${f}`}><code className="ad-code">{f}</code> <span className="ad-o-dim">{k}</span></li>
              ))}
            </ul>
          </Fold>
        )}
        <p className="ad-o-tech">Build {r.dist}</p>
      </div>
    ),
  };
}

function switchEvents(ops: AdminOps): Event[] {
  const byMinute = new Map<string, OpsSwitch[]>();
  for (const s of ops.switches) {
    if (!s.updatedAt || !s.updatedBy || s.updatedBy === 'ddl') continue;
    const k = s.updatedAt.slice(0, 16);
    byMinute.set(k, [...(byMinute.get(k) ?? []), s]);
  }
  const switchProofs = ops.proofs.filter(p => p.kind === 'switch');
  return Array.from(byMinute.values()).map(list => {
    const at = list[0].updatedAt as string;
    const t = Date.parse(at);
    // The switch test run in the 3 hours before the change, if any.
    const proof = switchProofs.filter(p => Date.parse(p.at) <= t && t - Date.parse(p.at) < 3 * 3_600_000).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))[0];
    const byYou = list.some(s => ownerSaid(s.updatedBy));
    return {
      key: `sw-${at}`,
      at,
      title: <>{list.length === 1 ? 'Switch changed' : `${list.length} switches changed`}{byYou ? ' by you' : ''}</>,
      text: <>{list.map((s, i) => <span key={s.name}>{i > 0 && ' · '}{s.label}: <b>{valueText(s.value)}</b></span>)}</>,
      chips: proof ? [<Tag key="pre" tone="line">Tested before the change ✓</Tag>] : [],
      details: (
        <div className="ad-o-detail">
          <dl className="ad-o-kv">
            {list.map(s => <div key={s.name}><dt>{s.label}</dt><dd>{valueText(s.value)}{s.meaning ? `: ${s.meaning}` : ''}<span className="ad-o-tech">{s.updatedBy}</span></dd></div>)}
          </dl>
          {proof && (
            <>
              <p className="ad-o-label">The test before the change, on copies of production with the switches set. A change here is what the switch is for.</p>
              <ChecksList proof={proof} />
            </>
          )}
        </div>
      ),
    };
  });
}

function Changes({ ops }: { ops: AdminOps }) {
  const [all, setAll] = useState(false);
  const { live, history, rechecks } = ops.releases;
  const rc = new Map(rechecks.map(r => [r.release, r]));
  const releases = [...(live ? [live] : []), ...history.filter(h => !live || h.dist !== live.dist)];
  const ids = new Set(releases.map(r => r.id));
  const events: Event[] = [
    ...releases.map(r => releaseEvent(r, rc.get(r.id), ops.proofs.filter(p => p.kind === 'release' && p.subject === r.id))),
    ...switchEvents(ops),
    // A release tested but not live yet.
    ...Array.from(new Set(ops.proofs.filter(p => p.kind === 'release' && !ids.has(p.subject)).map(p => p.subject))).map(id => {
      const p = ops.proofs.filter(x => x.kind === 'release' && x.subject === id)[0];
      return {
        key: `test-${id}`,
        at: p.at,
        title: <>{id} tested, not released yet</>,
        chips: [p.result === 'identical' ? <Tag key="t" tone="line">Test passed ✓</Tag> : <Tag key="t" tone="bad">Test: differences</Tag>],
        details: <div className="ad-o-detail"><ChecksList proof={p} /><p className="ad-o-tech">{p.name}</p></div>,
      } as Event;
    }),
  ].filter(e => e.at).sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  const shown = all ? events : events.slice(0, 6);

  return (
    <Pane title="Recent changes" sub="Releases and switch changes, newest first. Every release is tested on copies of production first, then checked again an hour after it goes live." ruled flush>
      <ol className="ad-o-feed">
        {shown.map(e => (
          <li key={e.key}>
            <time className="ad-o-when" dateTime={e.at} title={fullDate(e.at)}>{when(e.at)}</time>
            <div className="ad-o-event">
              <Fold
                summary={
                  <span className="ad-o-ev-sum">
                    <span className="ad-o-ev-head"><b>{e.title}</b>{e.chips.length > 0 && <span className="ad-o-chips">{e.chips}</span>}</span>
                    {e.text && <span className="ad-o-ev-text">{e.text}</span>}
                  </span>
                }
              >
                {e.details}
              </Fold>
            </div>
          </li>
        ))}
      </ol>
      {events.length > 6 && (
        <div className="ad-o-pad">
          <button type="button" className="st-btn is-sm" onClick={() => setAll(v => !v)}>{all ? 'Show fewer' : `Show all ${events.length}`}</button>
        </div>
      )}
    </Pane>
  );
}

/* ── Coming up ─────────────────────────────────────────────────────────────────────────────── */

function Upcoming({ ops }: { ops: AdminOps }) {
  const list = [...ops.upcoming].sort((x, y) => x.daysLeft - y.daysLeft);
  return (
    <Pane title="Coming up" sub="Changes the providers have announced to a model we route or rank, and what to do about each." ruled flush>
      {list.length === 0 && <div className="ad-o-pad"><p className="ad-o-p is-dim">Nothing announced.</p></div>}
      <ol className="ad-o-feed">
        {list.map(u => (
          <li key={`${u.date}-${u.model}`}>
            <div className="ad-o-when">
              <b>{dayOf(u.date)}</b>
              <Tag tone={u.daysLeft <= 0 ? 'bad' : u.daysLeft <= 7 ? 'warn' : 'line'}>{inDays(u.daysLeft)}</Tag>
            </div>
            <div className="ad-o-event">
              <p className="ad-o-ev-title"><span className="ad-model"><ProviderMark provider={u.provider} /><b>{nameOf(ops, u)}</b></span></p>
              <p className="ad-o-ev-text">{u.change}</p>
              <p className="ad-o-ev-text"><b>What to do:</b> {u.action}</p>
              <p className="ad-o-tech">Source: {u.source}</p>
            </div>
          </li>
        ))}
      </ol>
    </Pane>
  );
}

/* ── Switches ──────────────────────────────────────────────────────────────────────────────── */

function SwitchRow({ s }: { s: OpsSwitch }) {
  const hasSafe = s.safe !== null;
  const moved = hasSafe ? s.value !== s.safe : s.value !== 'off' && s.value !== '';
  const changed = !!s.updatedBy && s.updatedBy !== 'ddl';
  const wrong = s.inForce !== null && s.inForce !== s.value;
  return (
    <li className={wrong ? 'is-wrong' : undefined}>
      <Fold
        summary={
          <span className="ad-o-sw">
            <span className="ad-o-sw-name">
              <b>{s.label}</b>
              {s.meaning && s.meaning.toLowerCase() !== valueText(s.value).toLowerCase() && <span className="ad-o-hint">{cap(s.meaning)}</span>}
            </span>
            <span className={`ad-o-pill${moved ? ' is-on' : ''}`}>{valueText(s.value)}</span>
            <span className="ad-o-sw-when">{changed ? <>changed {when(s.updatedAt)}</> : 'never changed'}</span>
          </span>
        }
      >
        <dl className="ad-o-kv">
          <div><dt>What it does</dt><dd>{s.what || '—'}</dd></div>
          <div><dt>Safe setting</dt><dd>{hasSafe ? <>{valueText(s.safe)}{moved ? '' : ' (as now)'}. Used if the setting cannot be read.</> : 'None: this one is your decision.'}</dd></div>
          {wrong && <div><dt>Applied</dt><dd className="ad-o-bad">The server applies {valueText(s.inForce)}: the value set is not one it accepts.</dd></div>}
          <div><dt>Last change</dt><dd>{changed ? <>{fullDate(s.updatedAt)}<span className="ad-o-tech">{s.updatedBy}</span></> : 'Never changed since it was created'}</dd></div>
          <div><dt>Name</dt><dd><code className="ad-code">{s.name}</code></dd></div>
        </dl>
      </Fold>
    </li>
  );
}

function Switches({ ops }: { ops: AdminOps }) {
  const groups = Array.from(new Set(ops.switches.map(s => s.group)));
  return (
    <Pane title="Switches" sub="Every setting the services read. A highlighted value is away from its safe setting (or, for your own decisions, switched on). Open one to see what it does." ruled flush>
      {groups.map(g => (
        <div key={g} className="ad-o-group">
          <h3>{g}</h3>
          <ul className="ad-o-sws">{ops.switches.filter(s => s.group === g).map(s => <SwitchRow key={s.name} s={s} />)}</ul>
        </div>
      ))}
    </Pane>
  );
}

/* ── Prices ────────────────────────────────────────────────────────────────────────────────── */

function Prices({ ops }: { ops: AdminOps }) {
  const p = ops.prices;
  const differ = p.models.filter(m => m.differs);
  return (
    <Pane title="Prices" sub={<>What the router charges itself for each ranked model, per 1M tokens, checked against the website&apos;s price table. Price corrections are {p.correctionsOn ? 'on' : 'off'}.</>} ruled flush>
      <div className="ad-o-pad">
        {differ.length > 0
          ? <Note tone="bad" title={`The website shows another price for ${differ.length === 1 ? 'one model' : `${differ.length} models`}`}>{differ.map(m => `${m.name}: router ${fine(m.input)} / ${fine(m.output)}, website ${fine(m.site.input)} / ${fine(m.site.output)}`).join(' · ')}. Change it in both tables.</Note>
          : <p className="ad-o-p"><Mark level="ok" /> The router and the website agree on all {num(p.models.length)} models.</p>}
      </div>
      <div className="ad-o-folds">
        <Fold summary={<>Price list <span className="ad-o-count">{num(p.models.length)} models</span></>} open={differ.length > 0}>
          {p.longContext.map(t => (
            <p key={t.vendor} className="ad-o-p is-dim">Long prompts: above {num(t.aboveInputTokens)} input tokens, {t.models} cost {t.inputMultiplier}× for input and {t.outputMultiplier}× for output.</p>
          ))}
          <div className="st-table-wrap">
            <table className="st-table">
              <thead><tr><th>Model</th><th className="is-num">Input</th><th className="is-num">Output</th><th className="is-num ad-hide-md">Cached input</th><th className="is-num ad-hide-md">Cache write</th></tr></thead>
              <tbody>
                {p.models.map(m => (
                  <tr key={`${m.provider}/${m.model}`} className={m.differs ? 'is-bad' : undefined}>
                    <td><span className="ad-model"><ProviderMark provider={m.provider} />{m.name}</span>{m.differs && <span className="ad-o-hint ad-o-bad">Website: {fine(m.site.input)} / {fine(m.site.output)}</span>}</td>
                    <td className="is-num">{fine(m.input)}</td>
                    <td className="is-num">{fine(m.output)}</td>
                    <td className="is-num ad-hide-md">{fine(m.cacheRead)}</td>
                    <td className="is-num ad-hide-md">{fine(m.cacheWrite)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      </div>
    </Pane>
  );
}

/* ── The tab ───────────────────────────────────────────────────────────────────────────────── */

export default function OpsTab() {
  const [ops, setOps] = useState<AdminOps | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/ops', { cache: 'no-store' });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) { setError(j?.error || `The operations data did not load (${r.status}).`); return; }
      setOps(j.data);
      setError('');
    } catch {
      setError('Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!ops) {
    return error
      ? <Note tone="bad" title="The Operations tab did not load">{error} <button type="button" className="st-more ad-linkbtn" onClick={load}>Try again</button></Note>
      : <Loader label="Loading operations" minHeight={320} />;
  }

  return (
    <>
      {error && <Note tone="bad" title="The last check failed">{error} What you see is from {fullDate(ops.generatedAt)}.</Note>}
      <Status ops={ops} onRead={load} reading={loading} />
      <div id="ops-health" className="ad-o-anchor"><Health ops={ops} /></div>
      <div id="ops-changes" className="ad-o-anchor"><Changes ops={ops} /></div>
      <div id="ops-upcoming" className="ad-o-anchor"><Upcoming ops={ops} /></div>
      <div id="ops-switches" className="ad-o-anchor"><Switches ops={ops} /></div>
      <div id="ops-prices" className="ad-o-anchor"><Prices ops={ops} /></div>
      <p className="ad-meta">From API process {ops.server.pid}, running since {fullDate(ops.server.startedAt)}.</p>
    </>
  );
}
