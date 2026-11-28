-- ============================================================================
-- Marry Me (marry-me-project) — Supabase Schema, RLS, and SECURITY DEFINER RPCs
-- Supabase SQL Editor에 전체 복사 후 Run 한 번만 실행하면 됩니다.
-- ============================================================================

-- 1. Tables
CREATE TABLE IF NOT EXISTS public.groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL DEFAULT 'Marry Me 클럽',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT 'Marry Me 클럽';

CREATE TABLE IF NOT EXISTS public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  name text NOT NULL,
  pin_hash text NOT NULL,
  sex text NOT NULL CHECK (sex IN ('male', 'female')),
  height_cm numeric(5,1) NOT NULL,
  start_weight numeric(5,1) NOT NULL,
  goal_weight numeric(5,1) NOT NULL,
  goal_date date NOT NULL,
  start_date date NOT NULL DEFAULT CURRENT_DATE,
  show_weight boolean NOT NULL DEFAULT false,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  device_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, name)
);

ALTER TABLE public.members ADD COLUMN IF NOT EXISTS device_id text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_device_id_unique ON public.members(device_id) WHERE device_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.member_sessions (
  token text PRIMARY KEY,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.day_logs (
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  date date NOT NULL,
  day_type text CHECK (day_type IN ('train', 'rest')),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  totals jsonb NOT NULL DEFAULT '{"kcal":0,"p":0,"c":0,"f":0}'::jsonb,
  weight numeric(5,1),
  memo text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, date)
);

