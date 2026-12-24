import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import {
  DUPLICATE_ACCOUNT_MESSAGE,
  EMAIL_CONFIRMATION_NOTICE,
  createTokenManager,
  formatAuthError,
  signInWithSupabase,
  signOutWithSupabase,
  signUpWithSupabase,
  subscribeToAuthSession,
  type SupabaseAuthClientLike,
} from '../src/lib/auth';
import { createApiClient } from '../src/lib/api';
import type { AuthUser } from '../src/types';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'student@example.com',
    app_metadata: { provider: 'email' },
    user_metadata: { full_name: 'Alex Patel' },
    identities: [{ id: 'ident-1' } as never],
    created_at: '2026-12-24T00:00:00Z',
    ...overrides,
  };
}

function makeSession(overrides: Partial<Session> = {}): Session {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: 'jwt-access-token-1',
    refresh_token: 'jwt-refresh-token-1',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: futureExp,
    user: makeUser(),
    ...overrides,
  };
}

function makeAppUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 42,
    uid: 'supabase:11111111-1111-1111-1111-111111111111',
    authUserId: '11111111-1111-1111-1111-111111111111',
    email: 'student@example.com',
    fullName: 'Alex Patel',
    authProvider: 'email',
    ...overrides,
  };
}

function createMockSupabase(overrides: Partial<SupabaseAuthClientLike['auth']> = {}) {
  const listeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();
  let unsubscribedCount = 0;

  const client: SupabaseAuthClientLike = {
    auth: {
      signUp: async () => ({ data: { user: null, session: null }, error: null }),
      signInWithPassword: async () => ({ data: { user: null, session: null }, error: null }),
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      refreshSession: async () => ({ data: { session: null, user: null }, error: null }),
      onAuthStateChange: (cb) => {
        listeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                unsubscribedCount += 1;
                listeners.delete(cb);
              },
            },
          },
        };
      },
      ...overrides,
    },
  };

  const emit = (event: AuthChangeEvent, session: Session | null) => {
    for (const cb of [...listeners]) {
      cb(event, session);
    }
  };

  return {
    client,
    emit,
    listenerCount: () => listeners.size,
    unsubscribedCount: () => unsubscribedCount,
  };
}

