/**
 * Email Service for Password Reset
 * Uses nodemailer with SMTP configuration
 */

import nodemailer from 'nodemailer';
import { PLANS } from './entitlements';

// Email configuration from environment variables
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587');
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const SMTP_FROM = process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@aistupidlevel.info';

/**
 * Create email transporter
 */
function createTransporter() {
  // For localhost (postfix), no authentication needed
  if (SMTP_HOST === 'localhost' || SMTP_HOST === '127.0.0.1') {
    return nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: false,
      tls: {
        rejectUnauthorized: false
      }
    });
  }
  
  // For external SMTP servers, use authentication
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465, // true for 465, false for other ports
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
}

/**
 * Send password reset email
 */
/**
 * Password reset.
 *
 * Signature and return shape are unchanged — forgot-password/route.ts checks
 * `success` and returns a 500 to the user when sending fails, so unlike the
 * welcome and receipt mails this one is NOT fire-and-forget.
 *
 * Reformatted 2026-09-09 onto the shared renderEmail layout. The previous
 * version was neon green on a near-black background in Courier: several clients
 * invert that badly in dark mode, Outlook renders it poorly, and heavy styling
 * with a low text-to-markup ratio costs deliverability points on the one message
 * a locked-out user genuinely needs to receive.
 */
export async function sendPasswordResetEmail(
  email: string,
  token: string,
  resetLink: string
): Promise<{ success: boolean; error?: string }> {
  return deliver(
    email,
    'Reset your AI Stupid Level password',
    renderEmail({
      heading: 'Reset your password',
      preheader: 'Choose a new password. The link is valid for one hour.',
      intro:
        'We received a request to reset the password for your AI Stupid Level account. Choose a ' +
        'new one using the button below. The link is valid for one hour and works once.',
      ctaLabel: 'Choose a new password',
      ctaUrl: resetLink,
      footnote:
        linkFallback(resetLink) +
        '<br><br>If you did not ask for this, you can ignore this email: your password will not ' +
        'change until the link above is used. Never share the link with anyone; it grants access ' +
        'to your account.',
    }),
    `Reset your AI Stupid Level password\n\n` +
    `We received a request to reset the password for your AI Stupid Level account.\n` +
    `Open the link below to choose a new one. It is valid for one hour and works once.\n\n` +
    `${resetLink}\n\n` +
    `If you did not ask for this you can ignore this email — your password will not\n` +
    `change until the link is used. Never share this link with anyone.\n`
  );
}

export async function verifyEmailConfig(): Promise<boolean> {
  try {
    if (!SMTP_USER || !SMTP_PASS) {
      return false;
    }

    const transporter = createTransporter();
    await transporter.verify();
    return true;
  } catch (error) {
    console.error('[EMAIL] SMTP configuration error:', error);
    return false;
  }
}

// ─── Transactional emails ────────────────────────────────────────────────────

/** The ASL mark from the site header, transparent, legible on light and dark. */
const LOGO_URL = 'https://aistupidlevel.info/asl-mark.png';
const SITE = 'https://aistupidlevel.info';
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;

/**
 * Shared layout for customer-facing mail: the official look, as approved for the
 * 2026-09-25 research invite (admin/mail/research-invite.js). A #f6f8fc page, a
 * white 560px card, system fonts, one blue, the ASL mark linked to the site, a
 * details table, one button, a grey footer. No tracking pixel. The logo carries
 * alt text, so the brand still shows when a client blocks images.
 *
 * `preheader` is the line inboxes show beside the subject; without it they show
 * the first text in the body, which here would be the logo's alt text.
 *
 * Every message ships a text/plain alternative. A missing plain-text part is one
 * of the cheapest spam points to give away.
 */
function renderEmail(opts: {
  heading: string;
  intro: string;
  rows?: Array<[string, string]>;
  /** Further paragraphs, after the details table. */
  paragraphs?: string[];
  ctaLabel?: string;
  ctaUrl?: string;
  footnote?: string;
  preheader?: string;
  signoff?: boolean;
}): string {
  const { heading, intro, rows = [], paragraphs = [], ctaLabel, ctaUrl, footnote, preheader, signoff } = opts;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${heading}</title></head>
<body style="margin:0;padding:0;background:#f6f8fc;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f6f8fc;font-size:1px;line-height:1px;">${preheader}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>` : ''}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8fc;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e6ea;border-radius:6px;">
        <tr><td style="padding:24px 28px;font-family:${FONT};color:#202124;">
          <a href="${SITE}" style="text-decoration:none;"><img src="${LOGO_URL}" width="104" height="22" alt="AI Stupid Level" style="display:block;border:0;outline:none;height:22px;width:104px;font-size:13px;font-weight:600;color:#1a73e8;"></a>
          <h1 style="font-size:19px;line-height:1.35;margin:20px 0 10px;font-weight:600;color:#202124;">${heading}</h1>
          <p style="font-size:14px;line-height:1.65;color:#3c4043;margin:0 0 16px;">${intro}</p>
          ${rows.length ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="font-size:14px;margin:0 0 20px;">
            ${rows.map(([k, v]) => `<tr>
              <td style="padding:7px 0;color:#5f6368;border-bottom:1px solid #eceff1;">${k}</td>
              <td style="padding:7px 0;text-align:right;font-weight:600;color:#202124;border-bottom:1px solid #eceff1;">${v}</td>
            </tr>`).join('')}
          </table>` : ''}
          ${paragraphs.map(p => `<p style="font-size:14px;line-height:1.65;color:#3c4043;margin:0 0 16px;">${p}</p>`).join('')}
          ${ctaLabel && ctaUrl ? `<p style="margin:0 0 18px;">
            <a href="${ctaUrl}" style="display:inline-block;background:#1a73e8;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:4px;font-size:14px;font-weight:600;">${ctaLabel}</a>
          </p>` : ''}
          ${signoff ? `<p style="font-size:14px;line-height:1.65;color:#3c4043;margin:0 0 18px;">Thank you,<br>The AI Stupid Level team</p>` : ''}
          ${footnote ? `<p style="font-size:12.5px;line-height:1.6;color:#5f6368;margin:0;">${footnote}</p>` : ''}
        </td></tr>
        <tr><td style="padding:14px 28px 22px;font-family:${FONT};font-size:11.5px;line-height:1.6;color:#80868b;border-top:1px solid #eceff1;">
          AI Stupid Level &middot; independent AI model benchmarking<br>
          <a href="${SITE}" style="color:#1a73e8;text-decoration:none;">aistupidlevel.info</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/** A link a reader can copy when the button does not work. */
