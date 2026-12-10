'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Pill, Tag } from '@/components/studio';
import type { AttentionItem, SubscriptionStatus } from '@/lib/admin-types';
import { STATUS } from './format';

export function StatusPill({ status }: { status: SubscriptionStatus }) {
  const s = STATUS[status] ?? STATUS.free;
  return s.tone ? <Pill tone={s.tone}>{s.label}</Pill> : <span className="ad-plain">{s.label}</span>;
}

/** An account in a table cell: the email (a link when `href` is given), and a quiet second line. */
export function AccountCell({ email, sub, internal, href, linkTitle }: { email: string; sub?: ReactNode; internal?: boolean; href?: string; linkTitle?: string }) {
  return (
    <div className="ad-acct">
      {href
        ? <Link href={href} className="ad-acct-e ad-int" title={linkTitle ?? email}>{email}</Link>
        : <span className="ad-acct-e" title={email}>{email}</span>}
      {(sub || internal) && (
        <span className="ad-acct-s">
          {internal && <Tag tone="line" title="One of our own accounts, left out of every total">Internal</Tag>}
          {sub}
        </span>
      )}
    </div>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className="ad-ext" href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

const KIND_LABEL: Record<AttentionItem['kind'], string> = {
  past_due: 'Payment failed',
  duplicate: 'Charged twice',
  unpaid_access: 'Unpaid access',
  unlinked: 'No account',
  trial_ending: 'Trial ending',
  legacy_anniversary: '12 months at $4.99',
  refund_window: 'Refund window',
  refund_unfinished: 'Refund not finished',
  refund_failed: 'Refund failed',
  upgrade_pending: 'Plan change unpaid',
  paid_start_trial: 'Sale not charged',
};

/** Billing problems and dates that need a decision, worst first. */
export function AttentionList({ items, limit }: { items: AttentionItem[]; limit?: number }) {
  const shown = limit ? items.slice(0, limit) : items;
  return (
    <ul className="ad-att">
      {shown.map((a, i) => (
        <li key={`${a.kind}-${a.userId ?? i}-${i}`} className={`ad-att-row is-${a.tone}`}>
          <Tag tone={a.tone}>{KIND_LABEL[a.kind]}</Tag>
          <div className="ad-att-main">
            <p className="ad-att-t">{a.title}</p>
            <p className="ad-att-d">{a.detail}</p>
            {a.links && a.links.length > 0 && (
              <p className="ad-att-l">{a.links.map(l => <ExternalLink key={l.href} href={l.href}>{l.label}</ExternalLink>)}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A table row standing in for an empty table. */
export function EmptyRow({ cols, children }: { cols: number; children: ReactNode }) {
  return <tr><td colSpan={cols} className="ad-empty-cell">{children}</td></tr>;
}

export type TabKey = 'overview' | 'billing' | 'router' | 'accounts' | 'traffic' | 'tools' | 'providers' | 'ops';

/** How a line of a status list reads: fine, for information, to watch, or needing attention. */
export type Level = 'ok' | 'info' | 'warn' | 'bad';

const GLYPH: Record<Level, string> = { ok: '✓', info: 'i', warn: '!', bad: '✕' };
const SAID: Record<Level, string> = { ok: 'Fine', info: 'For your information', warn: 'Keep an eye on it', bad: 'Needs attention' };

/** A round status mark in the level's colour (the Operations tab's status list, an account's notes). */
export function Mark({ level, big }: { level: Level; big?: boolean }) {
  return <span className={`ad-o-mark is-${level}${big ? ' is-big' : ''}`} role="img" aria-label={SAID[level]}>{GLYPH[level]}</span>;
}

/** Opens and closes in place: a heading row with a chevron, its content under it. */
export function Fold({ summary, children, open, className }: { summary: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  return (
    <details className={`ad-o-fold${className ? ` ${className}` : ''}`} open={open}>
      <summary><span className="ad-o-fold-sum">{summary}</span></summary>
      <div className="ad-o-fold-body">{children}</div>
    </details>
  );
}
