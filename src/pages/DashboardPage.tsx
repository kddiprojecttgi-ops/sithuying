import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarHeart,
  CloudSun,
  Copy,
  Heart,
  Mail,
  MapPin,
  MessageCircleHeart,
  Sparkles,
  Check,
} from 'lucide-react';
import { GENERATED_ASSETS, MOOD_OPTIONS } from '../components/Stickers';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatDateLocalized, formatTemplate, formatTimeLocalized, translateWeatherCode } from '../i18n';
import { api } from '../lib/api';
import { ENABLE_PRIVATE_CHAT } from '../lib/features';
import type { AnniversaryEvent, CoupleMood, LoveLetter, WeatherSnapshot } from '../types/app';

function computeDaysTogether(togetherSince: string): number {
  const start = new Date(`${togetherSince}T00:00:00`);
  if (Number.isNaN(start.getTime())) return 0;
  const diff = Date.now() - start.getTime();
  return Math.max(1, Math.floor(diff / (1000 * 60 * 60 * 24)) + 1);
}

function computeNextAnniversary(anniversaryDate: string, nowMs: number, lang: 'en' | 'my') {
  const parts = anniversaryDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return { days: 0, hours: 0, minutes: 0, targetDateLabel: anniversaryDate };
  }
  const [, month, day] = parts;
  const now = new Date(nowMs);
  const year = now.getFullYear();
  let next = new Date(year, month - 1, day, 0, 0, 0);
  if (next.getTime() <= nowMs) {
    next = new Date(year + 1, month - 1, day, 0, 0, 0);
  }
  const diff = Math.max(0, next.getTime() - nowMs);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  return {
    days,
    hours,
    minutes,
    targetDateLabel: formatDateLocalized(next, lang, { month: 'long', day: 'numeric', year: 'numeric' }),
  };
}

