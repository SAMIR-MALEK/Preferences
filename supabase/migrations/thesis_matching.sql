-- ═══════════════════════════════════════════════════════════════════════════
-- اختيار عناوين المذكرات: «المذكرة» (فريق الطلبة) تطلب عناوين، والأستاذ يقبل أو يرفض
-- يُنفَّذ مرة واحدة في Supabase SQL Editor. لا يغيّر أي جدول قائم.
--   • مفتاح رئيسي (المشرف العام فقط): ما دام مطفأ لا يرى الطلبة ولا الأساتذة شيئا،
--     وكل دوال الطلبة والأساتذة ترفض العمل. رئيسا القسمين يضبطان الإعدادات مسبقا.
--   • الفريق: يضيف الطالب زملاءه من نفس التخصص باسم المستخدم وكلمة السر في Moodle.
--   • الطلبات: من الحد الأدنى إلى الأقصى، بلا ترتيب، طلب قائم واحد لكل أستاذ،
--     لا سحب إلا بعد مهلة دون رد، وملء الخانات الفارغة في أي وقت خلال الدورة.
--   • القبول: يُسقط طلبات الفريق الأخرى، والطلبات الأخرى على العنوان، وعناوين الأستاذ إن بلغ حده.
--   • الدورات: رئيس القسم يفتح دورة جديدة بتاريخين؛ يدخلها من بقي بلا مذكرة، والعناوين المتبقية فقط.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.tm_switch (
  academic_year text primary key,
  enabled       boolean not null default false,
  updated_at    timestamptz not null default now()
);

create table if not exists public.tm_settings (
  department    text not null,                         -- 'عام' | 'خاص'
  academic_year text not null default '2026-2027',
  team_min      int  not null default 2,
  team_max      int  not null default 3,
  req_min       int  not null default 1,
  req_max       int  not null default 5,
  prof_cap      int  not null default 5,
  wait_days     int  not null default 3,
  round         int  not null default 1,
  opens_on      date,                                  -- بداية الدورة الحالية (بتوقيت الجزائر)
  closes_on     date,                                  -- آخر يوم فيها
  updated_by    uuid,
  updated_at    timestamptz not null default now(),
  primary key (department, academic_year),
  check (team_min >= 1 and team_max >= team_min and team_max <= 5),
  check (req_min >= 1 and req_max >= req_min and req_max <= 10),
  check (prof_cap between 1 and 30 and wait_days between 1 and 30)
);

create table if not exists public.tm_prof_caps (            -- استثناء: حد خاص لأستاذ
  professor_id  uuid not null,
  academic_year text not null default '2026-2027',
  cap           int  not null check (cap between 0 and 30),
  primary key (professor_id, academic_year)
);

create sequence if not exists public.tm_team_no;

create table if not exists public.tm_teams (
  id            uuid primary key default gen_random_uuid(),
  no            int  not null default nextval('public.tm_team_no'),
  academic_year text not null default '2026-2027',
  level_id      uuid not null,
  proposal_id   uuid unique,                               -- العنوان المقبول: فريق واحد لكل عنوان
  won_at        timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists public.tm_members (
  team_id       uuid not null references public.tm_teams(id) on delete cascade,
  student_id    uuid not null,
  academic_year text not null default '2026-2027',
  joined_at     timestamptz not null default now(),
  primary key (student_id, academic_year)                  -- الطالب في فريق واحد
);
create index if not exists tm_members_team on public.tm_members(team_id);

create table if not exists public.tm_solo (                 -- استثناء: مذكرة فردية
  student_id    uuid not null,
  academic_year text not null default '2026-2027',
  granted_by    uuid,
  granted_at    timestamptz not null default now(),
  primary key (student_id, academic_year)
);

create table if not exists public.tm_requests (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.tm_teams(id) on delete cascade,
  proposal_id uuid not null,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'refused', 'gone', 'withdrawn')),
  round       int  not null default 1,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid
);
create unique index if not exists tm_req_one_pending on public.tm_requests(team_id, proposal_id) where status = 'pending';
create index if not exists tm_req_prop on public.tm_requests(proposal_id) where status = 'pending';
create index if not exists tm_req_team on public.tm_requests(team_id);

