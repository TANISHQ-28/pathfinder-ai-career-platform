import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import type { AuthUser } from '../types';

export interface SupabaseAuthErrorLike {
  message?: string;
  code?: string;
  name?: string;
  status?: number;
}

export interface SupabaseAuthResponse<T> {
  data: T;
  error: SupabaseAuthErrorLike | null;
}

export interface SupabaseAuthSubscription {
  unsubscribe: () => void;
}

/**
 * Minimal structural interface matching `SupabaseClient['auth']` so callers
 * and tests can pass a real Supabase client or a lightweight mock.
 */
export interface SupabaseAuthClientLike {
  auth: {
    signUp: (credentials: {
      email: string;
      password: string;
      options?: {
        data?: Record<string, unknown>;
        emailRedirectTo?: string;
      };
    }) => Promise<SupabaseAuthResponse<{ user: User | null; session: Session | null }>>;
    signInWithPassword: (credentials: {
      email: string;
      password: string;
    }) => Promise<SupabaseAuthResponse<{ user: User | null; session: Session | null }>>;
    signOut: (options?: { scope?: 'global' | 'local' | 'others' }) => Promise<{
      error: SupabaseAuthErrorLike | null;
    }>;
    getSession: () => Promise<SupabaseAuthResponse<{ session: Session | null }>>;
    refreshSession: () => Promise<
      SupabaseAuthResponse<{ session: Session | null; user: User | null }>
    >;
    onAuthStateChange: (
      callback: (event: AuthChangeEvent, session: Session | null) => void
    ) => { data: { subscription: SupabaseAuthSubscription } };
  };
}

export type SignUpResult =
  | { status: 'authenticated'; accessToken: string; session: Session; user: User }
  | { status: 'confirmation_required'; message: string; user: User }
  | { status: 'error'; message: string };

export type SignInResult =
  | { status: 'authenticated'; accessToken: string; session: Session; user: User }
  | { status: 'error'; message: string };

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again.';
export const EMAIL_CONFIRMATION_NOTICE =
  'Account created! Please check your email and click the confirmation link before logging in.';
export const DUPLICATE_ACCOUNT_MESSAGE =
  'An account with this email already exists. Please log in instead.';

function extractErrorDetails(error: unknown): {
  code: string;
  name: string;
  status: number | undefined;
  message: string;
} {
  if (!error || typeof error !== 'object') {
    return {
      code: '',
      name: '',
      status: undefined,
      message: typeof error === 'string' ? error : '',
    };
  }
  const err = error as SupabaseAuthErrorLike;
  return {
    code: typeof err.code === 'string' ? err.code.toLowerCase() : '',
    name: typeof err.name === 'string' ? err.name : '',
    status: typeof err.status === 'number' ? err.status : undefined,
    message: typeof err.message === 'string' ? err.message.trim() : '',
  };
}

/**
 * Convert Supabase Auth errors and fetch/network failures into clear user-facing copy.
 */
export function formatAuthError(
  error: unknown,
  fallback = 'Unable to complete authentication. Please try again.'
): string {
  const { code, name, status, message } = extractErrorDetails(error);
  const lower = message.toLowerCase();

  if (
    name === 'AuthRetryableFetchError' ||
    status === 0 ||
    /failed to fetch|network\s*(error|request failed)|load failed|fetch failed|err_network/i.test(
      lower
    )
  ) {
    return 'Network error. Please check your internet connection and try again.';
  }

  if (code === 'invalid_credentials' || lower.includes('invalid login credentials')) {
    return 'Invalid email or password. Please check your credentials and try again.';
  }

  if (code === 'email_not_confirmed' || lower.includes('email not confirmed')) {
    return 'Please confirm your email address before logging in. Check your inbox for the verification link.';
  }

  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    lower.includes('already registered') ||
    lower.includes('already exists')
  ) {
    return DUPLICATE_ACCOUNT_MESSAGE;
  }

  if (code === 'weak_password' || /password.*(should be|at least|weak)/i.test(lower)) {
    return message || 'Please choose a stronger password (at least 8 characters).';
  }

  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    status === 429 ||
    lower.includes('rate limit')
  ) {
    return 'Too many attempts. Please wait a moment and try again.';
  }

  if (
    code === 'session_expired' ||
    code === 'refresh_token_not_found' ||
    code === 'refresh_token_already_used' ||
    code === 'bad_jwt'
  ) {
    return SESSION_EXPIRED_MESSAGE;
  }

  if (code === 'email_address_invalid') {
    return 'Please enter a valid email address.';
  }

  if (code === 'signup_disabled') {
    return 'New account signups are currently disabled. Please contact support.';
  }

  return message || fallback;
}

