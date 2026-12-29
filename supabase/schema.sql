-- ============================================================================
-- OUR LITTLE UNIVERSE — SUPABASE POSTGRESQL SCHEMA, TRIGGERS, RLS & STORAGE
-- Private Sanctuary Exclusively for Two Romantic Partners
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. PROFILES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  nickname text,
  avatar_url text,
  birthday date,
  bio text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. COUPLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.couples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  together_since date NOT NULL DEFAULT CURRENT_DATE,
  anniversary_date date NOT NULL DEFAULT CURRENT_DATE,
  theme_preset text NOT NULL DEFAULT 'blush-cream',
  emblem_url text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. COUPLE MEMBERS (Strict 2-Member Limit Enforced at DB Level)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.couple_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'partner' CHECK (role IN ('creator', 'partner')),
  nickname text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (couple_id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_couple_members_one_active_space_per_user
  ON public.couple_members (user_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_couple_members_couple_active
  ON public.couple_members (couple_id)
  WHERE status = 'active';

-- Trigger function locking the couple row and enforcing max 2 active members
CREATE OR REPLACE FUNCTION public.enforce_two_member_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  active_count integer;
BEGIN
  IF NEW.status = 'active' THEN
    PERFORM 1 FROM public.couples WHERE id = NEW.couple_id FOR UPDATE;

    SELECT count(*) INTO active_count
    FROM public.couple_members
    WHERE couple_id = NEW.couple_id
      AND status = 'active'
      AND id <> NEW.id;

    IF active_count >= 2 THEN
      RAISE EXCEPTION 'COUPLE_FULL: A couple space can only have two active partners.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_two_member_limit ON public.couple_members;
CREATE TRIGGER trg_enforce_two_member_limit
  BEFORE INSERT OR UPDATE ON public.couple_members
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_two_member_limit();

-- ----------------------------------------------------------------------------
-- 4. INVITATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (char_length(code) BETWEEN 6 AND 24),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  max_uses integer NOT NULL DEFAULT 1 CHECK (max_uses = 1),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0 AND used_count <= 1),
  used_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  used_at timestamptz,
  is_revoked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invitations_code ON public.invitations (code);
CREATE INDEX IF NOT EXISTS idx_invitations_couple_id ON public.invitations (couple_id);

-- ----------------------------------------------------------------------------
-- 5. MESSAGES, REACTIONS & READ RECEIPTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '',
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'photo', 'sticker')),
  media_path text,
  sticker_id text,
  reply_to_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_couple_created ON public.messages (couple_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_message_reactions_msg ON public.message_reactions (message_id);

CREATE TABLE IF NOT EXISTS public.message_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_reads_msg ON public.message_reads (message_id);

-- ----------------------------------------------------------------------------
-- 6. COUPLE PHOTOS (OUR MEMORIES)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.couple_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  caption text DEFAULT '',
  album text NOT NULL DEFAULT 'Everyday' CHECK (album IN ('Everyday', 'Dates', 'Trips', 'Milestones')),
  taken_on date,
  is_favorite boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_couple_photos_couple ON public.couple_photos (couple_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. LOVE LETTERS & SECRET NOTES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.love_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'just_because' CHECK (category IN ('open_when', 'anniversary', 'birthday', 'just_because')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  open_when_condition text,
  content text NOT NULL CHECK (char_length(content) >= 1),
  unlock_at timestamptz,
  is_opened boolean NOT NULL DEFAULT false,
  opened_at timestamptz,
  seal_color text NOT NULL DEFAULT 'rose',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_love_letters_couple ON public.love_letters (couple_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.secret_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  content text NOT NULL CHECK (char_length(content) >= 1),
  is_pinned boolean NOT NULL DEFAULT false,
  reveal_after timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_secret_notes_couple ON public.secret_notes (couple_id, is_pinned DESC, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. BIRTHDAY REMINDERS & ANNIVERSARY EVENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.birthday_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  person_name text NOT NULL CHECK (char_length(person_name) BETWEEN 1 AND 80),
  birth_date date NOT NULL,
  notes text DEFAULT '',
  gift_ideas text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_birthday_reminders_couple ON public.birthday_reminders (couple_id);

CREATE TABLE IF NOT EXISTS public.anniversary_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  event_date date NOT NULL,
  event_type text NOT NULL DEFAULT 'date_night' CHECK (event_type IN ('anniversary', 'date_night', 'trip', 'milestone', 'reminder')),
  description text DEFAULT '',
  location text DEFAULT '',
  recurring_yearly boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_anniversary_events_couple ON public.anniversary_events (couple_id, event_date ASC);

-- ----------------------------------------------------------------------------
-- 9. SHARED TO-DO LIST & COUPLE BUCKET LIST
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.todos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  category text NOT NULL DEFAULT 'Together' CHECK (category IN ('Together', 'Home', 'Date Night', 'Errands', 'Gifts')),
  due_date date,
  is_completed boolean NOT NULL DEFAULT false,
  completed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_todos_couple ON public.todos (couple_id, is_completed ASC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.bucket_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text DEFAULT '',
  category text NOT NULL DEFAULT 'Adventures' CHECK (category IN ('Adventures', 'Travel', 'Home', 'Food', 'Milestones')),
  target_season text DEFAULT '',
  is_completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  memory_note text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bucket_list_couple ON public.bucket_list (couple_id, is_completed ASC, created_at DESC);

-- ----------------------------------------------------------------------------
-- 10. RELATIONSHIP CHECK-INS, MOODS, PRESENCE, SETTINGS & NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.relationship_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  checkin_date date NOT NULL DEFAULT CURRENT_DATE,
  connection_score integer NOT NULL CHECK (connection_score BETWEEN 1 AND 10),
  gratitude_note text NOT NULL DEFAULT '',
  needs_note text NOT NULL DEFAULT '',
  highlight text NOT NULL DEFAULT '',
  love_language text NOT NULL DEFAULT 'Quality Time',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_checkins_couple ON public.relationship_checkins (couple_id, checkin_date DESC);

CREATE TABLE IF NOT EXISTS public.couple_moods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mood_key text NOT NULL,
  mood_label text NOT NULL,
  note text DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (couple_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.user_presence (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  couple_id uuid REFERENCES public.couples(id) ON DELETE SET NULL,
  is_online boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  current_page text DEFAULT 'dashboard',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme_preset text NOT NULL DEFAULT 'blush-cream',
  dark_mode boolean NOT NULL DEFAULT false,
  notifications_enabled boolean NOT NULL DEFAULT true,
  sound_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  couple_id uuid NOT NULL REFERENCES public.couples(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('virtual_hug', 'miss_you', 'love_letter', 'mood_update', 'online_together', 'reminder', 'system')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications (recipient_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 11. HELPER SECURITY FUNCTIONS & SERVER-SIDE PAIRING RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_couple_member(target_couple_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.couple_members cm
    WHERE cm.couple_id = target_couple_id
      AND cm.user_id = auth.uid()
      AND cm.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.shares_couple_with(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT target_user_id = auth.uid() OR EXISTS (
    SELECT 1
    FROM public.couple_members a
    JOIN public.couple_members b ON a.couple_id = b.couple_id
    WHERE a.user_id = auth.uid()
      AND b.user_id = target_user_id
      AND a.status = 'active'
      AND b.status = 'active'
  );
$$;

-- Create couple space + creator membership + initial invite code atomically
CREATE OR REPLACE FUNCTION public.create_couple_space(
  space_name text,
  start_date date,
  anniv_date date,
  chosen_theme text DEFAULT 'blush-cream'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id uuid := auth.uid();
  new_couple_id uuid;
  invite_code text;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF EXISTS (SELECT 1 FROM public.couple_members WHERE user_id = caller_id AND status = 'active') THEN
    RAISE EXCEPTION 'You are already in an active couple space.';
  END IF;

  INSERT INTO public.couples (name, together_since, anniversary_date, theme_preset, created_by)
  VALUES (trim(space_name), start_date, anniv_date, chosen_theme, caller_id)
  RETURNING id INTO new_couple_id;

  INSERT INTO public.couple_members (couple_id, user_id, role, status)
  VALUES (new_couple_id, caller_id, 'creator', 'active');

  invite_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 5, 4));

  INSERT INTO public.invitations (couple_id, code, created_by, expires_at)
  VALUES (new_couple_id, invite_code, caller_id, now() + interval '7 days');

  UPDATE public.user_presence SET couple_id = new_couple_id WHERE user_id = caller_id;

  RETURN jsonb_build_object('couple_id', new_couple_id, 'invite_code', invite_code);
END;
$$;

-- Join couple space via invite code with server-side validation & 2-member lock
CREATE OR REPLACE FUNCTION public.join_couple_with_invite(invite_code_input text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id uuid := auth.uid();
  inv_record public.invitations%ROWTYPE;
  active_members integer;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF EXISTS (SELECT 1 FROM public.couple_members WHERE user_id = caller_id AND status = 'active') THEN
    RAISE EXCEPTION 'You already belong to a couple space.';
  END IF;

  SELECT * INTO inv_record
  FROM public.invitations
  WHERE replace(upper(code), '-', '') = replace(upper(trim(invite_code_input)), '-', '')
    AND is_revoked = false
    AND used_count < max_uses
    AND expires_at > now()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid, expired, or already-used invitation code.';
  END IF;

  PERFORM 1 FROM public.couples WHERE id = inv_record.couple_id FOR UPDATE;

  SELECT count(*) INTO active_members
  FROM public.couple_members
  WHERE couple_id = inv_record.couple_id AND status = 'active';

  IF active_members >= 2 THEN
    RAISE EXCEPTION 'This couple space already has two partners.';
  END IF;

  INSERT INTO public.couple_members (couple_id, user_id, role, status)
  VALUES (inv_record.couple_id, caller_id, 'partner', 'active')
  ON CONFLICT (couple_id, user_id)
  DO UPDATE SET status = 'active', joined_at = now();

  UPDATE public.invitations
  SET used_count = 1, used_by = caller_id, used_at = now()
  WHERE id = inv_record.id;

  UPDATE public.user_presence SET couple_id = inv_record.couple_id WHERE user_id = caller_id;

  RETURN jsonb_build_object('couple_id', inv_record.couple_id);
END;
$$;

-- Safely leave / unpair from couple space
CREATE OR REPLACE FUNCTION public.leave_couple_space()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id uuid := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.couple_members
  SET status = 'left'
  WHERE user_id = caller_id AND status = 'active';

  UPDATE public.user_presence
  SET couple_id = NULL
  WHERE user_id = caller_id;
END;
$$;

-- Permanently delete caller's account and all associated data (transfers couple ownership if active partner remains)
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  caller_id uuid := auth.uid();
  c_rec record;
  other_active_id uuid;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  FOR c_rec IN
    SELECT DISTINCT c.id, c.created_by
    FROM public.couples c
    LEFT JOIN public.couple_members cm ON cm.couple_id = c.id
    WHERE c.created_by = caller_id OR cm.user_id = caller_id
  LOOP
    SELECT cm.user_id INTO other_active_id
    FROM public.couple_members cm
    WHERE cm.couple_id = c_rec.id
      AND cm.status = 'active'
      AND cm.user_id <> caller_id
    ORDER BY cm.joined_at ASC
    LIMIT 1;

    IF other_active_id IS NOT NULL THEN
      IF c_rec.created_by = caller_id THEN
        UPDATE public.couples SET created_by = other_active_id WHERE id = c_rec.id;
      END IF;
      DELETE FROM public.messages WHERE couple_id = c_rec.id AND sender_id = caller_id;
      DELETE FROM public.couple_photos WHERE couple_id = c_rec.id AND uploaded_by = caller_id;
      DELETE FROM public.love_letters WHERE couple_id = c_rec.id AND author_id = caller_id;
      DELETE FROM public.secret_notes WHERE couple_id = c_rec.id AND author_id = caller_id;
      DELETE FROM public.birthday_reminders WHERE couple_id = c_rec.id AND created_by = caller_id;
      DELETE FROM public.anniversary_events WHERE couple_id = c_rec.id AND created_by = caller_id;
      DELETE FROM public.todos WHERE couple_id = c_rec.id AND created_by = caller_id;
      DELETE FROM public.bucket_list WHERE couple_id = c_rec.id AND created_by = caller_id;
      DELETE FROM public.relationship_checkins WHERE couple_id = c_rec.id AND user_id = caller_id;
      DELETE FROM public.couple_moods WHERE couple_id = c_rec.id AND user_id = caller_id;
      DELETE FROM public.invitations WHERE couple_id = c_rec.id AND created_by = caller_id;
      DELETE FROM public.notifications WHERE couple_id = c_rec.id AND (sender_id = caller_id OR recipient_id = caller_id);
      DELETE FROM public.couple_members WHERE couple_id = c_rec.id AND user_id = caller_id;
    ELSE
      DELETE FROM public.couples WHERE id = c_rec.id;
    END IF;
  END LOOP;

  DELETE FROM public.notifications WHERE sender_id = caller_id OR recipient_id = caller_id;
  DELETE FROM public.profiles WHERE id = caller_id;
  DELETE FROM auth.users WHERE id = caller_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. ROW LEVEL SECURITY (RLS) ON EVERY PRIVATE TABLE
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.couples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.couple_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.couple_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.love_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.secret_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.birthday_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anniversary_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.todos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bucket_list ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relationship_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.couple_moods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Profiles: read self or active partner, update self only
DROP POLICY IF EXISTS "profiles_select_own_or_partner" ON public.profiles;
CREATE POLICY "profiles_select_own_or_partner" ON public.profiles
  FOR SELECT USING (public.shares_couple_with(id));
DROP POLICY IF EXISTS "profiles_insert_self" ON public.profiles;
CREATE POLICY "profiles_insert_self" ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS "profiles_update_self" ON public.profiles;
CREATE POLICY "profiles_update_self" ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS "profiles_delete_self" ON public.profiles;
CREATE POLICY "profiles_delete_self" ON public.profiles
  FOR DELETE USING (id = auth.uid());

-- Couples: only active members can view or update their couple
DROP POLICY IF EXISTS "couples_select_member" ON public.couples;
CREATE POLICY "couples_select_member" ON public.couples
  FOR SELECT USING (public.is_couple_member(id));
DROP POLICY IF EXISTS "couples_update_member" ON public.couples;
CREATE POLICY "couples_update_member" ON public.couples
  FOR UPDATE USING (public.is_couple_member(id)) WITH CHECK (public.is_couple_member(id));

-- Couple members: read members of own couple
DROP POLICY IF EXISTS "couple_members_select_member" ON public.couple_members;
CREATE POLICY "couple_members_select_member" ON public.couple_members
  FOR SELECT USING (public.is_couple_member(couple_id) OR user_id = auth.uid());
DROP POLICY IF EXISTS "couple_members_update_self" ON public.couple_members;
CREATE POLICY "couple_members_update_self" ON public.couple_members
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Invitations: only couple members can view/create/revoke invites for their couple
DROP POLICY IF EXISTS "invitations_all_member" ON public.invitations;
CREATE POLICY "invitations_all_member" ON public.invitations
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id) AND created_by = auth.uid());

-- Messages, reactions, reads
DROP POLICY IF EXISTS "messages_select_member" ON public.messages;
CREATE POLICY "messages_select_member" ON public.messages
  FOR SELECT USING (public.is_couple_member(couple_id));
DROP POLICY IF EXISTS "messages_insert_member" ON public.messages;
CREATE POLICY "messages_insert_member" ON public.messages
  FOR INSERT WITH CHECK (public.is_couple_member(couple_id) AND sender_id = auth.uid());
DROP POLICY IF EXISTS "messages_delete_sender" ON public.messages;
CREATE POLICY "messages_delete_sender" ON public.messages
  FOR DELETE USING (public.is_couple_member(couple_id) AND sender_id = auth.uid());

DROP POLICY IF EXISTS "reactions_all_member" ON public.message_reactions;
CREATE POLICY "reactions_all_member" ON public.message_reactions
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id) AND user_id = auth.uid());

DROP POLICY IF EXISTS "reads_all_member" ON public.message_reads;
CREATE POLICY "reads_all_member" ON public.message_reads
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id) AND user_id = auth.uid());

-- Couple photos
DROP POLICY IF EXISTS "photos_select_member" ON public.couple_photos;
CREATE POLICY "photos_select_member" ON public.couple_photos
  FOR SELECT USING (public.is_couple_member(couple_id));
DROP POLICY IF EXISTS "photos_insert_member" ON public.couple_photos;
CREATE POLICY "photos_insert_member" ON public.couple_photos
  FOR INSERT WITH CHECK (public.is_couple_member(couple_id) AND uploaded_by = auth.uid());
DROP POLICY IF EXISTS "photos_update_member" ON public.couple_photos;
CREATE POLICY "photos_update_member" ON public.couple_photos
  FOR UPDATE USING (public.is_couple_member(couple_id)) WITH CHECK (public.is_couple_member(couple_id));
DROP POLICY IF EXISTS "photos_delete_member" ON public.couple_photos;
CREATE POLICY "photos_delete_member" ON public.couple_photos
  FOR DELETE USING (public.is_couple_member(couple_id));

-- Love letters & secret notes
DROP POLICY IF EXISTS "letters_all_member" ON public.love_letters;
CREATE POLICY "letters_all_member" ON public.love_letters
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id));

DROP POLICY IF EXISTS "notes_all_member" ON public.secret_notes;
CREATE POLICY "notes_all_member" ON public.secret_notes
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id));

-- Birthdays, anniversaries, todos, bucket list, check-ins, moods
DROP POLICY IF EXISTS "birthdays_all_member" ON public.birthday_reminders;
CREATE POLICY "birthdays_all_member" ON public.birthday_reminders
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id));

