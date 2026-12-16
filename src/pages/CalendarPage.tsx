import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, Plus, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatDateLocalized, formatTemplate, getLocalIsoDate } from '../i18n';
import { api } from '../lib/api';
import type { AnniversaryEvent } from '../types/app';

export function CalendarPage() {
  const { syncVersion, pushToast } = useUniverse();
  const { language, t } = useLanguage();
  const [events, setEvents] = useState<AnniversaryEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(() => getLocalIsoDate());
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => getLocalIsoDate());
  const [eventType, setEventType] = useState<AnniversaryEvent['event_type']>('date_night');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [recurringYearly, setRecurringYearly] = useState(false);

  const loadEvents = useCallback(async () => {
    try {
      const data = await api.getEvents();
      setEvents(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.calendar.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.calendar.loadError]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents, syncVersion.events]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createEvent({
        title,
        event_date: eventDate,
        event_type: eventType,
        location,
        description,
        recurring_yearly: recurringYearly,
      });
      setTitle('');
      setLocation('');
      setDescription('');
      setShowAdd(false);
      await loadEvents();
      pushToast({ title: t.calendar.addedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.calendar.saveError, tone: 'error' });
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteEvent(id);
      setEvents((prev) => prev.filter((e) => e.id !== id));
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.calendar.deleteError, tone: 'error' });
    }
  };

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDayOffset = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const calendarCells = useMemo(() => {
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDayOffset; i++) cells.push({ iso: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ iso: `${year}-${mm}-${dd}`, day: d });
    }
    return cells;
  }, [daysInMonth, firstDayOffset, month, year]);

  const eventsOnDay = (iso: string) => {
    const mmdd = iso.slice(5);
    return events.filter((ev) => ev.event_date === iso || (ev.recurring_yearly && ev.event_date.slice(5) === mmdd));
  };

  const selectedEvents = eventsOnDay(selectedDay);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--accent-primary)]">{t.calendar.eyebrow}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.calendar.title}</h1>
        </div>
        <button
          onClick={() => {
            setEventDate(selectedDay);
            setShowAdd((v) => !v);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{t.calendar.addPlan}</span>
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold">{t.calendar.newEventTitle}</h2>
            <button type="button" onClick={() => setShowAdd(false)} aria-label={t.common.close}>
              <X className="w-5 h-5 text-[var(--text-secondary)]" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.calendar.titleLabel}
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t.calendar.titlePlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.calendar.dateLabel}
              </label>
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.calendar.categoryLabel}
              </label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as AnniversaryEvent['event_type'])}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              >
                <option value="date_night">{t.calendar.eventTypes.date_night}</option>
                <option value="anniversary">{t.calendar.eventTypes.anniversary}</option>
                <option value="trip">{t.calendar.eventTypes.trip}</option>
                <option value="milestone">{t.calendar.eventTypes.milestone}</option>
                <option value="reminder">{t.calendar.eventTypes.reminder}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.calendar.locationLabel}
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t.calendar.locationPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.calendar.notesLabel}
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t.calendar.notesPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={recurringYearly}
                onChange={(e) => setRecurringYearly(e.target.checked)}
              />
              <span>{t.calendar.repeatYearly}</span>
            </label>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-ink)] text-sm font-semibold min-h-[44px]"
            >
              {t.calendar.saveEvent}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Grid */}
        <div className="lg:col-span-8 rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-display text-2xl font-semibold">
              {formatDateLocalized(cursor, language, { month: 'long', year: 'numeric' })}
            </h2>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCursor(new Date(year, month - 1, 1))}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-[var(--border-hairline)]"
                aria-label={t.calendar.prevMonthAria}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setCursor(new Date(year, month + 1, 1))}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-[var(--border-hairline)]"
                aria-label={t.calendar.nextMonthAria}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs text-[var(--text-muted)] mb-2">
            {t.calendar.weekdays.map((d) => (
              <div key={d} className="py-1 truncate">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
              if (!cell.iso || !cell.day) {
                return <div key={`empty-${idx}`} className="h-12 sm:h-14" />;
              }
              const dayEvents = eventsOnDay(cell.iso);
              const isSelected = cell.iso === selectedDay;
              return (
                <button
                  key={cell.iso}
                  onClick={() => setSelectedDay(cell.iso!)}
                  className={`h-12 sm:h-14 rounded-xl border flex flex-col items-center justify-center transition-colors ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                      : 'border-transparent hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <span className="text-sm tabular-nums">{cell.day}</span>
                  {dayEvents.length > 0 && (
                    <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Details */}
        <div className="lg:col-span-4 rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <p className="text-xs font-medium text-[var(--accent-primary)]">
            {formatTemplate(t.calendar.plansOn, { date: selectedDay })}
          </p>
          <h2 className="font-display text-2xl font-semibold mt-1 mb-4">{t.calendar.dayAgenda}</h2>

          {loading ? (
            <p className="text-sm text-[var(--text-secondary)]">{t.common.loading}</p>
          ) : selectedEvents.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">{t.calendar.nothingScheduled}</p>
          ) : (
            <div className="space-y-3">
              {selectedEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{ev.title}</p>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {t.calendar.eventTypes[ev.event_type]}
                      </p>
                    </div>
                    <button
                      onClick={() => handleDelete(ev.id)}
                      className="text-[var(--text-muted)] hover:text-rose-500 p-1"
                      aria-label={t.calendar.deleteEventAria}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {ev.location && (
                    <p className="text-xs text-[var(--text-secondary)] mt-2 inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{ev.location}</span>
                    </p>
                  )}
                  {ev.description && <p className="text-xs text-[var(--text-secondary)] mt-1">{ev.description}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
