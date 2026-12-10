/**
 * Database Client for Authentication
 * Handles user operations in the router_users table
 */

import { openIdentityDb } from '@/lib/identity-db';
import { hasPaidAccess } from '@/lib/entitlements';
import path from 'path';


/**
 * What `router_users.subscription_status` holds. The Stripe webhook keeps it in step
 * with the subscription, for display and reporting only: access is decided by
 * lib/entitlements.ts from the tier and dates, never from this column.
 *
 * Until 2026-10-22 nothing wrote it after sign-up, so every account read 'trial',
 * paying customers included.
 */
export type SubscriptionStatus = 'free' | 'trial' | 'active' | 'past_due' | 'cancelled' | 'complimentary';

export interface User {
  id: number;
  email: string;
  password_hash: string | null;
  oauth_provider: string | null;
  oauth_id: string | null;
  name: string | null;
  avatar_url: string | null;
  email_verified: number;
  subscription_status: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_tier: string;
  role: string;
  forum_username: string | null;
  forum_username_set_at: string | null;
  trial_started_at: string | null;
  trial_ends_at: string | null;
  subscription_ends_at: string | null;
  subscription_canceled_at: string | null;
  last_payment_at: string | null;
  reset_token: string | null;
  reset_token_expires: string | null;
  /** 1 for password sign-ups since 2026-10-04: they must confirm their email before signing in. */
  verification_required?: number | null;
  /**
   * 1 for regular accounts created since 2026-11-26: they must hold an active paid subscription
   * before they can sign in / use the product (owner: no more free accounts). 0 (the column
   * default) for every account that existed before — grandfathered — and for provider sign-ups,
   * which stay free. See lib/account-gate.ts.
   */
  requires_subscription?: number | null;
  reset_requested_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Get database connection
 */
function getDb() {
  return openIdentityDb();
}

/**
 * Find user by email
 */
export function findUserByEmail(email: string): User | null {
  const db = getDb();
  try {
    const user = db.prepare('SELECT * FROM router_users WHERE email = ?').get(email) as User | undefined;
    return user || null;
  } finally {
    db.close();
  }
}

/**
 * The account an address belongs to when it was typed, or came from Google or GitHub, with other
 * capitals than it was stored with ("John@x.com" / "john@x.com"): the same mailbox, so the same
 * account. Only a fallback for an exact match that found nothing; the oldest account wins if two
 * ever differ by capitals alone.
 */
export function findUserByEmailAnyCase(email: string): User | null {
  const db = getDb();
  try {
    const user = db.prepare('SELECT * FROM router_users WHERE email = ? COLLATE NOCASE ORDER BY id LIMIT 1').get(email) as User | undefined;
    return user || null;
  } finally {
    db.close();
  }
}

/**
 * Find user by ID
 */
export function findUserById(id: number): User | null {
  const db = getDb();
  try {
    const user = db.prepare('SELECT * FROM router_users WHERE id = ?').get(id) as User | undefined;
    return user || null;
  } finally {
    db.close();
  }
}

/**
 * Find user by OAuth provider and ID
 */
export function findUserByOAuth(provider: string, oauthId: string): User | null {
  const db = getDb();
  try {
    const user = db.prepare(
      'SELECT * FROM router_users WHERE oauth_provider = ? AND oauth_id = ?'
    ).get(provider, oauthId) as User | undefined;
    return user || null;
  } finally {
    db.close();
  }
}

/**
 * Create a new user with email/password
 */
export function createUserWithPassword(
  email: string,
  passwordHash: string,
  name?: string,
  /**
   * The paid-only flag this account is created with (lib/account-gate.ts): 1 for a regular sign-up,
   * which pays before it can sign in; 2 for a provider sign-up, which may sign in to set up its
   * provider account; 0 for a team invitee. `true` means 1. The column defaults to 0, so an older
   * codebase path that omits it still creates a grandfathered (free) account.
   */
  requiresSubscription: boolean | 0 | 1 | 2 = false,
): User {
  const db = getDb();
  try {
    const result = db.prepare(`
      INSERT INTO router_users (
        email,
        password_hash,
        name,
        email_verified,
        verification_required,
        requires_subscription,
        subscription_status,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, 0, 1, ?, 'free', datetime('now'), datetime('now'))
    `).run(email, passwordHash, name || null, Number(requiresSubscription));

    const user = db.prepare('SELECT * FROM router_users WHERE id = ?').get(result.lastInsertRowid) as User;
    return user;
  } finally {
    db.close();
  }
}

/**
 * Create a new user with OAuth
 */
export function createUserWithOAuth(
  email: string,
  provider: string,
  oauthId: string,
  name?: string,
  avatarUrl?: string,
  /**
   * The paid-only flag this account is created with (lib/account-gate.ts): 1 for a regular
   * sign-up, 2 for a provider sign-up; `true` means 1. A Google/GitHub sign-up cannot be
   * intercepted before its session is created, so the app-layer gate walls it until it pays; a
   * member of a provider account is exempt there, so provider sign-ups still work. Defaults to
   * false (0) so any older call path creates a grandfathered account.
   */
  requiresSubscription: boolean | 0 | 1 | 2 = false,
): User {
  const db = getDb();
  try {
    const result = db.prepare(`
      INSERT INTO router_users (
        email,
        oauth_provider,
        oauth_id,
        name,
        avatar_url,
        email_verified,
        requires_subscription,
        subscription_status,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, 'free', datetime('now'), datetime('now'))
    `).run(email, provider, oauthId, name || null, avatarUrl || null, Number(requiresSubscription));

    const user = db.prepare('SELECT * FROM router_users WHERE id = ?').get(result.lastInsertRowid) as User;
    return user;
  } finally {
    db.close();
  }
}

/**
 * Update user's last login time
 */
export function updateUserLastLogin(userId: number): void {
  const db = getDb();
  try {
    db.prepare('UPDATE router_users SET updated_at = datetime(\'now\') WHERE id = ?').run(userId);
  } finally {
    db.close();
  }
}

/**
 * Issue an email-verification token.
 *
 * Mirrors createPasswordResetToken deliberately — same shape, same lifetime
 * semantics — so there is one pattern to reason about rather than two.
 * Rate-limited by the caller via verify_sent_at.
 */
export function createEmailVerificationToken(
  userId: number
): { token: string; expires: string } | null {
  const db = getDb();
  try {
    const crypto = require('crypto');
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const info = db.prepare(`
      UPDATE router_users SET
        verify_token = ?, verify_token_expires = ?,
        verify_sent_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(token, expires, userId);
    return info.changes > 0 ? { token, expires } : null;
  } finally {
    db.close();
  }
}

/**
 * Consume a verification token.
 *
 * Returns the verified email on success. The token is cleared either way once
 * matched, so a link cannot be replayed.
 */
export function consumeEmailVerificationToken(token: string): { email: string } | null {
  if (!token || token.length < 32) return null;
  const db = getDb();
  try {
    const row = db.prepare(
      'SELECT id, email, verify_token_expires FROM router_users WHERE verify_token = ?'
    ).get(token) as { id: number; email: string; verify_token_expires: string } | undefined;
    if (!row) return null;

    const expired = !row.verify_token_expires || new Date(row.verify_token_expires) < new Date();
    db.prepare(`
      UPDATE router_users SET
        verify_token = NULL, verify_token_expires = NULL,
        email_verified = CASE WHEN ? THEN email_verified ELSE 1 END,
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(expired ? 1 : 0, row.id);

    return expired ? null : { email: row.email };
  } finally {
    db.close();
  }
}

/** Seconds since the last verification email, or null if never sent. */
export function secondsSinceVerificationSent(userId: number): number | null {
  const db = getDb();
  try {
    const row = db.prepare('SELECT verify_sent_at FROM router_users WHERE id = ?')
      .get(userId) as { verify_sent_at: string | null } | undefined;
    if (!row?.verify_sent_at) return null;
    const t = Date.parse(row.verify_sent_at);
    return Number.isNaN(t) ? null : Math.floor((Date.now() - t) / 1000);
  } finally {
    db.close();
  }
}

/**
 * Verify email
 */
export function verifyUserEmail(userId: number): void {
  const db = getDb();
  try {
    db.prepare('UPDATE router_users SET email_verified = 1, updated_at = datetime(\'now\') WHERE id = ?').run(userId);
  } finally {
    db.close();
  }
}

/**
 * Take away a password that was typed for this address before the address was ever confirmed, when
 * Google or GitHub then vouches for the address: nothing shows that the person who chose that
 * password is the one who owns the mailbox (anyone can type an address into a sign-up form, and since
 * 2026-12-09 pay for it). Only for an account that could not sign in with the password yet
 * (verification_required and not verified), so nobody loses a password they were using. The account
 * signs in with the provider from now on; "Forgot password" sets a new one. The provider identity
 * is noted when the account had none, so sign-in can say which button to use.
 */
export function dropUnprovenPassword(userId: number, provider: string, oauthId: string): boolean {
  const db = getDb();
  try {
    const dropped = db.prepare(`
      UPDATE router_users SET password_hash = NULL, updated_at = datetime('now')
       WHERE id = ? AND password_hash IS NOT NULL AND verification_required = 1 AND email_verified = 0
    `).run(userId).changes > 0;
    if (dropped) {
      try {
        db.prepare(`UPDATE router_users SET oauth_provider = ?, oauth_id = ? WHERE id = ? AND oauth_provider IS NULL AND oauth_id IS NULL`).run(provider, oauthId, userId);
      } catch { /* that provider identity is on another account already: the address match is enough to sign in */ }
    }
    return dropped;
  } finally {
    db.close();
  }
}

/**
 * Update user's Stripe customer ID
 */
export function updateStripeCustomerId(userId: number, customerId: string): void {
  const db = getDb();
  try {
    db.prepare('UPDATE router_users SET stripe_customer_id = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .run(customerId, userId);
  } finally {
    db.close();
  }
}

/**
 * Link the account to a new subscription and give it the subscription's plan.
 *
 * Two callers: a subscription that began with a trial (trialEndsAtIso set; Checkout sessions
 * opened before 2026-11-13 can still create one), and a paid start (lib/paid-start.ts:
 * trialEndsAtIso null, status 'active'), which records no trial and clears any earlier trial end.
 * The name is historical.
 */
export function startUserTrial(
  userId: number,
  stripeCustomerId: string,
  stripeSubscriptionId: string,
  plan: string = 'pro',
  trialEndsAtIso?: string | null,
  status: SubscriptionStatus = trialEndsAtIso ? 'trial' : 'active',
): void {
  const db = getDb();
  try {
    // The trial window comes from Stripe (subscription.trial_end), not from a
    // hard-coded 7 days here; if the subscription carries no trial (every paid
    // start), none is recorded.
    db.prepare(`
      UPDATE router_users SET
        stripe_customer_id = ?,
        stripe_subscription_id = ?,
        subscription_tier = ?,
        subscription_status = ?,
        trial_started_at = CASE WHEN ? IS NULL THEN trial_started_at ELSE (strftime('%Y-%m-%dT%H:%M:%fZ','now')) END,
        trial_ends_at = ?,
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(stripeCustomerId, stripeSubscriptionId, plan, status, trialEndsAtIso ?? null, trialEndsAtIso ?? null, userId);
  } finally {
    db.close();
  }
}

/**
 * Activate user's paid subscription
 */
export function activateSubscription(
  userId: number,
  stripeSubscriptionId: string,
  plan: string = 'pro',
): void {
  const db = getDb();
  try {
    // `plan` comes from the Price the customer actually bought. It used to be
    // hard-coded to 'pro', which under a multi-plan ladder would have sold
    // someone Teams and granted them Pro.
    //
    // A legacy subscriber who simply renews must keep 'legacy_pro' — never let
    // a renewal quietly move them onto the new, more expensive Pro plan. Their
    // $4.99 Price maps to legacy_pro itself (planForPriceId); the guard covers
    // the 'pro' fallback when it cannot be mapped. It must not cover a switch
    // to Developer or Teams: that customer pays the new price and gets it.
    // It also keeps legacy_pro through the last $4.99 period after the billing
    // watch has moved the subscription to the $12 Price; the watch moves the
    // account to Pro once the first $12 period begins (moveLegacyToPro).
    //
    // No last_payment_at here: Stripe reports a subscription active at each
    // renewal (and at the end of a trial) before the charge is attempted, so
    // stamping it here recorded failed renewals as payments. recordPayment does
    // it from the paid invoice.
    db.prepare(`
      UPDATE router_users SET
        stripe_subscription_id = ?,
        subscription_tier = CASE WHEN subscription_tier = 'legacy_pro' AND ? = 'pro' THEN 'legacy_pro' ELSE ? END,
        subscription_status = 'active',
        subscription_canceled_at = NULL,
        subscription_ends_at = NULL,
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(stripeSubscriptionId, plan, plan, userId);
  } finally {
    db.close();
  }
}

/**
 * A $4.99 subscriber whose first period at the current Pro price has begun (lib/billing-watch.ts):
 * from here the account is ordinary Pro. Only ever moves legacy_pro.
 */
export function moveLegacyToPro(userId: number): void {
  const db = getDb();
  try {
    db.prepare(`
      UPDATE router_users SET subscription_tier = 'pro', updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ? AND subscription_tier = 'legacy_pro'
    `).run(userId);
  } finally {
    db.close();
  }
}

/**
 * Cancel user's subscription
 */
export function cancelSubscription(userId: number, endsAt: string | null): void {
  const db = getDb();
  try {
    // A null end keeps access (see ownPlanFor): it only happens when Stripe's
    // data is incomplete, and the deletion event still downgrades on time.
    db.prepare(`
      UPDATE router_users SET
        subscription_status = 'cancelled',
        subscription_canceled_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        subscription_ends_at = ?,
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(endsAt, userId);
  } finally {
    db.close();
  }
}

/**
 * Downgrade user to free tier
 */
export function downgradeToFree(userId: number): void {
  const db = getDb();
  try {
    // A subscription deleted mid-trial ends the trial too: ownPlanFor grants Pro
    // to a free account with an unexpired trial_ends_at, so leaving it in the
    // future kept a cancelled trial on Pro until the old trial date.
    db.prepare(`
      UPDATE router_users SET
        subscription_tier = 'free',
        subscription_status = 'free',
        stripe_subscription_id = NULL,
        trial_ends_at = CASE WHEN trial_ends_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
                             THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE trial_ends_at END,
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(userId);
  } finally {
    db.close();
  }
}

/**
 * A paid invoice. The only writer of last_payment_at, so it means money received.
 */
export function recordPayment(userId: number, paidAtIso: string): void {
  const db = getDb();
  try {
    db.prepare(`
      UPDATE router_users SET
        last_payment_at = ?,
        subscription_status = CASE WHEN subscription_canceled_at IS NULL THEN 'active' ELSE subscription_status END,
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(paidAtIso, userId);
  } finally {
    db.close();
  }
}

/**
 * For Stripe states other than active: a renewal charge that failed (past_due),
 * or a trial, perhaps resumed after being cancelled (clearCancellation) or moved
 * to another plan (plan, from the Price, with the same legacy guard as
 * activateSubscription).
 */
export function setSubscriptionStatus(
  userId: number,
  status: SubscriptionStatus,
  opts: { clearCancellation?: boolean; plan?: string } = {},
): void {
  const db = getDb();
  try {
    const plan = opts.plan ?? null;
    db.prepare(`
      UPDATE router_users SET
        subscription_status = ?,
        subscription_tier = CASE WHEN ? IS NULL OR (subscription_tier = 'legacy_pro' AND ? = 'pro')
                                 THEN subscription_tier ELSE ? END,
        subscription_canceled_at = CASE WHEN ? THEN NULL ELSE subscription_canceled_at END,
        subscription_ends_at = CASE WHEN ? THEN NULL ELSE subscription_ends_at END,
        updated_at = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      WHERE id = ?
    `).run(status, plan, plan, plan, opts.clearCancellation ? 1 : 0, opts.clearCancellation ? 1 : 0, userId);
  } finally {
    db.close();
  }
}

/**
 * Check if user has active subscription (trial or paid)
 */
export function hasActiveSubscription(user: User): boolean {
  // Thin wrapper over lib/entitlements.ts so there is one definition of "paid".
  //
  // This used to hard-code `subscription_tier === 'pro'`, which meant any new
  // tier name was silently treated as unsubscribed. Introducing 'legacy_pro'
  // under that logic would have revoked access from every existing subscriber
  // the moment the migration ran. Route new tiers through hasPaidAccess and
  // that whole class of mistake goes away.
  return hasPaidAccess(user as any);
}

/**
 * Get user by Stripe customer ID
 */
export function findUserByStripeCustomerId(customerId: string): User | null {
  const db = getDb();
  try {
    const user = db.prepare('SELECT * FROM router_users WHERE stripe_customer_id = ?')
      .get(customerId) as User | undefined;
    return user || null;
  } finally {
    db.close();
  }
}

/**
 * Check subscription status for a user by email
 * Returns subscription details including access status
 */
export function checkSubscription(email: string): {
  hasAccess: boolean;
  status: string;
  tier: string;
  trialEndsAt: string | null;
  subscriptionEndsAt: string | null;
} {
  const user = findUserByEmail(email);
  
  if (!user) {
    return {
      hasAccess: false,
      status: 'no_account',
      tier: 'free',
      trialEndsAt: null,
      subscriptionEndsAt: null
    };
  }
  
  const hasAccess = hasActiveSubscription(user);

  return {
    hasAccess,
    // The stored status never outranks access: a lapsed comp or a missed
    // deletion reads 'free' here, whatever the column says.
    status: hasAccess ? user.subscription_status : 'free',
    tier: user.subscription_tier,
    trialEndsAt: user.trial_ends_at,
    subscriptionEndsAt: user.subscription_ends_at
  };
}

/**
 * Create password reset token for user
 * Returns the plain token (to send via email) and stores hashed version
 */
export function createPasswordResetToken(email: string): { token: string; expires: string } | null {
  const user = findUserByEmail(email);
  if (!user) {
    return null;
  }

  const db = getDb();
  try {
    // Generate secure random token
    const crypto = require('crypto');
    const token = crypto.randomBytes(32).toString('hex');
    
    // Hash the token before storing
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    
    // Token expires in 1 hour
    const expires = new Date();
    expires.setHours(expires.getHours() + 1);
    const expiresISO = expires.toISOString();
    
    // Store hashed token in database
    db.prepare(`
      UPDATE router_users SET
        reset_token = ?,
        reset_token_expires = ?,
        reset_requested_at = datetime('now'),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(tokenHash, expiresISO, user.id);
    
    // Return plain token (to send via email) and expiration
    return { token, expires: expiresISO };
  } finally {
    db.close();
  }
}

/**
 * Validate reset token and return user if valid
 */
export function validateResetToken(token: string): User | null {
  const crypto = require('crypto');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  
  const db = getDb();
  try {
    // reset_token_expires is ISO ("2026-10-04T18:50:23.458Z"); datetime('now') is
    // "2026-10-04 19:50:23". Compared as text, 'T' sorts after ' ', so every link stayed valid
    // until midnight UTC instead of for its hour. Compare like with like.
    const user = db.prepare(`
      SELECT * FROM router_users 
      WHERE reset_token = ? 
      AND reset_token_expires > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `).get(tokenHash) as User | undefined;
    
    return user || null;
  } finally {
    db.close();
  }
}

/**
 * Update user password and clear reset token
 */
export function updatePassword(userId: number, newPasswordHash: string): void {
  const db = getDb();
  try {
    db.prepare(`
      UPDATE router_users SET
        password_hash = ?,
        reset_token = NULL,
        reset_token_expires = NULL,
        reset_requested_at = NULL,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(newPasswordHash, userId);
  } finally {
    db.close();
  }
}

/**
 * Clear reset token (e.g., after failed attempts)
 */
export function clearResetToken(userId: number): void {
  const db = getDb();
  try {
    db.prepare(`
      UPDATE router_users SET
        reset_token = NULL,
        reset_token_expires = NULL,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(userId);
  } finally {
    db.close();
  }
}