create table if not exists public.tm_log (
  id      bigserial primary key,
  team_id uuid,
  action  text not null,
  detail  text,
  at      timestamptz not null default now()
);

alter table public.tm_switch    enable row level security;
alter table public.tm_settings  enable row level security;
alter table public.tm_prof_caps enable row level security;
alter table public.tm_teams     enable row level security;
alter table public.tm_members   enable row level security;
alter table public.tm_solo      enable row level security;
alter table public.tm_requests  enable row level security;
alter table public.tm_log       enable row level security;
revoke all on public.tm_switch, public.tm_settings, public.tm_prof_caps, public.tm_teams, public.tm_members,
              public.tm_solo, public.tm_requests, public.tm_log from anon, authenticated;
revoke all on sequence public.tm_team_no from anon, authenticated;

-- ── أدوات ───────────────────────────────────────────────────────────────────
create or replace function public.tm_year() returns text language sql immutable as $$ select '2026-2027'::text $$;
create or replace function public.tm_today() returns date language sql stable as $$ select (now() at time zone 'Africa/Algiers')::date $$;

create or replace function public.tm_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from tm_switch where academic_year = tm_year()), false);
$$;

create or replace function public.tm_is_super() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and role = 'super_admin' and coalesce(is_active, true));
$$;

-- «ماستر 2 قانون الأعمال» في جدول الطلبة = «ماستر 2 قانون أعمال» في المستويات
create or replace function public.tm_norm(t text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(coalesce(t, ''), '(^|\s)ال', '\1', 'g'), '\s+', ' ', 'g'));
$$;

create or replace function public.tm_student(p_bac text, p_year int) returns uuid
language sql stable security definer set search_path = public as $$
  select id from students where trim(mat_bac) = trim(coalesce(p_bac, '')) and annee_bac = p_year limit 1;
$$;

