import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.resolve(DATA_DIR, 'universe.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA cache_size = -16000;');
db.exec('PRAGMA temp_store = MEMORY;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      recovery_key_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      nickname TEXT,
      avatar_url TEXT,
      birthday TEXT,
      bio TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS couples (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      together_since TEXT NOT NULL,
      anniversary_date TEXT NOT NULL,
      theme_preset TEXT NOT NULL DEFAULT 'blush-cream',
      emblem_url TEXT,
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS couple_members (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'partner' CHECK (role IN ('creator', 'partner')),
      nickname TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left')),
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (couple_id, user_id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_couple_members_one_active
      ON couple_members(user_id) WHERE status = 'active';

    CREATE TRIGGER IF NOT EXISTS trg_enforce_two_member_limit_insert
    BEFORE INSERT ON couple_members
    WHEN NEW.status = 'active'
    BEGIN
      SELECT CASE
        WHEN (SELECT COUNT(*) FROM couple_members WHERE couple_id = NEW.couple_id AND status = 'active') >= 2
        THEN RAISE(ABORT, 'COUPLE_FULL: Only two active partners are allowed per couple space.')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_enforce_two_member_limit_update
    BEFORE UPDATE ON couple_members
    WHEN NEW.status = 'active' AND OLD.status != 'active'
    BEGIN
      SELECT CASE
        WHEN (SELECT COUNT(*) FROM couple_members WHERE couple_id = NEW.couple_id AND status = 'active' AND id != NEW.id) >= 2
        THEN RAISE(ABORT, 'COUPLE_FULL: Only two active partners are allowed per couple space.')
      END;
    END;

    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      max_uses INTEGER NOT NULL DEFAULT 1,
      used_count INTEGER NOT NULL DEFAULT 0,
      used_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      used_at TEXT,
      is_revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      content TEXT NOT NULL DEFAULT '',
      message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'photo', 'sticker')),
      media_path TEXT,
      sticker_id TEXT,
      reply_to_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_messages_couple ON messages(couple_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS message_reactions (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS message_reads (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      read_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS couple_photos (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      uploaded_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      storage_path TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      album TEXT NOT NULL DEFAULT 'Everyday' CHECK (album IN ('Everyday', 'Dates', 'Trips', 'Milestones')),
      taken_on TEXT,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS love_letters (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      recipient_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      category TEXT NOT NULL DEFAULT 'just_because' CHECK (category IN ('open_when', 'anniversary', 'birthday', 'just_because')),
      title TEXT NOT NULL,
      open_when_condition TEXT,
      content TEXT NOT NULL,
      unlock_at TEXT,
      is_opened INTEGER NOT NULL DEFAULT 0,
      opened_at TEXT,
      seal_color TEXT NOT NULL DEFAULT 'rose',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS secret_notes (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      reveal_after TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS birthday_reminders (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      person_name TEXT NOT NULL,
      birth_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      gift_ideas TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS anniversary_events (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT 'date_night' CHECK (event_type IN ('anniversary', 'date_night', 'trip', 'milestone', 'reminder')),
      description TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      recurring_yearly INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS todos (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      assigned_to TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Together' CHECK (category IN ('Together', 'Home', 'Date Night', 'Errands', 'Gifts')),
      due_date TEXT,
      is_completed INTEGER NOT NULL DEFAULT 0,
      completed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bucket_list (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Adventures' CHECK (category IN ('Adventures', 'Travel', 'Home', 'Food', 'Milestones')),
      target_season TEXT NOT NULL DEFAULT '',
      is_completed INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      memory_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS relationship_checkins (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      checkin_date TEXT NOT NULL,
      connection_score INTEGER NOT NULL CHECK (connection_score BETWEEN 1 AND 10),
      gratitude_note TEXT NOT NULL DEFAULT '',
      needs_note TEXT NOT NULL DEFAULT '',
      highlight TEXT NOT NULL DEFAULT '',
      love_language TEXT NOT NULL DEFAULT 'Quality Time',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS couple_moods (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      mood_key TEXT NOT NULL,
      mood_label TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (couple_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS user_presence (
      user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      couple_id TEXT REFERENCES couples(id) ON DELETE SET NULL,
      is_online INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      current_page TEXT NOT NULL DEFAULT 'dashboard',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
      theme_preset TEXT NOT NULL DEFAULT 'blush-cream',
      dark_mode INTEGER NOT NULL DEFAULT 0,
      notifications_enabled INTEGER NOT NULL DEFAULT 1,
      sound_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      couple_id TEXT NOT NULL REFERENCES couples(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('virtual_hug', 'miss_you', 'love_letter', 'mood_update', 'online_together', 'reminder', 'system')),
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      couple_id TEXT,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);
    CREATE INDEX IF NOT EXISTS idx_invitations_couple ON invitations(couple_id, is_revoked, used_count);
    CREATE INDEX IF NOT EXISTS idx_message_reactions_msg ON message_reactions(message_id);
    CREATE INDEX IF NOT EXISTS idx_message_reads_msg ON message_reads(message_id);
    CREATE INDEX IF NOT EXISTS idx_couple_photos_couple ON couple_photos(couple_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_love_letters_couple ON love_letters(couple_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_secret_notes_couple ON secret_notes(couple_id, is_pinned DESC, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_birthday_reminders_couple ON birthday_reminders(couple_id, birth_date ASC);
    CREATE INDEX IF NOT EXISTS idx_anniversary_events_couple ON anniversary_events(couple_id, event_date ASC);
    CREATE INDEX IF NOT EXISTS idx_todos_couple ON todos(couple_id, is_completed ASC, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_bucket_list_couple ON bucket_list(couple_id, is_completed ASC, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_checkins_couple ON relationship_checkins(couple_id, checkin_date DESC, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(couple_id, recipient_id, created_at DESC);
  `);
}
