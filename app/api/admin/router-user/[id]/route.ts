import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/admin-auth';
import { routerAccountIdentity } from '@/lib/admin-overview';
import type { AdminRouterUser, RouterUserDetail } from '@/lib/admin-types';

// Per-request: the answer depends on who is signed in, and must never be prerendered or cached.
export const dynamic = 'force-dynamic';

const API_URL = process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000';

/**
 * GET /api/admin/router-user/<id> — one account's Smart Router record for /admin/router/<id>: the
 * API's metadata (settings, keys without their secrets, usage, failures, recent requests; never a
 * prompt's text) joined with who the account is. Admin session only (lib/admin-auth).
 * `?before=<request id>&limit=<n>` pages back through the recent requests.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminSession();
  if (admin instanceof NextResponse) return admin;
  const { id: raw } = await props.params;
  const id = /^\d{1,12}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(id) || id <= 0) {
    return NextResponse.json({ success: false, error: 'Not an account id' }, { status: 400 });
  }
  const token = process.env.ROUTER_INTERNAL_TOKEN;
  if (!token) return NextResponse.json({ success: false, error: 'The router token is not configured' }, { status: 500 });

  const q = new URLSearchParams();
  const before = request.nextUrl.searchParams.get('before');
  const limit = request.nextUrl.searchParams.get('limit');
  if (before && /^\d{1,15}$/.test(before)) q.set('before', before);
  if (limit && /^\d{1,4}$/.test(limit)) q.set('limit', limit);
  try {
    const qs = q.toString();
    const r = await fetch(`${API_URL}/internal/admin/router-user/${id}${qs ? `?${qs}` : ''}`, {
      headers: { 'x-internal-token': token },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      return NextResponse.json({ success: false, error: `The router answered ${r.status}` }, { status: 502 });
    }
    const detail = (await r.json()) as RouterUserDetail;
    const projectIds = detail.projects.map(p => p.projectId).concat(detail.apiKeys.map(k => k.projectId)).filter((n): n is number => typeof n === 'number');
    const who = await routerAccountIdentity(id, detail.totals.month.ok, projectIds);
    const data: AdminRouterUser = { detail, ...who };
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[admin] router user failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, error: 'Could not read the account' }, { status: 500 });
  }
}
