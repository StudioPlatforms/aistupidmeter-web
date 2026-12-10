import type { Metadata } from 'next';
import AccountShell from '@/components/AccountShell';
import RouterUserPage from './RouterUserPage';

export const metadata: Metadata = {
  title: 'Smart Router account · Admin',
  robots: { index: false, follow: false },
};

/** Per-account admin page: never statically prerendered. */
export const dynamic = 'force-dynamic';

export default async function AdminRouterUser(props: { params: Promise<{ userId: string }> }) {
  const { userId } = await props.params;
  return (
    <AccountShell>
      <RouterUserPage userId={userId} />
    </AccountShell>
  );
}
