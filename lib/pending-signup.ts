/**
 * Sign-ups that have not paid yet. A sign-up pays first; once the payment succeeds the account is
 * opened, the person confirms their email to activate it, and then they can sign in.
 *
 * WHY THIS EXISTS
 * ---------------
 * From 26 November 2026 a new regular account needs a plan. Until this module, the account row was
 * still written first: a password sign-up before its email was confirmed, a Google or GitHub one the
 * moment the provider returned, even when the visitor had only pressed "Continue with Google" on the
 * sign-in page. That left accounts which had never paid and could do nothing, listed among the
 * customers.
 *
 * Now a regular sign-up is only a row here until Stripe says its first payment is made. There is
 * no account and no session before that. Provider sign-ups and invited workspace members are not
 * regular sign-ups and never come here: they need an account before anything else, and pay nothing.
 *
 * HOW THE PAYMENT FINDS ITS ACCOUNT
 * ---------------------------------
 * Everything that handles a paid subscription (the Stripe webhook, lib/paid-start.ts, the billing
 * watch, Cancel and refund) knows the buyer by `metadata.userId` on the subscription. So that none of
 * it has to change, the account number is reserved when a Checkout Session is opened for the sign-up
 * (reserveAccountId) and stamped on the session as usual. The account row itself is written, with
 * that number, by the first paid-start activation that finds none (claimPaidSignup, called from
 * activatePaidStart): whichever of the buyer's return, the webhook and the billing watch gets there
 * first. The number comes from router_users' own AUTOINCREMENT sequence, which never gives an id
 * twice, so it cannot meet another account.
 *
 * WHAT A ROW HOLDS
 * ----------------
 * The email address, how they signed up, and what the account will need: a password hash (password
 * sign-ups; cleared the moment the account is made) or the provider's id for them, name and picture
 * (Google, GitHub). Several rows may hold one address, each with its own credentials: the one that
 * is paid for becomes the account, so typing somebody's address into the form reserves nothing.
 * Rows go 30 days after they were last used (PRIVACY: app/privacy/page.tsx says so).
 */
import { openIdentityDb } from '@/lib/identity-db';
import type { User } from '@/lib/db-client';

export type SignupVia = 'password' | 'google' | 'github';

export interface PendingSignup {
  id: number;
  email: string;
  via: SignupVia;
  password_hash: string | null;
  oauth_id: string | null;
  name: string | null;
  avatar_url: string | null;
  /** The plan and billing period chosen last, for the page they come back to and the dashboard. */
  plan: string | null;
  interval: string | null;
  /** The account number its payment will open, set when its first Checkout Session is opened. */
  reserved_user_id: number | null;
  checkouts: number;
  last_checkout_at: string | null;
  created_at: string;
  seen_at: string;
  /** Set, with claimed_at, when the payment made the account. */
  user_id: number | null;
  claimed_at: string | null;
}

/** How long a sign-up that was never paid for is kept after it was last used. */
export const PENDING_DAYS = 30;
/** Unpaid password rows kept per address that never reached Stripe; older ones make way. */
const ROWS_PER_ADDRESS = 5;

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

type Db = ReturnType<typeof openIdentityDb>;

function withPending<T>(fn: (db: Db) => T): T {
  const db = openIdentityDb();
  try {
    // user_id cascades with the account, so deleting an account removes the sign-up it came from.
    db.exec(`
      CREATE TABLE IF NOT EXISTS pending_signups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL,
        via TEXT NOT NULL,
        password_hash TEXT,
        oauth_id TEXT,
        name TEXT,
        avatar_url TEXT,
        plan TEXT,
        interval TEXT,
        reserved_user_id INTEGER UNIQUE,
        checkouts INTEGER NOT NULL DEFAULT 0,
        last_checkout_at TEXT,
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        seen_at TEXT NOT NULL DEFAULT (${NOW}),
        user_id INTEGER REFERENCES router_users(id) ON DELETE CASCADE,
        claimed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_pending_signups_email ON pending_signups(email COLLATE NOCASE);
    `);
    return fn(db);
  } finally {
    db.close();
  }
}

const PLAN = /^(pro|developer|teams)$/;
const INTERVAL = /^(monthly|annual)$/;
const clean = (v: string | null | undefined, ok: RegExp): string | null => (v && ok.test(v) ? v : null);

