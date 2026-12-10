import type { Metadata } from 'next';
import AccountShell from '@/components/AccountShell';
import { requireActivated } from '@/lib/require-activation';
import SecurityClient from './SecurityClient';

export const metadata: Metadata = {
  title: 'Security & governance',
  description: 'Single sign-on, SCIM provisioning and the audit trail for your workspace.',
  robots: { index: false, follow: false },
};

/** Per-user page — never statically prerendered. */
export const dynamic = 'force-dynamic';

export default async function SecurityPage() {
  // A walled account (no plan yet) is sent to the plans; an invited member is never walled.
  await requireActivated();
  return (
    <AccountShell>
      <SecurityClient />
    </AccountShell>
  );
}