CREATE TABLE IF NOT EXISTS public.cheers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  from_member uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  to_member uuid REFERENCES public.members(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (char_length(trim(text)) BETWEEN 1 AND 140),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_members_group_id ON public.members(group_id);
CREATE INDEX IF NOT EXISTS idx_sessions_member_id ON public.member_sessions(member_id);
CREATE INDEX IF NOT EXISTS idx_day_logs_member_date ON public.day_logs(member_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_cheers_group_created ON public.cheers(group_id, created_at DESC);

-- 2. Enable RLS and block all direct table access for anon / authenticated
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.day_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cheers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.groups FROM anon, authenticated;
REVOKE ALL ON TABLE public.members FROM anon, authenticated;
REVOKE ALL ON TABLE public.member_sessions FROM anon, authenticated;
REVOKE ALL ON TABLE public.day_logs FROM anon, authenticated;
REVOKE ALL ON TABLE public.cheers FROM anon, authenticated;

-- 3. Helper: serialize member safely (never exposes pin_hash)
CREATE OR REPLACE FUNCTION public._member_json(m public.members)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', m.id,
    'group_id', m.group_id,
    'name', m.name,
    'sex', m.sex,
    'height_cm', m.height_cm,
    'start_weight', m.start_weight,
    'goal_weight', m.goal_weight,
    'goal_date', m.goal_date,
    'start_date', m.start_date,
    'show_weight', m.show_weight,
    'settings', m.settings,
    'created_at', m.created_at
  );
$$;

-- 4. RPC: Create group + first member
DROP FUNCTION IF EXISTS public.rpc_create_group(text, text, text, text, numeric, numeric, numeric, date, date, boolean, jsonb, text);
CREATE OR REPLACE FUNCTION public.rpc_create_group(
  p_code text,
  p_name text,
  p_pin_hash text,
  p_sex text,
  p_height_cm numeric,
  p_start_weight numeric,
  p_goal_weight numeric,
  p_goal_date date,
  p_start_date date DEFAULT CURRENT_DATE,
  p_show_weight boolean DEFAULT false,
  p_settings jsonb DEFAULT '{}'::jsonb,
  p_club_name text DEFAULT NULL,
  p_device_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text := upper(trim(p_code));
  v_name text := trim(p_name);
  v_club_name text := COALESCE(NULLIF(trim(COALESCE(p_club_name, '')), ''), v_name || '의 클럽');
  v_device_id text := NULLIF(trim(COALESCE(p_device_id, '')), '');
  v_group public.groups;
  v_member public.members;
  v_token text;
BEGIN
  IF char_length(v_code) < 4 OR char_length(v_code) > 16 THEN
    RAISE EXCEPTION '초대 코드는 4~16자여야 해요.';
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 20 THEN
    RAISE EXCEPTION '닉네임은 1~20자여야 해요.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.members WHERE lower(name) = lower(v_name)) THEN
    RAISE EXCEPTION '이미 사용 중인 닉네임이에요. 다른 닉네임을 입력해 주세요.';
  END IF;
  IF v_device_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.members WHERE device_id = v_device_id) THEN
    RAISE EXCEPTION '이 기기에는 이미 가입된 계정이 있어요. 기존 계정으로 로그인해 주세요.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.groups WHERE code = v_code) THEN
    RAISE EXCEPTION '이미 사용 중인 초대 코드예요. 다시 시도해 주세요.';
  END IF;

  INSERT INTO public.groups (code, name)
  VALUES (v_code, left(v_club_name, 30))
  RETURNING * INTO v_group;

  INSERT INTO public.members (
    group_id, name, pin_hash, sex, height_cm,
    start_weight, goal_weight, goal_date, start_date, show_weight, settings, device_id
  )
  VALUES (
    v_group.id, v_name, p_pin_hash, p_sex, p_height_cm,
    p_start_weight, p_goal_weight, p_goal_date, COALESCE(p_start_date, CURRENT_DATE),
    COALESCE(p_show_weight, false), COALESCE(p_settings, '{}'::jsonb), v_device_id
  )
  RETURNING * INTO v_member;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.member_sessions (token, member_id) VALUES (v_token, v_member.id);

  RETURN jsonb_build_object(
    'token', v_token,
    'group', jsonb_build_object('id', v_group.id, 'code', v_group.code, 'name', v_group.name, 'created_at', v_group.created_at),
    'member', public._member_json(v_member)
  );
END;
$$;

-- 5. RPC: Join existing group by invite code
DROP FUNCTION IF EXISTS public.rpc_join_group(text, text, text, text, numeric, numeric, numeric, date, date, boolean, jsonb);
CREATE OR REPLACE FUNCTION public.rpc_join_group(
  p_code text,
  p_name text,
  p_pin_hash text,
  p_sex text,
  p_height_cm numeric,
  p_start_weight numeric,
  p_goal_weight numeric,
  p_goal_date date,
  p_start_date date DEFAULT CURRENT_DATE,
  p_show_weight boolean DEFAULT false,
  p_settings jsonb DEFAULT '{}'::jsonb,
  p_device_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text := upper(trim(p_code));
  v_name text := trim(p_name);
  v_device_id text := NULLIF(trim(COALESCE(p_device_id, '')), '');
  v_group public.groups;
  v_member public.members;
  v_token text;
BEGIN
  SELECT * INTO v_group FROM public.groups WHERE code = v_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION '존재하지 않는 참여 코드예요.';
  END IF;

  IF char_length(v_name) < 1 OR char_length(v_name) > 20 THEN
    RAISE EXCEPTION '닉네임은 1~20자여야 해요.';
  END IF;

  IF v_device_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.members WHERE device_id = v_device_id) THEN
    RAISE EXCEPTION '이 기기에는 이미 가입된 계정이 있어요. 기존 계정으로 로그인해 주세요.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.members WHERE lower(name) = lower(v_name)) THEN
    RAISE EXCEPTION '이미 사용 중인 닉네임이에요. 다른 닉네임을 입력하거나 로그인해 주세요.';
  END IF;

  INSERT INTO public.members (
    group_id, name, pin_hash, sex, height_cm,
    start_weight, goal_weight, goal_date, start_date, show_weight, settings, device_id
  )
  VALUES (
    v_group.id, v_name, p_pin_hash, p_sex, p_height_cm,
    p_start_weight, p_goal_weight, p_goal_date, COALESCE(p_start_date, CURRENT_DATE),
    COALESCE(p_show_weight, false), COALESCE(p_settings, '{}'::jsonb), v_device_id
  )
  RETURNING * INTO v_member;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.member_sessions (token, member_id) VALUES (v_token, v_member.id);

  RETURN jsonb_build_object(
    'token', v_token,
    'group', jsonb_build_object('id', v_group.id, 'code', v_group.code, 'name', v_group.name, 'created_at', v_group.created_at),
    'member', public._member_json(v_member)
  );
END;
$$;

-- 6. RPC: Login with nickname + hashed password (no join code required; auto-upgrades legacy hashes)
DROP FUNCTION IF EXISTS public.rpc_login(text, text, text);
CREATE OR REPLACE FUNCTION public.rpc_login(
  p_name text,
  p_pin_hash text,
  p_legacy_pin_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text := trim(COALESCE(p_name, ''));
  v_group public.groups;
  v_member public.members;
  v_token text;
BEGIN
  SELECT * INTO v_member
  FROM public.members
  WHERE lower(name) = lower(v_name) AND pin_hash = p_pin_hash
  LIMIT 1;

  IF NOT FOUND AND p_legacy_pin_hash IS NOT NULL THEN
    SELECT * INTO v_member
    FROM public.members
    WHERE lower(name) = lower(v_name) AND pin_hash = p_legacy_pin_hash
    LIMIT 1;

    IF FOUND THEN
      UPDATE public.members SET pin_hash = p_pin_hash WHERE id = v_member.id RETURNING * INTO v_member;
    END IF;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION '닉네임 또는 비밀번호를 확인해 주세요.';
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_member.group_id;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.member_sessions (token, member_id) VALUES (v_token, v_member.id);

  RETURN jsonb_build_object(
    'token', v_token,
    'group', jsonb_build_object('id', v_group.id, 'code', v_group.code, 'name', v_group.name, 'created_at', v_group.created_at),
    'member', public._member_json(v_member)
  );
END;
$$;

-- 7. RPC: Logout
CREATE OR REPLACE FUNCTION public.rpc_logout(p_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.member_sessions WHERE token = p_token;
  RETURN true;
END;
$$;

-- 8. RPC: Get current member profile, group, and all own day logs
CREATE OR REPLACE FUNCTION public.rpc_get_me(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.members;
  v_group public.groups;
  v_logs jsonb;
BEGIN
  SELECT m.* INTO v_member
  FROM public.member_sessions s
  JOIN public.members m ON m.id = s.member_id
  WHERE s.token = p_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_member.group_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'date', d.date,
      'day_type', d.day_type,
      'items', d.items,
      'totals', d.totals,
      'weight', d.weight,
      'memo', d.memo
    ) ORDER BY d.date DESC
  ), '[]'::jsonb)
  INTO v_logs
  FROM public.day_logs d
  WHERE d.member_id = v_member.id;

  RETURN jsonb_build_object(
    'group', jsonb_build_object('id', v_group.id, 'code', v_group.code, 'name', v_group.name, 'created_at', v_group.created_at),
    'member', public._member_json(v_member),
    'logs', v_logs
  );
END;
$$;

-- 9. RPC: Update own profile and settings
CREATE OR REPLACE FUNCTION public.rpc_update_profile(
  p_token text,
  p_sex text DEFAULT NULL,
  p_height_cm numeric DEFAULT NULL,
  p_start_weight numeric DEFAULT NULL,
  p_goal_weight numeric DEFAULT NULL,
  p_goal_date date DEFAULT NULL,
  p_start_date date DEFAULT NULL,
  p_show_weight boolean DEFAULT NULL,
  p_settings jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid;
  v_member public.members;
BEGIN
  SELECT member_id INTO v_member_id FROM public.member_sessions WHERE token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.members
  SET
    sex = COALESCE(p_sex, sex),
    height_cm = COALESCE(p_height_cm, height_cm),
    start_weight = COALESCE(p_start_weight, start_weight),
    goal_weight = COALESCE(p_goal_weight, goal_weight),
    goal_date = COALESCE(p_goal_date, goal_date),
    start_date = COALESCE(p_start_date, start_date),
    show_weight = COALESCE(p_show_weight, show_weight),
    settings = COALESCE(p_settings, settings)
  WHERE id = v_member_id
  RETURNING * INTO v_member;

  RETURN public._member_json(v_member);
END;
$$;

-- 10. RPC: Upsert own day log
CREATE OR REPLACE FUNCTION public.rpc_upsert_day_log(
  p_token text,
  p_date date,
  p_day_type text,
  p_items jsonb,
  p_totals jsonb,
  p_weight numeric DEFAULT NULL,
  p_memo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid;
  v_row public.day_logs;
BEGIN
  SELECT member_id INTO v_member_id FROM public.member_sessions WHERE token = p_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  INSERT INTO public.day_logs (member_id, date, day_type, items, totals, weight, memo, updated_at)
  VALUES (
    v_member_id,
    p_date,
    NULLIF(p_day_type, ''),
    COALESCE(p_items, '[]'::jsonb),
    COALESCE(p_totals, '{"kcal":0,"p":0,"c":0,"f":0}'::jsonb),
    p_weight,
    NULLIF(trim(COALESCE(p_memo, '')), ''),
    now()
  )
  ON CONFLICT (member_id, date) DO UPDATE SET
    day_type = EXCLUDED.day_type,
    items = EXCLUDED.items,
    totals = EXCLUDED.totals,
    weight = EXCLUDED.weight,
    memo = EXCLUDED.memo,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'date', v_row.date,
    'day_type', v_row.day_type,
    'items', v_row.items,
    'totals', v_row.totals,
    'weight', v_row.weight,
    'memo', v_row.memo
  );
END;
$$;

-- 11. RPC: Get group dashboard (privacy-safe: hides other members' weights unless show_weight = true)
CREATE OR REPLACE FUNCTION public.rpc_get_group_dashboard(
  p_token text,
  p_today date DEFAULT CURRENT_DATE
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.members;
  v_members_out jsonb := '[]'::jsonb;
  v_cheers_out jsonb := '[]'::jsonb;
  m public.members;
  v_tdee_train numeric;
  v_tdee_rest numeric;
  v_total_def numeric;
  v_est_lost_kg numeric;
  v_last_w_date date;
  v_last_w numeric;
  v_anchor_date date;
  v_anchor_w numeric;
  v_after_def numeric;
  v_est_cur_w numeric;
  v_total_to_lose numeric;
  v_progress_pct numeric;
  v_can_see_weight boolean;
  v_logs jsonb;
BEGIN
  SELECT mem.* INTO v_me
  FROM public.member_sessions s
  JOIN public.members mem ON mem.id = s.member_id
  WHERE s.token = p_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  FOR m IN
    SELECT * FROM public.members WHERE group_id = v_me.group_id ORDER BY created_at ASC
  LOOP
    v_can_see_weight := (m.id = v_me.id) OR m.show_weight;
    v_tdee_train := COALESCE((m.settings->'tdee'->>'train')::numeric, 2500);
    v_tdee_rest := COALESCE((m.settings->'tdee'->>'rest')::numeric, 2000);

    SELECT COALESCE(SUM(
      (CASE WHEN d.day_type = 'rest' THEN v_tdee_rest ELSE v_tdee_train END)
      - COALESCE((d.totals->>'kcal')::numeric, 0)
    ), 0)
    INTO v_total_def
    FROM public.day_logs d
    WHERE d.member_id = m.id
      AND d.date < p_today
      AND jsonb_array_length(COALESCE(d.items, '[]'::jsonb)) > 0;

    v_est_lost_kg := ROUND((v_total_def / 7700.0)::numeric, 2);

    SELECT d.date, d.weight INTO v_last_w_date, v_last_w
    FROM public.day_logs d
    WHERE d.member_id = m.id AND d.weight IS NOT NULL
    ORDER BY d.date DESC
    LIMIT 1;

    IF v_last_w IS NOT NULL THEN
      v_anchor_date := v_last_w_date;
      v_anchor_w := v_last_w;
    ELSE
      v_anchor_date := DATE '1900-01-01';
      v_anchor_w := m.start_weight;
    END IF;

    SELECT COALESCE(SUM(
      (CASE WHEN d.day_type = 'rest' THEN v_tdee_rest ELSE v_tdee_train END)
      - COALESCE((d.totals->>'kcal')::numeric, 0)
    ), 0)
    INTO v_after_def
    FROM public.day_logs d
    WHERE d.member_id = m.id
      AND d.date < p_today
      AND d.date > v_anchor_date
      AND jsonb_array_length(COALESCE(d.items, '[]'::jsonb)) > 0;

    v_est_cur_w := v_anchor_w - (v_after_def / 7700.0);
    v_total_to_lose := m.start_weight - m.goal_weight;
    IF v_total_to_lose > 0 THEN
      v_progress_pct := LEAST(100, GREATEST(0, ROUND(((m.start_weight - v_est_cur_w) / v_total_to_lose * 100.0)::numeric, 1)));
    ELSIF v_total_to_lose < 0 THEN
      v_progress_pct := LEAST(100, GREATEST(0, ROUND(((v_est_cur_w - m.start_weight) / ABS(v_total_to_lose) * 100.0)::numeric, 1)));
    ELSE
      v_progress_pct := 0;
    END IF;

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'date', d.date,
        'day_type', d.day_type,
        'items', d.items,
        'totals', d.totals,
        'weight', CASE WHEN v_can_see_weight THEN d.weight ELSE NULL END,
        'memo', d.memo
      ) ORDER BY d.date DESC
    ), '[]'::jsonb)
    INTO v_logs
    FROM (
      SELECT * FROM public.day_logs
      WHERE member_id = m.id
      ORDER BY date DESC
      LIMIT 60
    ) d;

    v_members_out := v_members_out || jsonb_build_array(
      jsonb_build_object(
        'id', m.id,
        'name', COALESCE(NULLIF(trim(m.settings->>'nickname'), ''), m.name),
        'is_me', (m.id = v_me.id),
        'show_weight', m.show_weight,
        'start_date', m.start_date,
        'goal_date', m.goal_date,
        'start_weight', CASE WHEN v_can_see_weight THEN m.start_weight ELSE NULL END,
        'goal_weight', CASE WHEN v_can_see_weight THEN m.goal_weight ELSE NULL END,
        'est_current_weight', CASE WHEN v_can_see_weight THEN ROUND(v_est_cur_w::numeric, 1) ELSE NULL END,
        'est_lost_kg', v_est_lost_kg,
        'progress_pct', v_progress_pct,
        'goal_mode', CASE WHEN m.goal_weight > m.start_weight THEN 'bulk' ELSE 'cut' END,
        'targets', COALESCE(m.settings->'targets', '{}'::jsonb),
        'tdee', COALESCE(m.settings->'tdee', '{}'::jsonb),
        'logs', v_logs
      )
    );
  END LOOP;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'from_member', c.from_member,
      'from_name', COALESCE(NULLIF(trim(fm.settings->>'nickname'), ''), fm.name),
      'to_member', c.to_member,
      'to_name', CASE WHEN tm.id IS NOT NULL THEN COALESCE(NULLIF(trim(tm.settings->>'nickname'), ''), tm.name) ELSE NULL END,
      'text', c.text,
      'created_at', c.created_at
    ) ORDER BY c.created_at DESC
  ), '[]'::jsonb)
  INTO v_cheers_out
  FROM (
    SELECT * FROM public.cheers
    WHERE group_id = v_me.group_id
      AND (to_member IS NULL OR to_member = v_me.id OR from_member = v_me.id)
    ORDER BY created_at DESC
    LIMIT 30
  ) c
  JOIN public.members fm ON fm.id = c.from_member
  LEFT JOIN public.members tm ON tm.id = c.to_member;

  RETURN jsonb_build_object(
    'members', v_members_out,
    'cheers', v_cheers_out
  );