function linkFallback(url: string): string {
  return 'If the button does not work, paste this into your browser:<br>' +
    `<a href="${url}" style="word-break:break-all;color:#1a73e8;text-decoration:none;">${url}</a>`;
}

/** The sender for mail a customer may want to answer: it reaches a person (the noreply@ default does not invite replies). */
const HELLO = 'hello@aistupidlevel.info';

async function deliver(to: string, subject: string, html: string, text: string, replyTo?: string, from = SMTP_FROM) {
  try {
    const isLocalhost = SMTP_HOST === 'localhost' || SMTP_HOST === '127.0.0.1';
    if (!isLocalhost && (!SMTP_USER || !SMTP_PASS)) {
      console.error('[EMAIL] SMTP credentials not configured');
      return { success: false, error: 'Email service not configured' };
    }
    await createTransporter().sendMail({
      from: `"AI Stupid Level" <${from}>`,
      // Never put the sender's address in From: — we are not authorised to sign
      // for their domain, and DMARC-protected senders would fail outright.
      // Reply-To is the correct header for "answer this person".
      ...(replyTo ? { replyTo } : {}),
      to, subject, html, text,
    });
    return { success: true };
  } catch (error: any) {
    // A failed email must never break signup or checkout. Log and move on.
    console.error(`[EMAIL] "${subject}" to ${to} failed:`, error?.message || error);
    return { success: false, error: error?.message || 'Send failed' };
  }
}

/** What a new account is for, which decides what its welcome email may promise. */
export type WelcomeKind = 'plan' | 'provider' | 'member' | 'paid';

/**
 * Sent once, immediately after an account is created.
 *
 * Password sign-ups get it with a confirmation link: since 2026-10-04 they must confirm
 * their email before they can sign in, so this email is how the account is finished.
 * Google and GitHub sign-ups get it without one, because the provider has already
 * verified the address.
 *
 * There are no free accounts since 2026-11-26, so the email says what comes next for this kind
 * of account and promises nothing before it:
 *  - 'plan': a regular account. It pays before it is used; the confirmation link leads on to
 *    payment for the plan chosen at sign-up.
 *  - 'provider': a provider account, which is free and goes on to provider set-up.
 *  - 'member': someone invited to a team's workspace, who goes back to the invitation.
 *  - 'paid': an account its first payment has just opened (from 2026-12-09 a regular sign-up pays
 *    before it has an account; lib/pending-signup.ts). With a link (a password account): confirm
 *    the email to activate the account, then sign in. Without one (Google, GitHub): sign in.
 */