DROP POLICY IF EXISTS "events_all_member" ON public.anniversary_events;
CREATE POLICY "events_all_member" ON public.anniversary_events
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id));

DROP POLICY IF EXISTS "todos_all_member" ON public.todos;
CREATE POLICY "todos_all_member" ON public.todos
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id));

DROP POLICY IF EXISTS "bucket_all_member" ON public.bucket_list;
CREATE POLICY "bucket_all_member" ON public.bucket_list
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id));

DROP POLICY IF EXISTS "checkins_all_member" ON public.relationship_checkins;
CREATE POLICY "checkins_all_member" ON public.relationship_checkins
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id) AND user_id = auth.uid());

DROP POLICY IF EXISTS "moods_all_member" ON public.couple_moods;
CREATE POLICY "moods_all_member" ON public.couple_moods
  FOR ALL USING (public.is_couple_member(couple_id))
  WITH CHECK (public.is_couple_member(couple_id) AND user_id = auth.uid());

-- Presence, settings, notifications
DROP POLICY IF EXISTS "presence_select_partner" ON public.user_presence;
CREATE POLICY "presence_select_partner" ON public.user_presence
  FOR SELECT USING (public.shares_couple_with(user_id));
DROP POLICY IF EXISTS "presence_upsert_self" ON public.user_presence;
CREATE POLICY "presence_upsert_self" ON public.user_presence
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "settings_self" ON public.user_settings;
CREATE POLICY "settings_self" ON public.user_settings
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "notifications_select_recipient" ON public.notifications;
CREATE POLICY "notifications_select_recipient" ON public.notifications
  FOR SELECT USING (recipient_id = auth.uid() AND public.is_couple_member(couple_id));