END;
$$;

-- 12. RPC: Send cheer
CREATE OR REPLACE FUNCTION public.rpc_send_cheer(
  p_token text,
  p_to_member uuid,
  p_text text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.members;
  v_clean text := trim(COALESCE(p_text, ''));
  v_row public.cheers;
  v_to_name text := NULL;
BEGIN
  SELECT mem.* INTO v_me
  FROM public.member_sessions s
  JOIN public.members mem ON mem.id = s.member_id
  WHERE s.token = p_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF char_length(v_clean) < 1 OR char_length(v_clean) > 140 THEN
    RAISE EXCEPTION '응원 메시지는 1~140자로 입력해 주세요.';
  END IF;

  IF p_to_member IS NOT NULL THEN
    SELECT COALESCE(NULLIF(trim(settings->>'nickname'), ''), name) INTO v_to_name FROM public.members WHERE id = p_to_member AND group_id = v_me.group_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION '같은 그룹 멤버에게만 응원을 보낼 수 있어요.';
    END IF;
  END IF;

  INSERT INTO public.cheers (group_id, from_member, to_member, text)
  VALUES (v_me.group_id, v_me.id, p_to_member, v_clean)
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'from_member', v_row.from_member,
    'from_name', COALESCE(NULLIF(trim(v_me.settings->>'nickname'), ''), v_me.name),
    'to_member', v_row.to_member,
    'to_name', v_to_name,
    'text', v_row.text,
    'created_at', v_row.created_at
  );
