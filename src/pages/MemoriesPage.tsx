import React, { useCallback, useEffect, useState } from 'react';
import { Heart, ImagePlus, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { getLocalIsoDate } from '../i18n';
import { api } from '../lib/api';
import type { CouplePhoto } from '../types/app';

const ALBUMS: Array<'All' | 'Favorites' | CouplePhoto['album']> = [
  'All',
  'Favorites',
  'Everyday',
  'Dates',
  'Trips',
  'Milestones',
];

export function MemoriesPage() {
  const { syncVersion, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [photos, setPhotos] = useState<CouplePhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<(typeof ALBUMS)[number]>('All');
  const [showUpload, setShowUpload] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<CouplePhoto | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [album, setAlbum] = useState<CouplePhoto['album']>('Dates');
  const [takenOn, setTakenOn] = useState(() => getLocalIsoDate());
  const [uploading, setUploading] = useState(false);

  const loadPhotos = useCallback(async () => {
    try {
      const data = await api.getPhotos();
      setPhotos(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.memories.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.memories.loadError]);

  useEffect(() => {
    void loadPhotos();
  }, [loadPhotos, syncVersion.photos]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadMedia(file);
      await api.createPhoto({
        storage_path: uploaded.storage_path,
        caption,
        album,
        taken_on: takenOn || null,
      });
      setFile(null);
      setCaption('');
      setShowUpload(false);
      await loadPhotos();
      pushToast({ title: t.memories.savedToastTitle, body: t.memories.savedToastBody, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.memories.uploadError, tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleToggleFav = async (photo: CouplePhoto) => {
    try {
      await api.togglePhotoFavorite(photo.id, !photo.is_favorite);
      setPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, is_favorite: !photo.is_favorite } : p))
      );
      if (selectedPhoto?.id === photo.id) {
        setSelectedPhoto({ ...photo, is_favorite: !photo.is_favorite });
      }
    } catch {
      // silent
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deletePhoto(id);
      setPhotos((prev) => prev.filter((p) => p.id !== id));
      setSelectedPhoto(null);
      pushToast({ title: t.memories.removedToast });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.memories.deleteError, tone: 'error' });
    }
  };

  const visiblePhotos = photos.filter((p) => {
    if (filter === 'All') return true;
    if (filter === 'Favorites') return p.is_favorite;
    return p.album === filter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--accent-primary)]">{t.memories.eyebrow}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.memories.title}</h1>
        </div>
        <button
          onClick={() => setShowUpload((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px] whitespace-nowrap shrink-0"
        >
          <ImagePlus className="w-4 h-4" />
          <span>{t.memories.addMemory}</span>
        </button>
      </div>

      {/* Interactive Album Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {ALBUMS.map((a) => (
          <button
            key={a}
            onClick={() => setFilter(a)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
              filter === a
                ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.memories.albums[a]}
          </button>
        ))}
      </div>

      {showUpload && (
        <form
          onSubmit={handleUpload}
          className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold">{t.memories.uploadTitle}</h2>
            <button type="button" onClick={() => setShowUpload(false)} aria-label={t.common.close}>
              <X className="w-5 h-5 text-[var(--text-secondary)]" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.memories.chooseImage}
              </label>
              <input
                type="file"
                required
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="w-full text-sm file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-soft)] file:text-[var(--accent-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.memories.albumLabel}
              </label>
              <select
                value={album}
                onChange={(e) => setAlbum(e.target.value as CouplePhoto['album'])}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm"
              >
                <option value="Dates">{t.memories.albums.Dates}</option>
                <option value="Trips">{t.memories.albums.Trips}</option>
                <option value="Everyday">{t.memories.albums.Everyday}</option>
                <option value="Milestones">{t.memories.albums.Milestones}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.memories.dateTaken}
              </label>
              <input
                type="date"
                value={takenOn}
                onChange={(e) => setTakenOn(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.memories.caption}
              </label>
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={t.memories.captionPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={uploading || !file}
            className="px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold disabled:opacity-50 min-h-[44px]"
          >
            {uploading ? t.memories.uploadingSafely : t.memories.saveToGallery}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-[var(--text-secondary)] py-12 text-center">{t.memories.loadingMemories}</p>
      ) : visiblePhotos.length === 0 ? (
        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 text-center">
          <p className="font-display text-2xl font-semibold">{t.memories.emptyTitle}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">{t.memories.emptySub}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visiblePhotos.map((p) => (
            <div
              key={p.id}
              className="group rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden"
            >
              <button
                onClick={() => setSelectedPhoto(p)}
                className="w-full aspect-[4/3] block overflow-hidden bg-[var(--bg-subtle)]"
              >
                <img
                  src={p.signed_url}
                  alt={p.caption || t.memories.untitledMemory}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
              </button>
              <div className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{p.caption || t.memories.untitledMemory}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {t.memories.albums[p.album]}
                    {p.taken_on ? ` · ${p.taken_on}` : ''}
                  </p>
                </div>
                <button
                  onClick={() => handleToggleFav(p)}
                  aria-label={t.memories.toggleFavAria}
                  className={`p-2 rounded-xl transition-colors ${
                    p.is_favorite ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${p.is_favorite ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {selectedPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedPhoto(null)}
        >
          <div
            className="max-w-3xl w-full rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative bg-black flex items-center justify-center max-h-[70dvh]">
              <img
                src={selectedPhoto.signed_url}
                alt={selectedPhoto.caption || t.memories.untitledMemory}
                referrerPolicy="no-referrer"
                className="max-h-[70dvh] w-auto object-contain"
              />
              <button
                onClick={() => setSelectedPhoto(null)}
                className="absolute top-3 right-3 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center"
                aria-label={t.memories.closePhotoAria}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-base font-semibold">{selectedPhoto.caption || t.memories.untitledMemory}</p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {t.memories.albums[selectedPhoto.album]}
                  {selectedPhoto.taken_on ? ` · ${selectedPhoto.taken_on}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleToggleFav(selectedPhoto)}
                  className="px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Heart className={`w-4 h-4 ${selectedPhoto.is_favorite ? 'fill-current text-[var(--accent-primary)]' : ''}`} />
                  <span>{selectedPhoto.is_favorite ? t.memories.favorited : t.memories.favorite}</span>
                </button>
                <button
                  onClick={() => handleDelete(selectedPhoto.id)}
                  className="px-3.5 py-2 rounded-xl border border-rose-300 text-rose-600 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t.common.delete}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
