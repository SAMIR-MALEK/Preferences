-- ═══════════════════════════════════════════════════════════════════════════
-- مشاريع القرار 1275 (مؤسسة ناشئة / براءة اختراع) — تسيّرها حاضنة الأعمال
-- يُنفَّذ بعد thesis_matching.sql. رئيس القسم يضيف المشروع وطلبته من الكلية.
--   • طالب المشروع يخرج من اختيار العناوين كليا (ومن فريقه العادي إن كان فيه، في أي وقت).
--   • إن خرج كل أعضاء فريق عادي، يُحذف الفريق ويعود عنوانه متاحا.
--   • حذف المشروع أو إخراج الطالب منه يعيده طالبا عاديا.
--   • ترقيم منفصل للكلية: 1275-001، 1275-002...  لا يُحسب ضمن حد الأستاذ.
-- ═══════════════════════════════════════════════════════════════════════════

create sequence if not exists public.tm_project_no;

create table if not exists public.tm_projects (
  id            uuid primary key default gen_random_uuid(),
  no            int  not null unique default nextval('public.tm_project_no'),
  academic_year text not null default '2026-2027',
  department    text not null,
  title         text not null check (length(trim(title)) between 3 and 500),
  kind          text not null default 'مؤسسة ناشئة' check (kind in ('مؤسسة ناشئة', 'براءة اختراع')),
  supervisor    text,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.tm_project_members (
  project_id    uuid not null references public.tm_projects(id) on delete cascade,
  student_id    uuid not null,
  academic_year text not null default '2026-2027',
  primary key (student_id, academic_year)                   -- الطالب في مشروع واحد
);
create index if not exists tm_project_members_p on public.tm_project_members(project_id);

alter table public.tm_projects        enable row level security;
alter table public.tm_project_members enable row level security;
revoke all on public.tm_projects, public.tm_project_members from anon, authenticated;
revoke all on sequence public.tm_project_no from anon, authenticated;

create or replace function public.tm_project_of(p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select project_id from tm_project_members where student_id = p_student and academic_year = tm_year();
$$;

create or replace function public.tm_project_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'no', p.no, 'code', '1275-' || lpad(p.no::text, 3, '0'),
           'title', p.title, 'kind', p.kind, 'supervisor', p.supervisor,
           'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.student_id, 'name', tm_sname(m.student_id),
                         'level', (select name_ar from levels where id = tm_student_level(m.student_id)))
                       order by tm_sname(m.student_id)) from tm_project_members m where m.project_id = p.id), '[]'::jsonb))
    from tm_projects p where p.id = p_id;
$$;

-- ── الطالب: صاحب المشروع يرى مشروعه بدل اختيار العناوين ─────────────────────
create or replace function public.tm_student_view(p_bac text, p_year int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s uuid; v_lvl uuid; v_dept text; c tm_settings; v_team uuid; t tm_teams; v_proj uuid;
begin
  if not tm_on() then return jsonb_build_object('enabled', false); end if;
  v_s := tm_student(p_bac, p_year);
  if v_s is null then return jsonb_build_object('enabled', true, 'eligible', false); end if;
  v_lvl := tm_student_level(v_s);
  if v_lvl is null or not tm_valid(v_s) then return jsonb_build_object('enabled', true, 'eligible', false); end if;

  v_proj := tm_project_of(v_s);
  if v_proj is not null then
    return jsonb_build_object('enabled', true, 'eligible', true, 'me', v_s, 'project', tm_project_json(v_proj));
  end if;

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

-- طالب في مشروع 1275 لا يُضاف إلى فريق عادي، ولا يطلب عناوين
create or replace function public.tm_team_add(p_bac text, p_year int, p_user text, p_pw text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text := moodle_client_ip(); v_s uuid; v_lvl uuid; v_dept text; c tm_settings;
        v_team uuid; v_mate uuid; v_n int;
begin
  if not tm_on() then return jsonb_build_object('status', 'off'); end if;
  if moodle_is_limited(v_ip) then return jsonb_build_object('status', 'limited'); end if;
  v_s := tm_student(p_bac, p_year);
  v_lvl := tm_student_level(v_s);
  if v_s is null or v_lvl is null or not tm_valid(v_s) or tm_project_of(v_s) is not null then
    return jsonb_build_object('status', 'not_eligible');
  end if;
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
  if tm_project_of(v_mate) is not null then return jsonb_build_object('status', 'in_project'); end if;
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

-- tm_send يرفض طالب المشروع: tm_ready يُحسب من أعضاء الفريق، والطالب يخرج من فريقه عند إضافته لمشروع،
-- لكن نحمي أيضا الإرسال المباشر
create or replace function public.tm_not_project(p_bac text, p_year int) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if tm_project_of(tm_student(p_bac, p_year)) is not null then raise exception 'أنت مسجل في مشروع 1275'; end if;
end; $$;

do $$
declare src text;
begin
  -- إدراج الفحص في أول tm_send دون إعادة كتابتها
  select pg_get_functiondef('public.tm_send(text,integer,uuid[])'::regprocedure) into src;
  if position('tm_not_project' in src) = 0 then
    src := replace(src, 'if not tm_on() then raise exception ''الخدمة غير مفعّلة''; end if;',
                        'if not tm_on() then raise exception ''الخدمة غير مفعّلة''; end if;
  perform tm_not_project(p_bac, p_year);');
    execute src;
  end if;
end $$;

-- ── رئيس القسم ──────────────────────────────────────────────────────────────

-- بحث عن طلبة ماستر 2 في القسم (بالاسم أو رقم التسجيل)
create or replace function public.tm_admin_students(p_dept text, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if length(trim(coalesce(p_q, ''))) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', s.id, 'name', tm_sname(s.id), 'level', l.name_ar, 'mat', s.mat_etudiant,
             'project', (select '1275-' || lpad(p.no::text, 3, '0') from tm_project_members m join tm_projects p on p.id = m.project_id
                          where m.student_id = s.id and m.academic_year = tm_year()),
             'team', (select t.no from tm_teams t where t.id = tm_team_of(s.id))) as x
      from students s join levels l on l.department = p_dept and l.name_ar like 'ماستر 2%' and tm_norm(l.name_ar) = tm_norm(s.specialite)
     where lower(coalesce(s.sit_ins, '')) like 'valid%'
       and (trim(coalesce(s.last_name, '') || ' ' || coalesce(s.first_name, '')) ilike '%' || trim(p_q) || '%'
            or trim(coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, '')) ilike '%' || trim(p_q) || '%'
            or s.mat_etudiant = trim(p_q))
     limit 30) z), '[]'::jsonb);
