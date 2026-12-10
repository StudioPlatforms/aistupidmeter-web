import NextAuth, { CredentialsSignin } from 'next-auth';
import Google from 'next-auth/providers/google';
import GitHub from 'next-auth/providers/github';
import Credentials from 'next-auth/providers/credentials';
import { authConfig } from './auth.config';
import { 
  findUserByEmail, 
  findUserByEmailAnyCase,
  findUserById,
  createUserWithPassword,
  createUserWithOAuth,
  updateUserLastLogin,
  hasActiveSubscription,
  verifyUserEmail,
  dropUnprovenPassword
} from './lib/db-client';
import { sendWelcomeEmail } from './lib/email-service';
import { recordActivation } from './lib/activation';
import { consumeTicket, ssoRequiredFor } from '@/lib/sso';
import { planFor, entitlementsFor } from '@/lib/entitlements';
import { cookies } from 'next/headers';
import { isProviderSetup, needsSubscription, signupFlag, signupKind, workspaceExempt } from '@/lib/account-gate';
import { hasPendingInvite, withWorkspace, workspaceFor } from './lib/workspace-plan';
import { providerFor } from './lib/provider-membership';
import { membershipExempt } from './lib/account-access';
import { verifyPassword } from './lib/password';
import { startSignup } from './lib/pending-signup';
import { signPayTicket } from './lib/pay-ticket';
import { checkoutChoice } from './lib/return-path';

/**
 * Where a Google/GitHub sign-up was heading when it started (Auth.js keeps that in its
 * callback-url cookie): it tells a provider sign-up and a team invitation from an ordinary one.
 * `to` keeps the query too: a sign-up that started on a plan's button carries the plan there.
 * Null when it cannot be read, which is treated as an ordinary sign-up.
 */
async function oauthReturn(): Promise<{ path: string; to: string } | null> {
  try {
    const jar = await cookies();
    const raw = jar.get('__Secure-authjs.callback-url')?.value ?? jar.get('authjs.callback-url')?.value;
    if (!raw) return null;
    const u = new URL(raw, 'https://aistupidlevel.info');
    return { path: u.pathname, to: u.pathname + u.search };
  } catch {
    return null;
  }
}

/**
 * Why a password sign-in failed, as a code the sign-in form turns into a sentence.
 *
 * NextAuth v5 passes only CredentialsSignin errors to the browser, and only their
 * `code`. A plain `throw new Error('Incorrect password…')` reached the form as
 * "Configuration", which is what every failed sign-in showed until 2026-10-04.
 */
class SignInFailure extends CredentialsSignin {
  constructor(code: 'missing' | 'no_account' | 'use_google' | 'use_github' | 'use_social' | 'use_sso' | 'wrong_password' | 'unverified' | 'needs_subscription') {
    super();
    this.code = code;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    GitHub({
      clientId: process.env.GITHUB_CLIENT_ID!,
      clientSecret: process.env.GITHUB_CLIENT_SECRET!,
      // GitHub now names itself in the callback (RFC 9207: iss=https://github.com/login/oauth).
      // Without an issuer here Auth.js compares that against its placeholder and rejects every
      // GitHub sign-in as "unexpected iss" (error=Configuration); no GitHub account was created
      // after 16 Aug 2026 until this was set on 16 Oct.
      issuer: 'https://github.com/login/oauth',
    }),
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new SignInFailure('missing');
        }

        const email = credentials.email as string;
        const password = credentials.password as string;

        // Find user by email (as typed, then whatever its capitals)
        const user = findUserByEmail(email) ?? findUserByEmailAnyCase(email);

        if (!user) {
          throw new SignInFailure('no_account');
        }

        // An organisation that signs in through its own identity provider (lib/sso.ts).
        if (ssoRequiredFor(email, user.id)) {
          throw new SignInFailure('use_sso');
        }

        // Check if user has a password (not OAuth-only account)
        if (!user.password_hash) {
          if (user.oauth_provider === 'google') throw new SignInFailure('use_google');
          if (user.oauth_provider === 'github') throw new SignInFailure('use_github');
          throw new SignInFailure('use_social');
        }

