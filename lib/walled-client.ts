/**
 * Browser side of the paid-only wall (lib/gate-api.ts): a server route answered a walled account
 * (a new sign-up with no plan yet) with 402 and `code: 'subscription_required'`. Send the browser
 * to the plans. Returns whether it did, so the caller can stop.
 */
export function toSubscribeIfWalled(body: unknown): boolean {
  const b = body as { code?: unknown; subscribe?: unknown } | null | undefined;
  if (!b || b.code !== 'subscription_required' || typeof window === 'undefined') return false;
  const to = typeof b.subscribe === 'string' && /^\/[a-z]/.test(b.subscribe) ? b.subscribe : '/subscribe';
  window.location.assign(to);
  return true;
}