create or replace function public.tm_student_level(p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from students s
    join levels l on l.name_ar like 'ماستر 2%' and tm_norm(l.name_ar) = tm_norm(s.specialite)
   where s.id = p_student limit 1;
$$;

create or replace function public.tm_valid(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(coalesce((select sit_ins from students where id = p_student), '')) like 'valid%';
$$;

create or replace function public.tm_sname(p_student uuid) returns text
language sql stable security definer set search_path = public as $$
  select trim(coalesce(last_name, '') || ' ' || coalesce(first_name, '')) from students where id = p_student;
$$;

create or replace function public.tm_pname(p_prof uuid) returns text
language sql stable security definer set search_path = public as $$
  select trim(coalesce(last_name, '') || ' ' || coalesce(first_name, '')) from professors where id = p_prof;
$$;

create or replace function public.tm_level_dept(p_level uuid) returns text
language sql stable security definer set search_path = public as $$
  select department from levels where id = p_level;
$$;

-- مستوى العنوان (التخصص)
create or replace function public.tm_prop_level(p_prop uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from thesis_proposals p join levels l on l.id::text = coalesce(p.level_id::text, p.speciality::text)
   where p.id = p_prop;
$$;

-- إعدادات القسم (بالقيم الافتراضية إن لم تُضبط)
create or replace function public.tm_cfg(p_dept text) returns public.tm_settings
language plpgsql stable security definer set search_path = public as $$
declare r tm_settings;
begin
  select * into r from tm_settings where department = p_dept and academic_year = tm_year();
  if not found then
    r.department := p_dept; r.academic_year := tm_year();
    r.team_min := 2; r.team_max := 3; r.req_min := 1; r.req_max := 5;
    r.prof_cap := 5; r.wait_days := 3; r.round := 1;
  end if;
  return r;
end; $$;

create or replace function public.tm_open(p_dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select c.opens_on is not null and tm_today() >= c.opens_on and (c.closes_on is null or tm_today() <= c.closes_on)
    from tm_cfg(p_dept) c;
$$;

-- عدد فرق الأستاذ، وحده الأقصى
create or replace function public.tm_prof_count(p_prof uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from tm_teams t join thesis_proposals p on p.id = t.proposal_id
   where p.professor_id = p_prof and t.academic_year = tm_year();
$$;

create or replace function public.tm_cap(p_prof uuid, p_dept text) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select cap from tm_prof_caps where professor_id = p_prof and academic_year = tm_year()),
                  (select prof_cap from tm_cfg(p_dept)));
$$;

create or replace function public.tm_full(p_prof uuid, p_dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select tm_prof_count(p_prof) >= tm_cap(p_prof, p_dept);
$$;

create or replace function public.tm_team_of(p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select team_id from tm_members where student_id = p_student and academic_year = tm_year();
$$;

create or replace function public.tm_is_solo(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tm_solo where student_id = p_student and academic_year = tm_year());
$$;

-- الفريق جاهز للطلب: الحد الأدنى، أو طالب وحده بإذن مذكرة فردية
create or replace function public.tm_ready(p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with m as (select student_id from tm_members where team_id = p_team),
       t as (select level_id from tm_teams where id = p_team)
  select (select count(*) from m) >= (select team_min from tm_cfg(tm_level_dept((select level_id from t))))
      or ((select count(*) from m) = 1 and tm_is_solo((select student_id from m limit 1)));
$$;

-- العناوين المقبولة لتخصص، مع حالتها
create or replace function public.tm_titles(p_level uuid)
returns table (id uuid, title_ar text, title_fr text, official_no int, professor_id uuid, prof_name text,
               taken boolean, prof_full boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.title_ar, p.title_fr, p.official_no, p.professor_id, tm_pname(p.professor_id),
         exists (select 1 from tm_teams t where t.proposal_id = p.id),
         tm_full(p.professor_id, tm_level_dept(p_level))
    from thesis_proposals p
   where coalesce(p.level_id::text, p.speciality::text) = p_level::text
     and (p.academic_year = tm_year() or p.academic_year is null)
     and p.status = 'مقبول';
$$;

-- ═══ الطالب (فضاء الطالب: رقم البكالوريا وسنتها) ═══════════════════════════

create or replace function public.tm_student_view(p_bac text, p_year int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s uuid; v_lvl uuid; v_dept text; c tm_settings; v_team uuid; t tm_teams;
begin
  if not tm_on() then return jsonb_build_object('enabled', false); end if;
  v_s := tm_student(p_bac, p_year);
  if v_s is null then return jsonb_build_object('enabled', true, 'eligible', false); end if;
  v_lvl := tm_student_level(v_s);
  if v_lvl is null or not tm_valid(v_s) then return jsonb_build_object('enabled', true, 'eligible', false); end if;
  v_dept := tm_level_dept(v_lvl);
  c := tm_cfg(v_dept);
  v_team := tm_team_of(v_s);
  if v_team is not null then select * into t from tm_teams where id = v_team; end if;

  return jsonb_build_object(
    'enabled', true, 'eligible', true, 'me', v_s,
    'level', (select name_ar from levels where id = v_lvl),
    'solo', tm_is_solo(v_s),
    'settings', jsonb_build_object('team_min', c.team_min, 'team_max', c.team_max, 'req_min', c.req_min,
                  'req_max', c.req_max, 'wait_days', c.wait_days, 'round', c.round,
                  'opens_on', c.opens_on, 'closes_on', c.closes_on, 'open', tm_open(v_dept)),
    'team', case when v_team is null then null else jsonb_build_object(
        'id', t.id, 'no', t.no, 'ready', tm_ready(t.id),
        'sent', exists (select 1 from tm_requests where team_id = t.id),
        'members', (select jsonb_agg(jsonb_build_object('id', m.student_id, 'name', tm_sname(m.student_id),
                       'me', m.student_id = v_s) order by m.joined_at) from tm_members m where m.team_id = t.id),
        'won', case when t.proposal_id is null then null else
               (select jsonb_build_object('id', p.id, 'title_ar', p.title_ar, 'title_fr', p.title_fr,
                       'official_no', p.official_no, 'prof_name', tm_pname(p.professor_id))
                  from thesis_proposals p where p.id = t.proposal_id) end,
        'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'proposal_id', r.proposal_id,
                       'title_ar', p.title_ar, 'official_no', p.official_no, 'prof_id', p.professor_id,
                       'prof_name', tm_pname(p.professor_id), 'status', r.status, 'round', r.round,
                       'days', (tm_today() - (r.created_at at time zone 'Africa/Algiers')::date),
                       'can_withdraw', r.status = 'pending' and r.created_at <= now() - make_interval(days => c.wait_days))
                     order by (r.status = 'pending') desc, r.created_at desc)
                  from tm_requests r join thesis_proposals p on p.id = r.proposal_id
                 where r.team_id = t.id), '[]'::jsonb)) end,
    'titles', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title_ar', x.title_ar, 'title_fr', x.title_fr,
                   'official_no', x.official_no, 'prof_id', x.professor_id, 'prof_name', x.prof_name)
                 order by x.official_no nulls last, x.prof_name, x.title_ar)
              from tm_titles(v_lvl) x where not x.taken and not x.prof_full), '[]'::jsonb)
  );
