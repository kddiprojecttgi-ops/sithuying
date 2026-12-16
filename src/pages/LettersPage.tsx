import React, { useCallback, useEffect, useState } from 'react';
import { Lock, MailOpen, Plus, Trash2, X } from 'lucide-react';
import { GENERATED_ASSETS } from '../components/Stickers';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatDateLocalized, formatTemplate } from '../i18n';
import { api } from '../lib/api';
import type { LoveLetter } from '../types/app';

const CATEGORY_IDS: Array<'all' | LoveLetter['category']> = [
  'all',
  'open_when',
  'anniversary',
  'birthday',
  'just_because',
];

const SEAL_COLORS = ['rose', 'gold', 'sage', 'plum'] as const;

export function LettersPage() {
  const { user, partner, syncVersion, pushToast } = useUniverse();
  const { language, t } = useLanguage();
  const [letters, setLetters] = useState<LoveLetter[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | LoveLetter['category']>('all');
  const [composing, setComposing] = useState(false);
  const [readingLetter, setReadingLetter] = useState<LoveLetter | null>(null);

  const [category, setCategory] = useState<LoveLetter['category']>('open_when');
  const [title, setTitle] = useState('');
  const [openWhenCondition, setOpenWhenCondition] = useState('');
  const [content, setContent] = useState('');
  const [unlockAt, setUnlockAt] = useState('');
  const [sealColor, setSealColor] = useState<(typeof SEAL_COLORS)[number]>('rose');
  const [submitting, setSubmitting] = useState(false);

  const loadLetters = useCallback(async () => {
    try {
      const data = await api.getLetters();
      setLetters(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.letters.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.letters.loadError]);

  useEffect(() => {
    void loadLetters();
  }, [loadLetters, syncVersion.letters]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createLetter({
        category,
        title,
        open_when_condition: category === 'open_when' ? openWhenCondition : undefined,
        content,
        unlock_at: unlockAt ? new Date(`${unlockAt}T00:00:00`).toISOString() : null,
        seal_color: sealColor,
      });
      setTitle('');
      setOpenWhenCondition('');
      setContent('');
      setUnlockAt('');
      setComposing(false);
      await loadLetters();
      pushToast({ title: t.letters.sealedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.letters.saveError, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenLetter = async (letter: LoveLetter) => {
    const isLockedByDate = Boolean(letter.unlock_at && new Date(letter.unlock_at).getTime() > Date.now());
    if (isLockedByDate && letter.author_id !== user?.id) {
      pushToast({
        title: t.letters.stillSealedTitle,
        body: formatTemplate(t.letters.stillSealedBody, {
          date: formatDateLocalized(letter.unlock_at!, language),
        }),
      });
      return;
    }

    if (!letter.is_opened && letter.author_id !== user?.id) {
      try {
        await api.openLetter(letter.id);
        setLetters((prev) => prev.map((l) => (l.id === letter.id ? { ...l, is_opened: true } : l)));
      } catch (err) {
        pushToast({ title: err instanceof Error ? err.message : t.letters.unsealError, tone: 'error' });
        return;
      }
    }
    setReadingLetter(letter);
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteLetter(id);
      setLetters((prev) => prev.filter((l) => l.id !== id));
      setReadingLetter(null);
      pushToast({ title: t.letters.removedToast });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.letters.deleteError, tone: 'error' });
    }
  };

  const filtered = letters.filter((l) => (filter === 'all' ? true : l.category === filter));
  const partnerName = partner?.nickname || partner?.profile?.display_name || t.common.yourPartner;

  return (
    <div className="space-y-6">
      {/* Editorial Banner */}
      <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
        <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
          <p className="text-xs font-medium text-[var(--accent-primary)]">{t.letters.eyebrow}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.letters.title}</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-2 max-w-lg leading-relaxed">{t.letters.subtitle}</p>
          <div className="mt-5">
            <button
              onClick={() => setComposing((v) => !v)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>{t.letters.writeLetter}</span>
            </button>
          </div>
        </div>
        <div className="md:col-span-5 min-h-[180px] bg-[var(--bg-subtle)]">
          <img
            src={GENERATED_ASSETS.coverLetter}
            alt={t.letters.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CATEGORY_IDS.map((id) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
              filter === id
                ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            {t.letters.categories[id]}
          </button>
        ))}
      </div>

      {composing && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold">{t.letters.composeTitle}</h2>
            <button type="button" onClick={() => setComposing(false)} aria-label={t.common.close}>
              <X className="w-5 h-5 text-[var(--text-secondary)]" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.letters.letterType}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as LoveLetter['category'])}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              >
                <option value="open_when">{t.letters.categories.open_when}</option>
                <option value="anniversary">{t.letters.categories.anniversary}</option>
                <option value="birthday">{t.letters.categories.birthday}</option>
                <option value="just_because">{t.letters.categories.just_because}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.letters.unlockDateOptional}
              </label>
              <input
                type="date"
                value={unlockAt}
                onChange={(e) => setUnlockAt(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          {category === 'open_when' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.letters.openWhenLabel}
              </label>
              <input
                type="text"
                value={openWhenCondition}
                onChange={(e) => setOpenWhenCondition(e.target.value)}
                placeholder={t.letters.openWhenPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.letters.letterTitleLabel}
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.letters.letterTitlePlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.letters.yourWords}
            </label>
            <textarea
              required
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t.letters.wordsPlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center flex-wrap gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">{t.letters.waxSeal}</span>
              {SEAL_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setSealColor(c)}
                  className={`px-3 py-1 rounded-lg border ${
                    sealColor === c ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)]'
                  }`}
                >
                  {t.letters.sealColors[c]}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
            >
              {submitting ? t.letters.sealing : t.letters.sealEnvelope}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-[var(--text-secondary)] py-10 text-center">{t.letters.loadingLetters}</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 text-center">
          <p className="font-display text-2xl font-semibold">{t.letters.emptyTitle}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {formatTemplate(t.letters.emptySub, { name: partnerName })}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((letter) => {
            const isLocked = Boolean(letter.unlock_at && new Date(letter.unlock_at).getTime() > Date.now());
            const isFromPartner = letter.author_id !== user?.id;
            return (
              <button
                key={letter.id}
                onClick={() => handleOpenLetter(letter)}
                className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-left hover:border-[var(--accent-primary)] transition-colors flex flex-col justify-between min-h-[176px]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                    <span>{t.letters.categories[letter.category]}</span>
                    {isLocked ? (
                      <Lock className="w-4 h-4 text-[var(--accent-primary)]" />
                    ) : (
                      <MailOpen className="w-4 h-4 text-[var(--accent-primary)]" />
                    )}
                  </div>
                  <h3 className="font-display text-2xl font-semibold mt-2 leading-snug">{letter.title}</h3>
                  {letter.open_when_condition && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1">{letter.open_when_condition}</p>
                  )}
                </div>

                <div className="mt-5 pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>
                    {isFromPartner ? formatTemplate(t.common.fromPartner, { name: partnerName }) : t.common.writtenByYou}
                  </span>
                  <span>
                    {isLocked
                      ? formatTemplate(t.letters.unlocksOn, {
                          date: formatDateLocalized(letter.unlock_at!, language),
                        })
                      : letter.is_opened
                        ? t.letters.opened
                        : t.letters.sealed}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Letter Reading Modal */}
      {readingLetter && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setReadingLetter(null)}
        >
          <div
            className="max-w-xl w-full rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-7 sm:p-9 max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
              <div>
                <p className="text-xs font-medium text-[var(--accent-primary)]">
                  {t.letters.categories[readingLetter.category]}
                  {readingLetter.open_when_condition ? ` · ${readingLetter.open_when_condition}` : ''}
                </p>
                <h2 className="font-display text-3xl font-semibold mt-1">{readingLetter.title}</h2>
              </div>
              <button
                onClick={() => setReadingLetter(null)}
                className="p-2 rounded-xl hover:bg-[var(--bg-subtle)]"
                aria-label={t.letters.closeLetterAria}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-6 whitespace-pre-wrap text-base leading-relaxed text-[var(--text-primary)]">
              {readingLetter.content}
            </div>

            <div className="pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>
                {readingLetter.author_id === user?.id
                  ? t.common.writtenByYou
                  : formatTemplate(t.common.fromPartner, { name: partnerName })}{' '}
                · {formatDateLocalized(readingLetter.created_at, language)}
              </span>
              <button
                onClick={() => handleDelete(readingLetter.id)}
                className="inline-flex items-center gap-1 text-rose-600 hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.common.delete}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
