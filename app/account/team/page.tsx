import type { Metadata } from 'next';
import AccountShell from '@/components/AccountShell';
import { requireActivated } from '@/lib/require-activation';
import TeamClient from './TeamClient';

export const metadata: Metadata = {
  title: 'Team',
  description: 'Your shared workspace: members, projects and webhooks.',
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

export default async function TeamPage() {
  // A walled account (no plan yet) is sent to the plans; an invited member is never walled.
  await requireActivated();
  return (
    <AccountShell>
      <TeamClient />
    </AccountShell>
  );
}
