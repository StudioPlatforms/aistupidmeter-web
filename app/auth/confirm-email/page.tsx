import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { findUserById } from '@/lib/db-client';
import { readConfirmNote } from '@/lib/confirm-note';
import ConfirmEmailClient from './ConfirmEmailClient';

export const metadata: Metadata = {
  title: 'Confirm your email',
  robots: { index: false, follow: false },
};

/** Per buyer, from a signed note in the address: never prerendered. */
export const dynamic = 'force-dynamic';

/**
 * Where a password sign-up lands after paying: once the payment succeeds, this page asks the person
 * to confirm their email to activate the account, and after that they can sign in.
 *
 * The payment has opened the account and the confirmation email is on its way. This page says so,
 * names the address, and sends the email again on request. The note in the address (lib/confirm-note.ts)
 * only says which account has just paid; without a valid one there is nothing to show, and anyone
 * who has confirmed already goes on to sign in.
 */
export default async function ConfirmEmailPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await props.searchParams;
  const note = typeof sp.n === 'string' ? sp.n : null;
  const userId = await readConfirmNote(note);
  const user = userId ? findUserById(userId) : null;
  if (!user) redirect('/auth/signin');
  if (user.email_verified) redirect('/auth/signin?verified=1');
  return <ConfirmEmailClient email={user.email} />;
}
