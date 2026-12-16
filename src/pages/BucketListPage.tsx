import React, { useCallback, useEffect, useState } from 'react';
import { Check, Compass, Plus, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatTemplate } from '../i18n';
import { api } from '../lib/api';
import type { BucketListItem } from '../types/app';

const BUCKET_CATEGORIES: Array<'All' | BucketListItem['category']> = [
  'All',
  'Adventures',
  'Travel',
  'Home',
  'Food',
  'Milestones',
];

export function BucketListPage() {
  const { syncVersion, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [items, setItems] = useState<BucketListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<(typeof BUCKET_CATEGORIES)[number]>('All');
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<BucketListItem['category']>('Travel');
  const [targetSeason, setTargetSeason] = useState('');

  const [completingItem, setCompletingItem] = useState<BucketListItem | null>(null);
  const [memoryNote, setMemoryNote] = useState('');

  const loadItems = useCallback(async () => {
    try {
      const data = await api.getBucketList();
      setItems(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.bucket.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.bucket.loadError]);

  useEffect(() => {
    void loadItems();
  }, [loadItems, syncVersion.bucket]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createBucketItem({
        title,
        description,
        category,
        target_season: targetSeason,
      });
      setTitle('');
      setDescription('');
      setTargetSeason('');
      setShowForm(false);
      await loadItems();
      pushToast({ title: t.bucket.addedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.bucket.addError, tone: 'error' });
    }
  };

  const handleConfirmComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingItem) return;
    try {
      await api.toggleBucketItem(completingItem.id, true, memoryNote);
      setCompletingItem(null);
      setMemoryNote('');
      await loadItems();
      pushToast({ title: t.bucket.fulfilledToast, tone: 'rose' });
    } catch {
      // silent
    }
  };

  const handleReopen = async (id: string) => {
    await api.toggleBucketItem(id, false);
    await loadItems();
  };

  const handleDelete = async (id: string) => {
    await api.deleteBucketItem(id);
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  const visible = items.filter((i) => (filter === 'All' ? true : i.category === filter));
  const completedCount = items.filter((i) => i.is_completed).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--accent-primary)] tabular-nums">
            {formatTemplate(t.bucket.progressSummary, { done: completedCount, total: items.length })}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.bucket.title}</h1>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{t.bucket.addDream}</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {BUCKET_CATEGORIES.map((c) => (
          <button
            key={c}
            onClick={() => setFilter(c)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 min-h-[40px] ${
              filter === c
                ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            {t.bucket.categories[c]}
          </button>
        ))}
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold">{t.bucket.formTitle}</h2>
            <button type="button" onClick={() => setShowForm(false)} aria-label={t.common.close}>
              <X className="w-5 h-5 text-[var(--text-secondary)]" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.bucket.dreamTitle}
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t.bucket.dreamPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.bucket.categoryLabel}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as BucketListItem['category'])}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              >
                <option value="Travel">{t.bucket.categories.Travel}</option>
                <option value="Adventures">{t.bucket.categories.Adventures}</option>
                <option value="Home">{t.bucket.categories.Home}</option>
                <option value="Food">{t.bucket.categories.Food}</option>
                <option value="Milestones">{t.bucket.categories.Milestones}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.bucket.targetSeason}
              </label>
              <input
                type="text"
                value={targetSeason}
                onChange={(e) => setTargetSeason(e.target.value)}
                placeholder={t.bucket.seasonPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.bucket.details}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.bucket.detailsPlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
          >
            {t.bucket.saveDream}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-[var(--text-secondary)] py-10 text-center">{t.bucket.loadingDreams}</p>
      ) : visible.length === 0 ? (
        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 text-center">
          <Compass className="w-6 h-6 text-[var(--text-muted)] mx-auto mb-2" />
          <p className="font-display text-2xl font-semibold">{t.bucket.emptyTitle}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">{t.bucket.emptySub}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visible.map((item) => (
            <div
              key={item.id}
              className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t.bucket.categories[item.category]}
                      {item.target_season ? ` · ${item.target_season}` : ''}
                    </p>
                    <h3
                      className={`font-display text-2xl font-semibold mt-1 ${
                        item.is_completed ? 'line-through text-[var(--text-muted)]' : ''
                      }`}
                    >
                      {item.title}
                    </h3>
                  </div>
                  <button
                    onClick={() => handleDelete(item.id)}
                    className="p-2 text-[var(--text-muted)] hover:text-rose-500"
                    aria-label={t.bucket.deleteAria}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {item.description && (
                  <p className="text-sm text-[var(--text-secondary)] mt-2">{item.description}</p>
                )}

                {item.is_completed && item.memory_note && (
                  <p className="mt-3 text-xs text-[var(--accent-primary)]">
                    {t.bucket.memoryPrefix} “{item.memory_note}”
                  </p>
                )}
              </div>

              <div className="mt-5 pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between">
                {item.is_completed ? (
                  <button
                    onClick={() => handleReopen(item.id)}
                    className="text-xs font-medium text-[var(--text-secondary)] hover:underline"
                  >
                    {t.bucket.completedReopen}
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setCompletingItem(item);
                      setMemoryNote('');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:underline min-h-[36px]"
                  >
                    <Check className="w-4 h-4" />
                    <span>{t.bucket.markAccomplished}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {completingItem && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCompletingItem(null)}
        >
          <form
            onSubmit={handleConfirmComplete}
            onClick={(e) => e.stopPropagation()}
            className="max-w-md w-full rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
          >
            <h2 className="font-display text-2xl font-semibold">{t.bucket.modalTitle}</h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {formatTemplate(t.bucket.modalPrompt, { title: completingItem.title })}
            </p>
            <textarea
              rows={3}
              value={memoryNote}
              onChange={(e) => setMemoryNote(e.target.value)}
              placeholder={t.bucket.modalPlaceholder}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompletingItem(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-xs font-semibold"
              >
                {t.bucket.saveMemory}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
