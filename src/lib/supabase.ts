import { createClient } from '@supabase/supabase-js';

declare global {
  interface Window {
    __OLU_CONFIG__?: {
      supabaseUrl?: string;
      supabaseAnonKey?: string;
    };
  }
}

// Frontend-safe environment variables only (never expose service-role or session secrets here)
const supabaseUrl = (
  import.meta.env.VITE_SUPABASE_URL ||
  (typeof window !== 'undefined' ? window.__OLU_CONFIG__?.supabaseUrl : undefined)
)?.trim();
const supabaseAnonKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  (typeof window !== 'undefined' ? window.__OLU_CONFIG__?.supabaseAnonKey : undefined)
)?.trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