        // Verify password
        const isValid = await verifyPassword(password, user.password_hash);

        if (!isValid) {
          throw new SignInFailure('wrong_password');
        }

        // Password sign-ups since 2026-10-04 confirm their email first. Older accounts
        // (verification_required = 0) are not locked out: they signed up when confirming
        // was optional, and some cannot receive our mail at all.
        if (user.verification_required && !user.email_verified) {
          throw new SignInFailure('unverified');
        }

        // Paid-only sign-up (owner, 2026-11-26): a regular account created since the change must
        // hold an active subscription before it can sign in — there are no free accounts any more.
        // Grandfathered accounts and provider/invite sign-ups carry requires_subscription = 0 and
        // are unaffected; the workspace-resolved subject keeps a paid Teams editor out of the gate.
        // They pay through the pre-login pay ticket (lib/pay-ticket.ts); SignInForm turns this code
        // into "finish your subscription" with a button that resumes payment.
        // An invited workspace member and a provider member are exempt, as in the session callback.
        // An account with an invitation still waiting may sign in to accept it; it stays walled
        // (session.gated) everywhere but the invitation page until it has joined.
        // A provider sign-up may sign in too, to set up its provider account; the session callback
        // holds it at provider set-up until that account exists.
        if (needsSubscription(withWorkspace(user.id, user)) && !isProviderSetup(user)
          && !(await membershipExempt(user.id)) && !hasPendingInvite(user.email)) {
          throw new SignInFailure('needs_subscription');
        }

        // Update last login
        updateUserLastLogin(user.id);