END;
$$;

-- 12b. RPC: Public hot clubs leaderboard for landing page (never exposes invite codes or personal weights)
CREATE OR REPLACE FUNCTION public.rpc_get_hot_clubs(
  p_limit int DEFAULT 5,
  p_today date DEFAULT CURRENT_DATE
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH club_stats AS (
    SELECT
      g.id,
      g.name AS club_name,
      COUNT(DISTINCT m.id) AS member_count,
      COUNT(DISTINCT CASE
        WHEN d.date >= p_today - 6 AND d.date <= p_today AND jsonb_array_length(COALESCE(d.items, '[]'::jsonb)) > 0
        THEN (d.member_id::text || ':' || d.date::text)
      END) AS week_logs,
      COALESCE(SUM(CASE
        WHEN d.date < p_today AND jsonb_array_length(COALESCE(d.items, '[]'::jsonb)) > 0 THEN
          (CASE WHEN d.day_type = 'rest'
            THEN COALESCE((m.settings->'tdee'->>'rest')::numeric, 2000)
            ELSE COALESCE((m.settings->'tdee'->>'train')::numeric, 2500)
          END) - COALESCE((d.totals->>'kcal')::numeric, 0)
        ELSE 0
      END), 0) AS total_def
    FROM public.groups g
    LEFT JOIN public.members m ON m.group_id = g.id
    LEFT JOIN public.day_logs d ON d.member_id = m.id
    GROUP BY g.id, g.name
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'club_name', club_name,
      'member_count', member_count,
      'week_logs', week_logs,
      'total_lost_kg', ROUND((total_def / 7700.0)::numeric, 2)
    )
    ORDER BY week_logs DESC, total_def DESC, member_count DESC
  ), '[]'::jsonb)
  FROM (
    SELECT * FROM club_stats
    WHERE member_count > 0
    ORDER BY week_logs DESC, total_def DESC, member_count DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 5), 1), 10)
  ) top_clubs;