export async function sendWelcomeEmail(
  email: string, name?: string | null, verifyLink?: string | null, kind: WelcomeKind = 'plan',
) {
  const hello = name ? `Hi ${esc(name)},` : '';
  const hi = name ? `Hi ${name},\n\n` : '';
  const thanks = `Thank you,\nThe AI Stupid Level team\n${SITE}\n`;
  // Short enough that every row stays on one line on a phone.
  const rows: Array<[string, string]> = kind === 'plan' || kind === 'paid'
    ? [
      ['Tracked models', `${PLANS.pro.watchedModels} or more`],
      ['Weekly summary', 'Every Monday'],
      ['Change alerts', 'When a model moves'],
    ]
    : [];
  const rowsText = rows.length ? rows.map(([k, v]) => `  ${k}: ${v}`).join('\n') + '\n\n' : '';
  const REFUND = 'risk-free for 7 days: a full refund on your first subscription';

  if (verifyLink) {
    // What the one click leads to, by kind.
    const next = kind === 'paid'
      ? {
        heading: 'Confirm your email to activate your account',
        preheader: 'Your payment is received. One click, then sign in.',
        html: `Your payment is received and your plan is ready. Confirm your email address with one click to ` +
          `activate your account, then sign in.`,
        text: `Your payment is received and your plan is ready. Confirm your email address to activate your ` +
          `account, then sign in:\n\n${verifyLink}\n\n`,
      }
      : kind === 'plan'
      ? {
        heading: 'Confirm your email to continue',
        preheader: 'One click, then secure payment, and your plan is active.',
        html: `Confirm your email address with one click; the link takes you straight on to secure payment for ` +
          `the plan you chose. Your plan is active the moment you pay, ${REFUND}.`,
        text: `Confirm your email address; the link takes you on to secure payment for the plan you chose:\n\n` +
          `${verifyLink}\n\nYour plan is active the moment you pay, ${REFUND}.\n\n`,
      }
      : kind === 'provider'
        ? {
          heading: 'Confirm your email to finish signing up',
          preheader: 'One click, then add your company and your endpoint.',
          html: `Confirm your email address with one click, then add your company, your endpoint and your API key. ` +
            `A provider account is free, with no card.`,
          text: `Confirm your email address:\n\n${verifyLink}\n\n` +
            `Then add your company, your endpoint and your API key. A provider account is free, with no card.\n\n`,
        }
        : {
          heading: 'Confirm your email to finish signing up',
          preheader: 'One click, then back to your invitation.',
          html: `Confirm your email address with one click; the link takes you back to your invitation.`,
          text: `Confirm your email address; the link takes you back to your invitation:\n\n${verifyLink}\n\n`,
        };
    // A paid account that did not ask for this was signed up, and paid for, by somebody else.
    const notYou = kind === 'paid'
      ? 'If you did not sign up, do not confirm: the account stays closed, and you can tell us through the contact page.'
      : 'If you did not create an account, you can ignore this email and nothing will happen.';
    return deliver(
      email,
      kind === 'paid' ? 'Confirm your email to activate your AI Stupid Level account' : 'Welcome to AI Stupid Level: confirm your email',
      renderEmail({
        heading: next.heading,
        preheader: next.preheader,
        intro: `${hello ? `${hello} w` : 'W'}elcome to AI Stupid Level. ${next.html}`,
        rows,
        ctaLabel: 'Confirm my email',
        ctaUrl: verifyLink,
        signoff: true,
        footnote:
          linkFallback(verifyLink) +
          `<br><br>The link is valid for 24 hours${kind === 'paid' ? '; the sign-in page sends a new one' : ''}. ${notYou}`,
      }),
      `${hi}Welcome to AI Stupid Level. ${next.text}` +
      rowsText +
      `The link is valid for 24 hours${kind === 'paid' ? '; the sign-in page sends a new one' : ''}. ${notYou}\n\n` +
      thanks
    );
  }

  // An account its first payment has just opened, signed up with Google or GitHub: nothing to
  // confirm, so this says it is ready and how to get in.
  if (kind === 'paid') {
    const signin = `${SITE}/auth/signin`;
    return deliver(
      email,
      'Welcome to AI Stupid Level: your account is active',
      renderEmail({
        heading: 'Your account is active',
        preheader: 'Payment received. Sign in with Google or GitHub to start.',
        intro:
          `${hello ? `${hello} y` : 'Y'}our payment is received and your account is active, ${REFUND}. Sign in with the ` +
          `Google or GitHub account you signed up with, then choose the models your work depends on: we will tell you ` +
          `when their measured performance changes, and just as usefully when it does not.`,
        rows,
        ctaLabel: 'Sign in',
        ctaUrl: signin,
        signoff: true,
        footnote:
          'You can turn off the weekly summary and alerts any time in your ' +
          `<a href="${SITE}/account/settings" style="color:#1a73e8;text-decoration:none;">account settings</a>. ` +
          'We never sell your data and take no money from any model provider.',
      }),
      `${hi}Your payment is received and your AI Stupid Level account is active, ${REFUND}.\n\n` +
      `Sign in with the Google or GitHub account you signed up with:\n${signin}\n\n` +
      `Then choose the models your work depends on and we will tell you when their measured\n` +
      `performance changes, and when it does not.\n\n` +
      rowsText +
      `You can turn off the summary and alerts any time in your account settings:\n${SITE}/account/settings\n\n` +
      thanks
    );
  }

  // Google and GitHub sign-ups: the address is already confirmed, so this is only the welcome.
  if (kind === 'provider') {
    const start = `${SITE}/account/provider/new`;
    return deliver(
      email,
      'Welcome to AI Stupid Level',
      renderEmail({
        heading: 'Welcome to AI Stupid Level',
        preheader: 'Your provider account is created, free and with no card.',
        intro:
          `${hello ? `${hello} y` : 'Y'}our provider account is created, free and with no card. Add your company, ` +
          `your endpoint and your API key, and choose when benchmarking starts.`,
        ctaLabel: 'Set up my provider account',
        ctaUrl: start,
        signoff: true,
        footnote: 'We never sell your data.',
      }),
      `${hi}Your AI Stupid Level provider account is created, free and with no card.\n\n` +
      `Add your company, your endpoint and your API key, and choose when benchmarking starts:\n${start}\n\n` +
      thanks
    );
  }
  if (kind === 'member') {
    return deliver(
      email,
      'Welcome to AI Stupid Level',
      renderEmail({
        heading: 'Welcome to AI Stupid Level',
        preheader: 'Your account is created.',
        intro:
          `${hello ? `${hello} y` : 'Y'}our account is created. Open your invitation again to join your team's ` +
          `workspace: its watchlist, its projects and their alerts.`,
        signoff: true,
        footnote: 'We never sell your data and take no money from any model provider.',
      }),
      `${hi}Your AI Stupid Level account is created. Open your invitation again to join your team's workspace.\n\n` +
      thanks
    );
  }
  return deliver(
    email,
    'Welcome to AI Stupid Level',
    renderEmail({
      heading: 'Welcome to AI Stupid Level',
      preheader: 'Your plan is active the moment you complete payment.',
      intro:
        `${hello ? `${hello} y` : 'Y'}our account is created. Your plan is active the moment you complete payment, ` +
        `${REFUND}. Then choose the models your work depends on: we will tell you when their measured ` +
        `performance changes, and just as usefully when it does not.`,
      rows,
      ctaLabel: 'Choose your models',
      ctaUrl: `${SITE}/watchlist`,
      signoff: true,
      footnote:
        'You can turn off the weekly summary and alerts any time in your ' +
        `<a href="${SITE}/account/settings" style="color:#1a73e8;text-decoration:none;">account settings</a>. ` +
        'We never sell your data and take no money from any model provider.',
    }),
    `${hi}Your AI Stupid Level account is created. Your plan is active the moment you complete payment,\n` +
    `${REFUND}.\n\n` +
    `Then choose the models your work depends on and we will tell you when their measured\n` +
    `performance changes, and when it does not:\n${SITE}/watchlist\n\n` +
    rowsText +
    `You can turn off the summary and alerts any time in your account settings:\n${SITE}/account/settings\n\n` +
    thanks
  );
}

/**
 * Sent once a subscription starts. Two variants:
 *
 *  - paid (opts.paid; every subscription since 2026-11-13, lib/paid-start.ts): the plan is active
 *    and was charged; it states the amount, the next charge and, when the checkout offered one,
 *    the refund deadline (a durable record of what the customer agreed to);
 *  - trial (opts.trialEnds): a subscription that began with a trial before the paid start,
 *    which Checkout sessions opened before that release can still create.
 */