/** Whether an account already uses this address, whatever the capitals. */
export function emailHasAccount(email: string): boolean {
  const db = openIdentityDb();
  try {
    return !!db.prepare('SELECT 1 FROM router_users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email.trim());
  } finally {
    db.close();
  }
}

/**
 * Begin (or come back to) a sign-up. Nothing is promised to the address: no account, no email.
 *
 * A Google or GitHub sign-up is one row per address and provider, refreshed each time they return,
 * since the provider vouches for the same person every time. A password sign-up is a new row each
 * time: only the person who typed that password can use it, so two people entering one address
 * never share a row.
 */
export function startSignup(s: {
  email: string; via: SignupVia; passwordHash?: string | null; oauthId?: string | null;
  name?: string | null; avatarUrl?: string | null; plan?: string | null; interval?: string | null;
}): PendingSignup {
  const email = s.email.trim();
  const plan = clean(s.plan, PLAN);
  const interval = clean(s.interval, INTERVAL);
  return withPending(db => db.transaction((): PendingSignup => {
    // Tidy up: sign-ups nobody came back to. A row that opened a checkout was last used then, and a
    // Checkout Session lives 24 hours, so no payment can still arrive for a row this old.
    db.prepare(`DELETE FROM pending_signups WHERE seen_at < strftime('%Y-%m-%dT%H:%M:%fZ','now', ?)`).run(`-${PENDING_DAYS} days`);

    if (s.via !== 'password') {
      const row = db.prepare(`SELECT id FROM pending_signups WHERE email = ? COLLATE NOCASE AND via = ? AND user_id IS NULL AND claimed_at IS NULL ORDER BY id DESC LIMIT 1`)
        .get(email, s.via) as { id: number } | undefined;
      if (row) {
        db.prepare(`UPDATE pending_signups SET oauth_id = ?, name = ?, avatar_url = ?, plan = COALESCE(?, plan), interval = COALESCE(?, interval), seen_at = ${NOW} WHERE id = ?`)
          .run(s.oauthId ?? null, s.name ?? null, s.avatarUrl ?? null, plan, interval, row.id);
        return db.prepare('SELECT * FROM pending_signups WHERE id = ?').get(row.id) as PendingSignup;
      }
    } else {
      // Never one that reached Stripe: its payment may still be on the way.
      db.prepare(`
        DELETE FROM pending_signups WHERE id IN (
          SELECT id FROM pending_signups
           WHERE email = ? COLLATE NOCASE AND via = 'password' AND user_id IS NULL AND claimed_at IS NULL AND reserved_user_id IS NULL
           ORDER BY id DESC LIMIT -1 OFFSET ?)
      `).run(email, ROWS_PER_ADDRESS - 1);
    }
    const id = db.prepare(`INSERT INTO pending_signups (email, via, password_hash, oauth_id, name, avatar_url, plan, interval) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(email, s.via, s.via === 'password' ? s.passwordHash ?? null : null, s.via === 'password' ? null : s.oauthId ?? null, s.name ?? null, s.avatarUrl ?? null, plan, interval).lastInsertRowid;
    return db.prepare('SELECT * FROM pending_signups WHERE id = ?').get(id) as PendingSignup;
  })());
}

/**
 * Remove sign-ups nobody came back to within PENDING_DAYS. startSignup does it as it goes; the
 * billing watch calls this every six hours too, so the limit holds on a day with no sign-ups
 * (the privacy page states it). Returns how many went.
 */
export function purgeStaleSignups(): number {
  return withPending(db => db.prepare(`DELETE FROM pending_signups WHERE seen_at < strftime('%Y-%m-%dT%H:%M:%fZ','now', ?)`).run(`-${PENDING_DAYS} days`).changes);
}

export function findPendingSignup(id: number): PendingSignup | null {
  if (!Number.isInteger(id) || id <= 0) return null;
  return withPending(db => (db.prepare('SELECT * FROM pending_signups WHERE id = ?').get(id) as PendingSignup | undefined) ?? null);
}

/**
 * The account number this sign-up's payment will open. Taken from router_users' own sequence the
 * first time a Checkout Session is opened for it and kept on the row from then on. A row is written
 * and removed again inside one transaction, so nothing else ever sees it: AUTOINCREMENT then never
 * gives that number to another account. Also notes the checkout (which plan, and that the row is in
 * use). Returns null for a row that is gone or already has its account.
 */
export function reserveAccountId(pendingId: number, plan?: string | null, interval?: string | null): number | null {
  return withPending(db => db.transaction((): number | null => {
    const row = db.prepare('SELECT id, reserved_user_id, user_id, claimed_at FROM pending_signups WHERE id = ?').get(pendingId) as
      Pick<PendingSignup, 'id' | 'reserved_user_id' | 'user_id' | 'claimed_at'> | undefined;
    if (!row || row.user_id || row.claimed_at) return null;
    let reserved = row.reserved_user_id;
    if (!reserved) {
      const placeholder = `signup-${row.id}-${Date.now()}@reserved.invalid`;
      reserved = Number(db.prepare(`INSERT INTO router_users (email, subscription_status, created_at, updated_at) VALUES (?, 'free', datetime('now'), datetime('now'))`).run(placeholder).lastInsertRowid);
      db.prepare('DELETE FROM router_users WHERE id = ?').run(reserved);
    }
    db.prepare(`UPDATE pending_signups SET reserved_user_id = ?, plan = COALESCE(?, plan), interval = COALESCE(?, interval), checkouts = checkouts + 1, last_checkout_at = ${NOW}, seen_at = ${NOW} WHERE id = ?`)
      .run(reserved, clean(plan, PLAN), clean(interval, INTERVAL), row.id);
    return reserved;
  })());
}

export type ClaimResult =
  /** `created`: this call wrote the account row (so it owes the welcome email); false when it was there already. */
  | { ok: true; user: User; created: boolean; via: SignupVia }
  /**
   * no_signup: nothing reserved this number. used: its account was made once and has since been
   * deleted (never made again). email_taken: another account holds the address by now. failed: the
   * row could not be written (the message says why).
   */
  | { ok: false; reason: 'no_signup' | 'used' | 'email_taken' | 'failed'; error?: string };

/**
 * Make the account a paid sign-up reserved, with the number its Checkout Session carries. Called
 * only for a subscription Stripe reports active and paid (lib/paid-start.ts), so an account exists
 * exactly when its first payment does. Safe to call any number of times, from the buyer's return,
 * the webhook and the billing watch at once: one transaction writes the row, every other call finds it.
 *
 * A Google or GitHub address is already confirmed by the provider. A password account starts
 * unconfirmed and must confirm before it can sign in, as every password account since 2026-10-04.
 * Both carry requires_subscription = 1: a regular account, walled again if its plan ever ends.
 */
export function claimPaidSignup(reservedUserId: number): ClaimResult {
  if (!Number.isInteger(reservedUserId) || reservedUserId <= 0) return { ok: false, reason: 'no_signup' };
  try {
    return withPending(db => db.transaction((): ClaimResult => {
      const p = db.prepare('SELECT * FROM pending_signups WHERE reserved_user_id = ?').get(reservedUserId) as PendingSignup | undefined;
      if (!p) return { ok: false, reason: 'no_signup' };
      const existing = db.prepare('SELECT * FROM router_users WHERE id = ?').get(reservedUserId) as User | undefined;
      if (existing) return { ok: true, user: existing, created: false, via: p.via };
      if (p.claimed_at) return { ok: false, reason: 'used' };
      if (db.prepare('SELECT 1 FROM router_users WHERE email = ? COLLATE NOCASE LIMIT 1').get(p.email)) return { ok: false, reason: 'email_taken' };

      const password = p.via === 'password';
      db.prepare(`
        INSERT INTO router_users (
          id, email, password_hash, oauth_provider, oauth_id, name, avatar_url,
          email_verified, verification_required, requires_subscription, subscription_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'free', datetime('now'), datetime('now'))
      `).run(
        reservedUserId, p.email, password ? p.password_hash : null, password ? null : p.via, password ? null : p.oauth_id,
        p.name, p.avatar_url, password ? 0 : 1, password ? 1 : 0,
      );
      // The hash lives on the account now; this row keeps only what the dashboard shows.
      db.prepare(`UPDATE pending_signups SET user_id = ?, claimed_at = ${NOW}, seen_at = ${NOW}, password_hash = NULL WHERE id = ?`).run(reservedUserId, p.id);
      const user = db.prepare('SELECT * FROM router_users WHERE id = ?').get(reservedUserId) as User;
      return { ok: true, user, created: true, via: p.via };
    })());
  } catch (err) {
    return { ok: false, reason: 'failed', error: err instanceof Error ? err.message : String(err) };
  }
}

/** Whether a sign-up reserved this account number and has not been given its account yet. */
export function awaitsPayment(reservedUserId: number): boolean {
  if (!Number.isInteger(reservedUserId) || reservedUserId <= 0) return false;
  return withPending(db => !!db.prepare('SELECT 1 FROM pending_signups WHERE reserved_user_id = ? AND user_id IS NULL AND claimed_at IS NULL').get(reservedUserId));
}

export interface UnfinishedSignup {
  id: number;
  email: string;
  via: SignupVia;
  plan: string | null;
  interval: string | null;
  /** How many times a Stripe payment page was opened for it. */
  checkouts: number;
  lastCheckoutAt: string | null;
  startedAt: string;
  seenAt: string;
}

/** Sign-ups that have not paid, newest first, with how many began in the last 7 and 30 days. For the admin dashboard. */
export function unfinishedSignups(limit = 25): { week: number; month: number; reachedPayment: number; recent: UnfinishedSignup[] } {
  return withPending(db => {
    const open = `user_id IS NULL AND claimed_at IS NULL`;
    const count = (days: number, extra = '') => (db.prepare(
      `SELECT COUNT(*) AS n FROM pending_signups WHERE ${open} AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?) ${extra}`,
    ).get(`-${days} days`) as { n: number }).n;
    const recent = db.prepare(`
      SELECT id, email, via, plan, interval, checkouts, last_checkout_at AS lastCheckoutAt, created_at AS startedAt, seen_at AS seenAt
        FROM pending_signups WHERE ${open} ORDER BY seen_at DESC, id DESC LIMIT ?
    `).all(limit) as UnfinishedSignup[];
    return { week: count(7), month: count(30), reachedPayment: count(30, 'AND checkouts > 0'), recent };
  });
}
