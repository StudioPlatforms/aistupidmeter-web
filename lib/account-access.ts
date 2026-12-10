import { findUserById } from '@/lib/db-client';
import { workspaceExempt } from '@/lib/account-gate';
import { workspaceFor } from '@/lib/workspace-plan';
import { providerFor } from '@/lib/provider-membership';

/**
 * What an account has without a paid plan of its own. lib/account-gate.ts is the pure rule; this
 * module adds the two memberships it cannot see, which need the identity database.
 */

/**
 * The two memberships that lift the paid-only gate from an account that would otherwise owe a
 * subscription: a member of someone else's workspace (a viewer is free by design, an editor
 * inherits the plan) and a member of a provider account (a provider account stays free). One rule
 * for both sign-in paths and for what the billing emails say.
 */
export async function membershipExempt(userId: number): Promise<boolean> {
  if (workspaceExempt(workspaceFor(userId))) return true;
  try {
    return !!(await providerFor(userId));
  } catch {
    return false;
  }
}

/**
 * Whether this account has a free plan to go back to when its paid plan ends. An account from
 * before 2026-11-26 does, and so does a provider or workspace member. An account opened since does
 * not: it is kept, with its watchlist and settings, and is unlocked again when it subscribes. The
 * billing emails and the billing page say whichever is true of the account.
 */
export async function keepsFreePlan(userId: number): Promise<boolean> {
  const user = findUserById(userId);
  if (!user) return true;
  const flag = Number(user.requires_subscription);
  if (flag !== 1 && flag !== 2) return true;
  return membershipExempt(userId);
}