export async function sendPurchaseConfirmationEmail(
  email: string,
  opts: {
    planLabel: string;
    /** The list price per interval, e.g. "$1,290.00". */
    amount: string;
    interval: string;
    trialEnds?: string | null;
    paid?: {
      /** What was charged, from the invoice (discounts included), e.g. "$1,290.00". */
      amount: string;
      /** The day it was charged, when not today (a confirmation the billing watch sends late). */
      paidOn?: string | null;
      nextCharge: string | null;
      /** "20 November 2026, 15:06 UTC", or null when this purchase has no refund window. */
      refundUntil: string | null;
    };
  },
) {
  if (opts.paid) return sendPaidConfirmation(email, opts.planLabel, opts.amount, opts.interval, opts.paid);
  const rows: Array<[string, string]> = [
    ['Plan', opts.planLabel],
    ['Price', `${opts.amount} / ${opts.interval}`],
  ];
  // Being explicit about the first charge date is the single biggest driver of
  // "I didn't expect this" refund requests. State it plainly.
  if (opts.trialEnds) rows.push(['First charge', opts.trialEnds]);

  const intro = opts.trialEnds
    ? `Your ${opts.planLabel} trial has started. You will not be charged until the date below, and you can cancel before then from your billing page without paying anything.`
    : `Your ${opts.planLabel} subscription is active. Here is what you bought.`;

  return deliver(
    email,
    `Your AI Stupid Level ${opts.planLabel} subscription`,
    renderEmail({
      heading: opts.trialEnds ? 'Your trial has started' : 'Subscription confirmed',
      intro,
      rows,
      ctaLabel: 'Open your dashboard',
      ctaUrl: 'https://aistupidlevel.info/watchlist',
      footnote:
        'Manage or cancel your subscription any time from your account settings. ' +
        'Provider inference is billed separately by your own AI providers — we never mark it up.',
    }),
    `${intro}\n\n` + rows.map(([k, v]) => `  ${k}: ${v}`).join('\n') +
    `\n\nDashboard: https://aistupidlevel.info/watchlist\n` +
    `Manage or cancel any time in your account settings.\n`
  );
}

/** The paid variant of the purchase confirmation. */
function sendPaidConfirmation(
  email: string, planLabel: string, list: string, interval: string,
  paid: { amount: string; paidOn?: string | null; nextCharge: string | null; refundUntil: string | null },
) {
  const until = paid.refundUntil;
  const intro = `Your ${planLabel} subscription is active and we have charged ${paid.amount}.` + (until
    ? ` If it is not right for you, choose Cancel and refund on your billing page before ${until} and we will refund the full ${paid.amount}.`
    : '');
  const rows: Array<[string, string]> = [
    ['Plan', planLabel],
    paid.paidOn ? ['Paid', `${paid.amount} on ${paid.paidOn}`] : ['Paid today', paid.amount],
    ['Price', `${list} / ${interval}`],
    ...(paid.nextCharge ? [['Next charge', paid.nextCharge] as [string, string]] : []),
    ...(until ? [['Full refund until', until] as [string, string]] : []),
  ];
  const billing = `${SITE}/account/billing`;
  const after = 'Cancelling there stops the next renewal, and you keep the plan until the end of the period you have paid for.';
  const footnote = 'Manage or cancel your subscription any time from your billing page. ' +
    'Provider inference is billed separately by your own AI providers — we never mark it up.';
  return deliver(
    email,
    `Your AI Stupid Level ${planLabel} subscription`,
    renderEmail({
      heading: 'Subscription confirmed',
      preheader: `Paid ${paid.amount}.${until ? ` Full refund available until ${until}.` : ''}`,
      intro,
      rows,
      paragraphs: [
        `Your billing page: <a href="${billing}" style="color:#1a73e8;text-decoration:none;">aistupidlevel.info/account/billing</a>. ${after}`,
      ],
      ctaLabel: 'Open your dashboard',
      ctaUrl: 'https://aistupidlevel.info/watchlist',
      footnote,
    }),
    `${intro}\n\n` + rows.map(([k, v]) => `  ${k}: ${v}`).join('\n') +
    `\n\nYour billing page: ${billing}\n${after}\n\n` +
    `Dashboard: https://aistupidlevel.info/watchlist\n` +
    `Manage or cancel any time from your billing page. Provider inference is billed separately by your own AI providers; we never mark it up.\n`
  );
}

/**
 * What an account is left with once its plan is gone, said in the emails below. An account from
 * before 2026-11-26 (and a provider or workspace member) goes back to the free plan: `keepsFree`,
 * the default. An account opened since has no free plan: it is kept, with its watchlist and
 * settings, and is unlocked again when it subscribes (lib/account-access.ts keepsFreePlan).
 */
const KEPT = 'Your account, watchlist and settings are kept, and are unlocked again as soon as you subscribe.';

/**
 * Cancel and refund within the 7-day window (lib/paid-start.ts): the plan has ended and every
 * payment on it was refunded. From hello@, so a reply reaches a person.
 */
export async function sendRefundConfirmationEmail(
  email: string,
  opts: { planLabel: string; amount: string; ended: string; keepsFree?: boolean },
) {
  const intro =
    `We have ended your ${opts.planLabel} subscription and refunded ${opts.amount}, as you asked. ` +
    'Refunds usually reach your account within 5 to 10 business days, depending on your bank.';
  const rows: Array<[string, string]> = [
    ['Plan', opts.planLabel],
    ['Refunded', opts.amount],
    ['Ended', opts.ended],
  ];
  const stay = opts.keepsFree === false
    ? `${KEPT} You can do that at any time.`
    : 'Your account, watchlist and settings stay as they are, on the free plan. You can subscribe again at any time.';
  const footnote = 'Questions about your refund? Reply to this email and we will help.';
  return deliver(
    email,
    'Your AI Stupid Level refund',
    renderEmail({
      heading: 'Your refund is on its way',
      preheader: `${opts.amount} is on its way back to you.`,
      intro,
      rows,
      paragraphs: [stay],
      ctaLabel: 'See plans',
      ctaUrl: `${SITE}/pricing`,
      footnote,
    }),
    `${intro}\n\n` + rows.map(([k, v]) => `  ${k}: ${v}`).join('\n') +
    `\n\n${stay}\n\nSee plans: ${SITE}/pricing\n\n${footnote}\n`,
    undefined,
    HELLO,
  );
}