end; $$;

-- إضافة زميل: اسم المستخدم (أو البريد) وكلمة السر في Moodle
create or replace function public.tm_team_add(p_bac text, p_year int, p_user text, p_pw text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text := moodle_client_ip(); v_s uuid; v_lvl uuid; v_dept text; c tm_settings;
        v_team uuid; v_mate uuid; v_n int;
begin
  if not tm_on() then return jsonb_build_object('status', 'off'); end if;
  if moodle_is_limited(v_ip) then return jsonb_build_object('status', 'limited'); end if;
  v_s := tm_student(p_bac, p_year);
  v_lvl := tm_student_level(v_s);
  if v_s is null or v_lvl is null or not tm_valid(v_s) then return jsonb_build_object('status', 'not_eligible'); end if;
  v_dept := tm_level_dept(v_lvl);
  c := tm_cfg(v_dept);
  if c.closes_on is not null and tm_today() > c.closes_on then return jsonb_build_object('status', 'closed'); end if;

  v_team := tm_team_of(v_s);
  if v_team is not null then
    perform 1 from tm_teams where id = v_team for update;
    if exists (select 1 from tm_requests where team_id = v_team)
       or exists (select 1 from tm_teams where id = v_team and proposal_id is not null) then
      return jsonb_build_object('status', 'locked');
    end if;
  end if;

  select a.student_id into v_mate
    from student_moodle_accounts a cross join lateral jsonb_each_text(to_jsonb(a)) kv
   where (kv.key ilike '%user%' or kv.key ilike '%mail%')
     and lower(trim(kv.value)) = lower(trim(coalesce(p_user, '')))
     and a.moodle_password = coalesce(p_pw, '')
   limit 1;
  if v_mate is null then
    insert into moodle_access_log (action, ip) values ('fail', v_ip);
    return jsonb_build_object('status', 'bad_credentials');
  end if;
  if v_mate = v_s then return jsonb_build_object('status', 'self'); end if;
  if tm_student_level(v_mate) is distinct from v_lvl then return jsonb_build_object('status', 'other_level'); end if;
  if not tm_valid(v_mate) then return jsonb_build_object('status', 'not_validated'); end if;
  if tm_team_of(v_mate) is not null then return jsonb_build_object('status', 'has_team'); end if;

  if v_team is null then
    insert into tm_teams (level_id) values (v_lvl) returning id into v_team;
    insert into tm_members (team_id, student_id) values (v_team, v_s);
  end if;
  select count(*) into v_n from tm_members where team_id = v_team;
  if v_n >= c.team_max then return jsonb_build_object('status', 'full'); end if;

  insert into tm_members (team_id, student_id) values (v_team, v_mate);
  insert into tm_log (team_id, action, detail) values (v_team, 'join', tm_sname(v_mate) || ' — أضافه ' || tm_sname(v_s));
  return jsonb_build_object('status', 'ok', 'name', tm_sname(v_mate));
exception when unique_violation then
  return jsonb_build_object('status', 'has_team');
end; $$;

-- إزالة عضو (أو الانسحاب) قبل أي طلب
create or replace function public.tm_team_remove(p_bac text, p_year int, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_s uuid := tm_student(p_bac, p_year); v_team uuid;
begin
  if not tm_on() then raise exception 'الخدمة غير مفعّلة'; end if;
  v_team := tm_team_of(v_s);
  if v_team is null or tm_team_of(p_student) is distinct from v_team then raise exception 'الطالب ليس في فريقك'; end if;
  perform 1 from tm_teams where id = v_team for update;
  if exists (select 1 from tm_requests where team_id = v_team) then raise exception 'لا يمكن تغيير الفريق بعد إرسال الطلبات'; end if;
  delete from tm_members where team_id = v_team and student_id = p_student;
  insert into tm_log (team_id, action, detail) values (v_team, 'leave', tm_sname(p_student) || ' — بفعل ' || tm_sname(v_s));
  if not exists (select 1 from tm_members where team_id = v_team) then delete from tm_teams where id = v_team; end if;
end; $$;

-- إرسال طلبات (أول إرسال بالحد الأدنى، ثم ملء الخانات الفارغة)
create or replace function public.tm_send(p_bac text, p_year int, p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare v_s uuid := tm_student(p_bac, p_year); v_lvl uuid; v_dept text; c tm_settings; v_team uuid;
        v_ids uuid[]; v_id uuid; v_pending int; p record; v_profs uuid[] := '{}';
begin
  if not tm_on() then raise exception 'الخدمة غير مفعّلة'; end if;
  v_lvl := tm_student_level(v_s);
  if v_s is null or v_lvl is null or not tm_valid(v_s) then raise exception 'غير مسموح'; end if;
  v_dept := tm_level_dept(v_lvl);
  c := tm_cfg(v_dept);
  if not tm_open(v_dept) then raise exception 'الطلبات غير مفتوحة حاليا'; end if;

  v_team := tm_team_of(v_s);
  if v_team is null and tm_is_solo(v_s) then          -- مذكرة فردية: فريق من طالب واحد
    insert into tm_teams (level_id) values (v_lvl) returning id into v_team;
    insert into tm_members (team_id, student_id) values (v_team, v_s);
  end if;
  if v_team is null then raise exception 'كوّن فريقك أولا'; end if;
  perform 1 from tm_teams where id = v_team for update;
  if exists (select 1 from tm_teams where id = v_team and proposal_id is not null) then raise exception 'لكم مذكرة'; end if;
  if not tm_ready(v_team) then raise exception 'الفريق لم يكتمل (الحد الأدنى %)', c.team_min; end if;

  select array_agg(distinct x) into v_ids from unnest(p_ids) x;
  if v_ids is null then raise exception 'لم تختر أي عنوان'; end if;
  if not exists (select 1 from tm_requests where team_id = v_team) and array_length(v_ids, 1) < c.req_min then
    raise exception 'اختر % عناوين على الأقل', c.req_min;
  end if;
  select count(*) into v_pending from tm_requests where team_id = v_team and status = 'pending';
  if v_pending + array_length(v_ids, 1) > c.req_max then
    raise exception 'الحد الأقصى % طلبات قائمة', c.req_max;
  end if;
  select coalesce(array_agg(pr.professor_id), '{}') into v_profs
    from tm_requests r join thesis_proposals pr on pr.id = r.proposal_id
   where r.team_id = v_team and r.status = 'pending';

  foreach v_id in array v_ids loop
    select x.* into p from tm_titles(v_lvl) x where x.id = v_id;
    if not found then raise exception 'عنوان غير متاح لتخصصك'; end if;
    if p.taken or p.prof_full then raise exception 'العنوان «%» لم يعد متاحا', p.title_ar; end if;
    if p.professor_id = any(v_profs) then raise exception 'لا يمكن طلب عنوانين لنفس الأستاذ (%)', p.prof_name; end if;
    v_profs := v_profs || p.professor_id;
    insert into tm_requests (team_id, proposal_id, round) values (v_team, v_id, c.round);
  end loop;
  insert into tm_log (team_id, action, detail) values (v_team, 'send', array_length(v_ids, 1) || ' طلبات — ' || tm_sname(v_s));
  return array_length(v_ids, 1);
end; $$;

-- سحب طلب بعد المهلة دون رد
create or replace function public.tm_withdraw(p_bac text, p_year int, p_req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_s uuid := tm_student(p_bac, p_year); v_team uuid; c tm_settings;
begin
  if not tm_on() then raise exception 'الخدمة غير مفعّلة'; end if;
  v_team := tm_team_of(v_s);
  c := tm_cfg(tm_level_dept(tm_student_level(v_s)));
  update tm_requests set status = 'withdrawn', decided_at = now()
   where id = p_req and team_id = v_team and status = 'pending'
     and created_at <= now() - make_interval(days => c.wait_days);
  if not found then raise exception 'لا يمكن سحب هذا الطلب الآن'; end if;
  insert into tm_log (team_id, action, detail) values (v_team, 'withdraw', p_req::text);
end; $$;

-- ═══ الأستاذ ════════════════════════════════════════════════════════════════

create or replace function public.tm_prof_view() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := tc_me();
begin
  if not tm_on() then return jsonb_build_object('enabled', false); end if;
  if v_me is null then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'enabled', true,
    'count', tm_prof_count(v_me),
    'cap', (select min(tm_cap(v_me, l.department)) from thesis_proposals p
              join levels l on l.id::text = coalesce(p.level_id::text, p.speciality::text)
             where p.professor_id = v_me and p.status = 'مقبول'),
    'titles', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title_ar', p.title_ar, 'official_no', p.official_no, 'spec', l.name_ar,
        'team', (select jsonb_build_object('no', t.no, 'members',
                    (select jsonb_agg(tm_sname(m.student_id) order by m.joined_at) from tm_members m where m.team_id = t.id))
                   from tm_teams t where t.proposal_id = p.id),
        'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'team_no', t.no,
                    'members', (select jsonb_agg(tm_sname(m.student_id) order by m.joined_at) from tm_members m where m.team_id = t.id),
                    'days', (tm_today() - (r.created_at at time zone 'Africa/Algiers')::date)) order by r.created_at)
                   from tm_requests r join tm_teams t on t.id = r.team_id
                  where r.proposal_id = p.id and r.status = 'pending'), '[]'::jsonb))
        order by p.official_no nulls last, p.title_ar)
      from thesis_proposals p join levels l on l.id::text = coalesce(p.level_id::text, p.speciality::text)
     where p.professor_id = v_me and p.status = 'مقبول'
       and (p.academic_year = tm_year() or p.academic_year is null)), '[]'::jsonb)
  );
