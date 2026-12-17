-- ============================================================================
-- Shifts SRP - PT | Supabase Complete Schema, RLS, Storage & Thursday 09:00 Cron
-- ============================================================================
-- Exécutez ce script une seule fois dans : Supabase Dashboard -> SQL Editor

-- 1. Helper: verify current user belongs to our 4-agent team
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  agent_id text unique not null,
  display_name text not null,
  role text not null default 'agent' check (role in ('admin', 'agent')),
  email text unique not null,
  color text not null default '#046A38',
  initials text not null default 'AG',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create or replace function public.is_team_member()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid()
  );
$$;

create or replace function public.is_team_admin()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

drop policy if exists "Team can view profiles" on public.profiles;
create policy "Team can view profiles" on public.profiles
  for select using (public.is_team_member());

-- 2. Absences table (managed by Admin)
create table if not exists public.absences (
  absence_date date primary key,
  absent_agents jsonb not null default '[]'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

alter table public.absences enable row level security;

drop policy if exists "Team can read absences" on public.absences;
create policy "Team can read absences" on public.absences
  for select using (public.is_team_member());

drop policy if exists "Admin can manage absences" on public.absences;
create policy "Admin can manage absences" on public.absences
  for all using (public.is_team_admin())
  with check (public.is_team_admin());

-- 3. Friday Draws table (Al Joumoaa + anti-last-consecutive-slot rule)
create table if not exists public.friday_draws (
  friday_date date primary key,
  joumoaa_agent text not null,
  avoided_last_slot_agent text,
  slot_order jsonb not null,
  generated_at timestamptz not null default now(),
  locked boolean not null default true
);

alter table public.friday_draws enable row level security;

drop policy if exists "Team can read friday draws" on public.friday_draws;
create policy "Team can read friday draws" on public.friday_draws
  for select using (public.is_team_member());

drop policy if exists "Admin can upsert friday draws" on public.friday_draws;
create policy "Admin can upsert friday draws" on public.friday_draws
  for all using (public.is_team_admin())
  with check (public.is_team_admin());

-- Seed historical reference Friday (11/12/2026: Rabie = Al Joumoaa, Badr = last lunch break slot)
insert into public.friday_draws (friday_date, joumoaa_agent, avoided_last_slot_agent, slot_order, locked)
values ('2026-12-11', 'rabie', 'rabie', '["rabie", "mouhssine", "abdelmajid", "badr"]'::jsonb, true)
on conflict (friday_date) do update set
  joumoaa_agent = excluded.joumoaa_agent,
  slot_order = excluded.slot_order;

-- 4. Atomic Friday Draw generator (called by Thursday 09:00 Cron OR first client after Thu 09:00)
create or replace function public.generate_friday_draw_if_needed(p_friday_date date)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_existing jsonb;
  v_now_ma timestamp;
  v_unlock_ma timestamp;
  v_cycle text[] := array['rabie', 'badr', 'abdelmajid', 'mouhssine'];
  v_anchor date := date '2026-12-11';
  v_diff_weeks int;
  v_idx int;
  v_joumoaa text;
  v_absent text[] := '{}';
  v_prev_friday date := p_friday_date - 7;
  v_prev_order jsonb;
  v_prev_absent text[] := '{}';
  v_prev_present text[] := '{}';
  v_avoid_last text := null;
  v_remaining text[] := '{}';
  v_eligible_last text[] := '{}';
  v_chosen_last text;
  v_middle text[] := '{}';
  v_absent_others text[] := '{}';
  v_final_order text[];
  v_item text;
begin
  -- Return existing draw if already locked
  select to_jsonb(fd) into v_existing
  from public.friday_draws fd
  where fd.friday_date = p_friday_date;

  if v_existing is not null then
    return v_existing;
  end if;

  -- Verify Thursday 09:00 Africa/Casablanca has been reached
  v_now_ma := now() at time zone 'Africa/Casablanca';
  v_unlock_ma := ((p_friday_date - 1)::timestamp + time '09:00:00');
  if v_now_ma < v_unlock_ma then
    return null;
  end if;

  -- Load absences for p_friday_date
  select coalesce(array(select jsonb_array_elements_text(absent_agents)), '{}')
  into v_absent
  from public.absences
  where absence_date = p_friday_date;

  -- Determine Al Joumoaa agent from 4-week rotation anchored at 2026-12-11 (Rabie)
  v_diff_weeks := ((p_friday_date - v_anchor) / 7);
  v_idx := (((v_diff_weeks % 4) + 4) % 4) + 1; -- 1-based PG array
  v_joumoaa := v_cycle[v_idx];

  -- If Al Joumoaa agent is absent, pick next present in rotation
  if v_joumoaa = any(v_absent) then
    for i in 1..4 loop
      v_item := v_cycle[(((v_idx - 1 + i) % 4) + 1)];
      if not (v_item = any(v_absent)) then
        v_joumoaa := v_item;
        exit;
      end if;
    end loop;
  end if;

  -- Find who actually had the last slot on previous Friday
  select slot_order into v_prev_order
  from public.friday_draws
  where friday_date = v_prev_friday;

  if v_prev_order is not null then
    select coalesce(array(select jsonb_array_elements_text(absent_agents)), '{}')
    into v_prev_absent
    from public.absences
    where absence_date = v_prev_friday;

    for v_item in select jsonb_array_elements_text(v_prev_order) loop
      if not (v_item = any(v_prev_absent)) then
        v_prev_present := array_append(v_prev_present, v_item);
      end if;
    end loop;

    if array_length(v_prev_present, 1) >= 1 then
      v_avoid_last := v_prev_present[array_length(v_prev_present, 1)];
    end if;
  end if;

  -- Build remaining present pool
  foreach v_item in array v_cycle loop
    if v_item <> v_joumoaa then
      if v_item = any(v_absent) then
        v_absent_others := array_append(v_absent_others, v_item);
      else
        v_remaining := array_append(v_remaining, v_item);
      end if;
    end if;
  end loop;

  if array_length(v_remaining, 1) is null or array_length(v_remaining, 1) <= 1 then
    v_final_order := array[v_joumoaa] || v_remaining || v_absent_others;
  else
    foreach v_item in array v_remaining loop
      if v_avoid_last is null or v_item <> v_avoid_last then
        v_eligible_last := array_append(v_eligible_last, v_item);
      end if;
    end loop;

    if array_length(v_eligible_last, 1) is null then
      v_eligible_last := v_remaining;
    end if;

    select x into v_chosen_last
    from unnest(v_eligible_last) as x
    order by random()
    limit 1;

    select coalesce(array_agg(x order by random()), '{}')
    into v_middle
    from unnest(v_remaining) as x
    where x <> v_chosen_last;

    v_final_order := array[v_joumoaa] || v_middle || array[v_chosen_last] || v_absent_others;
  end if;

  insert into public.friday_draws (friday_date, joumoaa_agent, avoided_last_slot_agent, slot_order, locked)
  values (p_friday_date, v_joumoaa, v_avoid_last, to_jsonb(v_final_order), true)
  on conflict (friday_date) do nothing;

  select to_jsonb(fd) into v_existing
  from public.friday_draws fd
  where fd.friday_date = p_friday_date;

  return v_existing;
end;
$$;

-- 5. Private Chat Messages
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id text not null check (sender_id in ('rabie', 'badr', 'mouhssine', 'abdelmajid')),
  body text not null default '',
  reply_to_id uuid,
  reply_preview text,
  attachments jsonb not null default '[]'::jsonb,
  reactions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.chat_messages enable row level security;

drop policy if exists "Team can read chat" on public.chat_messages;
create policy "Team can read chat" on public.chat_messages
  for select using (public.is_team_member());

drop policy if exists "Team can send chat" on public.chat_messages;
create policy "Team can send chat" on public.chat_messages
  for insert with check (
    public.is_team_member()
    and sender_id = (select agent_id from public.profiles where id = auth.uid())
  );

drop policy if exists "Team can update reactions" on public.chat_messages;
create policy "Team can update reactions" on public.chat_messages
  for update using (public.is_team_member())
  with check (public.is_team_member());

-- 6. Crossword Progress & Leaderboard
create table if not exists public.crossword_progress (
  agent_id text primary key check (agent_id in ('rabie', 'badr', 'mouhssine', 'abdelmajid')),
  solved_puzzles jsonb not null default '[]'::jsonb,
  puzzle_states jsonb not null default '{}'::jsonb,
  words_solved int not null default 0,
  score int not null default 0,
  highest_level int not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.crossword_progress enable row level security;

drop policy if exists "Team can read scores" on public.crossword_progress;
create policy "Team can read scores" on public.crossword_progress
  for select using (public.is_team_member());

drop policy if exists "Agent updates own score" on public.crossword_progress;
create policy "Agent updates own score" on public.crossword_progress
  for all using (
    public.is_team_member()
    and agent_id = (select agent_id from public.profiles where id = auth.uid())
  )
  with check (
    public.is_team_member()
    and agent_id = (select agent_id from public.profiles where id = auth.uid())
  );

-- 7. Private Storage Bucket for Chat Files (any file type)
insert into storage.buckets (id, name, public, file_size_limit)
values ('team-chat-files', 'team-chat-files', false, 20971520)
on conflict (id) do nothing;

drop policy if exists "Team can read chat files" on storage.objects;
create policy "Team can read chat files" on storage.objects
  for select using (bucket_id = 'team-chat-files' and public.is_team_member());

drop policy if exists "Team can upload chat files" on storage.objects;
create policy "Team can upload chat files" on storage.objects
  for insert with check (bucket_id = 'team-chat-files' and public.is_team_member());

-- 8. Enable Realtime
alter publication supabase_realtime add table public.absences;
alter publication supabase_realtime add table public.friday_draws;
alter publication supabase_realtime add table public.chat_messages;
alter publication supabase_realtime add table public.crossword_progress;

-- 9. Optional pg_cron automatic trigger every Thursday at 09:00 Africa/Casablanca
-- (Active if pg_cron extension is enabled in Database -> Extensions)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('thursday-0900-friday-draw');
    perform cron.schedule(
      'thursday-0900-friday-draw',
      '0 8,9 * * 4',
      $$select public.generate_friday_draw_if_needed(((now() at time zone 'Africa/Casablanca')::date + 1));$$
    );
  end if;
exception when others then
  null;
end $$;
