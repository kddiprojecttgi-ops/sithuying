import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Request } from 'express';

function deriveSupabaseUrlFromServiceKey(serviceKey: string): string | null {
  const parts = serviceKey.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      iss?: string;
      ref?: string;
    };
    if (payload.iss === 'supabase' && typeof payload.ref === 'string' && /^[a-z0-9]{15,30}$/.test(payload.ref)) {
      return `https://${payload.ref}.supabase.co`;
    }
  } catch {
    return null;
  }
  return null;
}

const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
const explicitServerUrl = process.env.SUPABASE_URL?.trim() || '';
const resolvedSupabaseUrl = explicitServerUrl || (serviceRoleKey ? deriveSupabaseUrlFromServiceKey(serviceRoleKey) : null);

export const isSupabaseAdminConfigured = Boolean(resolvedSupabaseUrl && serviceRoleKey);

export const supabaseAdmin: SupabaseClient | null =
  resolvedSupabaseUrl && serviceRoleKey
    ? createClient(resolvedSupabaseUrl, serviceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      })
    : null;

export async function verifySupabaseCaller(req: Request): Promise<User | null> {
  if (!supabaseAdmin) return null;
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

export async function verifySupabaseBearerWithRls(
  req: Request
): Promise<{ user: User; rlsClient: SupabaseClient } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const url = (resolvedSupabaseUrl || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!url || (!anonKey && !serviceRoleKey)) return null;

  const client = createClient(url, anonKey || serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  return { user: data.user, rlsClient: client };
}

