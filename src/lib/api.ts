import { isSupabaseConfigured, supabase } from './supabase';

/**
 * Centralized API base URL.
 * - Point VITE_API_BASE_URL to the FastAPI backend (e.g. http://localhost:8000 or Render URL).
 * - Leave empty only if serving behind a same-origin /api reverse proxy or legacy Express server.
 */
const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
export const API_BASE_URL = rawBaseUrl.trim().replace(/\/+$/, '');

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

let inMemorySessionToken: string | null = null;

export function setInMemoryAuthToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getInMemoryAuthToken(): string | null {
  return inMemorySessionToken;
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (isSupabaseConfigured && supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      return data.session.access_token;
    }
  }
  if (inMemorySessionToken) {
    return inMemorySessionToken;
  }
  return null;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getActiveBearerToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(buildApiUrl(input), { ...init, headers });
}

export async function apiJson<T>(input: string, init: RequestInit = {}): Promise<T> {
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
}
