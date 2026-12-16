import { Heart, Lock, Mail, MessageCircleHeart, ShieldCheck, CalendarDays, Image as ImageIcon } from 'lucide-react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { GENERATED_ASSETS, THEME_OPTIONS } from '../components/Stickers';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';

export function WelcomePage() {
  const { navigate, applyThemeLocally } = useUniverse();
  const { t } = useLanguage();

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Strict 3-Zone Top Bar Contract with iOS Safe-Area Top Clearance */}
      <header className="sticky top-0 z-30 pt-safe bg-[var(--bg-canvas)]/90 backdrop-blur-md border-b border-[var(--border-hairline)]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-4 sm:py-5 flex items-center justify-between gap-4 sm:gap-8">
          <button
            onClick={() => navigate('welcome')}
            className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            {t.common.appName}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--text-secondary)]">
            <a href="#sanctuary" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              {t.welcome.navSanctuary}
            </a>
            <a href="#rituals" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              {t.welcome.navRituals}
            </a>
            <a href="#privacy" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              {t.welcome.navPrivacy}
            </a>
            <a href="#themes" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              {t.welcome.navThemes}
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageSwitcher compact />
            <button
              onClick={() => navigate('login')}
              className="px-4 py-2 text-sm font-medium rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              {t.common.signIn}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Split */}
      <section id="sanctuary" className="max-w-6xl mx-auto px-5 sm:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium tracking-wide text-[var(--accent-primary)] mb-3">
              {t.welcome.eyebrow}
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.25rem] font-semibold leading-[1.14] tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
              {t.welcome.heroTitle}
            </h1>
            <p className="mt-5 text-base sm:text-[17px] leading-relaxed text-[var(--text-secondary)] max-w-xl">
              {t.welcome.heroDesc}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                onClick={() => navigate('register')}
                className="px-6 py-3 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
              >
                {t.welcome.createUniverseCta}
              </button>
              <button
                onClick={() => navigate('login')}
                className="px-5 py-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
              >
                {t.welcome.haveInviteCta}
              </button>
            </div>

            <div className="mt-8 pt-6 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--text-secondary)]">
              <span>{t.welcome.pillLock}</span>
              <span aria-hidden="true">·</span>
              <span>{t.welcome.pillMedia}</span>
              <span aria-hidden="true">·</span>
              <span>{t.welcome.pillRealtime}</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[300px] lg:min-h-[440px] rounded-3xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
              <img
                src={GENERATED_ASSETS.heroCouple}
                alt={t.welcome.heroImgAlt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent flex items-end p-6">
                <div className="text-white">
                  <p className="font-display text-2xl font-semibold">{t.welcome.heroOverlayTitle}</p>
                  <p className="text-xs text-white/85 mt-1">{t.welcome.heroOverlaySub}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Selected Features Showcase */}
      <section id="rituals" className="max-w-6xl mx-auto px-5 sm:px-8 py-12 border-t border-[var(--border-hairline)]">
        <div className="max-w-2xl mb-10">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
            {t.welcome.featuresTitle}
          </h2>
          <p className="mt-2 text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
            {t.welcome.featuresSub}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <MessageCircleHeart className="w-5 h-5 text-[var(--accent-primary)] mb-4" />
            <h3 className="text-base font-semibold">{t.welcome.f1Title}</h3>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">{t.welcome.f1Desc}</p>
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <Mail className="w-5 h-5 text-[var(--accent-primary)] mb-4" />
            <h3 className="text-base font-semibold">{t.welcome.f2Title}</h3>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">{t.welcome.f2Desc}</p>
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <ImageIcon className="w-5 h-5 text-[var(--accent-primary)] mb-4" />
            <h3 className="text-base font-semibold">{t.welcome.f3Title}</h3>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">{t.welcome.f3Desc}</p>
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <CalendarDays className="w-5 h-5 text-[var(--accent-primary)] mb-4" />
            <h3 className="text-base font-semibold">{t.welcome.f4Title}</h3>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">{t.welcome.f4Desc}</p>
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <Heart className="w-5 h-5 text-[var(--accent-primary)] mb-4" />
            <h3 className="text-base font-semibold">{t.welcome.f5Title}</h3>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">{t.welcome.f5Desc}</p>
          </div>

          <div id="privacy" className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <ShieldCheck className="w-5 h-5 text-[var(--accent-primary)] mb-4" />
            <h3 className="text-base font-semibold">{t.welcome.f6Title}</h3>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">{t.welcome.f6Desc}</p>
          </div>
        </div>
      </section>

      {/* Interactive Theme Preview */}
      <section id="themes" className="max-w-6xl mx-auto px-5 sm:px-8 py-12 border-t border-[var(--border-hairline)]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-3xl font-semibold tracking-tight">{t.welcome.themesTitle}</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.welcome.themesSub}</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Lock className="w-3.5 h-3.5" />
            <span>{t.welcome.themesPrivacyNote}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => applyThemeLocally(opt.id, false)}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--accent-primary)] transition-colors"
            >
              <div className="flex items-center gap-2 mb-3">
                <span
                  className="w-6 h-6 rounded-full border border-black/10"
                  style={{ backgroundColor: opt.swatchLight }}
                />
                <span className="w-6 h-6 rounded-full" style={{ backgroundColor: opt.swatchAccent }} />
              </div>
              <p className="text-sm font-semibold">{t.themes[opt.id].name}</p>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                {t.themes[opt.id].description}
              </p>
            </button>
          ))}
        </div>
      </section>

      <footer className="max-w-6xl mx-auto px-5 sm:px-8 py-8 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
        <span className="font-display text-base font-semibold text-[var(--text-primary)]">
          {t.common.appName}
        </span>
        <span>{t.welcome.footerTagline}</span>
      </footer>
    </div>
  );
}
