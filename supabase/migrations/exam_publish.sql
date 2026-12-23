-- ═══════════════════════════════════════════════════════════════════════════
-- نشر الامتحانات للطلبة (نشر واحد للكلية، بزرين: البرنامج / القاعات)
--   • صفحة التوقيت العامة: برنامج المستوى، قاعات كل مجموعة، والبحث برقم التسجيل (القاعة دون الاسم).
--   • فضاء الطالب: «امتحاناتي» عبر student_call (يُضاف student_exam_info إلى القائمة المسموحة).
-- قبل النشر لا يظهر شيء. لا يحذف أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.exam_publication (
  id int primary key default 1 check (id = 1),
  program_published boolean not null default false,
  rooms_published   boolean not null default false,
  program_published_at timestamptz,
  rooms_published_at   timestamptz,
  updated_by uuid, updated_at timestamptz
);
insert into public.exam_publication (id) values (1) on conflict do nothing;
alter table public.exam_publication enable row level security;   -- لا قراءة مباشرة؛ عبر الدوال فقط

create or replace function public.exam_publication_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('program', program_published, 'rooms', rooms_published,
           'program_at', program_published_at, 'rooms_at', rooms_published_at,
           'can_publish', coalesce(pc_is_admin(), false))
    from exam_publication where id = 1
$$;

create or replace function public.exam_set_publication(p_program boolean, p_rooms boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'النشر للإدارة فقط'; end if;
  update exam_publication set
    program_published_at = case when p_program and not program_published then now() else program_published_at end,
    rooms_published_at   = case when p_rooms and not rooms_published then now() else rooms_published_at end,
    program_published = p_program, rooms_published = p_rooms,
    updated_by = auth.uid(), updated_at = now()
   where id = 1;
  return exam_publication_get();
end $$;

-- برنامج مستوى (للصفحة العامة)
create or replace function public.exam_public_program(p_level uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not pub.program_published then jsonb_build_object('published', false)
  else jsonb_build_object(
    'published', true, 'rooms_published', pub.rooms_published,
    'period', (select period_number from exam_level_period where level_id = p_level),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('date', x.exam_date, 'module', x.module) order by x.exam_date)
                         from (select distinct dp.exam_date, m.name_ar as module
                                 from exam_daily_program dp left join modules m on m.id = dp.module_id
                                where dp.level_id = p_level) x), '[]'::jsonb),
    'rooms', case when pub.rooms_published then coalesce((
               select jsonb_object_agg(sec, names) from (
                 select esr.section::text as sec, jsonb_agg(r.name order by r.type, r.name) as names
                   from exam_section_rooms esr join rooms r on r.id = esr.room_id
                  where esr.level_id = p_level group by esr.section) t), '{}'::jsonb) end)
  end
  from exam_publication pub where pub.id = 1
$$;

-- البحث برقم التسجيل (للصفحة العامة): المستوى والمجموعة والقاعة، دون الاسم
create or replace function public.exam_public_lookup(p_mat text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pub exam_publication; s record; v_level uuid; v_room text;
begin
  select * into v_pub from exam_publication where id = 1;
  if not v_pub.rooms_published then return jsonb_build_object('status', 'not_published'); end if;
  if length(trim(coalesce(p_mat, ''))) < 6 then return jsonb_build_object('status', 'not_found'); end if;
  select st.id, st.specialite, st.section into s from students st
   where trim(st.mat_etudiant) = trim(p_mat) and st.sit_ins = 'Validée' limit 1;
  if s.id is null then return jsonb_build_object('status', 'not_found'); end if;
  select id into v_level from levels where exam_norm(name_ar) = exam_norm(s.specialite) and coalesce(is_active, true) limit 1;
  if exists (select 1 from exam_withdrawals where student_id = s.id) then
    return jsonb_build_object('status', 'contact');
  end if;
  select r.name into v_room from exam_student_room sr join rooms r on r.id = sr.room_id where sr.student_id = s.id;
  return jsonb_build_object('status', case when v_room is null then 'no_room' else 'ok' end,
           'level_id', v_level, 'level', (select name_ar from levels where id = v_level), 'section', s.section, 'room', v_room);
end $$;

-- فضاء الطالب: امتحاناتي (يُستدعى عبر student_call، الهوية من الجلسة)
create or replace function public.student_exam_info(p_bac text, p_year integer) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pub exam_publication; s record; v_level uuid; v_room text; v_moved timestamptz;
begin
  select * into v_pub from exam_publication where id = 1;
  if not v_pub.program_published then return jsonb_build_object('published', false); end if;
  select st.* into s from students st where trim(st.mat_bac) = trim(p_bac) and st.annee_bac = p_year limit 1;
  if s.id is null then return jsonb_build_object('published', false); end if;
  select id into v_level from levels where exam_norm(name_ar) = exam_norm(s.specialite) and coalesce(is_active, true) limit 1;
  if v_pub.rooms_published then
    select r.name, sr.moved_at into v_room, v_moved from exam_student_room sr join rooms r on r.id = sr.room_id where sr.student_id = s.id;
  end if;
  return jsonb_build_object(
    'published', true, 'rooms_published', v_pub.rooms_published,
    'level', (select name_ar from levels where id = v_level), 'section', s.section,
    'withdrawn', exists (select 1 from exam_withdrawals where student_id = s.id),
    'room', v_room,
    'room_changed', v_moved is not null and v_pub.rooms_published_at is not null and v_moved > v_pub.rooms_published_at,
    'period', (select period_number from exam_level_period where level_id = v_level),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('date', x.exam_date, 'module', x.module, 'excluded', x.excluded) order by x.exam_date)
                         from (select distinct dp.exam_date, m.name_ar as module,
                                      exists (select 1 from attendance_exclusions e where e.student_id = s.id and e.module_id = dp.module_id
                                                and e.academic_year = '2026-2027') as excluded
                                 from exam_daily_program dp left join modules m on m.id = dp.module_id
                                where dp.level_id = v_level and (s.section is null or dp.section = s.section)) x), '[]'::jsonb));