/** Sent from the trial_will_end webhook, three days before the first charge. */
export async function sendTrialEndingEmail(
  email: string,
  opts: { planLabel: string; amount: string; chargeDate: string },
) {
  return deliver(
    email,
    `Your ${opts.planLabel} trial ends in 3 days`,
    renderEmail({
      heading: 'Your trial ends in three days',
      intro:
        `On ${opts.chargeDate} your ${opts.planLabel} plan will renew at ${opts.amount}. ` +
        `No action is needed if you want to continue. If it has not been useful, cancel before ` +
        `then and you will not be charged.`,
      rows: [
        ['Plan', opts.planLabel],
        ['Renews on', opts.chargeDate],
        ['Amount', opts.amount],
      ],
      ctaLabel: 'Review your account',
      ctaUrl: `${SITE}/account/billing`,
      footnote:
        'We would rather you cancelled than paid for something you are not using — ' +
        'if it is not earning its place, tell us what was missing.',
    }),
    `Your ${opts.planLabel} trial ends on ${opts.chargeDate}, when it renews at ${opts.amount}.\n\n` +
    `No action is needed to continue. To cancel before being charged:\n` +
    `${SITE}/account/billing\n`
  );
}

/**
 * A renewal charge failed. Sent once per unpaid invoice (lib/billing-watch.ts), on the first
 * failure: Stripe keeps retrying, and cancels the subscription if every retry fails.
 */
export async function sendPaymentFailedEmail(
  email: string,
  opts: { planLabel: string; amount: string; nextAttempt: string | null; keepsFree?: boolean },
) {
  // A payment is tried twice at most (lib/billing-end.ts): this goes out after the first failure,
  // so the attempt it names is the last one.
  const then = opts.keepsFree === false ? 'your access will end until you subscribe again' : 'your account will move to the free plan';
  const outcome = opts.nextAttempt
    ? `We will try once more on ${opts.nextAttempt}. If that payment also fails, your subscription will be cancelled, nothing further will be charged, and ${then}.`
    : `If the payment keeps failing, your subscription will be cancelled and ${then}.`;
  return deliver(
    email,
    'Your AI Stupid Level payment did not go through',
    renderEmail({
      heading: 'Your payment did not go through',
      preheader: 'Update your payment method to keep your subscription.',
      intro:
        `We could not collect the payment for your ${opts.planLabel} subscription. ${outcome} ` +
        `To keep it, update your payment method.`,
      rows: [
        ['Plan', opts.planLabel],
        ['Amount due', opts.amount],
        ...(opts.nextAttempt ? [['Next attempt', opts.nextAttempt] as [string, string]] : []),
      ],
      ctaLabel: 'Update payment method',
      ctaUrl: `${SITE}/account/billing`,
      footnote: `If you meant to stop, you do not need to do anything. Questions: <a href="${SITE}/contact" style="color:#1a73e8;text-decoration:none;">contact us</a>.`,
    }),
    `We could not collect the payment for your ${opts.planLabel} subscription (${opts.amount}). ${outcome}\n\n` +
    `Update your payment method: ${SITE}/account/billing\n`
  );
}

/** The subscription was cancelled because its payments failed (lib/billing-watch.ts). */
export async function sendSubscriptionCancelledUnpaidEmail(email: string, opts: { planLabel: string; keepsFree?: boolean }) {
  const walled = opts.keepsFree === false;
  return deliver(
    email,
    'Your AI Stupid Level subscription has been cancelled',
    renderEmail({
      heading: 'There is a problem with your billing',
      preheader: 'Your subscription has been cancelled.',
      intro:
        `We could not collect the payment for your ${opts.planLabel} subscription, so it has been cancelled ` +
        (walled
          ? `and your access has ended. ${KEPT}`
          : `and your account is now on the free plan. Your account, watchlist and settings are unchanged, ` +
            `and you can subscribe again at any time.`),
      ctaLabel: 'See plans',
      ctaUrl: `${SITE}/pricing`,
      footnote: `If you think this is a mistake, <a href="${SITE}/contact" style="color:#1a73e8;text-decoration:none;">contact us</a>.`,
    }),
    `We could not collect the payment for your ${opts.planLabel} subscription, so it has been cancelled ` +
    (walled
      ? `and your access has ended. ${KEPT}\n${SITE}/pricing\n`
      : `and your account is now on the free plan. You can subscribe again at any time:\n${SITE}/pricing\n`)
  );
}

/**
 * The customer cancelled, and the period already paid for runs on (lib/billing-watch.ts
 * notifyCancellationConfirmed). Says when the plan ends, that nothing more is charged, and that
 * it can still be resumed until then.
 */
export async function sendCancellationConfirmedEmail(email: string, opts: { planLabel: string; endsOn: string | null; trial?: boolean }) {
  // A trial was never charged, so "again" would be untrue of it.
  const charged = opts.trial ? 'you will not be charged' : 'you will not be charged again';
  const until = opts.endsOn
    ? `You keep ${opts.planLabel} until ${opts.endsOn}, and ${charged}.`
    : `You keep ${opts.planLabel} until the end of the period you have paid for, and ${charged}.`;
  return deliver(
    email,
    'Your AI Stupid Level subscription is cancelled',
    renderEmail({
      heading: 'Your subscription is cancelled',
      preheader: opts.endsOn ? `You keep ${opts.planLabel} until ${opts.endsOn}.` : 'It will not renew.',
      intro:
        `Your ${opts.planLabel} subscription is cancelled and will not renew. ${until} ` +
        `If you change your mind, you can resume it from your billing page any time before then.`,
      rows: [
        ['Plan', opts.planLabel],
        ...(opts.endsOn ? [['Ends on', opts.endsOn] as [string, string]] : []),
      ],
      ctaLabel: 'Open billing',
      ctaUrl: `${SITE}/account/billing`,
      footnote: `If you did not cancel, <a href="${SITE}/contact" style="color:#1a73e8;text-decoration:none;">contact us</a>.`,
    }),
    `Your ${opts.planLabel} subscription is cancelled and will not renew. ${until} ` +
    `If you change your mind, you can resume it from your billing page any time before then:\n${SITE}/account/billing\n`
  );
}

