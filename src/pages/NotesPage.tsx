import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Pin, Plus, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatDateLocalized, formatTemplate } from '../i18n';
import { api } from '../lib/api';
import type { SecretNote } from '../types/app';

export function NotesPage() {
  const { user, partner, syncVersion, pushToast } = useUniverse();
  const { language, t } = useLanguage();
  const [notes, setNotes] = useState<SecretNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [revealAfter, setRevealAfter] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadNotes = useCallback(async () => {
    try {
      const data = await api.getNotes();
      setNotes(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.notes.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.notes.loadError]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes, syncVersion.notes]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createNote({
        title,
        content,
        is_pinned: isPinned,
        reveal_after: revealAfter ? new Date(`${revealAfter}T00:00:00`).toISOString() : null,
      });
      setTitle('');
      setContent('');
      setIsPinned(false);
      setRevealAfter('');
      setShowForm(false);
      await loadNotes();
      pushToast({ title: t.notes.savedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.notes.saveError, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePin = async (note: SecretNote) => {
    try {
      await api.toggleNotePin(note.id, !note.is_pinned);
      await loadNotes();
    } catch {
      // silent
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteNote(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.notes.deleteError, tone: 'error' });
    }
  };

  const partnerName = partner?.nickname || partner?.profile?.display_name || t.common.partner;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--accent-primary)]">{t.notes.eyebrow}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.notes.title}</h1>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{t.notes.newNote}</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold">{t.notes.writeTitle}</h2>
            <button type="button" onClick={() => setShowForm(false)} aria-label={t.common.close}>
              <X className="w-5 h-5 text-[var(--text-secondary)]" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.notes.titleLabel}
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t.notes.titlePlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.notes.revealDateOptional}
              </label>
              <input
                type="date"
                value={revealAfter}
                onChange={(e) => setRevealAfter(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.notes.secretMessageLabel}
            </label>
            <textarea
              required
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t.notes.secretMessagePlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="rounded"
              />
              <span>{t.notes.pinToTop}</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
            >
              {submitting ? t.notes.saving : t.notes.saveNote}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-[var(--text-secondary)] py-10 text-center">{t.notes.loadingNotes}</p>
      ) : notes.length === 0 ? (
        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 text-center">
          <Lock className="w-6 h-6 text-[var(--text-muted)] mx-auto mb-2" />
          <p className="font-display text-2xl font-semibold">{t.notes.emptyTitle}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">{t.notes.emptySub}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {notes.map((n) => {
            const locked = Boolean(n.reveal_after && new Date(n.reveal_after).getTime() > Date.now() && n.author_id !== user?.id);
            return (
              <div
                key={n.id}
                className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-display text-2xl font-semibold">{n.title}</h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleTogglePin(n)}
                        className={`p-2 rounded-xl ${
                          n.is_pinned ? 'text-[var(--accent-primary)] bg-[var(--accent-soft)]' : 'text-[var(--text-muted)]'
                        }`}
                        aria-label={t.notes.togglePinAria}
                      >
                        <Pin className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(n.id)}
                        className="p-2 rounded-xl text-[var(--text-muted)] hover:text-rose-500"
                        aria-label={t.notes.deleteNoteAria}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap">
                    {locked
                      ? formatTemplate(t.notes.sealedUntil, { date: formatDateLocalized(n.reveal_after!, language) })
                      : n.content}
                  </p>
                </div>

                <div className="mt-5 pt-3 border-t border-[var(--border-hairline)] text-xs text-[var(--text-muted)] flex items-center justify-between">
                  <span>
                    {n.author_id === user?.id ? t.common.byYou : formatTemplate(t.common.byPartner, { name: partnerName })}
                  </span>
                  <span>{formatDateLocalized(n.created_at, language)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