end $$;

revoke execute on function public.exam_set_publication(boolean, boolean) from anon, public;
grant execute on function public.exam_set_publication(boolean, boolean) to authenticated;
grant execute on function public.exam_publication_get() to anon, authenticated;
grant execute on function public.exam_public_program(uuid) to anon, authenticated;
grant execute on function public.exam_public_lookup(text) to anon, authenticated;
revoke execute on function public.student_exam_info(text, integer) from anon, public, authenticated;  -- عبر student_call فقط

-- student_call: نفس الدالة الحالية حرفيا، مع إضافة 'student_exam_info' إلى القائمة المسموحة فقط
CREATE OR REPLACE FUNCTION public.student_call(p_token text, p_fn text, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sid uuid; v_args jsonb; pr record; v_names text[]; v_types oid[]; v_req int;
  v_parts text[]; v_call text; v_typ text; v_res jsonb; k text; ok boolean;
begin
  select student_id into v_sid from student_sessions where token = coalesce(p_token, '') and expires_at > now();
  if v_sid is null then raise exception 'SESSION_EXPIRED'; end if;

  if p_fn is null or p_fn not in (
      'dc_student_view', 'dc_student_nominate', 'dc_student_withdraw', 'get_moodle_info',
      'gr_confirm', 'gr_my', 'gr_set_phone', 'log_student_login', 'student_absences',
      'student_exam_info',
      'student_group_list', 'student_justification_submit', 'student_me', 'student_remote_sessions',
      'student_request_submit', 'student_requests_list', 'tm_send', 'tm_student_view',
      'tm_team_add', 'tm_team_remove', 'tm_withdraw') then
    raise exception 'عملية غير مسموحة';
  end if;

  -- الهوية من الجلسة فقط، وما يرسله المتصفح بهذين الاسمين يُتجاهل
  select coalesce(p_args, '{}'::jsonb) - 'p_bac' - 'p_year'
         || jsonb_build_object('p_bac', trim(s.mat_bac), 'p_year', s.annee_bac)
    into v_args from students s where s.id = v_sid;
  if v_args is null then raise exception 'SESSION_EXPIRED'; end if;

  -- اختيار صيغة الدالة الموافقة لأسماء المعطيات
  for pr in select p.* from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = p_fn loop
    v_names := case when pr.proargmodes is null then pr.proargnames[1:pr.pronargs]
               else array(select pr.proargnames[i] from generate_subscripts(pr.proargmodes, 1) i
                           where pr.proargmodes[i] in ('i', 'b', 'v') order by i) end;
    v_types := array(select unnest(pr.proargtypes::oid[]));
    v_req := pr.pronargs - pr.pronargdefaults;
    ok := coalesce(array_length(v_names, 1), 0) = pr.pronargs and 'p_bac' = any(v_names);
    if ok then
      for k in select jsonb_object_keys(v_args) loop
        if not (k = any(v_names)) then ok := false; end if;
      end loop;
    end if;
    if ok then
      for i in 1 .. v_req loop
        if not (v_args ? v_names[i]) then ok := false; end if;
      end loop;
    end if;
    exit when ok;
  end loop;
  if not coalesce(ok, false) then raise exception 'معطيات غير صحيحة لـ %', p_fn; end if;

  v_parts := '{}';
  for i in 1 .. pr.pronargs loop
    continue when not (v_args ? v_names[i]);
    v_typ := format_type(v_types[i], null);
    v_parts := v_parts || format('%I => %s', v_names[i],
      case when v_typ in ('jsonb', 'json') then format('($1->%L)::%s', v_names[i], v_typ)
           when v_typ like '%[]' then format('(case when jsonb_typeof($1->%L) = ''array'' then array(select jsonb_array_elements_text($1->%L)) end)::%s',
                                             v_names[i], v_names[i], v_typ)
           else format('($1->>%L)::%s', v_names[i], v_typ) end);
  end loop;
  v_call := format('public.%I(%s)', p_fn, array_to_string(v_parts, ', '));

  if pr.proretset then
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from %s x', v_call) into v_res using v_args;
  elsif pr.prorettype = 'void'::regtype then
    execute format('select %s', v_call) using v_args;
    v_res := null;
  else
    execute format('select to_jsonb(%s)', v_call) into v_res using v_args;
  end if;
  return v_res;
end; $function$;

select 'exam_publish ok' as status;
