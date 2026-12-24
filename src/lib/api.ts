import { createTokenManager, type SupabaseAuthClientLike } from './auth';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * Centralized API base URL.
 * - Point VITE_API_BASE_URL to the FastAPI backend (e.g. http://localhost:8000 or Render URL).
 * - Leave empty only if serving behind a same-origin /api reverse proxy.
 */
const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const rawBaseUrl = viteEnv.VITE_API_BASE_URL ?? '';
export const API_BASE_URL = rawBaseUrl.trim().replace(/\/+$/, '');

export function buildApiUrl(path: string, baseUrl: string = API_BASE_URL): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  return cleanBase ? `${cleanBase}${normalizedPath}` : normalizedPath;
}

export interface ApiClientOptions {
  baseUrl?: string;
  getSupabaseClient: () => SupabaseAuthClientLike | null;
  fetchFn?: typeof fetch;
  onAuthExpired?: () => void;
}

export interface ApiClient {
  setAuthExpiredHandler: (handler: (() => void) | null) => void;
  getActiveBearerToken: () => Promise<string | null>;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  apiJson: <T>(input: string, init?: RequestInit) => Promise<T>;
}

/**
 * Build a fetch client that attaches Supabase Bearer JWTs, deduplicates token refreshes
 * on expiry/401, retries once after refresh, and never uses legacy cookie/session auth.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const tokenManager = createTokenManager(options.getSupabaseClient);
  const fetchImpl: typeof fetch = options.fetchFn ?? ((...args) => fetch(...args));
  const baseUrl = options.baseUrl ?? API_BASE_URL;
  let authExpiredHandler: (() => void) | null = options.onAuthExpired ?? null;
  let expiryNotified = false;

  const notifyAuthExpired = () => {
    if (expiryNotified || !authExpiredHandler) return;
    expiryNotified = true;
    try {
      authExpiredHandler();
    } finally {
      queueMicrotask(() => {
        expiryNotified = false;
      });
    }
  };

  const getActiveBearerToken = async (): Promise<string | null> => {
    return tokenManager.getAccessToken();
  };

  const buildHeaders = (init: RequestInit, token: string | null, overrideAuth = false): Headers => {
    const headers = new Headers(init.headers);
    if (token && (overrideAuth || !headers.has('Authorization'))) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return headers;
  };

  const apiFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = buildApiUrl(input, baseUrl);
    const hasExplicitAuth = new Headers(init.headers).has('Authorization');
    const token = hasExplicitAuth ? null : await getActiveBearerToken();
    const hadAuthToken = Boolean(token || hasExplicitAuth);

    const response = await fetchImpl(url, {
      ...init,
      headers: buildHeaders(init, token),
    });

    if (response.status !== 401 || !hadAuthToken || !options.getSupabaseClient()) {
      return response;
    }

    const refreshedToken = await tokenManager.refreshAccessToken();
    if (!refreshedToken) {
      notifyAuthExpired();
      return response;
    }

    const retryResponse = await fetchImpl(url, {
      ...init,
      headers: buildHeaders(init, refreshedToken, true),
    });

    if (retryResponse.status === 401) {
      notifyAuthExpired();
    }

    return retryResponse;
  };

  const apiJson = async <T>(input: string, init: RequestInit = {}): Promise<T> => {
    const response = await apiFetch(input, init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const errMessage =
        typeof data?.error === 'string' && data.error.trim()
          ? data.error
          : typeof data?.detail === 'string' && data.detail.trim()
            ? data.detail
            : `Request failed (${response.status}).`;
      throw new Error(errMessage);
    }
    return data as T;
  };

  return {
    setAuthExpiredHandler: (handler) => {
      authExpiredHandler = handler;
    },
    getActiveBearerToken,
    apiFetch,
    apiJson,
  };
}

const defaultClient = createApiClient({
  baseUrl: API_BASE_URL,
  getSupabaseClient: () => (isSupabaseConfigured && supabase ? supabase : null),
});

export const setAuthExpiredHandler = defaultClient.setAuthExpiredHandler;
export const getActiveBearerToken = defaultClient.getActiveBearerToken;
export const apiFetch = defaultClient.apiFetch;
export const apiJson = defaultClient.apiJson;
