import { Languages } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import type { Language } from '../i18n';

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage, t } = useLanguage();

  const options: Array<{ code: Language; label: string }> = [
    { code: 'en', label: compact ? 'EN' : 'English' },
    { code: 'my', label: 'မြန်မာ' },
  ];

  return (
    <div
      className="inline-flex items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5 shrink-0"
      role="group"
      aria-label={t.common.languageLabel}
    >
      {!compact && <Languages className="w-3.5 h-3.5 text-[var(--text-muted)] ml-2 mr-1 shrink-0" />}
      {options.map((opt) => {
        const active = language === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => setLanguage(opt.code)}
            aria-pressed={active}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