$$;

-- 12c. RPC: Switch / join another club later (preserves all existing day_logs)
DROP FUNCTION IF EXISTS public.rpc_switch_group(text, text, text, text);
CREATE OR REPLACE FUNCTION public.rpc_switch_group(
  p_token text,
  p_new_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.members;
  v_old_group_id uuid;
  v_new_code text := upper(trim(COALESCE(p_new_code, '')));
  v_new_group public.groups;
BEGIN
  SELECT mem.* INTO v_me
  FROM public.member_sessions s
  JOIN public.members mem ON mem.id = s.member_id
  WHERE s.token = p_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT * INTO v_new_group FROM public.groups WHERE code = v_new_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION '존재하지 않는 참여 코드예요.';
  END IF;

  IF v_new_group.id = v_me.group_id THEN
    RAISE EXCEPTION '이미 참여 중인 클럽이에요.';
  END IF;

  v_old_group_id := v_me.group_id;

  UPDATE public.members
  SET group_id = v_new_group.id
  WHERE id = v_me.id
  RETURNING * INTO v_me;

  -- Remove old solo group if no members remain
  IF NOT EXISTS (SELECT 1 FROM public.members WHERE group_id = v_old_group_id) THEN
    DELETE FROM public.groups WHERE id = v_old_group_id;
  END IF;

  RETURN jsonb_build_object(
    'group', jsonb_build_object('id', v_new_group.id, 'code', v_new_group.code, 'name', v_new_group.name, 'created_at', v_new_group.created_at),
    'member', public._member_json(v_me)
  );
END;
$$;

-- 12d. RPC: Permanently delete own account and cascade all logs/sessions/cheers
DROP FUNCTION IF EXISTS public.rpc_delete_me(text, text, text);
CREATE OR REPLACE FUNCTION public.rpc_delete_me(
  p_token text,
  p_pin_hash text,
  p_legacy_pin_hash text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.members;
  v_group_id uuid;
BEGIN
  SELECT mem.* INTO v_me
  FROM public.member_sessions s
  JOIN public.members mem ON mem.id = s.member_id
  WHERE s.token = p_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_me.pin_hash <> p_pin_hash AND (p_legacy_pin_hash IS NULL OR v_me.pin_hash <> p_legacy_pin_hash) THEN
    RAISE EXCEPTION '비밀번호가 일치하지 않아요.';
  END IF;

  v_group_id := v_me.group_id;

  DELETE FROM public.members WHERE id = v_me.id;

  IF NOT EXISTS (SELECT 1 FROM public.members WHERE group_id = v_group_id) THEN
    DELETE FROM public.groups WHERE id = v_group_id;
  END IF;

  RETURN true;
END;
$$;

-- 12e. RPC: Bind current device to an account that has no device yet (older accounts)
CREATE OR REPLACE FUNCTION public.rpc_bind_device(p_token text, p_device_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid;
  v_device text := NULLIF(trim(COALESCE(p_device_id, '')), '');
BEGIN
  IF v_device IS NULL THEN RETURN false; END IF;
  SELECT member_id INTO v_member_id FROM public.member_sessions WHERE token = p_token;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.members WHERE device_id = v_device AND id <> v_member_id) THEN
    RETURN false;
  END IF;
  UPDATE public.members SET device_id = v_device WHERE id = v_member_id AND device_id IS NULL;
  RETURN true;
END;
$$;

-- 12f. RPC: Find nickname registered on this device
CREATE OR REPLACE FUNCTION public.rpc_find_account(p_device_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
  v_device text := NULLIF(trim(COALESCE(p_device_id, '')), '');
BEGIN
  IF v_device IS NULL OR length(v_device) < 16 THEN
    RAISE EXCEPTION '이 휴대폰으로 가입된 계정을 찾지 못했어요.';
  END IF;
  SELECT name INTO v_name FROM public.members WHERE device_id = v_device LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION '이 휴대폰으로 가입된 계정을 찾지 못했어요.';
  END IF;
  RETURN jsonb_build_object('name', v_name);
END;
$$;

-- 12g. RPC: Reset password from the registered device
CREATE OR REPLACE FUNCTION public.rpc_reset_pin(p_device_id text, p_new_pin_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.members;
  v_device text := NULLIF(trim(COALESCE(p_device_id, '')), '');
BEGIN
  IF v_device IS NULL OR length(v_device) < 16 OR COALESCE(length(p_new_pin_hash), 0) < 32 THEN
    RAISE EXCEPTION '잘못된 요청이에요.';
  END IF;
  SELECT * INTO v_member FROM public.members WHERE device_id = v_device LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION '이 휴대폰으로 가입된 계정을 찾지 못했어요.';
  END IF;
  UPDATE public.members SET pin_hash = p_new_pin_hash WHERE id = v_member.id;
  DELETE FROM public.member_sessions WHERE member_id = v_member.id;
  RETURN jsonb_build_object('name', v_member.name);
END;
$$;

-- 13. Grant execute permissions to anon & authenticated
GRANT EXECUTE ON FUNCTION public.rpc_bind_device(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_find_account(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reset_pin(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_group(text, text, text, text, numeric, numeric, numeric, date, date, boolean, jsonb, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_hot_clubs(int, date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_join_group(text, text, text, text, numeric, numeric, numeric, date, date, boolean, jsonb, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_switch_group(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_delete_me(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_login(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_logout(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_me(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_update_profile(text, text, numeric, numeric, numeric, date, date, boolean, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_day_log(text, date, text, jsonb, jsonb, numeric, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_group_dashboard(text, date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_send_cheer(text, uuid, text) TO anon, authenticated;