end; $$;

-- قبول أو رفض. «STALE» = تغيّر الوضع منذ فتح الصفحة (تعرض الواجهة: خطأ، يجب تحديث الصفحة)
create or replace function public.tm_decide(p_req uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := tc_me(); r record; v_dept text;
begin
  if not tm_on() then raise exception 'الخدمة غير مفعّلة'; end if;
  if v_me is null then raise exception 'غير مصرح'; end if;
  select q.id, q.team_id, q.proposal_id, q.status, p.professor_id into r
    from tm_requests q join thesis_proposals p on p.id = q.proposal_id
   where q.id = p_req for update of q;
  if not found or r.professor_id <> v_me then raise exception 'غير مصرح'; end if;
  if r.status <> 'pending' then raise exception 'STALE'; end if;
  perform 1 from tm_teams where id = r.team_id for update;
  if exists (select 1 from tm_teams where id = r.team_id and proposal_id is not null) then raise exception 'STALE'; end if;

  if not p_accept then
    update tm_requests set status = 'refused', decided_at = now(), decided_by = v_me where id = p_req;
    insert into tm_log (team_id, action, detail) values (r.team_id, 'refused', r.proposal_id::text);
    return;
  end if;

  v_dept := tm_level_dept(tm_prop_level(r.proposal_id));
  if exists (select 1 from tm_teams where proposal_id = r.proposal_id) then raise exception 'STALE'; end if;
  if tm_full(v_me, v_dept) then raise exception 'بلغت الحد الأقصى لعدد الفرق'; end if;

  update tm_teams set proposal_id = r.proposal_id, won_at = now() where id = r.team_id;
  update tm_requests set status = 'accepted', decided_at = now(), decided_by = v_me where id = p_req;
  -- تسقط: طلبات الفريق الأخرى، والطلبات الأخرى على العنوان
  update tm_requests set status = 'gone', decided_at = now()
   where status = 'pending' and id <> p_req and (team_id = r.team_id or proposal_id = r.proposal_id);
  -- وإن بلغ الأستاذ حده: كل الطلبات على عناوينه الأخرى
  if tm_full(v_me, v_dept) then
    update tm_requests q set status = 'gone', decided_at = now()
      from thesis_proposals p
     where p.id = q.proposal_id and p.professor_id = v_me and q.status = 'pending';
  end if;
  insert into tm_log (team_id, action, detail) values (r.team_id, 'accepted', r.proposal_id::text);
exception when unique_violation then
  raise exception 'STALE';
end; $$;

-- ═══ رئيس القسم والإدارة ════════════════════════════════════════════════════

create or replace function public.tm_switch_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', tm_on(), 'is_super', tm_is_super());
$$;

create or replace function public.tm_switch_set(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tm_is_super() then raise exception 'هذا الإجراء للمشرف العام فقط'; end if;
  insert into tm_switch (academic_year, enabled, updated_at) values (tm_year(), p_on, now())
  on conflict (academic_year) do update set enabled = excluded.enabled, updated_at = now();
end; $$;

create or replace function public.tm_admin_get(p_dept text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c tm_settings;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  c := tm_cfg(p_dept);
  return (
    with lv as (select id, name_ar from levels where department = p_dept and name_ar like 'ماستر 2%'),
         st as (select s.id, tm_sname(s.id) as name, l.name_ar as level, tm_team_of(s.id) as team_id, tm_is_solo(s.id) as solo
                  from students s join lv l on tm_norm(l.name_ar) = tm_norm(s.specialite)
                 where lower(coalesce(s.sit_ins, '')) like 'valid%'),
         tt as (select t.* from tm_teams t join lv on lv.id = t.level_id where t.academic_year = tm_year()),
         ti as (select x.*, lv.name_ar as level from lv cross join lateral tm_titles(lv.id) x),
         pend as (select r.*, p.professor_id from tm_requests r join tt on tt.id = r.team_id
                    join thesis_proposals p on p.id = r.proposal_id where r.status = 'pending')
    select jsonb_build_object(
      'enabled', tm_on(), 'is_super', tm_is_super(), 'today', tm_today(),
      'settings', to_jsonb(c) - 'updated_by' || jsonb_build_object('open', tm_open(p_dept)),
      'stats', jsonb_build_object(
        'students', (select count(*) from st),
        'no_team', (select count(*) from st where team_id is null and not solo),
        'teams', (select count(*) from tt),
        'teams_won', (select count(*) from tt where proposal_id is not null),
        'titles', (select count(*) from ti),
        'taken', (select count(*) from ti where taken),
        'available', (select count(*) from ti where not taken and not prof_full),
        'pending', (select count(*) from pend)),
      'alone', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'level', level, 'solo', solo)
                                order by level, name)
                           from st where team_id is null), '[]'::jsonb),
      'profs', coalesce((select jsonb_agg(jsonb_build_object('id', q.professor_id, 'name', q.prof_name,
                           'count', tm_prof_count(q.professor_id), 'cap', tm_cap(q.professor_id, p_dept),
                           'custom', exists (select 1 from tm_prof_caps k where k.professor_id = q.professor_id and k.academic_year = tm_year()),
                           'titles', q.n) order by q.prof_name)
                           from (select professor_id, prof_name, count(*) n from ti group by 1, 2) q), '[]'::jsonb),
      'late', coalesce((select jsonb_agg(jsonb_build_object('name', tm_pname(professor_id), 'n', n) order by n desc)
                          from (select professor_id, count(*) n from pend
                                 where created_at <= now() - make_interval(days => c.wait_days) group by 1) z), '[]'::jsonb),
      'stuck', coalesce((select jsonb_agg(jsonb_build_object('no', t.no,
                    'members', (select jsonb_agg(tm_sname(m.student_id) order by m.joined_at) from tm_members m where m.team_id = t.id),
                    'refused', (select jsonb_agg(distinct tm_pname(p.professor_id)) from tm_requests r
                                  join thesis_proposals p on p.id = r.proposal_id where r.team_id = t.id and r.status = 'refused'),
                    'pending', (select count(*) from tm_requests r where r.team_id = t.id and r.status = 'pending')) order by t.no)
                  from tt t where t.proposal_id is null
                   and exists (select 1 from tm_requests r where r.team_id = t.id and r.status = 'refused')), '[]'::jsonb)
    )
  );
