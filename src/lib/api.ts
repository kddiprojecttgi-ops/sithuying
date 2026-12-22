import type {
  AnniversaryEvent,
  AppNotification,
  BirthdayReminder,
  BucketListItem,
  ChatMessage,
  CoupleMood,
  CouplePhoto,
  LoveLetter,
  RelationshipCheckin,
  SecretNote,
  SessionBundle,
  SharedTodo,
  ThemePreset,
  UserPresence,
  WeatherSnapshot,
} from '../types/app';
import { ensurePublicConfig, getSupabaseAccessToken, isSupabaseConfigured, supabase } from './supabase';

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    if (res.status === 404 && !data.error && url.startsWith('/api/')) {
      throw new Error(
        `Request failed (404): Backend API route "${url}" was not found. If deploying as a static site or preview, ensure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured or start the full-stack server.`
      );
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function requestSupabaseServer<T>(url: string, body: unknown): Promise<T | null> {
  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) return null;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    // Static/offline host unreachable for optional Express helper -> fall back to Postgres RPC/RLS
    return null;
  }
  if (res.status === 503) {
    // Backend service-role not configured; allow caller to fall back to Postgres RPC / RLS
    return null;
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if ((res.status === 404 || res.status === 405) && !data.error) {
    // Static/no-backend host without Express /api/supabase/* routes -> fall back to Postgres RPC / RLS
    return null;
  }
  if (!res.ok) {
    throw new Error(data.error || `Server request failed (${res.status})`);
  }
  return data;
}

