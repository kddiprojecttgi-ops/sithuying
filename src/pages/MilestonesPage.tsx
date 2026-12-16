import React, { useCallback, useEffect, useState } from 'react';
import { Cake, CalendarHeart, Gift, Plus, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatTemplate } from '../i18n';
import { api } from '../lib/api';
import type { BirthdayReminder } from '../types/app';

function daysUntilYearlyDate(isoDate: string): number {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  const [, month, day] = parts;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), month - 1, day);
  if (next < today) next = new Date(now.getFullYear() + 1, month - 1, day);
  return Math.round((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function MilestonesPage() {
  const { user, partner, couple, syncVersion, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [birthdays, setBirthdays] = useState<BirthdayReminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [personName, setPersonName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [giftIdeas, setGiftIdeas] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadBirthdays = useCallback(async () => {
    try {
      const data = await api.getBirthdays();
      setBirthdays(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.milestones.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.milestones.loadError]);

  useEffect(() => {
    void loadBirthdays();
  }, [loadBirthdays, syncVersion.birthdays]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createBirthday({
        person_name: personName,
        birth_date: birthDate,
        gift_ideas: giftIdeas,
        notes,
      });
      setPersonName('');
      setBirthDate('');
      setGiftIdeas('');
      setNotes('');
      setShowForm(false);
      await loadBirthdays();
      pushToast({ title: t.milestones.addedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.milestones.addError, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteBirthday(id);
      setBirthdays((prev) => prev.filter((b) => b.id !== id));
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.milestones.deleteError, tone: 'error' });
    }
  };

  const annivDays = couple ? daysUntilYearlyDate(couple.anniversary_date) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--accent-primary)]">{t.milestones.eyebrow}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.milestones.title}</h1>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{t.milestones.addReminder}</span>
        </button>
      </div>

      {/* Partner & Anniversary Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <CalendarHeart className="w-5 h-5 text-[var(--accent-primary)] mb-3" />
          <p className="text-xs text-[var(--text-secondary)]">{t.milestones.ourAnniversary}</p>
          <p className="font-display text-2xl font-semibold mt-1">{couple?.anniversary_date}</p>
          <p className="text-sm text-[var(--accent-primary)] font-medium mt-2 tabular-nums">
            {annivDays === 0
              ? t.milestones.happyAnniversaryToday
              : formatTemplate(t.common.daysAway, { count: annivDays })}
          </p>
        </div>

        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <Cake className="w-5 h-5 text-[var(--accent-primary)] mb-3" />
          <p className="text-xs text-[var(--text-secondary)]">
            {formatTemplate(t.milestones.usersBirthday, { name: user?.display_name || t.common.you })}
          </p>
          <p className="font-display text-2xl font-semibold mt-1">{user?.birthday || t.common.notSet}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-2 tabular-nums">
            {user?.birthday
              ? formatTemplate(t.common.daysAway, { count: daysUntilYearlyDate(user.birthday) })
              : t.milestones.addInSettings}
          </p>
        </div>

        <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <Cake className="w-5 h-5 text-[var(--accent-primary)] mb-3" />
          <p className="text-xs text-[var(--text-secondary)]">
            {formatTemplate(t.milestones.partnersBirthday, {
              name: partner?.profile?.display_name || t.common.partner,
            })}
          </p>
          <p className="font-display text-2xl font-semibold mt-1">
            {partner?.profile?.birthday || t.common.notSet}
          </p>
          <p className="text-sm text-[var(--text-secondary)] mt-2 tabular-nums">
            {partner?.profile?.birthday
              ? formatTemplate(t.common.daysAway, { count: daysUntilYearlyDate(partner.profile.birthday) })
              : t.milestones.waitingPartnerProfile}
          </p>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold">{t.milestones.formTitle}</h2>
            <button type="button" onClick={() => setShowForm(false)} aria-label={t.common.close}>
              <X className="w-5 h-5 text-[var(--text-secondary)]" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.milestones.personName}
              </label>
              <input
                type="text"
                required
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder={t.milestones.personPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.milestones.birthDate}
              </label>
              <input
                type="date"
                required
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.milestones.giftIdeas}
              </label>
              <input
                type="text"
                value={giftIdeas}
                onChange={(e) => setGiftIdeas(e.target.value)}
                placeholder={t.milestones.giftPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.milestones.notesLabel}
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.milestones.notesPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
          >
            {submitting ? t.milestones.saving : t.milestones.saveReminder}
          </button>
        </form>
      )}

      {/* Custom Birthday Reminders List */}
      <section className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-display text-2xl font-semibold mb-4">{t.milestones.savedListTitle}</h2>
        {loading ? (
          <p className="text-sm text-[var(--text-secondary)] py-6">{t.milestones.loadingReminders}</p>
        ) : birthdays.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)] py-6 leading-relaxed">{t.milestones.emptyReminders}</p>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {birthdays.map((b) => {
              const daysLeft = daysUntilYearlyDate(b.birth_date);
              return (
                <div key={b.id} className="py-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-base font-semibold">
                      {b.person_name}{' '}
                      <span className="text-xs font-normal text-[var(--text-secondary)] tabular-nums">
                        · {b.birth_date} (
                        {daysLeft === 0
                          ? t.common.todayExclaim
                          : formatTemplate(t.common.daysAway, { count: daysLeft })}
                        )
                      </span>
                    </p>
                    {b.gift_ideas && (
                      <p className="text-xs text-[var(--accent-primary)] mt-1 inline-flex items-center gap-1.5">
                        <Gift className="w-3.5 h-3.5" />
                        <span>
                          {t.milestones.ideasPrefix} {b.gift_ideas}
                        </span>
                      </p>
                    )}
                    {b.notes && <p className="text-xs text-[var(--text-secondary)] mt-1">{b.notes}</p>}
                  </div>
                  <button
                    onClick={() => handleDelete(b.id)}
                    className="p-2 text-[var(--text-muted)] hover:text-rose-500"
                    aria-label={t.milestones.deleteReminderAria}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
