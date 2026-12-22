import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser Supabase client — uses ONLY the public project URL and publishable key.
 * NEVER place SUPABASE_SECRET_KEY, DATABASE_URL, or GEMINI_API_KEY in VITE_* variables.
 */
const rawSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
const rawPublishableKey =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? '';

export const SUPABASE_URL = rawSupabaseUrl.trim().replace(/\/+$/, '');
const SUPABASE_PUBLISHABLE_KEY = rawPublishableKey.trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