async function flushMicrotasks(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

describe('Supabase Auth email/password flows', () => {
  it('1. signs up successfully and preserves full_name metadata', async () => {
    let capturedArgs: unknown = null;
    const session = makeSession({ access_token: 'signup-jwt' });
    const { client } = createMockSupabase({
      signUp: async (args) => {
        capturedArgs = args;
        return { data: { user: session.user, session }, error: null };
      },
    });

    const result = await signUpWithSupabase(client, {
      fullName: '  Alex Patel  ',
      email: '  Alex@University.EDU ',
      password: 'StrongPassword123!',
      emailRedirectTo: 'https://app.pathfinder.test',
    });

    assert.equal(result.status, 'authenticated');
    if (result.status === 'authenticated') {
      assert.equal(result.accessToken, 'signup-jwt');
    }
    assert.deepEqual(capturedArgs, {
      email: 'alex@university.edu',
      password: 'StrongPassword123!',
      options: {
        data: { full_name: 'Alex Patel' },
        emailRedirectTo: 'https://app.pathfinder.test',
      },
    });
  });

  it('2. handles email confirmation required when user exists without a session', async () => {
    const user = makeUser({ identities: [{ id: 'ident-new' } as never] });
    const { client } = createMockSupabase({
      signUp: async () => ({ data: { user, session: null }, error: null }),
    });

    const result = await signUpWithSupabase(client, {
      fullName: 'Alex Patel',
      email: 'student@example.com',
      password: 'StrongPassword123!',
    });

    assert.equal(result.status, 'confirmation_required');
    if (result.status === 'confirmation_required') {
      assert.equal(result.message, EMAIL_CONFIRMATION_NOTICE);
      assert.equal(result.user.id, user.id);
    }
  });

  it('2b. detects duplicate accounts for both explicit errors and empty identities', async () => {
    const obfuscated = createMockSupabase({
      signUp: async () => ({
        data: { user: makeUser({ identities: [] }), session: null },
        error: null,
      }),
    });
    const obfuscatedResult = await signUpWithSupabase(obfuscated.client, {
      fullName: 'Alex Patel',
      email: 'existing@example.com',
      password: 'StrongPassword123!',
    });
    assert.deepEqual(obfuscatedResult, { status: 'error', message: DUPLICATE_ACCOUNT_MESSAGE });

    const explicit = createMockSupabase({
      signUp: async () => ({
        data: { user: null, session: null },
        error: { code: 'user_already_exists', message: 'User already registered' },
      }),
    });
    const explicitResult = await signUpWithSupabase(explicit.client, {
      fullName: 'Alex Patel',
      email: 'existing@example.com',
      password: 'StrongPassword123!',
    });
    assert.deepEqual(explicitResult, { status: 'error', message: DUPLICATE_ACCOUNT_MESSAGE });
  });

  it('3. signs in successfully with signInWithPassword', async () => {
    let capturedArgs: unknown = null;
    const session = makeSession({ access_token: 'login-jwt' });
    const { client } = createMockSupabase({
      signInWithPassword: async (args) => {
        capturedArgs = args;
        return { data: { user: session.user, session }, error: null };
      },
    });

    const result = await signInWithSupabase(client, {
      email: ' Student@Example.COM ',
      password: 'StrongPassword123!',
    });

    assert.equal(result.status, 'authenticated');
    if (result.status === 'authenticated') {
      assert.equal(result.accessToken, 'login-jwt');
    }
    assert.deepEqual(capturedArgs, {
      email: 'student@example.com',
      password: 'StrongPassword123!',
    });
  });

  it('4. returns helpful errors for invalid login, unconfirmed email, and network failures', async () => {
    const invalidMock = createMockSupabase({
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { code: 'invalid_credentials', message: 'Invalid login credentials' },
      }),
    });
    const invalidRes = await signInWithSupabase(invalidMock.client, {
      email: 'student@example.com',
      password: 'wrong-password',
    });
    assert.equal(invalidRes.status, 'error');
    if (invalidRes.status === 'error') {
      assert.match(invalidRes.message, /invalid email or password/i);
    }

    const unconfirmedMock = createMockSupabase({
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { code: 'email_not_confirmed', message: 'Email not confirmed' },
      }),
    });
    const unconfirmedRes = await signInWithSupabase(unconfirmedMock.client, {
      email: 'student@example.com',
      password: 'StrongPassword123!',
    });
    assert.equal(unconfirmedRes.status, 'error');
    if (unconfirmedRes.status === 'error') {
      assert.match(unconfirmedRes.message, /confirm your email/i);
    }

    assert.match(
      formatAuthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }),
      /network error/i
    );
    assert.match(
      formatAuthError(new TypeError('Failed to fetch')),
      /network error/i
    );
  });

  it('5. restores session on INITIAL_SESSION, deduplicates refreshes, and ignores stale responses', async () => {
    const { client, emit, listenerCount, unsubscribedCount } = createMockSupabase();
    let currentUser: AuthUser | null = null;
    const resolved: AuthUser[] = [];
    let clearedCount = 0;
    let checkingDoneCount = 0;
    const fetchCalls: string[] = [];

    let releaseFirst!: (value: AuthUser | null) => void;
    let callIndex = 0;

    const unsubscribe = subscribeToAuthSession(client, {
      fetchAppUser: (token) => {
        fetchCalls.push(token);
        callIndex += 1;
        if (callIndex === 1) {
          return new Promise<AuthUser | null>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return Promise.resolve(makeAppUser());
      },
      getCurrentUser: () => currentUser,
      onResolvedUser: (u) => {
        currentUser = u;
        resolved.push(u);
      },
      onCleared: () => {
        currentUser = null;
        clearedCount += 1;
      },
      onCheckingDone: () => {
        checkingDoneCount += 1;
      },
    });

    assert.equal(listenerCount(), 1);

    // Emit INITIAL_SESSION then immediately SIGNED_OUT before /api/auth/me resolves
    const initialSession = makeSession({ access_token: 'stale-token' });
    emit('INITIAL_SESSION', initialSession);
    await flushMicrotasks();
    emit('SIGNED_OUT', null);
    await flushMicrotasks();

    // Now the stale /api/auth/me response arrives — must NOT resurrect the user
    releaseFirst(makeAppUser({ fullName: 'Stale User' }));
    await flushMicrotasks();

    assert.equal(currentUser, null);
    assert.equal(resolved.length, 0);
    assert.equal(clearedCount, 1);
    assert.ok(checkingDoneCount >= 1);

    // Fresh sign-in restores the user
    const freshSession = makeSession({ access_token: 'fresh-token' });
    emit('SIGNED_IN', freshSession);
    await flushMicrotasks();
    assert.equal(resolved.length, 1);
    assert.equal(resolved[0].id, 42);
    assert.equal(fetchCalls.length, 2);

    // TOKEN_REFRESHED and duplicate SIGNED_IN for same user must NOT re-fetch /api/auth/me
    emit('TOKEN_REFRESHED', makeSession({ access_token: 'refreshed-token' }));
    emit('SIGNED_IN', makeSession({ access_token: 'refreshed-token-2' }));
    await flushMicrotasks();
    assert.equal(fetchCalls.length, 2);

    unsubscribe();
    assert.equal(unsubscribedCount(), 1);
    assert.equal(listenerCount(), 0);
  });

  it('6. signs out via supabase.auth.signOut and falls back to local scope if remote fails', async () => {
    const calls: Array<{ scope?: string } | undefined> = [];
    const okMock = createMockSupabase({
      signOut: async (options) => {
        calls.push(options);
        return { error: null };
      },
    });
    await signOutWithSupabase(okMock.client);
    assert.deepEqual(calls, [undefined]);

    const fallbackCalls: Array<{ scope?: string } | undefined> = [];
    const offlineMock = createMockSupabase({
      signOut: async (options) => {
        fallbackCalls.push(options);
        if (!options) {
          return { error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } };
        }
        return { error: null };
      },
    });
    await signOutWithSupabase(offlineMock.client);
    assert.deepEqual(fallbackCalls, [undefined, { scope: 'local' }]);
  });
});