end; $$;

create or replace function public.tm_admin_set(p_dept text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c tm_settings := tm_cfg(p_dept); v_me uuid;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  select coalesce((select id from admins where user_id = auth.uid() limit 1), tc_me()) into v_me;
  insert into tm_settings (department, academic_year, team_min, team_max, req_min, req_max, prof_cap, wait_days,
                           round, opens_on, closes_on, updated_by, updated_at)
  values (p_dept, tm_year(),
          coalesce((p->>'team_min')::int, c.team_min), coalesce((p->>'team_max')::int, c.team_max),
          coalesce((p->>'req_min')::int, c.req_min),   coalesce((p->>'req_max')::int, c.req_max),
          coalesce((p->>'prof_cap')::int, c.prof_cap), coalesce((p->>'wait_days')::int, c.wait_days),
          c.round,
          case when p ? 'opens_on'  then nullif(p->>'opens_on', '')::date  else c.opens_on end,
          case when p ? 'closes_on' then nullif(p->>'closes_on', '')::date else c.closes_on end,
          v_me, now())
  on conflict (department, academic_year) do update set
    team_min = excluded.team_min, team_max = excluded.team_max, req_min = excluded.req_min, req_max = excluded.req_max,
    prof_cap = excluded.prof_cap, wait_days = excluded.wait_days, opens_on = excluded.opens_on,
    closes_on = excluded.closes_on, updated_by = excluded.updated_by, updated_at = now();
end; $$;

-- دورة جديدة: رقم الدورة + 1 وتاريخان جديدان
create or replace function public.tm_admin_round(p_dept text, p_opens date, p_closes date) returns int
language plpgsql security definer set search_path = public as $$
declare c tm_settings := tm_cfg(p_dept);
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if p_opens is null or p_closes is null or p_closes < p_opens then raise exception 'تاريخان غير صحيحين'; end if;
  insert into tm_settings (department, academic_year, team_min, team_max, req_min, req_max, prof_cap, wait_days, round, opens_on, closes_on)
  values (p_dept, tm_year(), c.team_min, c.team_max, c.req_min, c.req_max, c.prof_cap, c.wait_days, c.round + 1, p_opens, p_closes)
  on conflict (department, academic_year) do update set round = tm_settings.round + 1,
    opens_on = excluded.opens_on, closes_on = excluded.closes_on, updated_at = now();
  return c.round + 1;
end; $$;

-- حد خاص لأستاذ (null = إلغاء الاستثناء)
create or replace function public.tm_admin_cap(p_dept text, p_prof uuid, p_cap int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if p_cap is null then
    delete from tm_prof_caps where professor_id = p_prof and academic_year = tm_year();
  else
    insert into tm_prof_caps (professor_id, academic_year, cap) values (p_prof, tm_year(), p_cap)
    on conflict (professor_id, academic_year) do update set cap = excluded.cap;
  end if;
end; $$;

-- مذكرة فردية (استثناء)
create or replace function public.tm_admin_solo(p_dept text, p_student uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if tm_level_dept(tm_student_level(p_student)) is distinct from p_dept then raise exception 'الطالب ليس من قسمك'; end if;
  if p_on then
    insert into tm_solo (student_id, granted_by) values (p_student, coalesce((select id from admins where user_id = auth.uid() limit 1), tc_me()))
    on conflict do nothing;
  else
    delete from tm_solo where student_id = p_student and academic_year = tm_year();
  end if;
end; $$;

-- ── الصلاحيات ───────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'tm\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- فضاء الطالب (بلا حساب)
  foreach f in array array['tm_student_view(text,integer)', 'tm_team_add(text,integer,text,text)',
                           'tm_team_remove(text,integer,uuid)', 'tm_send(text,integer,uuid[])',
                           'tm_withdraw(text,integer,uuid)'] loop
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  -- الأساتذة والإدارة
  foreach f in array array['tm_prof_view()', 'tm_decide(uuid,boolean)', 'tm_switch_get()', 'tm_switch_set(boolean)',
                           'tm_admin_get(text)', 'tm_admin_set(text,jsonb)', 'tm_admin_round(text,date,date)',
                           'tm_admin_cap(text,uuid,integer)', 'tm_admin_solo(text,uuid,boolean)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

select 'thesis_matching ok' as status,
  (select count(*) from thesis_proposals where status = 'مقبول') as accepted_titles,
  (select count(*) from students s where s.specialite like 'ماستر 2%' and tm_student_level(s.id) is null) as unmatched_m2_students;
