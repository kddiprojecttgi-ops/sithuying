import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatTemplate } from '../i18n';
import { api } from '../lib/api';
import type { SharedTodo } from '../types/app';

const CATEGORIES: Array<'All' | SharedTodo['category']> = ['All', 'Together', 'Home', 'Date Night', 'Errands', 'Gifts'];

export function TodosPage() {
  const { user, partner, syncVersion, pushToast } = useUniverse();
  const { t } = useLanguage();
  const [todos, setTodos] = useState<SharedTodo[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<(typeof CATEGORIES)[number]>('All');

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<SharedTodo['category']>('Together');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueDate, setDueDate] = useState('');

  const loadTodos = useCallback(async () => {
    try {
      const data = await api.getTodos();
      setTodos(data);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.todos.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.todos.loadError]);

  useEffect(() => {
    void loadTodos();
  }, [loadTodos, syncVersion.todos]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await api.createTodo({
        title: title.trim(),
        category,
        assigned_to: assignedTo || null,
        due_date: dueDate || null,
      });
      setTitle('');
      setDueDate('');
      await loadTodos();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.todos.addError, tone: 'error' });
    }
  };

  const handleToggle = async (todo: SharedTodo) => {
    try {
      await api.toggleTodo(todo.id, !todo.is_completed);
      await loadTodos();
    } catch {
      // silent
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteTodo(id);
      setTodos((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.todos.deleteError, tone: 'error' });
    }
  };

  const visible = todos.filter((item) => (filter === 'All' ? true : item.category === filter));
  const partnerName = partner?.nickname || partner?.profile?.display_name || t.common.partner;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-[var(--accent-primary)]">{t.todos.eyebrow}</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.todos.title}</h1>
      </div>

      {/* Add Task Form */}
      <form
        onSubmit={handleAdd}
        className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
      >
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t.todos.placeholder}
          className="sm:col-span-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm min-h-[44px]"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as SharedTodo['category'])}
          className="sm:col-span-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm min-h-[44px]"
        >
          <option value="Together">{t.todos.categories.Together}</option>
          <option value="Home">{t.todos.categories.Home}</option>
          <option value="Date Night">{t.todos.categories['Date Night']}</option>
          <option value="Errands">{t.todos.categories.Errands}</option>
          <option value="Gifts">{t.todos.categories.Gifts}</option>
        </select>
        <select
          value={assignedTo}
          onChange={(e) => setAssignedTo(e.target.value)}
          className="sm:col-span-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm min-h-[44px]"
        >
          <option value="">{t.common.bothOfUs}</option>
          {user && <option value={user.id}>{user.display_name}</option>}
          {partner && <option value={partner.user_id}>{partnerName}</option>}
        </select>
        <input
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          className="sm:col-span-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm min-h-[44px]"
        />
        <button
          type="submit"
          className="sm:col-span-1 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] min-h-[44px] flex items-center justify-center px-3"
          aria-label={t.todos.addTaskAria}
        >
          <Plus className="w-5 h-5" />
        </button>
      </form>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            onClick={() => setFilter(c)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 min-h-[40px] ${
              filter === c
                ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            {t.todos.categories[c]}
          </button>
        ))}
      </div>

      {/* Tasks List */}
      <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)]">
        {loading ? (
          <p className="p-8 text-center text-sm text-[var(--text-secondary)]">{t.todos.loadingTodos}</p>
        ) : visible.length === 0 ? (
          <p className="p-10 text-center text-sm text-[var(--text-secondary)]">
            {formatTemplate(t.todos.emptyTodos, { name: partnerName })}
          </p>
        ) : (
          visible.map((item) => {
            const assigneeLabel =
              item.assigned_to === user?.id
                ? user?.display_name
                : item.assigned_to === partner?.user_id
                  ? partnerName
                  : t.common.both;
            return (
              <div key={item.id} className="px-5 py-4 flex items-center justify-between gap-4">
                <button
                  onClick={() => handleToggle(item)}
                  className="flex items-center gap-3.5 text-left min-w-0 flex-1 min-h-[44px]"
                >
                  {item.is_completed ? (
                    <CheckCircle2 className="w-5 h-5 text-[var(--accent-primary)] shrink-0" />
                  ) : (
                    <Circle className="w-5 h-5 text-[var(--text-muted)] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-medium truncate ${
                        item.is_completed ? 'line-through text-[var(--text-muted)]' : ''
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {t.todos.categories[item.category]} · {assigneeLabel}
                      {item.due_date ? ` · ${t.todos.duePrefix} ${item.due_date}` : ''}
                    </p>
                  </div>
                </button>
                <button
                  onClick={() => handleDelete(item.id)}
                  className="p-2 text-[var(--text-muted)] hover:text-rose-500 shrink-0"
                  aria-label={t.todos.deleteTaskAria}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
