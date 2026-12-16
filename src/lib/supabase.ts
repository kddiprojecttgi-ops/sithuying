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
const initialUrl = (
  import.meta.env.VITE_SUPABASE_URL ||
  (typeof window !== 'undefined' ? window.__OLU_CONFIG__?.supabaseUrl : undefined)
)?.trim();
const initialAnonKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  (typeof window !== 'undefined' ? window.__OLU_CONFIG__?.supabaseAnonKey : undefined)
)?.trim();

function buildClient(url: string, anonKey: string) {
  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

export let isSupabaseConfigured = Boolean(initialUrl && initialAnonKey);
export let supabase = isSupabaseConfigured && initialUrl && initialAnonKey ? buildClient(initialUrl, initialAnonKey) : null;

let configFetchPromise: Promise<void> | null = null;

export async function ensurePublicConfig(): Promise<void> {
  if (isSupabaseConfigured && supabase) return;
  if (typeof window === 'undefined') return;
  if (!configFetchPromise) {
    configFetchPromise = (async () => {
      try {
        const res = await fetch('/api/public-config', { credentials: 'include' });
        if (!res.ok) return;
        const cfg = (await res.json()) as { supabaseUrl?: string; supabaseAnonKey?: string };
        const url = cfg.supabaseUrl?.trim();
        const key = cfg.supabaseAnonKey?.trim();
        if (url && key) {
          supabase = buildClient(url, key);
          isSupabaseConfigured = true;
        }
      } catch {
        // Static-only host without backend server
      }
    })();
  }
  await configFetchPromise;
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