/**
 * The customer cancelled while a payment was owed, so the subscription ended at once
 * (lib/billing-end.ts): nothing more is charged.
 */
export async function sendCancelledNowEmail(email: string, opts: { planLabel: string; keepsFree?: boolean }) {
  const body =
    `Your ${opts.planLabel} subscription is cancelled, effective immediately. Nothing further will be charged, ` +
    (opts.keepsFree === false
      ? `and your access has ended. ${KEPT}`
      : `and your account is now on the free plan. Your account, watchlist and settings are unchanged, ` +
        `and you can subscribe again at any time.`);
  return deliver(
    email,
    'Your AI Stupid Level subscription is cancelled',
    renderEmail({
      heading: 'Your subscription is cancelled',
      preheader: 'Nothing further will be charged.',
      intro: body,
      ctaLabel: 'See plans',
      ctaUrl: `${SITE}/pricing`,
      footnote: `If you did not cancel, <a href="${SITE}/contact" style="color:#1a73e8;text-decoration:none;">contact us</a>.`,
    }),
    `${body}\n${SITE}/pricing\n`
  );
}

/** A cancelled subscription reached its end: the account is on the free plan now, or kept until it subscribes again. */
export async function sendSubscriptionEndedEmail(email: string, opts: { planLabel: string; keepsFree?: boolean }) {
  const walled = opts.keepsFree === false;
  const body = walled
    ? `Your ${opts.planLabel} subscription has ended. Nothing further will be charged. ${KEPT}`
    : `Your ${opts.planLabel} subscription has ended and your account is now on the free plan. ` +
      `Nothing further will be charged. Your account, watchlist and settings are unchanged, ` +
      `and you can subscribe again at any time.`;
  return deliver(
    email,
    'Your AI Stupid Level subscription has ended',
    renderEmail({
      heading: 'Your subscription has ended',
      preheader: walled ? 'Your account is kept. Subscribe again at any time.' : 'Your account is now on the free plan.',
      intro: body,
      ctaLabel: 'See plans',
      ctaUrl: `${SITE}/pricing`,
      footnote: `Questions: <a href="${SITE}/contact" style="color:#1a73e8;text-decoration:none;">contact us</a>.`,
    }),
    `${body}\n${SITE}/pricing\n`
  );
}

/**
 * The original $4.99 Pro subscription moves to the current Pro price after its twelve months
 * (lib/billing-watch.ts). Sent at least 30 days before the first charge at $12, as the terms
 * promise, from hello@ so a reply reaches a person. Keeping the subscription takes nothing; the
 * cancel link (lib/cancel-link.ts) opens a page that asks before anything is cancelled.
 */
export async function sendLegacyPriceChangeEmail(
  email: string,
  opts: { started: string; changes: string; cancelUrl: string },
) {
  const link = (href: string, label: string) => `<a href="${href}" style="color:#1a73e8;font-weight:600;">${label}</a>`;
  return deliver(
    email,
    'Your AI Stupid Level subscription price is changing',
    renderEmail({
      heading: 'Your subscription is moving to $12 a month',
      preheader: `From ${opts.changes}. To keep your subscription, you do not need to do anything.`,
      intro:
        `Thank you for being one of our first subscribers. You joined on ${opts.started} at our original price of ` +
        `$4.99 a month, which covers your first 12 months. From your renewal on ${opts.changes}, your Pro ` +
        `subscription moves to our current Pro price of $12 a month.`,
      rows: [
        ['Plan', 'Pro'],
        ['Your price now', '$4.99 a month'],
        [`From ${opts.changes}`, '$12 a month'],
      ],
      paragraphs: [
        `To keep your subscription, you do not need to do anything. It renews on the same payment method, and ` +
        `your account, watchlist and alerts stay as they are. Everything Pro includes is on our ${link(`${SITE}/pricing`, 'pricing page')}.`,
        `If you would rather not continue, you can ${link(opts.cancelUrl, 'cancel your subscription')} at any time ` +
        `before ${opts.changes}. You will not be charged again, and you keep full access until the end of the ` +
        `period you have already paid for.`,
      ],
      signoff: true,
      footnote: 'Questions about this change? Reply to this email and we will help.',
    }),
    `Thank you for being one of our first subscribers. You joined on ${opts.started} at our original price of ` +
    `$4.99 a month, which covers your first 12 months. From your renewal on ${opts.changes}, your Pro subscription ` +
    `moves to our current Pro price of $12 a month.\n\n` +
    `To keep your subscription, you do not need to do anything. It renews on the same payment method, and your ` +
    `account, watchlist and alerts stay as they are. Everything Pro includes: ${SITE}/pricing\n\n` +
    `If you would rather not continue, you can cancel your subscription at any time before ${opts.changes}. ` +
    `You will not be charged again, and you keep full access until the end of the period you have already paid for:\n` +
    `${opts.cancelUrl}\n\n` +
    `Questions about this change? Reply to this email and we will help.\n\n` +
    `Thank you,\nThe AI Stupid Level team\n`,
    undefined,
    HELLO,
  );
}