/**
 * Register a new email/password account via Supabase Auth while preserving `full_name` metadata.
 */
export async function signUpWithSupabase(
  client: SupabaseAuthClientLike,
  params: {
    fullName: string;
    email: string;
    password: string;
    emailRedirectTo?: string;
  }
): Promise<SignUpResult> {
  try {
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanName = params.fullName.trim();
    const { data, error } = await client.auth.signUp({
      email: cleanEmail,
      password: params.password,
      options: {
        data: { full_name: cleanName },
        emailRedirectTo: params.emailRedirectTo,
      },
    });

    if (error) {
      return {
        status: 'error',
        message: formatAuthError(error, 'Unable to create your account. Please try again.'),
      };
    }

    // When email confirmation is enabled, Supabase returns an obfuscated user with
    // an empty `identities` array instead of an error for already-registered emails.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return { status: 'error', message: DUPLICATE_ACCOUNT_MESSAGE };
    }

    if (data.user && !data.session) {
      return {
        status: 'confirmation_required',
        message: EMAIL_CONFIRMATION_NOTICE,
        user: data.user,
      };
    }

    if (!data.session?.access_token || !data.user) {
      return { status: 'error', message: 'Unexpected signup response from Supabase Auth.' };
    }

    return {
      status: 'authenticated',
      accessToken: data.session.access_token,
      session: data.session,
      user: data.user,
    };
  } catch (err) {
    return {
      status: 'error',
      message: formatAuthError(err, 'Unable to create your account. Please try again.'),
    };
  }
}

/**
 * Sign in an existing email/password account via Supabase Auth.
 */
export async function signInWithSupabase(
  client: SupabaseAuthClientLike,
  params: {
    email: string;
    password: string;
  }
): Promise<SignInResult> {
  try {
    const cleanEmail = params.email.trim().toLowerCase();
    const { data, error } = await client.auth.signInWithPassword({
      email: cleanEmail,
      password: params.password,
    });

    if (error) {
      return {
        status: 'error',
        message: formatAuthError(error, 'Unable to sign in. Please try again.'),
      };
    }

    if (!data.session?.access_token || !data.user) {
      return {
        status: 'error',
        message: 'Could not establish a session. Please verify your email and try again.',
      };
    }

    return {
      status: 'authenticated',
      accessToken: data.session.access_token,
      session: data.session,
      user: data.user,
    };
  } catch (err) {
    return {
      status: 'error',
      message: formatAuthError(err, 'Unable to sign in. Please try again.'),
    };
  }
}

/**
 * Sign out via Supabase Auth. Falls back to `scope: 'local'` if the remote revocation
 * fails (e.g., offline), ensuring the local browser session is cleared.
 */
export async function signOutWithSupabase(client: SupabaseAuthClientLike): Promise<void> {
  try {
    const { error } = await client.auth.signOut();
    if (error) {
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
    }
  } catch {
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
  }
}

export function isSessionExpiringSoon(
  session: Session | null | undefined,
  bufferSeconds = 30,
  nowMs = Date.now()
): boolean {
  if (!session?.access_token) return true;
  if (typeof session.expires_at !== 'number') return false;
  return session.expires_at <= Math.floor(nowMs / 1000) + bufferSeconds;
}

export interface TokenManager {
  getAccessToken: (bufferSeconds?: number) => Promise<string | null>;
  refreshAccessToken: () => Promise<string | null>;
}

/**
 * Manages access token retrieval and deduplicates concurrent `refreshSession()` calls
 * so rotating refresh tokens are never consumed twice by parallel API requests.
 */
