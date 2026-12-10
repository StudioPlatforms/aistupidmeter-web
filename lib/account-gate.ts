/**
 * The paid-only sign-up gate (owner, 2026-11-26: no more free accounts).
 *
 * A regular account created since the change must hold an active paid subscription before it can
 * sign in / use the product. This module is the ONE definition of "is this account gated". It is
 * pure (no I/O) so both the sign-in path (auth.ts) and server components can call it.
 *
 * THE FLAG (router_users.requires_subscription)
 * ---------------------------------------------
 *   0  no subscription required: every account from before the change (the column's default), and
 *      a password sign-up that came from a team invitation.
 *   1  a regular sign-up: it pays before it is used.
 *   2  a provider sign-up: it may sign in, to set up its provider account, and is held at provider
 *      set-up until that account exists. It gets none of the product without a subscription, so
 *      choosing "List models as a provider" is no longer a way to a free account.
 *
 * WHO IS NOT GATED
 * ----------------
 * - Every account created before the change: flag 0 ⇒ grandfathered, still free.
 * - Anyone already paying (or on a paid workspace they edit): hasPaidAccess is true.
 * - Model providers: a member of a provider account is exempted at the app layer (the auth session
 *   callback has the membership; this pure module does not). Providers stay free — nothing changes
 *   for them once the provider account exists.
 * - Teams invitees: an invited editor inherits the workspace's plan, so the caller passes the
 *   workspace-resolved subject (withWorkspace) and hasPaidAccess returns true for them. Their
 *   password sign-up is also created with the flag off (its callbackUrl is an /account/invite link).
 *   A Google/GitHub sign-up is always created with the flag on, so an invited member — a viewer
 *   above all, who inherits no plan — is exempted by membership instead (workspaceExempt below).
 */
import { hasPaidAccess, type EntitlementSubject } from '@/lib/entitlements';

/** Where a gated account is sent until it subscribes. */
export const SUBSCRIBE_PATH = '/subscribe';
/** Where a provider sign-up is sent until its provider account exists. */
export const PROVIDER_SETUP_PATH = '/account/provider/new';

/** The values of router_users.requires_subscription (see the table above). */
export type SubscriptionFlag = 0 | 1 | 2;

type GateSubject = EntitlementSubject & { requires_subscription?: number | null };

/**
 * A regular sign-up whose callbackUrl points at one of these is not a plan purchase: it is joining
 * something that carries its own access.
 *  - /account/provider… — a provider sign-up (free once the provider account exists)
 *  - /account/invite…   — a Teams invitee (inherits the workspace plan)
 */
export function signupIsExempt(returnTo: string | null | undefined): boolean {
  return /^\/account\/(provider|invite)\b/.test(returnTo || '');
}

/** What a new sign-up is for, read from where it is heading. It decides what its welcome email says. */
export function signupKind(returnTo: string | null | undefined): 'plan' | 'provider' | 'member' {
  if (/^\/account\/provider\b/.test(returnTo || '')) return 'provider';
  if (/^\/account\/invite\b/.test(returnTo || '')) return 'member';
  return 'plan';
}

/**
 * The flag a new account is created with. `oauth`: a Google/GitHub sign-up, whose session cannot be
 * refused before it exists, so an invitee is flagged too and exempted by membership once it joins.
 */
export function signupFlag(returnTo: string | null | undefined, oauth = false): SubscriptionFlag {
  const kind = signupKind(returnTo);
  if (kind === 'provider') return 2;
  if (kind === 'member') return oauth ? 1 : 0;
  return 1;
}

/**
 * A member of someone else's workspace is not gated: a viewer is free by design (it is part of what
 * the paid plans sell) and an editor already inherits the plan. The owner is not exempt — the
 * owner's own plan is what makes the workspace.
 */
export function workspaceExempt(ws: { role: string } | null | undefined): boolean {
  return !!ws && ws.role !== 'owner';
}

/**
 * Whether this account must subscribe before it may use the product. Pass the workspace-resolved
 * subject (withWorkspace) so a paid-workspace editor is never gated. Does not consider provider
 * membership — the session callback applies that exemption separately. True for a provider sign-up
 * too (flag 2): until it is a provider member it has no access to the product either.
 */
export function needsSubscription(user: GateSubject | null | undefined): boolean {
  if (!user) return false;
  const flag = Number(user.requires_subscription);
  return (flag === 1 || flag === 2) && !hasPaidAccess(user);
}

/**
 * A provider sign-up (flag 2). While it is gated it may still sign in, and it is sent to provider
 * set-up rather than to the plans: it is there to create a provider account, not to buy one.
 */
export function isProviderSetup(user: { requires_subscription?: number | null } | null | undefined): boolean {
  return !!user && Number(user.requires_subscription) === 2;
}

/** Where a walled session is held: provider set-up for a provider sign-up, the plans for everyone else. */
export function wallPath(user: { providerSetup?: boolean } | null | undefined): string {
  return user?.providerSetup ? PROVIDER_SETUP_PATH : SUBSCRIBE_PATH;
}
