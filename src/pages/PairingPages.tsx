import React, { useState } from 'react';
import { Check, Copy, Heart, KeyRound, LogOut, Sparkles } from 'lucide-react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { GENERATED_ASSETS, THEME_OPTIONS } from '../components/Stickers';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatTemplate, getLocalIsoDate } from '../i18n';
import { api } from '../lib/api';
import type { ThemePreset } from '../types/app';

export function CreateSpacePage() {
  const { backendMode, user, navigate, setSessionBundle, applyThemeLocally, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [togetherSince, setTogetherSince] = useState(() => getLocalIsoDate());
  const [anniversaryDate, setAnniversaryDate] = useState(() => getLocalIsoDate());
  const [themePreset, setThemePreset] = useState<ThemePreset>('blush-cream');
  const [submitting, setSubmitting] = useState(false);
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await api.createCoupleSpace({
        name,
        together_since: togetherSince,
        anniversary_date: anniversaryDate,
        theme_preset: themePreset,
        emblem_url: GENERATED_ASSETS.avatarCats,
      });
      setCreatedCode(res.inviteCode);
      setSessionBundle(res.session);
      pushToast({
        title: t.pairing.universeCreatedTitle,
        body: formatTemplate(t.pairing.universeCreatedBody, { code: res.inviteCode }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.pairing.createSpaceError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!createdCode) return;
    await navigator.clipboard.writeText(createdCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleSignOut = async () => {
    await api.logout();
    setSessionBundle({ backendMode, user: null, couple: null, members: [], settings: null });
  };

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] px-4 pt-safe-10 pb-10">
      <div className="max-w-xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="text-xs text-[var(--text-secondary)]">
            {t.pairing.signedInAs} <strong className="text-[var(--text-primary)]">{user?.display_name}</strong>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <LanguageSwitcher compact />
            <button
              onClick={() => navigate('join-space')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap"
            >
              {t.pairing.joinWithCode}
            </button>
            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.common.signOut}</span>
            </button>
          </div>
        </div>

        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-7 sm:p-9 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <img
              src={GENERATED_ASSETS.avatarCats}
              alt={t.pairing.coupleEmblemAlt}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-2xl object-cover border border-[var(--border-hairline)]"
            />
            <div>
              <p className="text-xs font-medium text-[var(--accent-primary)]">{t.pairing.stepSetup}</p>
              <h1 className="font-display text-3xl font-semibold">{t.pairing.createSpaceTitle}</h1>
            </div>
          </div>

          {createdCode ? (
            <div className="mt-6 space-y-5">
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-6 text-center">
                <p className="text-xs font-medium text-[var(--text-secondary)]">{t.pairing.privateOneTimeCode}</p>
                <p className="font-mono-tabular text-3xl font-semibold tracking-wider mt-2 text-[var(--accent-primary)]">
                  {createdCode}
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">{t.pairing.shareCodeHint}</p>
                <button
                  onClick={handleCopy}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-semibold"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? t.common.copied : t.pairing.copyCode}</span>
                </button>
              </div>

              <button
                onClick={() => navigate('dashboard')}
                className="w-full py-3 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold"
              >
                {t.pairing.enterDashboard}
              </button>
            </div>
          ) : (
            <form onSubmit={handleCreate} className="mt-6 space-y-5">
              {error && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t.pairing.universeName}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.pairing.universePlaceholder}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    {t.pairing.togetherSince}
                  </label>
                  <input
                    type="date"
                    required
                    value={togetherSince}
                    onChange={(e) => setTogetherSince(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    {t.pairing.anniversaryDate}
                  </label>
                  <input
                    type="date"
                    required
                    value={anniversaryDate}
                    onChange={(e) => setAnniversaryDate(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                  {t.pairing.chooseTheme}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {THEME_OPTIONS.map((opt) => (
                    <button
                      type="button"
                      key={opt.id}
                      onClick={() => {
                        setThemePreset(opt.id);
                        applyThemeLocally(opt.id, false);
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        themePreset === opt.id
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: opt.swatchAccent }} />
                        <span className="text-xs font-semibold truncate">{t.themes[opt.id].name}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors disabled:opacity-60 min-h-[44px] inline-flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                <span>{submitting ? t.pairing.creatingSpace : t.pairing.createSpaceBtn}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function JoinSpacePage() {
  const { backendMode, user, navigate, setSessionBundle, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const bundle = await api.joinCoupleSpace(code);
      setSessionBundle(bundle);
      pushToast({ title: t.pairing.connectedTitle, body: t.pairing.connectedBody, tone: 'rose' });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.pairing.joinSpaceError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await api.logout();
    setSessionBundle({ backendMode, user: null, couple: null, members: [], settings: null });
  };

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] px-4 pt-safe-10 pb-10">
      <div className="max-w-md mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="text-xs text-[var(--text-secondary)]">
            {t.pairing.signedInAs} <strong className="text-[var(--text-primary)]">{user?.display_name}</strong>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <LanguageSwitcher compact />
            <button
              onClick={() => navigate('create-space')}
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap"
            >
              {t.pairing.createNewSpace}
            </button>
            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.common.signOut}</span>
            </button>
          </div>
        </div>

        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-7 sm:p-8 shadow-sm">
          <p className="text-xs font-medium text-[var(--accent-primary)]">{t.pairing.partnerPairing}</p>
          <h1 className="font-display text-3xl font-semibold mt-1">{t.pairing.joinPartnerTitle}</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1.5 leading-relaxed">{t.pairing.joinPartnerSub}</p>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleJoin} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.pairing.invitationCode}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="ABCD-1234"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 py-2.5 text-base font-mono-tabular tracking-wider uppercase focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors disabled:opacity-60 min-h-[44px] inline-flex items-center justify-center gap-2"
            >
              <Heart className="w-4 h-4" />
              <span>{submitting ? t.pairing.verifyingInvite : t.pairing.joinSpaceBtn}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