describe('API client Bearer token and expired session handling', () => {
  it('7. attaches Supabase Authorization Bearer token and never sends cookies', async () => {
    const session = makeSession({ access_token: 'supabase-jwt-123' });
    const { client } = createMockSupabase({
      getSession: async () => ({ data: { session }, error: null }),
    });

    const recorded: Array<{ url: string; init: RequestInit }> = [];
    const api = createApiClient({
      baseUrl: 'https://api.pathfinder.test/',
      getSupabaseClient: () => client,
      fetchFn: async (input, init = {}) => {
        recorded.push({ url: String(input), init });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    const res = await api.apiFetch('/api/workspace', {
      method: 'POST',
      body: JSON.stringify({ hello: 'world' }),
    });

    assert.equal(res.status, 200);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].url, 'https://api.pathfinder.test/api/workspace');
    const headers = new Headers(recorded[0].init.headers);
    assert.equal(headers.get('Authorization'), 'Bearer supabase-jwt-123');
    assert.equal(headers.get('Content-Type'), 'application/json');
    assert.notEqual(recorded[0].init.credentials, 'include');
  });

  it('8. handles unauthorized protected access cleanly when no session exists', async () => {
    let expiredCalls = 0;
    const { client } = createMockSupabase({
      getSession: async () => ({ data: { session: null }, error: null }),
    });

    let seenAuthHeader: string | null = 'unset';
    const api = createApiClient({
      baseUrl: 'https://api.pathfinder.test',
      getSupabaseClient: () => client,
      onAuthExpired: () => {
        expiredCalls += 1;
      },
      fetchFn: async (_input, init = {}) => {
        seenAuthHeader = new Headers(init.headers).get('Authorization');
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      },
    });

    const res = await api.apiFetch('/api/progress');
    assert.equal(res.status, 401);
    assert.equal(seenAuthHeader, null);
    assert.equal(expiredCalls, 0);
  });

  it('9a. proactively refreshes expiring tokens before making API requests', async () => {
    const expiringSession = makeSession({
      access_token: 'old-expiring-jwt',
      expires_at: Math.floor(Date.now() / 1000) + 5,
    });
    const refreshedSession = makeSession({ access_token: 'fresh-jwt' });
    let refreshCalls = 0;

    const { client } = createMockSupabase({
      getSession: async () => ({ data: { session: expiringSession }, error: null }),
      refreshSession: async () => {
        refreshCalls += 1;
        return { data: { session: refreshedSession, user: refreshedSession.user }, error: null };
      },
    });

    const manager = createTokenManager(() => client);
    const [t1, t2] = await Promise.all([manager.getAccessToken(), manager.getAccessToken()]);
    assert.equal(t1, 'fresh-jwt');
    assert.equal(t2, 'fresh-jwt');
    assert.equal(refreshCalls, 1);
  });

  it('9b. retries once on 401 with refreshed token and notifies expiry only when refresh fails', async () => {
    const validSession = makeSession({ access_token: 'stale-in-flight-jwt' });
    const refreshedSession = makeSession({ access_token: 'new-valid-jwt' });
    let refreshCalls = 0;
    let expiredCalls = 0;
    const seenTokens: Array<string | null> = [];

    const retryClient = createMockSupabase({
      getSession: async () => ({ data: { session: validSession }, error: null }),
      refreshSession: async () => {
        refreshCalls += 1;
        return { data: { session: refreshedSession, user: refreshedSession.user }, error: null };
      },
    });

    const retryApi = createApiClient({
      baseUrl: 'https://api.pathfinder.test',
      getSupabaseClient: () => retryClient.client,
      onAuthExpired: () => {
        expiredCalls += 1;
      },
      fetchFn: async (_input, init = {}) => {
        const auth = new Headers(init.headers).get('Authorization');
        seenTokens.push(auth);
        if (auth === 'Bearer stale-in-flight-jwt') {
          return new Response(JSON.stringify({ error: 'Token expired' }), { status: 401 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    const okRes = await retryApi.apiFetch('/api/workspace');
    assert.equal(okRes.status, 200);
    assert.equal(refreshCalls, 1);
    assert.equal(expiredCalls, 0);
    assert.deepEqual(seenTokens, [
      'Bearer stale-in-flight-jwt',
      'Bearer new-valid-jwt',
    ]);

    // When refresh fails on concurrent 401s, onAuthExpired fires once
    let failRefreshCalls = 0;
    let failExpiredCalls = 0;
    const deadClient = createMockSupabase({
      getSession: async () => ({ data: { session: validSession }, error: null }),
      refreshSession: async () => {
        failRefreshCalls += 1;
        await new Promise((r) => setTimeout(r, 10));
        return {
          data: { session: null, user: null },
          error: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' },
        };
      },
    });

    const deadApi = createApiClient({
      baseUrl: 'https://api.pathfinder.test',
      getSupabaseClient: () => deadClient.client,
      onAuthExpired: () => {
        failExpiredCalls += 1;
      },
      fetchFn: async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
    });

    const [r1, r2] = await Promise.all([
      deadApi.apiFetch('/api/progress'),
      deadApi.apiFetch('/api/workspace'),
    ]);
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(failRefreshCalls, 1);
    assert.equal(failExpiredCalls, 1);

    // When refresh returns a token but the retried request still returns 401, notify expiry
    let persistentRefreshCalls = 0;
    let persistentExpiredCalls = 0;
    let persistentFetchCalls = 0;
    const persistent401Client = createMockSupabase({
      getSession: async () => ({ data: { session: validSession }, error: null }),
      refreshSession: async () => {
        persistentRefreshCalls += 1;
        return { data: { session: refreshedSession, user: refreshedSession.user }, error: null };
      },
    });
    const persistent401Api = createApiClient({
      baseUrl: 'https://api.pathfinder.test',
      getSupabaseClient: () => persistent401Client.client,
      onAuthExpired: () => {
        persistentExpiredCalls += 1;
      },
      fetchFn: async () => {
        persistentFetchCalls += 1;
        return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401 });
      },
    });

    const stillUnauthorized = await persistent401Api.apiFetch('/api/workspace');
    assert.equal(stillUnauthorized.status, 401);
    assert.equal(persistentRefreshCalls, 1);
    assert.equal(persistentFetchCalls, 2);
    assert.equal(persistentExpiredCalls, 1);
  });
});

describe('Deprecated auth endpoint removal check', () => {
  it('contains no frontend references to /api/auth/login or /api/auth/signup', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const matches: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (/\/api\/auth\/(login|signup)/.test(content)) {
            matches.push(full);
          }
        }
      }
    };

    walk(srcRoot);
    assert.deepEqual(matches, []);
  });
});