export function createTokenManager(
  getClient: () => SupabaseAuthClientLike | null
): TokenManager {
  let refreshInFlight: Promise<string | null> | null = null;

  const refreshAccessToken = async (): Promise<string | null> => {
    const client = getClient();
    if (!client) return null;
    if (refreshInFlight) {
      return refreshInFlight;
    }
    refreshInFlight = (async () => {
      try {
        const { data, error } = await client.auth.refreshSession();
        if (error || !data.session?.access_token) {
          return null;
        }
        return data.session.access_token;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  };

  const getAccessToken = async (bufferSeconds = 30): Promise<string | null> => {
    const client = getClient();
    if (!client) return null;
    try {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session?.access_token) {
        return null;
      }
      if (isSessionExpiringSoon(data.session, bufferSeconds)) {
        return await refreshAccessToken();
      }
      return data.session.access_token;
    } catch {
      return null;
    }
  };

  return { getAccessToken, refreshAccessToken };
}

export interface AuthSessionSubscriptionOptions {
  fetchAppUser: (accessToken: string, signal: AbortSignal) => Promise<AuthUser | null>;
  getCurrentUser: () => AuthUser | null;
  onResolvedUser: (user: AuthUser) => void;
  onCleared: () => void;
  onCheckingDone: () => void;
}

/**
 * Subscribe to Supabase Auth state changes safely:
 * - Uses a single `onAuthStateChange` listener (relying on `INITIAL_SESSION` to restore
 *   session on page load without a duplicate `getSession()` race).
 * - Runs async `/api/auth/me` lookups outside the listener callback to avoid Supabase's
 *   internal session lock.
 * - Uses a monotonic sequence counter + `AbortController` so stale responses cannot
 *   overwrite newer sign-in/sign-out state.
 * - Skips redundant `/api/auth/me` calls on `TOKEN_REFRESHED` / `SIGNED_IN` when the
 *   same user is already loaded (preventing unnecessary workspace reloads).
 */
export function subscribeToAuthSession(
  client: SupabaseAuthClientLike,
  options: AuthSessionSubscriptionOptions
): () => void {
  let active = true;
  let seq = 0;
  let activeController: AbortController | null = null;
  let activeAuthUserId: string | null = null;

  const cancelInFlight = () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };

  const handleEvent = (event: AuthChangeEvent, session: Session | null) => {
    if (!active) return;

    const accessToken = session?.access_token ?? null;
    const sessionUserId = session?.user?.id ?? null;
    const currentUser = options.getCurrentUser();
    const knownUserId = currentUser?.authUserId ?? activeAuthUserId;

    if (event === 'SIGNED_OUT' || !accessToken) {
      seq += 1;
      cancelInFlight();
      activeAuthUserId = null;
      options.onCleared();
      options.onCheckingDone();
      return;
    }

    if (
      (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') &&
      currentUser &&
      sessionUserId &&
      knownUserId === sessionUserId
    ) {
      activeAuthUserId = sessionUserId;
      options.onCheckingDone();
      return;
    }

    const requestId = ++seq;
    cancelInFlight();
    const controller = new AbortController();
    activeController = controller;

    void (async () => {
      try {
        const user = await options.fetchAppUser(accessToken, controller.signal);
        if (!active || requestId !== seq || controller.signal.aborted) {
          return;
        }
        if (user) {
          activeAuthUserId = sessionUserId ?? user.authUserId ?? null;
          options.onResolvedUser(user);
        } else {
          activeAuthUserId = null;
          options.onCleared();
        }
      } catch {
        if (!active || requestId !== seq || controller.signal.aborted) {
          return;
        }
        activeAuthUserId = null;
        options.onCleared();
      } finally {
        if (activeController === controller) {
          activeController = null;
        }
        if (active && requestId === seq) {
          options.onCheckingDone();
        }
      }
    })();
  };

  const { data } = client.auth.onAuthStateChange((event, session) => {
    // Dispatch asynchronously so we never await inside GoTrueClient's event callback.
    queueMicrotask(() => handleEvent(event, session));
  });

  return () => {
    active = false;
    seq += 1;
    cancelInFlight();
    data.subscription.unsubscribe();
  };
}