export function DashboardPage() {
  const {
    user,
    couple,
    partner,
    partnerOnline,
    onlineTogether,
    presence,
    navigate,
    pushToast,
    syncVersion,
  } = useUniverse();
  const { language, t } = useLanguage();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [moods, setMoods] = useState<CoupleMood[]>([]);
  const [moodNote, setMoodNote] = useState('');
  const [events, setEvents] = useState<AnniversaryEvent[]>([]);
  const [letters, setLetters] = useState<LoveLetter[]>([]);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [weather, setWeather] = useState<WeatherSnapshot | null>(() => {
    try {
      const raw = localStorage.getItem('olu_weather_cache');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { snapshot: WeatherSnapshot; savedAt: number };
      if (parsed?.snapshot && Date.now() - parsed.savedAt < 15 * 60 * 1000) {
        return parsed.snapshot;
      }
    } catch {
      // ignore storage read errors
    }
    return null;
  });
  const [weatherStatus, setWeatherStatus] = useState<'idle' | 'loading' | 'denied' | 'error'>('idle');
  const [hugRipple, setHugRipple] = useState(false);
  const [sendingAction, setSendingAction] = useState<'virtual_hug' | 'miss_you' | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const loadDashboardData = useCallback(async () => {
    try {
      const [mRows, eRows, lRows] = await Promise.all([api.getMoods(), api.getEvents(), api.getLetters()]);
      setMoods(mRows);
      setEvents(eRows);
      setLetters(lRows);
      const mine = mRows.find((m) => m.user_id === user?.id);
      if (mine) setMoodNote(mine.note || '');
      if (!partner) {
        const invs = await api.getInvitations();
        const activeInv = invs.find((i) => !i.is_revoked && i.used_count < 1);
        setInviteCode(activeInv?.code || null);
      } else {
        setInviteCode(null);
      }
    } catch {
      // handled gracefully
    }
  }, [partner, user?.id]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData, syncVersion.moods, syncVersion.events, syncVersion.letters]);

  const fetchWeatherFromLocation = useCallback((manual = false) => {
    setWeatherStatus('loading');

    const saveWeather = (data: WeatherSnapshot) => {
      setWeather(data);
      setWeatherStatus('idle');
      try {
        localStorage.setItem('olu_weather_cache', JSON.stringify({ snapshot: data, savedAt: Date.now() }));
      } catch {
        // ignore storage quota errors
      }
    };

    const loadFallbackWeather = async (isDenied: boolean) => {
      let effectivelyDenied = isDenied;
      if (effectivelyDenied && !manual && 'permissions' in navigator && typeof navigator.permissions.query === 'function') {
        try {
          const perm = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
          if (perm.state === 'granted') {
            // Browser permission is granted, but OS location service (Android/Windows) is unavailable
            effectivelyDenied = false;
          }
        } catch {
          // ignore
        }
      }

      if (effectivelyDenied && !manual) {
        setWeatherStatus('denied');
        return;
      }
      try {
        const approx = await api.getApproximateWeather();
        saveWeather(approx);
      } catch {
        setWeatherStatus(effectivelyDenied ? 'denied' : 'error');
      }
    };

    if (!('geolocation' in navigator)) {
      void loadFallbackWeather(false);
      return;
    }

    const getPositionWithGuard = (options: PositionOptions, guardMs: number) =>
      new Promise<GeolocationPosition>((resolve, reject) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          reject({ code: 3, message: 'Geolocation timed out' });
        }, guardMs);

        try {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              resolve(pos);
            },
            (err) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              reject(err);
            },
            options
          );
        } catch (err) {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          reject(err);
        }
      });

    void (async () => {
      try {
        const pos = await getPositionWithGuard(
          { enableHighAccuracy: false, timeout: 4500, maximumAge: 600000 },
          5500
        );
        const data = await api.getWeather(pos.coords.latitude, pos.coords.longitude);
        saveWeather(data);
        return;
      } catch (firstErr) {
        const err = firstErr as { code?: number; message?: string };
        const isPolicyBlock = err?.message?.toLowerCase().includes('policy');
        if (err?.code === 1 && !isPolicyBlock) {
          await loadFallbackWeather(true);
          return;
        }
      }

      // Retry once with highAccuracy (helps Android GPS when network location fails)
      try {
        const retryPos = await getPositionWithGuard(
          { enableHighAccuracy: true, timeout: 5000, maximumAge: 300000 },
          6000
        );
        const data = await api.getWeather(retryPos.coords.latitude, retryPos.coords.longitude);
        saveWeather(data);
      } catch (secondErr) {
        const err = secondErr as { code?: number; message?: string };
        const isPolicyBlock = err?.message?.toLowerCase().includes('policy');
        const denied = err?.code === 1 && !isPolicyBlock;
        await loadFallbackWeather(denied);
      }
    })();
  }, []);

  useEffect(() => {
    fetchWeatherFromLocation(false);

    let permStatus: PermissionStatus | null = null;
    let active = true;
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (!active) return;
          permStatus = status;
          status.onchange = () => {
            if (status.state === 'granted') {
              fetchWeatherFromLocation(false);
            } else if (status.state === 'denied') {
              setWeatherStatus('denied');
            }
          };
        })
        .catch(() => {
          // Safari/iOS older WebViews may not support permissions.query for geolocation
        });
    }
    return () => {
      active = false;
      if (permStatus) permStatus.onchange = null;
    };
  }, [fetchWeatherFromLocation]);

  const daysTogether = useMemo(
    () => (couple ? computeDaysTogether(couple.together_since) : 0),
    [couple]
  );

  const countdown = useMemo(
    () => (couple ? computeNextAnniversary(couple.anniversary_date, nowMs, language) : null),
    [couple, language, nowMs]
  );

  const myMood = moods.find((m) => m.user_id === user?.id);
  const partnerMood = moods.find((m) => m.user_id !== user?.id);
  const partnerPresence = presence.find((p) => p.user_id === partner?.user_id);

  const myName = user?.nickname || user?.display_name || t.common.you;
  const partnerName =
    partner?.nickname || partner?.profile?.nickname || partner?.profile?.display_name || t.common.partner;

  const getLocalizedMoodLabel = (mood: CoupleMood) => {
    const key = mood.mood_key as keyof typeof t.moods;
    return t.moods[key] || mood.mood_label;
  };

  const handleSelectMood = async (moodKey: keyof typeof t.moods) => {
    const localizedLabel = t.moods[moodKey];
    try {
      await api.setMood({ mood_key: moodKey, mood_label: localizedLabel, note: moodNote });
      await loadDashboardData();
      pushToast({ title: formatTemplate(t.dashboard.moodUpdatedToast, { mood: localizedLabel }), tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.dashboard.moodError, tone: 'error' });
    }
  };

  const handleAffection = async (type: 'virtual_hug' | 'miss_you') => {
    setSendingAction(type);
    if (type === 'virtual_hug') {
      setHugRipple(true);
      window.setTimeout(() => setHugRipple(false), 950);
    }
    try {
      await api.sendAffection(type);
      pushToast({
        title: type === 'virtual_hug' ? t.shell.virtualHugSentTitle : t.dashboard.missYouSentTitle,
        body: formatTemplate(t.dashboard.affectionSentBody, { name: partnerName }),
        tone: 'rose',
      });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.dashboard.affectionError, tone: 'error' });
    } finally {
      setSendingAction(null);
    }
  };

  const handleGenerateInvite = async () => {
    try {
      const inv = await api.createInvitation();
      setInviteCode(inv.code);
      pushToast({ title: t.dashboard.newInviteToast, body: inv.code });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.dashboard.inviteError, tone: 'error' });
    }
  };

  const todayFormatted = formatDateLocalized(new Date(nowMs), language, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const localizedWeatherCondition = weather ? translateWeatherCode(weather.code, language, weather.condition) : '';
  const upcomingEvents = events.slice(0, 3);
  const unopenedLetters = letters.filter((l) => !l.is_opened && l.author_id !== user?.id);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {todayFormatted}
            {weather && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">
                  {weather.temperatureC}°C {localizedWeatherCondition}
                </span>
              </>
            )}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight mt-1">
            {couple?.name || t.common.appName}
          </h1>
        </div>

        {(weatherStatus === 'denied' || ENABLE_PRIVATE_CHAT) && (
          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            {weatherStatus === 'denied' && (
              <button
                onClick={() => fetchWeatherFromLocation(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>{t.dashboard.enableWeather}</span>
              </button>
            )}
            {ENABLE_PRIVATE_CHAT && (
              <button
                onClick={() => navigate('chat')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
              >
                <MessageCircleHeart className="w-4 h-4" />
                <span>{t.dashboard.openPrivateChat}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Partner Pairing Banner (Only if 2nd partner hasn't joined yet) */}
      {!partner && (
        <section className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--accent-soft)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
              {t.dashboard.inviteBannerTitle}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">{t.dashboard.inviteBannerSub}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {inviteCode ? (
              <>
                <span className="font-mono-tabular text-lg font-semibold px-4 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                  {inviteCode}
                </span>
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(inviteCode);
                    setCopiedInvite(true);
                    window.setTimeout(() => setCopiedInvite(false), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-xs font-semibold min-h-[44px]"
                >
                  {copiedInvite ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedInvite ? t.common.copied : t.common.copy}</span>
                </button>
              </>
            ) : (
              <button
                onClick={handleGenerateInvite}
                className="px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
              >
                {t.dashboard.generateInviteCode}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Main Focal Couple Hero Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-6">
            {/* Couple Avatars */}
            <div className="flex items-center gap-4">
              <div className="flex -space-x-3">
                <img
                  src={user?.avatar_url || GENERATED_ASSETS.avatarLuna}
                  alt={myName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-full object-cover border-2 border-[var(--bg-surface)] bg-[var(--bg-subtle)]"
                />
                <img
                  src={partner?.profile?.avatar_url || GENERATED_ASSETS.avatarSol}
                  alt={partnerName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-full object-cover border-2 border-[var(--bg-surface)] bg-[var(--bg-subtle)]"
                />
              </div>

              <div>
                <h2 className="font-display text-2xl font-semibold">
                  {myName} &amp; {partner ? partnerName : '...'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 flex items-center gap-2">
                  {partner ? (
                    <>
                      <span
                        className={`inline-block w-2 h-2 rounded-full ${
                          partnerOnline ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {onlineTogether
                          ? formatTemplate(t.dashboard.onlineWithYou, { name: partnerName })
                          : partnerPresence?.last_seen_at
                            ? formatTemplate(t.dashboard.lastSeen, {
                                name: partnerName,
                                time: formatTimeLocalized(partnerPresence.last_seen_at, language),
                              })
                            : formatTemplate(t.dashboard.partnerAway, { name: partnerName })}
                      </span>
                    </>
                  ) : (
                    <span>{t.dashboard.waitingPartner}</span>
                  )}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <p className="text-xs text-[var(--text-secondary)]">
                {formatTemplate(t.dashboard.togetherSinceLabel, { date: couple?.together_since || '' })}
              </p>
              <p className="font-display text-4xl sm:text-5xl font-semibold text-[var(--accent-primary)] tabular-nums mt-0.5">
                {daysTogether} <span className="text-xl font-medium">{t.common.days}</span>
              </p>
            </div>
          </div>

          {/* Virtual Hug & Miss You Actions */}
          <div className="mt-7 pt-6 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-3 relative">
            <div className="relative">
              {hugRipple && (
                <span className="absolute inset-0 rounded-xl bg-[var(--accent-primary)]/30 animate-hug-ripple pointer-events-none" />
              )}
              <button
                onClick={() => handleAffection('virtual_hug')}
                disabled={sendingAction !== null}
                className="relative inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors min-h-[44px] whitespace-nowrap disabled:opacity-60"
              >
                <Heart className="w-4 h-4" />
                <span>{sendingAction === 'virtual_hug' ? t.dashboard.sending : t.dashboard.sendVirtualHug}</span>
              </button>
            </div>

            <button
              onClick={() => handleAffection('miss_you')}
              disabled={sendingAction !== null}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] text-sm font-medium transition-colors min-h-[44px] whitespace-nowrap disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />
              <span>{sendingAction === 'miss_you' ? t.dashboard.sending : t.dashboard.iMissYou}</span>
            </button>
          </div>
        </div>

        {/* Anniversary Countdown & Weather Card */}
        <div className="lg:col-span-5 rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{t.dashboard.nextAnniversary}</span>
              <CalendarHeart className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>

            <div className="grid grid-cols-3 gap-3 mt-4">
              <div className="rounded-2xl bg-[var(--bg-subtle)] p-3.5 text-center">
                <p className="font-mono-tabular text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
                  {countdown?.days ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1">{t.common.daysUnit}</p>
              </div>
              <div className="rounded-2xl bg-[var(--bg-subtle)] p-3.5 text-center">
                <p className="font-mono-tabular text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
                  {countdown?.hours ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1">{t.common.hoursUnit}</p>
              </div>
              <div className="rounded-2xl bg-[var(--bg-subtle)] p-3.5 text-center">
                <p className="font-mono-tabular text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
                  {countdown?.minutes ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1">{t.common.minutesUnit}</p>
              </div>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-3">
              {formatTemplate(t.dashboard.celebratingOn, { date: countdown?.targetDateLabel || '' })}
            </p>
          </div>

          <div className="mt-6 pt-5 border-t border-[var(--border-hairline)] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <CloudSun className="w-5 h-5 text-[var(--accent-primary)]" />
              <div>
                <p className="text-sm font-semibold">
                  {weather ? `${weather.temperatureC}°C · ${localizedWeatherCondition}` : t.dashboard.localWeather}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {weather
                    ? t.dashboard.liveWeatherReading
                    : weatherStatus === 'loading'
                      ? t.dashboard.checkingSky
                      : weatherStatus === 'error'
                        ? t.dashboard.weatherUnavailable
                        : t.dashboard.allowLocation}
                </p>
              </div>
            </div>
            {!weather && weatherStatus !== 'loading' && (
              <button
                onClick={() => fetchWeatherFromLocation(true)}
                className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              >
                {t.dashboard.loadWeather}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Daily Mood Sync Section */}
      <section className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[var(--border-hairline)]">
          <div>
            <h2 className="font-display text-2xl font-semibold">{t.dashboard.moodBoardTitle}</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">{t.dashboard.moodBoardSub}</p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm">
            <div>
              <span className="text-xs text-[var(--text-secondary)] block">{myName}</span>
              <span className="font-medium">
                {myMood
                  ? `${MOOD_OPTIONS.find((m) => m.key === myMood.mood_key)?.emoji ?? ''} ${getLocalizedMoodLabel(myMood)}`
                  : t.dashboard.moodNotSet}
              </span>
            </div>
            <div className="h-8 w-px bg-[var(--border-hairline)] hidden sm:block" />
            <div>
              <span className="text-xs text-[var(--text-secondary)] block">{partnerName}</span>
              <span className="font-medium">
                {partnerMood
                  ? `${MOOD_OPTIONS.find((m) => m.key === partnerMood.mood_key)?.emoji ?? ''} ${getLocalizedMoodLabel(partnerMood)}`
                  : t.dashboard.moodWaiting}
              </span>
              {partnerMood?.note && (
                <span className="text-xs text-[var(--text-secondary)] block mt-0.5">“{partnerMood.note}”</span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={moodNote}
            onChange={(e) => setMoodNote(e.target.value)}
            placeholder={t.dashboard.moodNotePlaceholder}
            className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
          />
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {MOOD_OPTIONS.map((m) => {
            const active = myMood?.mood_key === m.key;
            const label = t.moods[m.key];
            return (
              <button
                key={m.key}
                onClick={() => handleSelectMood(m.key)}
                className={`p-3 rounded-2xl border text-left transition-colors min-h-[44px] ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span className="text-lg block">{m.emoji}</span>
                <span className="text-xs font-medium mt-1 block truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom 2-Column Preview: Letters & Upcoming Plans */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-2xl font-semibold">{t.dashboard.sealedLettersTitle}</h2>
            <button
              onClick={() => navigate('letters')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
            >
              {t.dashboard.viewAll}
            </button>
          </div>
          {unopenedLetters.length === 0 ? (
            <div className="py-6 text-center">
              <Mail className="w-6 h-6 text-[var(--text-muted)] mx-auto mb-2" />
              <p className="text-sm text-[var(--text-secondary)]">{t.dashboard.noUnopenedLetters}</p>
              <button
                onClick={() => navigate('letters')}
                className="mt-3 text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              >
                {t.dashboard.writeLetterCta}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {unopenedLetters.slice(0, 3).map((l) => (
                <button
                  key={l.id}
                  onClick={() => navigate('letters')}
                  className="w-full text-left p-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)] transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{l.title}</p>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {l.open_when_condition || t.letters.categories[l.category]}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[var(--accent-primary)] shrink-0">
                    {t.common.open}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-2xl font-semibold">{t.dashboard.upcomingPlansTitle}</h2>
            <button
              onClick={() => navigate('calendar')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
            >
              {t.dashboard.openCalendar}
            </button>
          </div>
          {upcomingEvents.length === 0 ? (
            <div className="py-6 text-center">
              <CalendarHeart className="w-6 h-6 text-[var(--text-muted)] mx-auto mb-2" />
              <p className="text-sm text-[var(--text-secondary)]">{t.dashboard.noUpcomingPlans}</p>
              <button
                onClick={() => navigate('calendar')}
                className="mt-3 text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              >
                {t.dashboard.addDateNightCta}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {upcomingEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{ev.title}</p>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {ev.event_date}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </p>
                  </div>
                  <span className="text-xs text-[var(--text-muted)] shrink-0">
                    {t.calendar.eventTypes[ev.event_type]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
