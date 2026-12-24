import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser Supabase client — uses ONLY the public project URL and publishable key.
 * NEVER place SUPABASE_SECRET_KEY, DATABASE_URL, or GEMINI_API_KEY in VITE_* variables.
 */
const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const rawSupabaseUrl = viteEnv.VITE_SUPABASE_URL ?? '';
const rawPublishableKey = viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY ?? '';

export const SUPABASE_URL = rawSupabaseUrl.trim().replace(/\/+$/, '');
const SUPABASE_PUBLISHABLE_KEY = rawPublishableKey.trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export const SUPABASE_AUTH_CONFIG_ERROR =
  'Authentication service is not configured. Please verify VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.';

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
