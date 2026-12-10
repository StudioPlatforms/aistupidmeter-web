import Link from 'next/link';
import type { ReactNode } from 'react';
import '@/styles/auth.css';
import { lpBody, lpDisplay } from '@/lib/fonts';
import { darkDefaultScript } from '@/lib/theme-config';
import DarkDefault from '@/components/DarkDefault';

/**
 * The frame of the two pages where an account picks a plan: sign-up and the /subscribe wall.
 *
 * Unlike AuthShell (a brand panel beside a form), the first pane here is the offer itself and it is
 * never hidden: on a wide screen the plans fill the left side as the pricing page's cards and the
 * account card sits beside them; on a tablet the plans go across the top; on a phone they are a
 * list above the account card (styles/auth.css, `.au--join`).
 *
 * `top`: a control beside the brand that changes what the pane offers (sign-up's "use / list as a
 * provider" switch). `pane`: the offer. `children`: the account card.
 */
export default function JoinShell({ pane, top, children }: { pane: ReactNode; top?: ReactNode; children: ReactNode }) {
  const marks = (
    <>
      <img className="au-mk-l" src="/asl-mark-nav.png" alt="AI Stupid Level" width={377} height={80} />
      <img className="au-mk-d" src="/asl-mark-dark-nav.png" alt="" width={377} height={80} />
    </>
  );
  return (
    <div className={`au au--join ${lpBody.variable} ${lpDisplay.variable}`}>
      {/* Same default as the landing page: Dark unless the visitor chose a theme. */}
      <script dangerouslySetInnerHTML={{ __html: darkDefaultScript() }} />
      <DarkDefault />
      <section className="au-side" aria-label="What you are signing up for">
        <div className="au-streaks" aria-hidden="true"><i /><i /><i /></div>
        <div className="au-join-top">
          <Link className="au-brand" href="/" aria-label="AI Stupid Level home">{marks}</Link>
          {top}
        </div>
        <div className="au-join-body">{pane}</div>
        <p className="au-side-foot">Independent measurement. We take no money from any model provider.</p>
      </section>
      <main className="au-main">
        <div className="au-card">{children}</div>
        <p className="au-legal">We never sell your data.</p>
      </main>
    </div>
  );
}
