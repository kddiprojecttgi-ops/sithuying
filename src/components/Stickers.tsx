import { useLanguage } from '../context/LanguageContext';
import type { ThemePreset } from '../types/app';

export const GENERATED_ASSETS = {
  heroCouple: '/src/assets/images/hero_universe_couple_1797115213568.jpg',
  avatarLuna: '/src/assets/images/avatar_partner_luna_1797115213075.jpg',
  avatarSol: '/src/assets/images/avatar_partner_sol_1797115213817.jpg',
  avatarCats: '/src/assets/images/avatar_cosmic_cat_1797115213009.jpg',
  coverLetter: '/src/assets/images/cover_love_letter_1797115213177.jpg',
};

export const AVATAR_PRESETS = [
  { id: 'luna' as const, label: 'Luna Portrait', url: GENERATED_ASSETS.avatarLuna },
  { id: 'sol' as const, label: 'Sol Portrait', url: GENERATED_ASSETS.avatarSol },
  { id: 'cats' as const, label: 'Cosmic Cats', url: GENERATED_ASSETS.avatarCats },
];

export const THEME_OPTIONS: Array<{
  id: ThemePreset;
  name: string;
  description: string;
  swatchLight: string;
  swatchAccent: string;
}> = [
  {
    id: 'blush-cream',
    name: 'Pink Glass',
    description: 'Luminous blush pink & frosted liquid glass',
    swatchLight: '#FCE7F3',
    swatchAccent: '#DB2777',
  },
  {
    id: 'lavender-dusk',
    name: 'Lavender Dusk',
    description: 'Soft twilight mist & muted plum',
    swatchLight: '#F8F6FA',
    swatchAccent: '#7C56A8',
  },
  {
    id: 'peach-blossom',
    name: 'Peach Blossom',
    description: 'Apricot linen & warm coral clay',
    swatchLight: '#FBF8F5',
    swatchAccent: '#C9624C',
  },
  {
    id: 'sage-botanical',
    name: 'Sage Botanical',
    description: 'Garden paper & eucalyptus green',
    swatchLight: '#F7F8F5',
    swatchAccent: '#4E7A5B',
  },
  {
    id: 'midnight-rose',
    name: 'Midnight Rose',
    description: 'Velvet berry & rosewood warmth',
    swatchLight: '#F7F4F6',
    swatchAccent: '#9D3258',
  },
];

export const MOOD_OPTIONS = [
  { key: 'adored' as const, label: 'Feeling Loved', emoji: '🌸' },
  { key: 'cozy' as const, label: 'Cozy & Calm', emoji: '☕' },
  { key: 'missing' as const, label: 'Missing You', emoji: '🌙' },
  { key: 'playful' as const, label: 'Playful', emoji: '✨' },
  { key: 'tired' as const, label: 'Need a Hug', emoji: '🫂' },
  { key: 'grateful' as const, label: 'Grateful', emoji: '🌷' },
  { key: 'focused' as const, label: 'Busy Day', emoji: '📖' },
  { key: 'excited' as const, label: 'Counting Down', emoji: '💌' },
];

export interface LoveSticker {
  id: 'hug' | 'moon' | 'coffee' | 'letter' | 'home' | 'forever';
  label: string;
  caption: string;
  bg: string;
  accent: string;
}

export const LOVE_STICKERS: LoveSticker[] = [
  { id: 'hug', label: 'Warm Hug', caption: 'Sending you a quiet hug', bg: '#FAE8ED', accent: '#BE4B68' },
  { id: 'moon', label: 'Under One Moon', caption: 'Looking at the same sky', bg: '#EFE8F8', accent: '#7C56A8' },
  { id: 'coffee', label: 'Morning Coffee', caption: 'Wish you were here', bg: '#FCEBE6', accent: '#C9624C' },
  { id: 'letter', label: 'Love Note', caption: 'Saved in my heart', bg: '#F5ECEE', accent: '#9D3258' },
  { id: 'home', label: 'My Home', caption: 'You are my favorite place', bg: '#E6EFE8', accent: '#4E7A5B' },
  { id: 'forever', label: 'Always Yours', caption: 'Every day with you', bg: '#FAE8ED', accent: '#BE4B68' },
];

