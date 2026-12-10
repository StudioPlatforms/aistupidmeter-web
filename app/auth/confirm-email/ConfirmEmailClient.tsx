'use client';

import { useState } from 'react';
import Link from 'next/link';
import AuthShell from '@/components/auth/AuthShell';

/**
 * "Payment received: confirm your email to activate your account." The one step between a password
 * sign-up's payment and its first sign-in. The resend goes through the public form's route, which
 * answers the same for any address and mails one at most once a minute.
 */
export default function ConfirmEmailClient({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  const resend = async () => {
    setState('sending');
    try {
      const r = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      setState(r.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  return (
    <AuthShell mode="account">
      <div className="au-note au-note-good" role="status" style={{ marginTop: 0 }}>
        <b>Payment received.</b> Your plan is ready.
      </div>
      <h1 className="au-title" style={{ marginTop: 18 }}>Confirm your email to activate your account</h1>
      <p className="au-sub">
        We sent a confirmation link to <b>{email}</b>. Open it, then sign in: that is the last step. The link is valid for 24 hours.
      </p>
      <div className="au-stack" style={{ marginTop: 24 }}>
        <Link href="/auth/signin" className="au-btn au-btn-primary au-btn-block">I have confirmed, sign in</Link>
        {state === 'sent' ? (
          <div className="au-note au-note-good" role="status" style={{ marginTop: 0 }}>
            A new link is on its way. It can take a minute; check your spam folder too.
          </div>
        ) : (
          <button type="button" className="au-btn au-btn-ghost au-btn-block" onClick={resend} disabled={state === 'sending'}>
            {state === 'sending' ? 'Sending…' : 'Send the link again'}
          </button>
        )}
        {state === 'failed' && (
          <div className="au-note au-note-warn" role="alert" style={{ marginTop: 0 }}>That did not work. Please wait a minute and try again.</div>
        )}
      </div>
      <p className="au-alt">
        Nothing after a few minutes? Check your spam folder. Some email providers block new senders, and an address with a typo
        cannot receive the link: <Link href="/contact?topic=support">contact us</Link> and we will sort it out.
      </p>
    </AuthShell>
  );
}
