import type { Metadata } from 'next';
import AccountShell from '@/components/AccountShell';
import { requireActivated } from '@/lib/require-activation';
import WatchlistClient from './WatchlistClient';

export const metadata: Metadata = {
  title: 'Your watchlist',
  description:
    'Track the AI models your product depends on. Get a weekly summary of what changed, what stayed stable, and how much evidence sits behind each number.',
  alternates: { canonical: '/watchlist' },
  robots: { index: false, follow: false },
};

/**
 * Per-user page — never statically prerendered.
 *
 * Also what makes useSearchParams safe here: Next requires a Suspense boundary
 * around it during static generation, and a page that is always dynamic has no
 * static generation to bail out of.
 */
export const dynamic = 'force-dynamic';

export default async function WatchlistPage() {
  // A gated (new, unpaid, non-provider) account is sent to the Subscribe wall before it reaches the
  // watchlist — there are no free accounts any more (owner, 2026-11-26).
  await requireActivated();
  return (
    <AccountShell>
      <WatchlistClient />
    </AccountShell>
  );
}