DROP POLICY IF EXISTS "notifications_insert_member" ON public.notifications;
CREATE POLICY "notifications_insert_member" ON public.notifications
  FOR INSERT WITH CHECK (public.is_couple_member(couple_id) AND sender_id = auth.uid());
DROP POLICY IF EXISTS "notifications_update_recipient" ON public.notifications;
CREATE POLICY "notifications_update_recipient" ON public.notifications
  FOR UPDATE USING (recipient_id = auth.uid()) WITH CHECK (recipient_id = auth.uid());
DROP POLICY IF EXISTS "notifications_delete_recipient" ON public.notifications;
CREATE POLICY "notifications_delete_recipient" ON public.notifications
  FOR DELETE USING (recipient_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 13. PRIVATE STORAGE BUCKET & STORAGE POLICIES
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'couple-media',
  'couple-media',
  false,
  8388608,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "couple_media_read" ON storage.objects;
CREATE POLICY "couple_media_read" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'couple-media'
    AND EXISTS (
      SELECT 1 FROM public.couple_members cm
      WHERE cm.user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.couple_id::text = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "couple_media_insert" ON storage.objects;
CREATE POLICY "couple_media_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'couple-media'
    AND EXISTS (
      SELECT 1 FROM public.couple_members cm
      WHERE cm.user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.couple_id::text = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "couple_media_delete" ON storage.objects;
CREATE POLICY "couple_media_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'couple-media'
    AND EXISTS (
      SELECT 1 FROM public.couple_members cm
      WHERE cm.user_id = auth.uid()
        AND cm.status = 'active'
        AND cm.couple_id::text = (storage.foldername(name))[1]
    )
  );

-- ----------------------------------------------------------------------------
-- 14. REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'messages',
    'message_reactions',
    'message_reads',
    'couple_photos',
    'love_letters',
    'secret_notes',
    'birthday_reminders',
    'anniversary_events',
    'todos',
    'bucket_list',
    'relationship_checkins',
    'couple_moods',
    'user_presence',
    'notifications',
    'couple_members'
  ]
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END $$;