end; $$;

-- إنشاء مشروع أو تعديله (p_id = null للإنشاء). الطلبة المضافون يخرجون من فرقهم العادية.
create or replace function public.tm_project_save(p_dept text, p_id uuid, p_title text, p_kind text,
                                                  p_supervisor text, p_students uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_s uuid; v_team uuid; v_other uuid;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if coalesce(array_length(p_students, 1), 0) = 0 then raise exception 'أضف طالبا واحدا على الأقل'; end if;

  if v_id is null then
    insert into tm_projects (department, title, kind, supervisor, created_by)
    values (p_dept, trim(p_title), coalesce(p_kind, 'مؤسسة ناشئة'), nullif(trim(coalesce(p_supervisor, '')), ''),
            coalesce((select id from admins where user_id = auth.uid() limit 1), tc_me()))
    returning id into v_id;
  else
    update tm_projects set title = trim(p_title), kind = coalesce(p_kind, kind),
           supervisor = nullif(trim(coalesce(p_supervisor, '')), ''), updated_at = now()
     where id = v_id and department = p_dept;
    if not found then raise exception 'المشروع غير موجود في قسمك'; end if;
    -- من أُخرج من المشروع يعود طالبا عاديا
    delete from tm_project_members where project_id = v_id and not (student_id = any(p_students));
  end if;

  foreach v_s in array p_students loop
    if tm_level_dept(tm_student_level(v_s)) is distinct from p_dept then raise exception 'طالب ليس من ماستر 2 في قسمك'; end if;
    v_other := tm_project_of(v_s);
    if v_other is not null and v_other <> v_id then
      raise exception '% مسجل في مشروع آخر', tm_sname(v_s);
    end if;
    if v_other is null then
      insert into tm_project_members (project_id, student_id) values (v_id, v_s);
    end if;
    -- يخرج من فريقه العادي؛ إن فرغ الفريق يُحذف ويعود عنوانه متاحا
    v_team := tm_team_of(v_s);
    if v_team is not null then
      perform 1 from tm_teams where id = v_team for update;
      delete from tm_members where team_id = v_team and student_id = v_s;
      insert into tm_log (team_id, action, detail) values (v_team, 'to_1275', tm_sname(v_s));
      if not exists (select 1 from tm_members where team_id = v_team) then delete from tm_teams where id = v_team; end if;
    end if;
    delete from tm_solo where student_id = v_s and academic_year = tm_year();
  end loop;
  return tm_project_json(v_id);
end; $$;

create or replace function public.tm_project_delete(p_dept text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  delete from tm_projects where id = p_id and department = p_dept;
  if not found then raise exception 'المشروع غير موجود في قسمك'; end if;
end; $$;

create or replace function public.tm_projects_list(p_dept text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(tm_project_json(id) order by no) from tm_projects
                    where department = p_dept and academic_year = tm_year()), '[]'::jsonb);
end; $$;

-- لوحة رئيس القسم: طلبة المشاريع خارج «طلبة بلا فريق»
do $$
declare src text;
begin
  select pg_get_functiondef('public.tm_admin_get(text)'::regprocedure) into src;
  if position('tm_project_of' in src) = 0 then
    src := replace(src, 'where lower(coalesce(s.sit_ins, '''')) like ''valid%''),',
                        'where lower(coalesce(s.sit_ins, '''')) like ''valid%'' and tm_project_of(s.id) is null),');
    execute src;
  end if;
end $$;

-- ── الصلاحيات ───────────────────────────────────────────────────────────────
revoke all on function public.tm_project_of(uuid), public.tm_project_json(uuid), public.tm_not_project(text, integer)
  from public, anon, authenticated;
revoke all on function public.tm_admin_students(text, text), public.tm_project_save(text, uuid, text, text, text, uuid[]),
  public.tm_project_delete(text, uuid), public.tm_projects_list(text) from public, anon;
grant execute on function public.tm_admin_students(text, text), public.tm_project_save(text, uuid, text, text, text, uuid[]),
  public.tm_project_delete(text, uuid), public.tm_projects_list(text) to authenticated;
-- الدوال المعاد تعريفها تحتفظ بصلاحياتها؛ نؤكدها
grant execute on function public.tm_student_view(text, integer), public.tm_team_add(text, integer, text, text),
  public.tm_send(text, integer, uuid[]) to anon, authenticated;

select 'thesis_1275 ok' as status,
  (select position('tm_not_project' in pg_get_functiondef('public.tm_send(text,integer,uuid[])'::regprocedure)) > 0) as send_patched,
  (select position('tm_project_of' in pg_get_functiondef('public.tm_admin_get(text)'::regprocedure)) > 0) as admin_patched;
