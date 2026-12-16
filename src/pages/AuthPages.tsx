import React, { useState } from 'react';
import { ArrowLeft, KeyRound, Mail, Shield } from 'lucide-react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { api } from '../lib/api';

export function RegisterPage() {
  const { navigate, setSessionBundle, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birthday, setBirthday] = useState('');
  const [recoveryPhrase, setRecoveryPhrase] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const bundle = await api.register({
        email,
        password,
        displayName,
        birthday: birthday || undefined,
        recoveryPhrase,
      });
      setSessionBundle(bundle);
      pushToast({ title: t.auth.accountCreatedToastTitle, body: t.auth.accountCreatedToastBody });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.registerError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-center px-4 pt-safe-10 pb-10">
      <div className="max-w-md w-full mx-auto">
        <div className="flex items-center justify-between gap-3 mb-6">
          <button
            onClick={() => navigate('welcome')}
            className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.common.backToWelcome}</span>
          </button>
          <LanguageSwitcher compact />
        </div>

        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-7 sm:p-8 shadow-sm">
          <p className="text-xs font-medium text-[var(--accent-primary)]">{t.auth.registerEyebrow}</p>
          <h1 className="font-display text-3xl font-semibold mt-1">{t.auth.registerTitle}</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1.5 leading-relaxed">{t.auth.registerSub}</p>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.auth.yourName}
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t.auth.namePlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.auth.emailAddress}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.auth.emailPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.auth.passwordLabel}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.auth.passwordPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.auth.birthdayOptional}
              </label>
              <input
                type="date"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.auth.recoveryPhraseLabel}
              </label>
              <input
                type="text"
                required
                minLength={6}
                value={recoveryPhrase}
                onChange={(e) => setRecoveryPhrase(e.target.value)}
                placeholder={t.auth.recoveryPhrasePlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-1">{t.auth.recoveryPhraseHint}</p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors disabled:opacity-60 min-h-[44px]"
            >
              {submitting ? t.auth.creatingAccount : t.common.createAccount}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-[var(--text-secondary)]">
            {t.auth.alreadyHaveAccount}{' '}
            <button onClick={() => navigate('login')} className="font-semibold text-[var(--accent-primary)] hover:underline">
              {t.auth.signInHere}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { navigate, setSessionBundle, backendMode, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [mode, setMode] = useState<'login' | 'recover'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryPhrase, setRecoveryPhrase] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const bundle = await api.login({ email, password });
      setSessionBundle(bundle);
      pushToast({ title: t.auth.welcomeBackTitle, body: t.auth.welcomeBackBody });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.loginError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const msg = await api.recoverPassword({
        email,
        recoveryPhrase,
        newPassword,
      });
      setInfo(msg);
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.recoverError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-center px-4 pt-safe-10 pb-10">
      <div className="max-w-md w-full mx-auto">
        <div className="flex items-center justify-between gap-3 mb-6">
          <button
            onClick={() => navigate('welcome')}
            className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.common.backToWelcome}</span>
          </button>
          <LanguageSwitcher compact />
        </div>

        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-7 sm:p-8 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--accent-primary)]">
                {mode === 'login' ? t.auth.loginEyebrow : t.auth.recoverEyebrow}
              </p>
              <h1 className="font-display text-3xl font-semibold mt-1">
                {mode === 'login' ? t.auth.loginTitle : t.auth.recoverTitle}
              </h1>
            </div>
            <Shield className="w-5 h-5 text-[var(--accent-primary)]" />
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
          {info && (
            <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-800 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
              {info}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t.auth.emailAddress}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t.auth.emailPlaceholder}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t.auth.password}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.auth.yourPasswordPlaceholder}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('recover');
                  }}
                  className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  {t.auth.forgotPassword}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors disabled:opacity-60 min-h-[44px]"
              >
                {submitting ? t.auth.signingIn : t.common.signIn}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRecover} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t.auth.accountEmail}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.auth.emailPlaceholder}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                />
              </div>

              {backendMode === 'local-server' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      {t.auth.recoveryPhraseLabel}
                    </label>
                    <input
                      type="text"
                      required
                      value={recoveryPhrase}
                      onChange={(e) => setRecoveryPhrase(e.target.value)}
                      placeholder={t.auth.phraseAtRegPlaceholder}
                      className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      {t.auth.newPasswordChars}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={t.auth.chooseNewPassword}
                      className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)]"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors disabled:opacity-60 min-h-[44px]"
              >
                {submitting
                  ? t.auth.processing
                  : backendMode === 'supabase'
                    ? t.auth.sendRecoveryEmail
                    : t.auth.resetPassword}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
                className="w-full py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {t.auth.returnToSignIn}
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-xs text-[var(--text-secondary)]">
            {t.auth.newHere}{' '}
            <button
              onClick={() => navigate('register')}
              className="font-semibold text-[var(--accent-primary)] hover:underline"
            >
              {t.auth.createAnAccount}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
