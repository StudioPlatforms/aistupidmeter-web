import { NextRequest, NextResponse } from 'next/server';
import { findUserByEmail, createUserWithPassword, createEmailVerificationToken } from '@/lib/db-client';
import { recordActivation } from '@/lib/activation';
import { sendWelcomeEmail } from '@/lib/email-service';
import { hashPassword, validateEmail, validatePasswordStrength } from '@/lib/password';
import { checkoutChoice, safeReturnPath, verificationLink } from '@/lib/return-path';
import { signupFlag, signupKind } from '@/lib/account-gate';
import { emailHasAccount, startSignup } from '@/lib/pending-signup';
import { signPayTicket } from '@/lib/pay-ticket';
import { clientIp, limited } from '@/lib/ip-rate-limit';
import { refuseMailForm } from '@/lib/mail-form-guard';

export async function POST(request: NextRequest) {
  const refused = await refuseMailForm(request, 'signup');
  if (refused) return refused;
  // Each sign-up emails the address it was given. Ten attempts an hour per IP is plenty for an
  // office behind one address and stops a single machine mailing a list of strangers.
  if (limited(`signup:${clientIp(request)}`, 10, 60 * 60_000)) {
    return NextResponse.json(
      { error: 'Too many sign-up attempts from this network. Please wait a while and try again.' },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const { email, password, name } = body;
    const returnTo = safeReturnPath(typeof body?.callbackUrl === 'string' ? body.callbackUrl : null);

    // Validate input
    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required' },
        { status: 400 }
      );
    }

    // Validate email format
    if (!validateEmail(email)) {
      return NextResponse.json(
        { error: 'Invalid email format' },
        { status: 400 }
      );
    }

    // Validate password strength
    const passwordValidation = validatePasswordStrength(password);
    if (!passwordValidation.valid) {
      return NextResponse.json(
        { error: passwordValidation.message },
        { status: 400 }
      );
    }

    // Check if user already exists (whatever capitals the address was typed with)
    const existingUser = findUserByEmail(email) || emailHasAccount(email);
    if (existingUser) {
      return NextResponse.json(
        { error: 'An account with this email already exists' },
        { status: 409 }
      );
    }

    // Hash password
    const passwordHash = await hashPassword(password);

    // A regular sign-up pays first (owner, 2026-12-09): no account is written and no email is
    // sent here. The sign-up is held with its password hash (lib/pending-signup.ts) and the browser
    // goes straight to payment for the plan chosen on the page; the payment opens the account, and
    // only then is the address asked to confirm. A provider sign-up and a team invitation are not
    // purchases: they go on below, as before.
    if (signupKind(returnTo) === 'plan') {
      const choice = checkoutChoice(returnTo);
      const signup = startSignup({ email, via: 'password', passwordHash, name, plan: choice.plan, interval: choice.interval });
      recordActivation(null, 'signup_started', choice.plan, { via: 'password', signup: signup.id, ...(choice.interval ? { interval: choice.interval } : {}) });
      const ticket = encodeURIComponent(await signPayTicket({ signupId: signup.id }));
      const payUrl = choice.plan
        ? `/api/stripe/checkout?plan=${choice.plan}&interval=${choice.interval}&ticket=${ticket}`
        : `/subscribe?ticket=${ticket}`;
      return NextResponse.json({ success: true, next: 'pay', payUrl }, { status: 201 });
    }

    // What is left here: a provider sign-up, which may sign in to set up its provider account and
    // is held there until it exists, and a Teams invitation, which inherits a plan. They are told
    // apart by where the sign-up is heading (its callbackUrl). See lib/account-gate.ts.
    const requiresSubscription = signupFlag(returnTo);

    // Create user
    const user = createUserWithPassword(email, passwordHash, name, requiresSubscription);
    // Entry point of the funnel. Everything downstream — first watchlist save,
    // checkout, renewal — is measured relative to this row.
    recordActivation((user as any)?.id ?? null, 'account_created', 'free');

    // Fire-and-forget: a mail failure must never fail a signup. sendWelcomeEmail
    // already swallows its own errors, and this catch covers the promise itself.
    // Password signups start unverified, and bulk mail only goes to verified
    // addresses — so the welcome email carries the confirmation link. OAuth
    // accounts arrive already verified by the provider and skip this.
    const uid = (user as any)?.id ?? null;
    const issued = uid ? createEmailVerificationToken(uid) : null;
    const base = process.env.NEXT_PUBLIC_APP_URL || 'https://aistupidlevel.info';
    // The page they signed up from (a plan's checkout, a model to watch) rides along in the link.
    const verifyLink = issued ? verificationLink(base, issued.token, returnTo) : null;
    // What the email promises depends on what the account is for: a plan to pay for, a free
    // provider account, or a team invitation (lib/account-gate.ts).
    void sendWelcomeEmail(email, name, verifyLink, signupKind(returnTo)).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        message: 'Account created successfully',
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Sign-up error:', error);
    return NextResponse.json(
      { error: 'Failed to create account. Please try again.' },
      { status: 500 }
    );
  }
}
