import { NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/admin-auth';
import { getModelPricing } from '@/lib/model-pricing';
import type { AdminOps, OpsPriceRow } from '@/lib/admin-types';

// Per-request: the answer depends on who is signed in, and must never be prerendered or cached.
export const dynamic = 'force-dynamic';

const API_URL = process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000';

/**
 * GET /api/admin/ops — the Operations tab of /admin: switches, Smart Router health since the last
 * switch change, releases and their checks, prices and announced provider changes, from the API.
 * Each price is set beside this site's own table, so a price changed in one place only shows.
 * Admin session only (lib/admin-auth). Read-only.
 */
export async function GET() {
  const admin = await requireAdminSession();
  if (admin instanceof NextResponse) return admin;
  const token = process.env.ROUTER_INTERNAL_TOKEN;
  if (!token) return NextResponse.json({ success: false, error: 'The router token is not configured' }, { status: 500 });
  try {
    const r = await fetch(`${API_URL}/internal/admin/ops`, {
      headers: { 'x-internal-token': token },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) {
      return NextResponse.json({ success: false, error: `The API answered ${r.status}` }, { status: 502 });
    }
    const ops = (await r.json()) as Omit<AdminOps, 'prices'> & { prices: Omit<AdminOps['prices'], 'models'> & { models: Array<Omit<OpsPriceRow, 'site' | 'differs'>> } };
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
    const models: OpsPriceRow[] = ops.prices.models.map(m => {
      const site = getModelPricing(m.model, m.provider);
      return { ...m, site: { input: site.input, output: site.output }, differs: !near(site.input, m.input) || !near(site.output, m.output) };
    });
    const data: AdminOps = { ...ops, prices: { ...ops.prices, models } };
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[admin] ops failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, error: 'Could not read the operations data' }, { status: 500 });
  }
}