        return {
          id: user.id.toString(),
          email: user.email,
          name: user.name,
          image: user.avatar_url,
        };
      },
    }),

    /**
     * Enterprise SSO hand-off.
     *
     * This provider takes NO user-supplied identity — only an opaque ticket that
     * /api/sso/callback/* minted after it had already verified a signed OIDC id
     * token or SAML assertion. The ticket is single-use and expires in two
     * minutes, and `consumeTicket` marks it used in the same statement that
     * requires it to be unused, so two redemptions cannot race.
     *
     * It exists because NextAuth builds its provider list once at module load,
     * which makes a per-organisation identity provider impossible to express
     * there. Doing the IdP conversation in route handlers and redeeming the
     * result here keeps session issuance in exactly one place.
     */
    Credentials({
      id: 'sso-ticket',
      name: 'Single sign-on',
      credentials: { ticket: { label: 'Ticket', type: 'text' } },
      async authorize(credentials) {
        const ticket = String((credentials as any)?.ticket ?? '');
        if (!ticket) return null;

        const userId = consumeTicket(ticket);
        if (!userId) {
          throw new Error('That sign-in link has expired. Please start again.');
        }

        const user = findUserById(userId);
        if (!user) return null;

        updateUserLastLogin(user.id);
        return {
          id: user.id.toString(),
          email: user.email,
          name: user.name,
          image: user.avatar_url,
        };
      },
    }),
  ],
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      try {
        console.log('[AUTH] signIn callback started', {
          provider: account?.provider,
          email: user.email,
          hasAccount: !!account
        });

        // Handle OAuth sign-in (Google/GitHub)
        if (account?.provider === 'google' || account?.provider === 'github') {
          const email = user.email!;
          const provider = account.provider;

          console.log('[AUTH] Processing OAuth sign-in', { email, provider });

          // Check if user exists with this email (as the provider spells it, then whatever its
          // capitals: the session is keyed by the address as the account stores it)
          let dbUser = findUserByEmail(email) ?? findUserByEmailAnyCase(email);
          if (dbUser && dbUser.email !== email) user.email = dbUser.email;
          console.log('[AUTH] User lookup result:', { found: !!dbUser, email });

          // Addresses whose organisation requires single sign-on go through it (lib/sso.ts).
          if (ssoRequiredFor(email, dbUser?.id ?? null)) {
            return '/auth/signin?sso=required';
          }

          if (!dbUser) {
            // What the account is for (a plan, a provider account, a team invitation), read here
            // while the request's cookies are still in scope.
            const started = await oauthReturn();
            const startedFor = started?.path ?? null;

            // A regular sign-up pays first (owner, 2026-12-09). Google or GitHub has vouched for the
            // address, but no account is written and no session is given: returning an address
            // from this callback sends the browser there instead of signing it in. The sign-up is
            // held (lib/pending-signup.ts) and goes straight to payment for the plan it chose on
            // the sign-up page, or to the plans when it came from anywhere else, such as
            // "Continue with Google" on the sign-in page with an address that has no account.
            // The payment opens the account; then they sign in with the same button.
            if (signupKind(startedFor) === 'plan') {
              const choice = checkoutChoice(started?.to);
              const signup = startSignup({
                email, via: provider, oauthId: account.providerAccountId,
                name: user.name ?? null, avatarUrl: user.image ?? null, plan: choice.plan, interval: choice.interval,
              });
              recordActivation(null, 'signup_started', choice.plan, { via: provider, signup: signup.id, ...(choice.interval ? { interval: choice.interval } : {}) });
              const ticket = encodeURIComponent(await signPayTicket({ signupId: signup.id }));
              console.log('[AUTH] New address: held as a sign-up until it pays', { signup: signup.id, provider });
              return choice.plan
                ? `/api/stripe/checkout?plan=${choice.plan}&interval=${choice.interval}&ticket=${ticket}`
                : `/subscribe?ticket=${ticket}`;
            }

            console.log('[AUTH] Creating new user with OAuth');
            // A provider sign-up or an invited workspace member: it needs its account now.
            dbUser = createUserWithOAuth(
              email,
              provider,
              account.providerAccountId,
              user.name || undefined,
              user.image || undefined,
              // A provider sign-up (flag 2) heads straight to /account/provider/new, is held there
              // until its provider account exists, and is exempt once it is a provider member — so
              // providers stay free, and choosing "provider" is not a way to a free account. An
              // invited member is flagged 1 and exempted by membership once it has joined.
              signupFlag(startedFor, true),
            );
            console.log('[AUTH] User created successfully', { userId: dbUser.id });
            // Same funnel entry as a password sign-up; without it Google and GitHub accounts
            // (most new ones) never appeared in activation_events.
            recordActivation(dbUser.id, 'account_created', 'free', { via: provider });
            // Welcome mail for Google and GitHub sign-ups too. No confirmation link: the
            // provider has already verified the address. Fire-and-forget, like the
            // password sign-up's: a mail failure must never block a sign-in.
            // What it says depends on what the account is for.
            void sendWelcomeEmail(email, user.name ?? null, null, signupKind(startedFor)).catch(() => {});
          } else {
            console.log('[AUTH] Updating existing user last login', { userId: dbUser.id });
            // Update last login for existing user
            updateUserLastLogin(dbUser.id);
            // Google or GitHub just vouched for this address, so an unconfirmed password
            // account with the same email is confirmed now. A password set for it before it was
            // ever confirmed goes first: whoever typed it is not known to be this person
            // (lib/db-client.ts dropUnprovenPassword).
            if (!dbUser.email_verified) {
              if (dropUnprovenPassword(dbUser.id, provider, account.providerAccountId)) {
                console.log('[AUTH] Unconfirmed password removed: the address was confirmed by the provider', { userId: dbUser.id, provider });
              }
              verifyUserEmail(dbUser.id);
            }
            console.log('[AUTH] Last login updated');
          }

          // Store database user ID in the user object
          user.id = dbUser.id.toString();
          console.log('[AUTH] User ID stored in session', { userId: user.id });
        }

        console.log('[AUTH] signIn callback completed successfully');
        return true;
      } catch (error) {
        console.error('[AUTH] signIn callback ERROR:', error);
        console.error('[AUTH] Error details:', {
          message: error instanceof Error ? error.message : 'Unknown error',
          stack: error instanceof Error ? error.stack : undefined
        });
        // Return false to prevent sign-in
        return false;
      }
    },
    async session({ session, token }) {
      if (token.sub && session.user) {
        session.user.id = token.sub;
        
        // Fetch subscription status from database
        try {
          const user = findUserByEmail(session.user.email!);
          if (user) {
            // Resolve the plan once, here, and hand the whole entitlement object
            // to the client. Every downstream check should read `entitlements`
            // rather than re-deriving access from a tier string — that habit is
            // what let the FAQ and the dashboard disagree for months.
            // Own subscription, raised to the plan of any workspace this account
            // edits (lib/workspace-plan.ts) — a Teams editor gets Teams.
            const subject = withWorkspace(user.id, user) as any;
            const plan = planFor(subject);
            const entitlements = entitlementsFor(subject);

            // `subscriptionStatus` is kept for the call sites that still test
            // for 'active' | 'trialing'. It is a derived access flag, NOT the
            // `subscription_status` column, which only labels the Stripe state.
            const hasProAccess = hasActiveSubscription(subject);
            (session.user as any).subscriptionStatus = hasProAccess ? 'active' : 'inactive';
            (session.user as any).subscriptionId = user.stripe_subscription_id;
            (session.user as any).subscriptionTier = user.subscription_tier;
            (session.user as any).plan = plan;
            (session.user as any).entitlements = entitlements;
            // The workspace and role, for navigation (a viewer inherits no plan but is still in
            // a workspace, with a team watchlist and projects to open).
            (session.user as any).workspace = workspaceFor(user.id);
            // Needed by settings: bulk mail (digest, alerts) is only sent to
            // verified addresses, so the UI has to be able to say so and offer
            // to re-send the verification.
            (session.user as any).emailVerified = user.email_verified === 1;
            (session.user as any).role = user.role || 'user';
            (session.user as any).forumUsername = user.forum_username || null;
            // The provider account this person is a member of, for the sidebar's Provider group:
            // null for nearly everyone, for accounts provider listings are not switched on for,
            // and when the identity file has no provider tables (lib/provider-membership.ts). Last,
            // and on its own, so nothing about it can ever cost the fields above.
            try {
              (session.user as any).provider = await providerFor(user.id);
            } catch {
              (session.user as any).provider = null;
            }
            // Paid-only gate (owner, 2026-11-26): a new regular account with no paid access yet is
            // held at the Subscribe wall by the app-layer guard. A Google/GitHub sign-up cannot be
            // blocked before its session exists, so this is where it is caught. Provider members are
            // exempt — a provider account stays free — which is why this is computed only after the
            // provider membership is known. Password sign-ups are already stopped at authorize, so in
            // practice this flags the OAuth case.
            // An invited member of someone else's workspace is exempt too: a viewer is free by
            // design and inherits no plan, so without this a viewer who signed up with Google or
            // GitHub would be asked to pay for an invitation.
            const gated = needsSubscription(subject) && !(session.user as any).provider
              && !workspaceExempt((session.user as any).workspace);
            (session.user as any).gated = gated;
            // A provider sign-up that has no provider account yet: walled like any other account
            // with no plan, but held at provider set-up instead of the plans (lib/account-gate.ts).
            (session.user as any).providerSetup = gated && isProviderSetup(user);
            // Whether a free plan is what this account has without a paid one (an account from before
            // the change, a provider or workspace member): the billing page words a cancellation by it.
            const flag = Number(user.requires_subscription);
            (session.user as any).keepsFree = !(flag === 1 || flag === 2)
              || !!(session.user as any).provider || workspaceExempt((session.user as any).workspace);
          }
        } catch (error) {
          console.error('[AUTH] Error fetching subscription status:', error);
        }
      }
      return session;
    },
    async jwt({ token, user, account }) {
      if (user) {
        token.sub = user.id;
        return token;
      }
      // A deleted account's session ends on its next request, not when the 30-day token
      // expires: returning null makes NextAuth clear the cookie. The email check covers an
      // account deleted and then re-registered with the same address — the old token names
      // the old id. (Ids are AUTOINCREMENT, so they are never reused.)
      if (token.sub) {
        const id = Number(token.sub);
        const current = Number.isInteger(id) ? findUserById(id) : null;
        if (!current) return null;
        if (token.email && current.email.toLowerCase() !== String(token.email).toLowerCase()) return null;
      }
      return token;
    },
  },
});