async function getSupabaseSignedUrl(path: string | null): Promise<string | null> {
  if (!path || !supabase) return null;
  if (path.startsWith('/src/') || path.startsWith('http')) return path;
  try {
    const serverSigned = await requestSupabaseServer<{ signed_url: string }>('/api/supabase/media/signed-url', {
      storage_path: path,
    });
    if (serverSigned?.signed_url) return serverSigned.signed_url;
  } catch {
    // Fall back to user-scoped Storage RLS signing
  }
  const { data } = await supabase.storage.from('couple-media').createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

async function requireSupabaseUserId(): Promise<string> {
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('Authentication required.');
  return data.user.id;
}

async function requireSupabaseCoupleId(userId: string): Promise<string> {
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('couple_members')
    .select('couple_id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle();
  if (error || !data) throw new Error('Please create or join a couple space first.');
  return data.couple_id as string;
}

function formatSupabaseAuthError(err: unknown, fallback: string): Error {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return new Error(
      'Cannot reach the Supabase server (Failed to fetch). Your Supabase project may be paused/hibernating in the Supabase Dashboard, or VITE_SUPABASE_URL is unreachable.'
    );
  }
  return new Error(raw || fallback);
}

export const api = {
  async getSession(): Promise<SessionBundle> {
    await ensurePublicConfig();
    if (isSupabaseConfigured && supabase) {
      const { data: authData } = await supabase.auth.getUser();
      const authUser = authData.user;
      if (!authUser) {
        return { backendMode: 'supabase', user: null, couple: null, members: [], settings: null };
      }

      let { data: profile } = await supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle();
      if (!profile) {
        const meta = (authUser.user_metadata || {}) as { display_name?: string; birthday?: string | null };
        const fallbackName =
          meta.display_name?.trim() || authUser.email?.split('@')[0] || 'Partner';
        const defaultAvatar = '/src/assets/images/avatar_partner_luna_1797115213075.jpg';
        const { data: createdProfile } = await supabase
          .from('profiles')
          .upsert({
            id: authUser.id,
            email: (authUser.email || '').toLowerCase(),
            display_name: fallbackName,
            birthday: meta.birthday || null,
            avatar_url: defaultAvatar,
          })
          .select('*')
          .maybeSingle();
        profile = createdProfile;
        await supabase.from('user_settings').upsert({
          user_id: authUser.id,
          theme_preset: 'blush-cream',
          dark_mode: false,
        });
        await supabase.from('user_presence').upsert({
          user_id: authUser.id,
          is_online: false,
        });
      }

      const { data: settings } = await supabase
        .from('user_settings')
        .select('*')
        .eq('user_id', authUser.id)
        .maybeSingle();

      const { data: membership } = await supabase
        .from('couple_members')
        .select('couple_id')
        .eq('user_id', authUser.id)
        .eq('status', 'active')
        .maybeSingle();

      let couple = null;
      let members: SessionBundle['members'] = [];

      const resolveAvatar = async (url: string | null | undefined) => {
        if (!url) return null;
        if (url.startsWith('/src/') || url.startsWith('/api/') || url.startsWith('http')) return url;
        return (await getSupabaseSignedUrl(url)) || url;
      };

      const hydratedProfile = profile
        ? ({
            ...(profile as SessionBundle['user']),
            avatar_url: await resolveAvatar((profile as { avatar_url?: string | null }).avatar_url),
          } as SessionBundle['user'])
        : null;

      if (membership?.couple_id) {
        const { data: c } = await supabase.from('couples').select('*').eq('id', membership.couple_id).maybeSingle();
        couple = c;
        const { data: mRows } = await supabase
          .from('couple_members')
          .select('*, profile:profiles(*)')
          .eq('couple_id', membership.couple_id)
          .eq('status', 'active');
        members = await Promise.all(
          ((mRows || []) as SessionBundle['members']).map(async (m) => ({
            ...m,
            profile: m.profile
              ? {
                  ...m.profile,
                  avatar_url: await resolveAvatar(m.profile.avatar_url),
                }
              : undefined,
          }))
        );
      }

      return {
        backendMode: 'supabase',
        user: hydratedProfile,
        couple: couple as SessionBundle['couple'],
        members,
        settings: (settings as SessionBundle['settings']) ?? {
          user_id: authUser.id,
          theme_preset: 'blush-cream',
          dark_mode: false,
          notifications_enabled: true,
          sound_enabled: true,
        },
      };
    }

    return requestJson<SessionBundle>('/api/auth/session');
  },


  async register(payload: {
    email: string;
    password: string;
    displayName: string;
    birthday?: string;
    recoveryPhrase: string;
  }): Promise<SessionBundle> {
    await ensurePublicConfig();
    if (isSupabaseConfigured && supabase) {
      let data: Awaited<ReturnType<typeof supabase.auth.signUp>>['data'];
      let error: Awaited<ReturnType<typeof supabase.auth.signUp>>['error'];
      try {
        ({ data, error } = await supabase.auth.signUp({
          email: payload.email.trim(),
          password: payload.password,
          options: {
            data: {
              display_name: payload.displayName.trim(),
              birthday: payload.birthday || null,
            },
          },
        }));
      } catch (err) {
        throw formatSupabaseAuthError(err, 'Registration failed.');
      }
      if (error) {
        throw formatSupabaseAuthError(error, 'Registration failed.');
      }
      if (!data.user) {
        throw new Error('Registration failed.');
      }
      if (!data.session) {
        throw new Error(
          'Account created! Please check your email inbox to confirm your email address before signing in (or disable "Confirm email" in Supabase Auth settings).'
        );
      }

      const defaultAvatar = '/src/assets/images/avatar_partner_luna_1797115213075.jpg';
      const { error: profileErr } = await supabase.from('profiles').upsert({
        id: data.user.id,
        email: payload.email.trim().toLowerCase(),
        display_name: payload.displayName.trim(),
        birthday: payload.birthday || null,
        avatar_url: defaultAvatar,
      });
      if (profileErr) {
        throw new Error(profileErr.message || 'Could not save your profile.');
      }
      await supabase.from('user_settings').upsert({
        user_id: data.user.id,
        theme_preset: 'blush-cream',
        dark_mode: false,
      });
      await supabase.from('user_presence').upsert({
        user_id: data.user.id,
        is_online: false,
      });
      return this.getSession();
    }

    return requestJson<SessionBundle>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async login(payload: { email: string; password: string }): Promise<SessionBundle> {
    await ensurePublicConfig();
    if (isSupabaseConfigured && supabase) {
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: payload.email.trim(),
          password: payload.password,
        });
        if (error) throw formatSupabaseAuthError(error, 'Sign in failed.');
      } catch (err) {
        throw formatSupabaseAuthError(err, 'Sign in failed.');
      }
      return this.getSession();
    }

    return requestJson<SessionBundle>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async logout(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
      return;
    }
    await requestJson('/api/auth/logout', { method: 'POST' });
  },

  async deleteAccount(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      let deletedOnServer = false;
      try {
        const res = await requestSupabaseServer<{ ok: boolean }>('/api/supabase/account/delete', {});
        if (res?.ok) {
          deletedOnServer = true;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        // If static/no-backend host (404), fall through to Supabase RPC cleanup
        if (!msg.includes('(404)')) {
          throw err;
        }
      }

      if (!deletedOnServer) {
        const uid = await requireSupabaseUserId();
        const { data: membership } = await supabase
          .from('couple_members')
          .select('couple_id')
          .eq('user_id', uid)
          .eq('status', 'active')
          .maybeSingle();

        if (membership?.couple_id) {
          const cid = membership.couple_id as string;
          const { data: msgs } = await supabase
            .from('messages')
            .select('media_path')
            .eq('couple_id', cid)
            .eq('sender_id', uid)
            .not('media_path', 'is', null);
          const { data: photos } = await supabase
            .from('couple_photos')
            .select('storage_path')
            .eq('couple_id', cid)
            .eq('uploaded_by', uid);
          const paths = [
            ...(msgs || []).map((m: { media_path?: string | null }) => m.media_path).filter(Boolean),
            ...(photos || []).map((p: { storage_path?: string | null }) => p.storage_path).filter(Boolean),
          ] as string[];
          if (paths.length > 0) {
            await supabase.storage.from('couple-media').remove(paths).catch(() => {});
          }
        }

        const { error: rpcErr } = await supabase.rpc('delete_my_account');
        if (rpcErr) {
          throw new Error(rpcErr.message || 'Unable to permanently delete account.');
        }
      }

      await supabase.auth.signOut().catch(() => {});
      try {
        localStorage.removeItem('olu_weather_cache');
      } catch {
        // ignore storage errors
      }
      return;
    }

    await requestJson<{ ok: boolean }>('/api/account/delete', { method: 'POST' });
    try {
      localStorage.removeItem('olu_weather_cache');
    } catch {
      // ignore storage errors
    }
  },

  async recoverPassword(payload: { email: string; recoveryPhrase?: string; newPassword?: string }): Promise<string> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.resetPasswordForEmail(payload.email.trim(), {
        redirectTo: window.location.origin,
      });
      if (error) throw new Error(error.message);
      return 'Password recovery link sent to your email address.';
    }
    const res = await requestJson<{ message: string }>('/api/auth/recover', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.message;
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  async updateRecoveryPhrase(currentPassword: string, recoveryPhrase: string): Promise<void> {
    if (isSupabaseConfigured) return;
    await requestJson('/api/auth/recovery-phrase', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, recoveryPhrase }),
    });
  },

  async updateProfile(payload: {
    display_name: string;
    nickname: string | null;
    birthday: string | null;
    bio: string;
    avatar_url?: string | null;
  }): Promise<SessionBundle> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      let normalizedAvatar = payload.avatar_url;
      if (normalizedAvatar && normalizedAvatar.includes('/storage/v1/object/sign/couple-media/')) {
        const match = normalizedAvatar.match(/\/storage\/v1\/object\/sign\/couple-media\/([^?]+)/);
        if (match?.[1]) {
          normalizedAvatar = decodeURIComponent(match[1]);
        }
      }
      const { error } = await supabase
        .from('profiles')
        .update({ ...payload, avatar_url: normalizedAvatar })
        .eq('id', uid);
      if (error) throw new Error(error.message);
      return this.getSession();
    }
    return requestJson<SessionBundle>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async updateSettings(payload: {
    theme_preset: ThemePreset;
    dark_mode: boolean;
    notifications_enabled: boolean;
    sound_enabled: boolean;
  }): Promise<SessionBundle> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const { error } = await supabase.from('user_settings').upsert({ user_id: uid, ...payload });
      if (error) throw new Error(error.message);
      return this.getSession();
    }
    return requestJson<SessionBundle>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async createCoupleSpace(payload: {
    name: string;
    together_since: string;
    anniversary_date: string;
    theme_preset: ThemePreset;
    emblem_url?: string;
  }): Promise<{ session: SessionBundle; inviteCode: string }> {
    await ensurePublicConfig();
    if (isSupabaseConfigured && supabase) {
      const serverRes = await requestSupabaseServer<{ couple_id: string; invite_code: string }>(
        '/api/supabase/pair/create',
        payload
      );
      if (serverRes) {
        const session = await this.getSession();
        return { session, inviteCode: serverRes.invite_code };
      }

      const { data, error } = await supabase.rpc('create_couple_space', {
        space_name: payload.name,
        start_date: payload.together_since,
        anniv_date: payload.anniversary_date,
        chosen_theme: payload.theme_preset,
      });
      if (error) throw new Error(error.message);
      const session = await this.getSession();
      return { session, inviteCode: (data as { invite_code: string }).invite_code };
    }
    return requestJson<{ session: SessionBundle; inviteCode: string }>('/api/couple/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async joinCoupleSpace(code: string): Promise<SessionBundle> {
    await ensurePublicConfig();
    if (isSupabaseConfigured && supabase) {
      const serverRes = await requestSupabaseServer<{ couple_id: string }>('/api/supabase/pair/join', { code });
      if (serverRes) {
        return this.getSession();
      }

      const raw = code.trim().toUpperCase().replace(/\s+/g, '');
      const stripped = raw.replace(/-/g, '');
      const hyphenated = stripped.length === 8 ? `${stripped.slice(0, 4)}-${stripped.slice(4)}` : raw;
      const candidates = Array.from(new Set([raw, hyphenated, stripped].filter(Boolean)));

      let lastError: string | null = null;
      for (const candidate of candidates) {
        const { error } = await supabase.rpc('join_couple_with_invite', {
          invite_code_input: candidate,
        });
        if (!error) {
          return this.getSession();
        }
        lastError = error.message;
        if (!lastError.toLowerCase().includes('invalid, expired')) {
          throw new Error(lastError);
        }
      }
      throw new Error(lastError || 'Invalid, expired, or already-used invitation code.');
    }
    return requestJson<SessionBundle>('/api/couple/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  async leaveCoupleSpace(): Promise<SessionBundle> {
    await ensurePublicConfig();
    if (isSupabaseConfigured && supabase) {
      const serverRes = await requestSupabaseServer<{ ok: boolean }>('/api/supabase/pair/leave', {});
      if (serverRes) {
        return this.getSession();
      }

      const { error } = await supabase.rpc('leave_couple_space');
      if (error) throw new Error(error.message);
      return this.getSession();
    }
    return requestJson<SessionBundle>('/api/couple/leave', { method: 'POST' });
  },

  async updateCouple(payload: {
    name: string;
    together_since: string;
    anniversary_date: string;
    emblem_url?: string | null;
  }): Promise<SessionBundle> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase.from('couples').update(payload).eq('id', coupleId);
      if (error) throw new Error(error.message);
      return this.getSession();
    }
    return requestJson<SessionBundle>('/api/couple', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async getInvitations() {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('invitations')
        .select('*')
        .eq('couple_id', coupleId)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return data || [];
    }
    return requestJson<
      Array<{
        id: string;
        code: string;
        expires_at: string;
        used_count: number;
        is_revoked: boolean;
        created_at: string;
      }>
    >('/api/couple/invitations');
  },

  async createInvitation() {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const randomChars = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
      const code = `${randomChars.slice(0, 4)}-${randomChars.slice(4)}`;
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('invitations')
        .insert({ couple_id: coupleId, code, created_by: uid, expires_at: expiresAt })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
    return requestJson<{
      id: string;
      code: string;
      expires_at: string;
      used_count: number;
      is_revoked: boolean;
    }>('/api/couple/invitations', { method: 'POST' });
  },

  async revokeInvitation(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('invitations').update({ is_revoked: true }).eq('id', id);
      return;
    }
    await requestJson(`/api/couple/invitations/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
  },

  async uploadMedia(file: File): Promise<{ storage_path: string; signed_url: string }> {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      throw new Error('Only JPEG, PNG, WebP, and GIF images are supported.');
    }
    if (file.size > 8 * 1024 * 1024) {
      throw new Error('Image must be smaller than 8 MB.');
    }

    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const storagePath = `${coupleId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from('couple-media').upload(storagePath, file, {
        contentType: file.type,
        upsert: false,
      });
      if (error) throw new Error(error.message);
      const signed = await getSupabaseSignedUrl(storagePath);
      return { storage_path: storagePath, signed_url: signed || '' };
    }

    const form = new FormData();
    form.append('file', file);
    return requestJson<{ storage_path: string; signed_url: string }>('/api/media/upload', {
      method: 'POST',
      body: form,
    });
  },

  async getWeather(lat: number, lon: number): Promise<WeatherSnapshot> {
    try {
      return await requestJson<WeatherSnapshot>(
        `/api/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
      );
    } catch {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
        lat.toFixed(4)
      )}&longitude=${encodeURIComponent(lon.toFixed(4))}&current=temperature_2m,weather_code`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('Weather service unavailable.');
      const data = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      const temp = data.current?.temperature_2m;
      const code = data.current?.weather_code ?? 0;
      if (typeof temp !== 'number') throw new Error('Weather data incomplete.');
      return {
        temperatureC: Math.round(temp),
        condition: 'Calm skies',
        locationLabel: 'Your Sky',
        code,
      };
    }
  },

  async getApproximateWeather(): Promise<WeatherSnapshot> {
    const fetchWithTimeout = async (url: string, ms = 5000): Promise<Response> => {
      const controller = new AbortController();
      const timer = globalThis.setTimeout(() => controller.abort(), ms);
      try {
        return await fetch(url, { signal: controller.signal });
      } finally {
        globalThis.clearTimeout(timer);
      }
    };

    let lat: number | null = null;
    let lon: number | null = null;
    let cityLabel = 'Your Sky';

    try {
      const res = await fetchWithTimeout('https://get.geojs.io/v1/ip/geo.json', 5000);
      if (res.ok) {
        const d = (await res.json()) as { latitude?: string | number; longitude?: string | number; city?: string };
        const parsedLat = Number(d.latitude);
        const parsedLon = Number(d.longitude);
        if (Number.isFinite(parsedLat) && Number.isFinite(parsedLon)) {
          lat = parsedLat;
          lon = parsedLon;
          if (d.city) cityLabel = d.city;
        }
      }
    } catch {
      // Try backup GeoIP provider
    }

    if (lat === null || lon === null) {
      try {
        const res = await fetchWithTimeout('https://ipwho.is/', 5000);
        if (res.ok) {
          const d = (await res.json()) as { latitude?: number; longitude?: number; city?: string; success?: boolean };
          if (d.success !== false && typeof d.latitude === 'number' && typeof d.longitude === 'number') {
            lat = d.latitude;
            lon = d.longitude;
            if (d.city) cityLabel = d.city;
          }
        }
      } catch {
        // Ignore and let final check throw
      }
    }

    if (lat === null || lon === null) {
      throw new Error('Unable to resolve approximate location.');
    }

    const weather = await this.getWeather(lat, lon);
    return {
      ...weather,
      locationLabel: cityLabel,
    };
  },

  async getMessages(): Promise<ChatMessage[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data: msgs, error } = await supabase
        .from('messages')
        .select('*, reactions:message_reactions(*), reads:message_reads(*)')
        .eq('couple_id', coupleId)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      const hydrated = await Promise.all(
        (msgs || []).map(async (m: Record<string, unknown>) => ({
          ...(m as unknown as ChatMessage),
          media_url: m.media_path ? await getSupabaseSignedUrl(m.media_path as string) : null,
        }))
      );
      return hydrated;
    }
    return requestJson<ChatMessage[]>('/api/messages');
  },

  async sendMessage(payload: {
    message_type: 'text' | 'photo' | 'sticker';
    content: string;
    media_path?: string | null;
    sticker_id?: string | null;
    reply_to_id?: string | null;
  }): Promise<ChatMessage> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('messages')
        .insert({ couple_id: coupleId, sender_id: uid, ...payload })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return {
        ...(data as ChatMessage),
        media_url: payload.media_path ? await getSupabaseSignedUrl(payload.media_path) : null,
        reactions: [],
        reads: [],
      };
    }
    return requestJson<ChatMessage>('/api/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteMessage(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('messages').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async toggleReaction(messageId: string, emoji: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data: existing } = await supabase
        .from('message_reactions')
        .select('id')
        .eq('message_id', messageId)
        .eq('user_id', uid)
        .eq('emoji', emoji)
        .maybeSingle();
      if (existing) {
        await supabase.from('message_reactions').delete().eq('id', existing.id);
      } else {
        await supabase.from('message_reactions').insert({ couple_id: coupleId, message_id: messageId, user_id: uid, emoji });
      }
      return;
    }
    await requestJson(`/api/messages/${encodeURIComponent(messageId)}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  },

  async markMessagesRead(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data: msgs } = await supabase
        .from('messages')
        .select('id')
        .eq('couple_id', coupleId)
        .neq('sender_id', uid);
      if (!msgs?.length) return;
      await supabase.from('message_reads').upsert(
        msgs.map((m) => ({ couple_id: coupleId, message_id: m.id, user_id: uid })),
        { onConflict: 'message_id,user_id', ignoreDuplicates: true }
      );
      return;
    }
    await requestJson('/api/messages/read', { method: 'POST' });
  },

  async getPhotos(): Promise<CouplePhoto[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('couple_photos')
        .select('*')
        .eq('couple_id', coupleId)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return Promise.all(
        (data || []).map(async (p) => ({
          ...(p as CouplePhoto),
          signed_url: (await getSupabaseSignedUrl(p.storage_path)) || '',
        }))
      );
    }
    return requestJson<CouplePhoto[]>('/api/photos');
  },

  async createPhoto(payload: {
    storage_path: string;
    caption: string;
    album: CouplePhoto['album'];
    taken_on?: string | null;
  }): Promise<CouplePhoto> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('couple_photos')
        .insert({ couple_id: coupleId, uploaded_by: uid, ...payload })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { ...(data as CouplePhoto), signed_url: (await getSupabaseSignedUrl(payload.storage_path)) || '' };
    }
    return requestJson<CouplePhoto>('/api/photos', { method: 'POST', body: JSON.stringify(payload) });
  },

  async togglePhotoFavorite(id: string, is_favorite: boolean): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('couple_photos').update({ is_favorite }).eq('id', id);
      return;
    }
    await requestJson(`/api/photos/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_favorite }),
    });
  },

  async deletePhoto(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('couple_photos').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/photos/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getLetters(): Promise<LoveLetter[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('love_letters')
        .select('*')
        .eq('couple_id', coupleId)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as LoveLetter[];
    }
    return requestJson<LoveLetter[]>('/api/letters');
  },

  async createLetter(payload: {
    category: LoveLetter['category'];
    title: string;
    open_when_condition?: string;
    content: string;
    unlock_at?: string | null;
    seal_color: string;
  }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase.from('love_letters').insert({ couple_id: coupleId, author_id: uid, ...payload });
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/letters', { method: 'POST', body: JSON.stringify(payload) });
  },

  async openLetter(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('love_letters')
        .update({ is_opened: true, opened_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson(`/api/letters/${encodeURIComponent(id)}/open`, { method: 'POST' });
  },

  async deleteLetter(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('love_letters').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/letters/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getNotes(): Promise<SecretNote[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('secret_notes')
        .select('*')
        .eq('couple_id', coupleId)
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as SecretNote[];
    }
    return requestJson<SecretNote[]>('/api/notes');
  },

  async createNote(payload: { title: string; content: string; is_pinned: boolean; reveal_after?: string | null }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase.from('secret_notes').insert({ couple_id: coupleId, author_id: uid, ...payload });
      if (error) throw new Error(error.message);

      if (!payload.reveal_after) {
        try {
          const { data: partner } = await supabase
            .from('couple_members')
            .select('user_id')
            .eq('couple_id', coupleId)
            .neq('user_id', uid)
            .eq('status', 'active')
            .maybeSingle();
          if (partner) {
            const { data: sender } = await supabase
              .from('profiles')
              .select('display_name, nickname')
              .eq('id', uid)
              .maybeSingle();
            const senderLabel = sender?.nickname || sender?.display_name || 'Your partner';
            await supabase.from('notifications').insert({
              couple_id: coupleId,
              recipient_id: partner.user_id,
              sender_id: uid,
              type: 'system',
              title: `${senderLabel} left you a note`,
              body: payload.title,
            });
            void this.notifyPartnerPush({
              title: `${senderLabel} left you a note`,
              body: payload.title,
              tag: `olu-note-${Date.now()}`,
            });
          }
        } catch {
          // non-blocking notification insert
        }
      }
      return;
    }
    await requestJson('/api/notes', { method: 'POST', body: JSON.stringify(payload) });
  },

  async toggleNotePin(id: string, is_pinned: boolean): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('secret_notes').update({ is_pinned }).eq('id', id);
      return;
    }
    await requestJson(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_pinned }),
    });
  },

  async deleteNote(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('secret_notes').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getBirthdays(): Promise<BirthdayReminder[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase.from('birthday_reminders').select('*').eq('couple_id', coupleId);
      if (error) throw new Error(error.message);
      return (data || []) as BirthdayReminder[];
    }
    return requestJson<BirthdayReminder[]>('/api/birthdays');
  },

  async createBirthday(payload: {
    person_name: string;
    birth_date: string;
    notes: string;
    gift_ideas: string;
  }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase
        .from('birthday_reminders')
        .insert({ couple_id: coupleId, created_by: uid, ...payload });
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/birthdays', { method: 'POST', body: JSON.stringify(payload) });
  },

  async deleteBirthday(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('birthday_reminders').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/birthdays/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getEvents(): Promise<AnniversaryEvent[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('anniversary_events')
        .select('*')
        .eq('couple_id', coupleId)
        .order('event_date', { ascending: true });
      if (error) throw new Error(error.message);
      return (data || []) as AnniversaryEvent[];
    }
    return requestJson<AnniversaryEvent[]>('/api/events');
  },

  async createEvent(payload: {
    title: string;
    event_date: string;
    event_type: AnniversaryEvent['event_type'];
    description: string;
    location: string;
    recurring_yearly: boolean;
  }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase
        .from('anniversary_events')
        .insert({ couple_id: coupleId, created_by: uid, ...payload });
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/events', { method: 'POST', body: JSON.stringify(payload) });
  },

  async deleteEvent(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('anniversary_events').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getTodos(): Promise<SharedTodo[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('todos')
        .select('*')
        .eq('couple_id', coupleId)
        .order('is_completed', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as SharedTodo[];
    }
    return requestJson<SharedTodo[]>('/api/todos');
  },

  async createTodo(payload: {
    title: string;
    category: SharedTodo['category'];
    assigned_to?: string | null;
    due_date?: string | null;
  }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase.from('todos').insert({ couple_id: coupleId, created_by: uid, ...payload });
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/todos', { method: 'POST', body: JSON.stringify(payload) });
  },

  async toggleTodo(id: string, is_completed: boolean): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      await supabase
        .from('todos')
        .update({
          is_completed,
          completed_by: is_completed ? uid : null,
          completed_at: is_completed ? new Date().toISOString() : null,
        })
        .eq('id', id);
      return;
    }
    await requestJson(`/api/todos/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_completed }),
    });
  },

  async deleteTodo(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('todos').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/todos/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getBucketList(): Promise<BucketListItem[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('bucket_list')
        .select('*')
        .eq('couple_id', coupleId)
        .order('is_completed', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as BucketListItem[];
    }
    return requestJson<BucketListItem[]>('/api/bucket-list');
  },

  async createBucketItem(payload: {
    title: string;
    description: string;
    category: BucketListItem['category'];
    target_season: string;
  }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase
        .from('bucket_list')
        .insert({ couple_id: coupleId, created_by: uid, ...payload });
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/bucket-list', { method: 'POST', body: JSON.stringify(payload) });
  },

  async toggleBucketItem(id: string, is_completed: boolean, memory_note?: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase
        .from('bucket_list')
        .update({
          is_completed,
          memory_note: memory_note || '',
          completed_at: is_completed ? new Date().toISOString() : null,
        })
        .eq('id', id);
      return;
    }
    await requestJson(`/api/bucket-list/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_completed, memory_note }),
    });
  },

  async deleteBucketItem(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('bucket_list').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/bucket-list/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getCheckins(): Promise<RelationshipCheckin[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase
        .from('relationship_checkins')
        .select('*')
        .eq('couple_id', coupleId)
        .order('checkin_date', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as RelationshipCheckin[];
    }
    return requestJson<RelationshipCheckin[]>('/api/checkins');
  },

  async createCheckin(payload: {
    connection_score: number;
    gratitude_note: string;
    needs_note: string;
    highlight: string;
    love_language: string;
    checkin_date: string;
  }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase
        .from('relationship_checkins')
        .insert({ couple_id: coupleId, user_id: uid, ...payload });
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/checkins', { method: 'POST', body: JSON.stringify(payload) });
  },

  async deleteCheckin(id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('relationship_checkins').delete().eq('id', id);
      return;
    }
    await requestJson(`/api/checkins/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getMoods(): Promise<CoupleMood[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase.from('couple_moods').select('*').eq('couple_id', coupleId);
      if (error) throw new Error(error.message);
      return (data || []) as CoupleMood[];
    }
    return requestJson<CoupleMood[]>('/api/moods');
  },

  async setMood(payload: { mood_key: string; mood_label: string; note: string }): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { error } = await supabase.from('couple_moods').upsert(
        {
          couple_id: coupleId,
          user_id: uid,
          ...payload,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'couple_id,user_id' }
      );
      if (error) throw new Error(error.message);
      return;
    }
    await requestJson('/api/moods', { method: 'POST', body: JSON.stringify(payload) });
  },

  async getPresence(): Promise<UserPresence[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data, error } = await supabase.from('user_presence').select('*').eq('couple_id', coupleId);
      if (error) throw new Error(error.message);
      const nowMs = Date.now();
      return ((data || []) as UserPresence[]).map((row) => {
        const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
        const fresh = Number.isFinite(lastSeenMs) && lastSeenMs > 0 && nowMs - lastSeenMs <= 60_000;
        return {
          ...row,
          is_online: Boolean(row.is_online) && fresh,
        };
      });
    }
    return requestJson<UserPresence[]>('/api/presence');
  },

  async updatePresence(isOnline: boolean, page?: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      try {
        const uid = await requireSupabaseUserId();
        const coupleId = await requireSupabaseCoupleId(uid);
        await supabase.from('user_presence').upsert({
          user_id: uid,
          couple_id: coupleId,
          is_online: isOnline,
          last_seen_at: new Date().toISOString(),
          ...(page ? { current_page: page } : {}),
        });
      } catch {
        // silent best-effort presence update
      }
      return;
    }
    try {
      await fetch('/api/presence', {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ isOnline, page }),
      });
    } catch {
      // silent best-effort presence update
    }
  },

  async getNotifications(): Promise<AppNotification[]> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('recipient_id', uid)
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw new Error(error.message);
      return (data || []) as AppNotification[];
    }
    return requestJson<AppNotification[]>('/api/notifications');
  },

  async sendAffection(type: 'virtual_hug' | 'miss_you'): Promise<{ title: string; body: string }> {
    if (isSupabaseConfigured && supabase) {
      const serverRes = await requestSupabaseServer<{ title: string; body: string }>('/api/supabase/affection', {
        type,
      });
      if (serverRes) return serverRes;

      const uid = await requireSupabaseUserId();
      const coupleId = await requireSupabaseCoupleId(uid);
      const { data: partner } = await supabase
        .from('couple_members')
        .select('user_id')
        .eq('couple_id', coupleId)
        .neq('user_id', uid)
        .eq('status', 'active')
        .maybeSingle();
      if (!partner) throw new Error('Invite your partner first so they can receive your affection!');
      const { data: sender } = await supabase
        .from('profiles')
        .select('display_name, nickname')
        .eq('id', uid)
        .maybeSingle();
      const senderLabel = sender?.nickname || sender?.display_name || 'Your partner';
      const title = type === 'virtual_hug' ? `${senderLabel} sent you a warm hug` : `${senderLabel} is missing you`;
      const body =
        type === 'virtual_hug'
          ? 'Wrapping you in a quiet, warm embrace across the distance.'
          : 'Just a gentle reminder that you are on their mind right now.';
      await supabase.from('notifications').insert({
        couple_id: coupleId,
        recipient_id: partner.user_id,
        sender_id: uid,
        type,
        title,
        body,
      });
      void this.notifyPartnerPush({
        title,
        body,
        tag: `olu-${type}-${Date.now()}`,
      });
      return { title, body };
    }
    return requestJson<{ title: string; body: string }>('/api/notifications/action', {
      method: 'POST',
      body: JSON.stringify({ type }),
    });
  },

  async notifyPartnerPush(payload: { title: string; body?: string; tag?: string }): Promise<void> {
    try {
      const token = await getSupabaseAccessToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      await fetch('/api/push/notify-partner', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(payload),
      });
    } catch {
      // Non-blocking best-effort background push
    }
  },

  async getPushStatus(): Promise<{
    subscriptionCount: number;
    appleCount: number;
    vapidConfigured: boolean;
  } | null> {
    try {
      const token = await getSupabaseAccessToken();
      const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/push/status', {
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        subscriptionCount: number;
        appleCount: number;
        vapidConfigured: boolean;
      };
    } catch {
      return null;
    }
  },

  async sendTestPushNotification(payload: {
    title: string;
    body: string;
    delayMs?: number;
  }): Promise<{
    ok: boolean;
    scheduled?: boolean;
    sent?: number;
    failed?: number;
    appleCount?: number;
    subscriptionCount?: number;
    errors?: Array<{ statusCode?: number; message: string; isApple: boolean }>;
  }> {
    const token = await getSupabaseAccessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('/api/push/test', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      ok?: boolean;
      scheduled?: boolean;
      sent?: number;
      failed?: number;
      appleCount?: number;
      subscriptionCount?: number;
      errors?: Array<{ statusCode?: number; message: string; isApple: boolean }>;
    };
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return {
      ok: Boolean(data.ok),
      scheduled: data.scheduled,
      sent: data.sent,
      failed: data.failed,
      appleCount: data.appleCount,
      subscriptionCount: data.subscriptionCount,
      errors: data.errors,
    };
  },

  async markNotificationsRead(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const uid = await requireSupabaseUserId();
      await supabase.from('notifications').update({ is_read: true }).eq('recipient_id', uid);
      return;
    }
    await requestJson('/api/notifications/read-all', { method: 'POST' });
  },
};
