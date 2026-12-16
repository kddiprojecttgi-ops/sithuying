import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatTemplate, getLocalIsoDate } from '../i18n';
import { api } from '../lib/api';
import type { RelationshipCheckin } from '../types/app';

const LOVE_LANGUAGES = [
  'Quality Time',
  'Words of Affirmation',
  'Physical Touch',
  'Acts of Service',
  'Thoughtful Gifts',
] as const;

export function CheckinPage() {
  const { user, partner, syncVersion, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [checkins, setCheckins] = useState<RelationshipCheckin[]>([]);
  const [loading, setLoading] = useState(true);

  const [score, setScore] = useState(9);
  const [loveLanguage, setLoveLanguage] = useState<string>('Quality Time');
  const [gratitudeNote, setGratitudeNote] = useState('');
  const [needsNote, setNeedsNote] = useState('');
  const [highlight, setHighlight] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadCheckins = useCallback(async () => {
    try {
      const data = await api.getCheckins();
      setCheckins(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.checkin.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.checkin.loadError]);

  useEffect(() => {
    void loadCheckins();
  }, [loadCheckins, syncVersion.checkins]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createCheckin({
        connection_score: score,
        love_language: loveLanguage,
        gratitude_note: gratitudeNote,
        needs_note: needsNote,
        highlight,
        checkin_date: getLocalIsoDate(),
      });
      setGratitudeNote('');
      setNeedsNote('');
      setHighlight('');
      await loadCheckins();
      pushToast({ title: t.checkin.sharedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.checkin.saveError, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteCheckin(id);
    setCheckins((prev) => prev.filter((c) => c.id !== id));
  };

  const partnerName = partner?.nickname || partner?.profile?.display_name || t.common.partner;

  const getLocalizedLoveLanguage = (value: string) => {
    const key = value as keyof typeof t.checkin.loveLanguages;
    return t.checkin.loveLanguages[key] || value;
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-[var(--accent-primary)]">{t.checkin.eyebrow}</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.checkin.title}</h1>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-7 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                {t.checkin.connectionPrompt}
              </label>
              <span className="font-mono-tabular text-sm font-semibold text-[var(--accent-primary)]">
                {score} / 10
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={score}
              onChange={(e) => setScore(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.checkin.loveLanguagePrompt}
            </label>
            <select
              value={loveLanguage}
              onChange={(e) => setLoveLanguage(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            >
              {LOVE_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {t.checkin.loveLanguages[l]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.checkin.gratitudeLabel}
            </label>
            <textarea
              rows={3}
              value={gratitudeNote}
              onChange={(e) => setGratitudeNote(e.target.value)}
              placeholder={t.checkin.gratitudePlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.checkin.highlightLabel}
            </label>
            <textarea
              rows={3}
              value={highlight}
              onChange={(e) => setHighlight(e.target.value)}
              placeholder={t.checkin.highlightPlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.checkin.supportLabel}
            </label>
            <textarea
              rows={3}
              value={needsNote}
              onChange={(e) => setNeedsNote(e.target.value)}
              placeholder={t.checkin.supportPlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
        >
          <Sparkles className="w-4 h-4" />
          <span>{submitting ? t.checkin.sharing : t.checkin.shareBtn}</span>
        </button>
      </form>

      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">{t.checkin.reflectionsTitle}</h2>
        {loading ? (
          <p className="text-sm text-[var(--text-secondary)]">{t.checkin.loadingReflections}</p>
        ) : checkins.length === 0 ? (
          <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-secondary)]">
            {t.checkin.emptyReflections}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {checkins.map((c) => {
              const isMine = c.user_id === user?.id;
              return (
                <div
                  key={c.id}
                  className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold">{isMine ? user?.display_name : partnerName}</p>
                      <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                        {c.checkin_date} · {formatTemplate(t.checkin.connectionMeta, { score: c.connection_score })} ·{' '}
                        {getLocalizedLoveLanguage(c.love_language)}
                      </p>
                    </div>
                    {isMine && (
                      <button
                        onClick={() => handleDelete(c.id)}
                        className="p-1.5 text-[var(--text-muted)] hover:text-rose-500"
                        aria-label={t.checkin.deleteAria}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {c.gratitude_note && (
                    <div>
                      <p className="text-xs font-medium text-[var(--accent-primary)]">{t.checkin.gratitudeTitle}</p>
                      <p className="text-sm text-[var(--text-primary)] mt-0.5">{c.gratitude_note}</p>
                    </div>
                  )}
                  {c.highlight && (
                    <div>
                      <p className="text-xs font-medium text-[var(--accent-primary)]">{t.checkin.highlightTitle}</p>
                      <p className="text-sm text-[var(--text-primary)] mt-0.5">{c.highlight}</p>
                    </div>
                  )}
                  {c.needs_note && (
                    <div>
                      <p className="text-xs font-medium text-[var(--accent-primary)]">{t.checkin.supportTitle}</p>
                      <p className="text-sm text-[var(--text-primary)] mt-0.5">{c.needs_note}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
