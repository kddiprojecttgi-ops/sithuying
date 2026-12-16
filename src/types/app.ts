export type ThemePreset =
  | 'blush-cream'
  | 'lavender-dusk'
  | 'peach-blossom'
  | 'sage-botanical'
  | 'midnight-rose';

export type AppRoute =
  | 'welcome'
  | 'register'
  | 'login'
  | 'create-space'
  | 'join-space'
  | 'dashboard'
  | 'chat'
  | 'memories'
  | 'letters'
  | 'notes'
  | 'milestones'
  | 'calendar'
  | 'todos'
  | 'bucket-list'
  | 'check-in'
  | 'settings';

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  nickname: string | null;
  avatar_url: string | null;
  birthday: string | null;
  bio: string;
  created_at: string;
}

export interface CoupleSpace {
  id: string;
  name: string;
  together_since: string;
  anniversary_date: string;
  theme_preset: ThemePreset;
  emblem_url: string | null;
  created_by: string;
  created_at: string;
}

export interface CoupleMember {
  id: string;
  couple_id: string;
  user_id: string;
  role: 'creator' | 'partner';
  nickname: string | null;
  status: 'active' | 'left';
  joined_at: string;
  profile?: UserProfile;
}

export interface Invitation {
  id: string;
  couple_id: string;
  code: string;
  created_by: string;
  expires_at: string;
  max_uses: number;
  used_count: number;
  used_by: string | null;
  is_revoked: boolean;
  created_at: string;
}

export interface MessageReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
}

export interface MessageRead {
  message_id: string;
  user_id: string;
  read_at: string;
}

export interface ChatMessage {
  id: string;
  couple_id: string;
  sender_id: string;
  content: string;
  message_type: 'text' | 'photo' | 'sticker';
  media_url: string | null;
  media_path: string | null;
  sticker_id: string | null;
  reply_to_id: string | null;
  created_at: string;
  reactions: MessageReaction[];
  reads: MessageRead[];
}

export interface CouplePhoto {
  id: string;
  couple_id: string;
  uploaded_by: string;
  storage_path: string;
  signed_url: string;
  caption: string;
  album: 'Everyday' | 'Dates' | 'Trips' | 'Milestones';
  taken_on: string | null;
  is_favorite: boolean;
  created_at: string;
}

export interface LoveLetter {
  id: string;
  couple_id: string;
  author_id: string;
  recipient_id: string | null;
  category: 'open_when' | 'anniversary' | 'birthday' | 'just_because';
  title: string;
  open_when_condition: string | null;
  content: string;
  unlock_at: string | null;
  is_opened: boolean;
  opened_at: string | null;
  seal_color: string;
  created_at: string;
}

export interface SecretNote {
  id: string;
  couple_id: string;
  author_id: string;
  title: string;
  content: string;
  is_pinned: boolean;
  reveal_after: string | null;
  created_at: string;
  updated_at: string;
}

export interface BirthdayReminder {
  id: string;
  couple_id: string;
  created_by: string;
  person_name: string;
  birth_date: string;
  notes: string;
  gift_ideas: string;
  created_at: string;
}

export interface AnniversaryEvent {
  id: string;
  couple_id: string;
  created_by: string;
  title: string;
  event_date: string;
  event_type: 'anniversary' | 'date_night' | 'trip' | 'milestone' | 'reminder';
  description: string;
  location: string;
  recurring_yearly: boolean;
  created_at: string;
}

export interface SharedTodo {
  id: string;
  couple_id: string;
  created_by: string;
  assigned_to: string | null;
  title: string;
  category: 'Together' | 'Home' | 'Date Night' | 'Errands' | 'Gifts';
  due_date: string | null;
  is_completed: boolean;
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface BucketListItem {
  id: string;
  couple_id: string;
  created_by: string;
  title: string;
  description: string;
  category: 'Adventures' | 'Travel' | 'Home' | 'Food' | 'Milestones';
  target_season: string;
  is_completed: boolean;
  completed_at: string | null;
  memory_note: string;
  created_at: string;
}

export interface RelationshipCheckin {
  id: string;
  couple_id: string;
  user_id: string;
  checkin_date: string;
  connection_score: number;
  gratitude_note: string;
  needs_note: string;
  highlight: string;
  love_language: string;
  created_at: string;
}

export interface CoupleMood {
  id: string;
  couple_id: string;
  user_id: string;
  mood_key: string;
  mood_label: string;
  note: string;
  updated_at: string;
}

export interface UserPresence {
  user_id: string;
  couple_id: string | null;
  is_online: boolean;
  last_seen_at: string;
  current_page: string;
}

export interface UserSettings {
  user_id: string;
  theme_preset: ThemePreset;
  dark_mode: boolean;
  notifications_enabled: boolean;
  sound_enabled: boolean;
}

export interface AppNotification {
  id: string;
  couple_id: string;
  recipient_id: string;
  sender_id: string;
  type: 'virtual_hug' | 'miss_you' | 'love_letter' | 'mood_update' | 'online_together' | 'reminder' | 'system';
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface WeatherSnapshot {
  temperatureC: number;
  condition: string;
  locationLabel: string;
  code: number;
}

export interface SessionBundle {
  backendMode: 'supabase' | 'local-server';
  user: UserProfile | null;
  couple: CoupleSpace | null;
  members: CoupleMember[];
  settings: UserSettings | null;
}