/** Confirm-your-address link, sent again on request (sign-in page, sign-up page, settings). */
export async function sendVerificationEmail(email: string, verifyLink: string) {
  return deliver(
    email,
    'Confirm your email address',
    renderEmail({
      heading: 'Confirm your email address',
      preheader: 'One click to finish setting up your account.',
      intro:
        'Here is a new link to confirm your email address and finish setting up your AI Stupid ' +
        'Level account. It takes one click.',
      ctaLabel: 'Confirm my email',
      ctaUrl: verifyLink,
      footnote:
        linkFallback(verifyLink) +
        '<br><br>The link is valid for 24 hours, and any earlier link no longer works. If you did ' +
        'not create an account, you can ignore this email.',
    }),
    `Confirm your email address\n\n` +
    `Open this link to confirm your email and finish setting up your AI Stupid Level account:\n\n` +
    `${verifyLink}\n\n` +
    `The link is valid for 24 hours, and any earlier link no longer works.\n` +
    `If you did not create an account, ignore this email.\n`
  );
}


/** Sent once an account has been deleted (app/api/account/delete), to the address it had. */
export async function sendAccountDeletedEmail(email: string) {
  // Short labels, so every row stays on one line on a phone.
  const rows: Array<[string, string]> = [
    ['Watchlist and alerts', 'Deleted'],
    ['Smart Router data', 'Deleted'],
    ['Data API keys', 'Deleted'],
    ['Forum posts', 'Shown as “Deleted user”'],
  ];
  return deliver(
    email,
    'Your AI Stupid Level account has been deleted',
    renderEmail({
      heading: 'Your account has been deleted',
      preheader: 'Your account and the data linked to it are gone.',
      intro:
        'As you asked, we have deleted your AI Stupid Level account and the data linked to it. You will ' +
        'not receive any more email from us, and you can create a new account with this address at any time.',
      rows,
      signoff: true,
      footnote:
        'We keep only what we must: invoices for past payments (held by Stripe, our payment provider) ' +
        'and any messages you sent us. If you did not ask for this, reply to this email straight away.',
    }),
    `Your AI Stupid Level account has been deleted.\n\n` +
    `As you asked, we have deleted your account and the data linked to it. You will not receive any\n` +
    `more email from us, and you can create a new account with this address at any time.\n\n` +
    rows.map(([k, v]) => `  ${k}: ${v}`).join('\n') + '\n\n' +
    `We keep only what we must: invoices for past payments (held by Stripe) and any messages you sent us.\n` +
    `If you did not ask for this, reply to this email straight away.\n\n` +
    `Thank you,\nThe AI Stupid Level team\n${SITE}\n`,
    CONTACT_INBOX,
  );
}


// ─── Contact form ────────────────────────────────────────────────────────────

/**
 * Where public enquiries are routed.
 *
 * NOTE ON THE ADDRESS: components/EnterpriseContact.tsx has carried
 * `ionutvisan@studioplatforms.eu` (with the "t") since it was written, and that
 * is used as the default here. The brief for this form said "ionuvisan", one
 * letter shorter. Rather than guess in a way that fails silently — a wrong
 * address means sales enquiries bounce into nothing and nobody finds out — the
 * value is overridable without a deploy. Set CONTACT_INBOX in .env.local if the
 * shorter spelling is the correct one.
 */
export const CONTACT_INBOX = process.env.CONTACT_INBOX || 'ionutvisan@studioplatforms.eu';

const TOPIC_LABEL: Record<string, string> = {
  general: 'General',
  enterprise: 'Enterprise',
  sales: 'Sales and pricing',
  'custom-benchmark': 'Custom benchmarking',
  support: 'Support',
  security: 'Security',
  press: 'Press',
  provider: 'Provider listing',
  investment: 'Investment',
};

/** HTML-escape untrusted text before it goes into an email body. */
function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Tell the operator that someone got in touch.
 *
 * Reply-To is the sender, so answering is one keystroke. The body carries
 * everything needed to reply without opening the database.
 */
export async function sendContactNotification(msg: {
  id: number;
  name?: string | null;
  email: string;
  company?: string | null;
  topic: string;
  message: string;
  accountPlan?: string | null;
}) {
  const label = TOPIC_LABEL[msg.topic] ?? msg.topic;
  const rows: Array<[string, string]> = [
    ['From', esc(msg.name ? `${msg.name} <${msg.email}>` : msg.email)],
    ['Topic', esc(label)],
  ];
  if (msg.company) rows.push(['Company', esc(msg.company)]);
  if (msg.accountPlan) rows.push(['Account', esc(msg.accountPlan)]);
  rows.push(['Reference', `#${msg.id}`]);

  const text =
    `New ${label.toLowerCase()} enquiry (#${msg.id})\n\n` +
    `From: ${msg.name ? `${msg.name} <${msg.email}>` : msg.email}\n` +
    (msg.company ? `Company: ${msg.company}\n` : '') +
    (msg.accountPlan ? `Account: ${msg.accountPlan}\n` : '') +
    `\n${msg.message}\n`;

  return deliver(
    CONTACT_INBOX,
    `[${label}] ${msg.name || msg.email} — AI Stupid Level`,
    renderEmail({
      heading: `New ${label.toLowerCase()} enquiry`,
      intro: `<span style="white-space:pre-wrap;">${esc(msg.message)}</span>`,
      rows,
      ctaLabel: 'Reply',
      ctaUrl: `mailto:${msg.email}`,
      footnote: `Stored as contact_messages #${msg.id}. Reply to this email to answer ${esc(msg.email)} directly.`,
    }),
    text,
    msg.email,
  );
}

/**
 * The name as the acknowledgement may repeat it, HTML-escaped. The acknowledgement goes to whatever
 * address was typed into the form, so the name is the one piece of a stranger's text it carries:
 * unescaped, a name of `<a href=…>…</a>` arrived as a working link in a mail signed for our domain.
 * Escaping alone still leaves a bare URL as text, which mail clients turn into a link, so a name
 * holding one (a scheme, www., an @, a domain-like word, seven or more digits) gets the greeting a
 * message without a name gets. Measured on the stored messages and account names: real names pass.
 */