export function StickerIllustration({ stickerId, size = 76 }: { stickerId: string; size?: number }) {
  const { t } = useLanguage();
  const sticker = LOVE_STICKERS.find((s) => s.id === stickerId) || LOVE_STICKERS[0];
  const localized = t.stickers[sticker.id] || sticker;

  return (
    <div
      className="inline-flex flex-col items-center justify-center rounded-2xl p-3 border border-[var(--border-hairline)] select-none"
      style={{ backgroundColor: sticker.bg, minWidth: size + 24 }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label={localized.label}
      >
        {stickerId === 'hug' && (
          <>
            <circle cx="40" cy="40" r="32" fill="#FFFFFF" fillOpacity="0.7" />
            <path
              d="M40 58C40 58 20 45.5 20 31.5C20 25.1 25 20 31.2 20C35.2 20 38.6 22.1 40 25.2C41.4 22.1 44.8 20 48.8 20C55 20 60 25.1 60 31.5C60 45.5 40 58 40 58Z"
              fill={sticker.accent}
              fillOpacity="0.22"
              stroke={sticker.accent}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path d="M27 39C31 44 49 44 53 39" stroke={sticker.accent} strokeWidth="2.2" strokeLinecap="round" />
          </>
        )}
        {stickerId === 'moon' && (
          <>
            <circle cx="40" cy="40" r="32" fill="#FFFFFF" fillOpacity="0.65" />
            <path
              d="M46 21C35.5 22.5 28 31.5 29 42C30 52.5 39.5 60 50 58.5C43.5 55.5 39.5 48.8 39.5 41C39.5 32.5 44 25.2 51 21.8C49.4 21.2 47.7 20.9 46 21Z"
              fill={sticker.accent}
              fillOpacity="0.25"
              stroke={sticker.accent}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <circle cx="53" cy="31" r="2.2" fill={sticker.accent} />
            <circle cx="57" cy="41" r="1.5" fill={sticker.accent} />
          </>
        )}
        {stickerId === 'coffee' && (
          <>
            <circle cx="40" cy="40" r="32" fill="#FFFFFF" fillOpacity="0.68" />
            <rect
              x="22"
              y="34"
              width="28"
              height="22"
              rx="6"
              fill={sticker.accent}
              fillOpacity="0.2"
              stroke={sticker.accent}
              strokeWidth="2.4"
            />
            <path
              d="M50 38H54C56.8 38 59 40.2 59 43C59 45.8 56.8 48 54 48H50"
              stroke={sticker.accent}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path d="M31 27C31 24 33 23 33 20" stroke={sticker.accent} strokeWidth="2" strokeLinecap="round" />
            <path d="M40 27C40 24 42 23 42 20" stroke={sticker.accent} strokeWidth="2" strokeLinecap="round" />
          </>
        )}
        {stickerId === 'letter' && (
          <>
            <circle cx="40" cy="40" r="32" fill="#FFFFFF" fillOpacity="0.7" />
            <rect
              x="19"
              y="26"
              width="42"
              height="29"
              rx="4"
              fill={sticker.accent}
              fillOpacity="0.18"
              stroke={sticker.accent}
              strokeWidth="2.4"
            />
            <path d="M20 28L40 43L60 28" stroke={sticker.accent} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="40" cy="43" r="4" fill={sticker.accent} />
          </>
        )}
        {stickerId === 'home' && (
          <>
            <circle cx="40" cy="40" r="32" fill="#FFFFFF" fillOpacity="0.7" />
            <path
              d="M21 39L40 22L59 39V56C59 57.1 58.1 58 57 58H23C21.9 58 21 57.1 21 56V39Z"
              fill={sticker.accent}
              fillOpacity="0.2"
              stroke={sticker.accent}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <path
              d="M40 48C40 48 33 43.5 33 38.8C33 36.6 34.8 35 37 35C38.4 35 39.5 35.8 40 36.8C40.5 35.8 41.6 35 43 35C45.2 35 47 36.6 47 38.8C47 43.5 40 48 40 48Z"
              fill={sticker.accent}
            />
          </>
        )}
        {stickerId === 'forever' && (
          <>
            <circle cx="40" cy="40" r="32" fill="#FFFFFF" fillOpacity="0.7" />
            <path
              d="M27 40C27 34.5 31.5 30 37 30C42 30 44.5 34.5 47.5 39C50.5 43.5 53 48 58 48C61.5 48 64 44.5 64 40C64 35.5 61.5 32 58 32C53 32 50.5 36.5 47.5 41C44.5 45.5 42 50 37 50C31.5 50 27 45.5 27 40Z"
              transform="translate(-5.5 0)"
              stroke={sticker.accent}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
      <span className="mt-1 text-xs font-semibold tracking-tight text-[#2D1F24] text-center">{localized.label}</span>
      <span className="text-[11px] text-[#6E5A62] text-center max-w-[140px]">{localized.caption}</span>
    </div>
  );
}