function ackName(name?: string | null): string | null {
  const n = (name ?? '').trim();
  if (!n) return null;
  if (/:\/\/|www\.|@/i.test(n)) return null;
  // No `u` flag here: this tree type-checks for ES5. A domain-like word is any non-space character, a dot
  // (ASCII, ideographic or fullwidth), then two more; digits count ASCII, fullwidth and Arabic-Indic forms.
  if (/[^\s.\u3002\uFF0E\uFF61][.\u3002\uFF0E\uFF61][^\s.\u3002\uFF0E\uFF61]{2,}/.test(n)) return null;
  if ((n.match(/[0-9\uFF10-\uFF19\u0660-\u0669\u06F0-\u06F9]/g) ?? []).length >= 7) return null;
  return esc(n);
}

/**
 * Confirm receipt to the person who wrote in.
 *
 * Deliberately does not echo their message back: a form that mails an
 * attacker-controlled body to an arbitrary address is a spam relay, and the
 * value of the acknowledgement is the promise of a reply, not a transcript.
 */
export async function sendContactAcknowledgement(to: string, name?: string | null) {
  const shown = ackName(name);
  const who = shown ? `${shown}, thanks` : 'Thanks';
  return deliver(
    to,
    'We have your message — AI Stupid Level',
    renderEmail({
      heading: 'Thanks for getting in touch',
      intro:
        `${who} for writing to us. Your message has reached a person, not a queue — ` +
        `we answer every message ourselves, usually within one business day.`,
      footnote:
        'If it is urgent, replying to this email adds to the same thread. ' +
        'You are receiving this because you used the contact form on aistupidlevel.info.',
    }),
    `Thanks for getting in touch.\n\nYour message has reached a person, not a queue — we answer ` +
    `every message ourselves, usually within one business day.\n\nAI Stupid Level\nhttps://aistupidlevel.info\n`,
  );
}

/** Tell the operator about a newly PAID workload assessment. Sent once, when payment is confirmed. */
export async function sendAssessmentNotification(req: {
  id: number;
  contactEmail: string;
  company?: string | null;
  workload: string;
  candidateModels?: string | null;
  taskCount?: number | null;
  amount: string;
}) {
  const rows: Array<[string, string]> = [['From', esc(req.contactEmail)]];
  if (req.company) rows.push(['Company', esc(req.company)]);
  if (req.candidateModels) rows.push(['Candidate models', esc(req.candidateModels)]);
  if (req.taskCount) rows.push(['Tasks', String(req.taskCount)]);
  rows.push(['Paid', esc(req.amount)]);
  rows.push(['Reference', `#${req.id}`]);

  return deliver(
    CONTACT_INBOX,
    `[Assessment — paid] ${req.company || req.contactEmail} — AI Stupid Level`,
    renderEmail({
      heading: 'New paid workload assessment',
      intro: `<span style="white-space:pre-wrap;">${esc(req.workload)}</span>`,
      rows,
      ctaLabel: 'Reply to the customer',
      ctaUrl: `mailto:${req.contactEmail}`,
      footnote:
        `Stored as assessment_requests #${req.id}, status "paid". The customer was promised a scope ` +
        `confirmation within two business days — or a full refund (Stripe dashboard) if the workload ` +
        `cannot be measured.`,
    }),
    `New paid workload assessment (#${req.id}, ${req.amount})\n\nFrom: ${req.contactEmail}\n` +
    (req.company ? `Company: ${req.company}\n` : '') +
    `\n${req.workload}\n\nConfirm scope within two business days, or refund in full.\n`,
    req.contactEmail,
  );
}

/** Confirm a Smart Router top-up. */
export async function sendRouterCreditsConfirmation(to: string, opts: { requests: number; amountCents: number }) {
  const amount = `$${(opts.amountCents / 100).toLocaleString('en-US', { minimumFractionDigits: opts.amountCents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
  const rows: Array<[string, string]> = [
    ['Paid', amount],
    ['Added', `${opts.requests.toLocaleString('en-US')} Smart Router requests`],
    ['Used', 'Only after your plan’s monthly allowance, one per successful request'],
    ['Expiry', 'Credits do not expire'],
  ];
  const intro = 'Thank you — your Smart Router top-up has been added to your account.';
  return deliver(
    to,
    'Your Smart Router credits — AI Stupid Level',
    renderEmail({
      heading: 'Credits added',
      intro,
      rows,
      ctaLabel: 'See your balance',
      ctaUrl: 'https://aistupidlevel.info/account/billing',
      footnote: 'Stripe sends the invoice separately. Questions about a charge? Reply to this email.',
    }),
    `${intro}\n\n` + rows.map(([k, v]) => `  ${k}: ${v}`).join('\n') + `\n\nBalance: https://aistupidlevel.info/account/billing\n`,
    CONTACT_INBOX,
  );
}

/** Confirm a paid workload assessment to the customer: what happens next, and the guarantees. */
export async function sendAssessmentConfirmation(to: string, opts: { id: number; amount: string }) {
  const rows: Array<[string, string]> = [
    ['Reference', `Assessment #${opts.id}`],
    ['Paid', opts.amount],
    ['Next step', 'We confirm the scope with you within two business days'],
    ['Report', 'Within seven business days of us having your tasks'],
  ];
  const intro =
    'Thank you — your workload assessment is booked. A member of the team will write to you within two ' +
    'business days to agree the tasks, the three candidate models and the success criteria.';
  const footnote =
    'If, once we have read your workload, we cannot measure it, we refund the full amount before any work ' +
    'starts; we also refund in full if we cannot deliver the agreed report. The amount is credited against ' +
    'an annual plan bought within 30 days, up to that plan\u2019s price. Reply to this email to reach us directly.';
  return deliver(
    to,
    `Your workload assessment is booked (#${opts.id}) — AI Stupid Level`,
    renderEmail({ heading: 'Your assessment is booked', intro, rows, footnote }),
    `${intro}\n\n` + rows.map(([k, v]) => `  ${k}: ${v}`).join('\n') + `\n\n${footnote}\n\nAI Stupid Level\nhttps://aistupidlevel.info\n`,
    CONTACT_INBOX,
  );
}
