-- ═══════════════════════════════════════════════════════════════════════════
-- الامتحانات: الصلاحيات + تصحيح توزيع المراقبين | محاضر العناوين: مواعيد الجلسة من جدول
--  1) دوال الامتحانات (قراءة وكتابة) لا تعمل إلا للإدارة ولرئيس القسم في مستويات قسمه.
--     كانت دوال القراءة مفتوحة لأي حساب أستاذ (قوائم الطلبة بأرقامهم وقاعاتهم).
--  2) جداول الامتحانات: رئيس القسم يسيّر مستويات قسمه؛ الإعدادات العامة وتوزيع المراقبين للإدارة.
--  3) exam_build_supervision: تصحيح خطأين كانا سيوقفانها عند أول تشغيل، واستبعاد من ليس له اسم مستخدم.
--     منطق التوزيع نفسه دون تغيير.
--  4) جلسة المصادقة: الموعد في جدول thesis_pv_session بدل كتابته داخل الدوال.
--     لتحديد موعد جديد لاحقا: سطر update واحد (في آخر الملف مثال).
-- لا يحذف أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════

-- هل يسيّر المستخدم هذا المستوى؟ الإدارة، أو رئيس قسم المستوى
create or replace function public.exam_can_level(p_level uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(tc_can_manage((select department from levels where id = p_level)), false)
$$;
-- مسيّر امتحانات (الإدارة أو أحد رئيسي القسمين): للاطلاع على الإعدادات العامة
create or replace function public.exam_is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(tc_can_manage('عام'), false) or coalesce(tc_can_manage('خاص'), false)
$$;

CREATE OR REPLACE FUNCTION public.exam_section_count(p_level uuid, p_section integer, p_program uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when not exam_can_level(p_level) then 0 else (select count(*) from students st
           where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
             and st.section = p_section and st.sit_ins = 'Validée')
       - coalesce((select count(*) from exam_exclusions e where e.program_id = p_program), 0) end
$function$;

CREATE OR REPLACE FUNCTION public.exam_level_sections(p_level uuid)
 RETURNS TABLE(section integer, student_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select st.section, count(*)::int
    from students st
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.sit_ins = 'Validée' and st.section is not null
     and exam_can_level(p_level)
   group by st.section
   order by st.section
$function$;

CREATE OR REPLACE FUNCTION public.exam_section_assignment(p_level uuid, p_section integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'student_id', st.id, 'last_name', st.last_name, 'first_name', st.first_name,
           'mat_etudiant', st.mat_etudiant, 'room_id', sr.room_id, 'room_name', r.name)
         order by st.last_name, st.first_name), '[]'::jsonb)
    from students st
    left join exam_student_room sr on sr.student_id = st.id
    left join rooms r on r.id = sr.room_id
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.section = p_section and st.sit_ins = 'Validée'
     and exam_can_level(p_level)
$function$;

CREATE OR REPLACE FUNCTION public.exam_module_supervisors_suggest(p_level uuid, p_section integer, p_module uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'professor_id', p.id, 'last_name', p.last_name, 'first_name', p.first_name)), '[]'::jsonb)
    from assignments a join professors p on p.id = a.professor_id
   where a.level_id = p_level and a.module_id = p_module and a.section_number = p_section
     and a.teaching_type = 'محاضرة' and a.academic_year = '2026-2027' and a.semester = 1
     and exam_can_level(p_level)
$function$;

CREATE OR REPLACE FUNCTION public.exam_day_program(p_date date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', dp.id, 'level_id', dp.level_id, 'level_name', l.name_ar, 'section', dp.section,
           'period_number', coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = p_date),
             (select period_number from exam_level_period lp where lp.level_id = dp.level_id)),
           'module_id', dp.module_id, 'module_name', m.name_ar,
           'supervisors', (select coalesce(jsonb_agg(jsonb_build_object(
                             'professor_id', p.id, 'last_name', p.last_name, 'first_name', p.first_name)), '[]'::jsonb)
                             from exam_program_supervisors ps join professors p on p.id = ps.professor_id
                            where ps.program_id = dp.id))
         order by l.display_order, dp.section), '[]'::jsonb)
    from exam_daily_program dp
    join levels l on l.id = dp.level_id
    left join modules m on m.id = dp.module_id
   where dp.exam_date = p_date
     and exam_can_level(dp.level_id)
$function$;

CREATE OR REPLACE FUNCTION public.exam_save_program(p_level uuid, p_section integer, p_date date, p_module uuid, p_supervisor_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid;
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  insert into exam_daily_program (level_id, section, exam_date, module_id)
  values (p_level, p_section, p_date, p_module)
  on conflict (level_id, section, exam_date) do update set module_id = excluded.module_id
  returning id into v_id;
  delete from exam_program_supervisors where program_id = v_id;
  insert into exam_program_supervisors (program_id, professor_id)
  select v_id, unnest(coalesce(p_supervisor_ids, '{}'));
  return v_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.exam_remove_program(p_level uuid, p_section integer, p_date date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  delete from exam_daily_program where level_id = p_level and section = p_section and exam_date = p_date;
end; $function$;

CREATE OR REPLACE FUNCTION public.exam_assign_students(p_level uuid, p_section integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_room record; v_student record; v_remaining int; v_total int := 0; v_placed int := 0;
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  delete from exam_student_room where level_id = p_level and section = p_section;
  for v_room in
    select r.id, coalesce(r.exam_capacity, 0) as cap
      from exam_section_rooms esr join rooms r on r.id = esr.room_id
     where esr.level_id = p_level and esr.section = p_section
     order by r.exam_capacity desc nulls last
  loop
    v_remaining := v_room.cap;
    for v_student in
      select st.id from students st
       where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
         and st.section = p_section and st.sit_ins = 'Validée'
         and not exists (select 1 from exam_student_room sr where sr.student_id = st.id)
       order by random()
       limit v_remaining
    loop
      insert into exam_student_room (student_id, level_id, section, room_id)
      values (v_student.id, p_level, p_section, v_room.id);
      v_placed := v_placed + 1;
    end loop;
  end loop;
  select count(*) into v_total from students st
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.section = p_section and st.sit_ins = 'Validée';
  return jsonb_build_object('placed', v_placed, 'total', v_total, 'unplaced', v_total - v_placed);
end;
$function$;

CREATE OR REPLACE FUNCTION public.exam_build_supervision()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_day date;
  v_excluded uuid[];
  v_counters jsonb := '{}'::jsonb;
  v_warnings jsonb[] := '{}';
  v_active int[]; v_min_p int; v_max_p int;
  v_prof record; v_period int; v_type_key text;
  v_used_today uuid[];
  v_pid uuid;
begin
  if not pc_is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;

  delete from exam_room_supervisors;
  delete from exam_supervision_days;
  drop table if exists t_need; drop table if exists t_lead;
  create temp table t_need (room_id uuid, period int, type text, type_key text, need int, filled int default 0) on commit drop;
  create temp table t_lead (professor_id uuid, period int, handled boolean default false) on commit drop;

  select array_agg(professor_id) into v_excluded from exam_excluded_professors();
  v_excluded := coalesce(v_excluded, '{}');

  for v_day in select distinct exam_date from exam_daily_program order by exam_date
  loop
    delete from t_need; delete from t_lead;
    v_used_today := '{}';

    select array_agg(distinct p) into v_active from (
      select coalesce(
               (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = v_day),
               (select period_number from exam_level_period lp where lp.level_id = dp.level_id)) as p
        from exam_daily_program dp where dp.exam_date = v_day
    ) q;
    if v_active is null or array_length(v_active, 1) = 0 then continue; end if;
    select min(x), max(x) into v_min_p, v_max_p from unnest(v_active) x;

    insert into t_need (room_id, period, type, type_key, need)
    select r.id, coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = esr.level_id and x.exam_date = v_day),
             (select period_number from exam_level_period lp where lp.level_id = esr.level_id)),
           r.type, case r.type when 'مدرج' then 'madraj' when 'قاعة محاضرات' then 'mohadarat' else 'qaaa' end,
           case r.type when 'مدرج' then 3 when 'قاعة محاضرات' then 2 else 1 end
      from exam_daily_program dp
      join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
      join rooms r on r.id = esr.room_id
     where dp.exam_date = v_day;

    insert into t_lead (professor_id, period)
    select distinct ps.professor_id, coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = v_day),
             (select period_number from exam_level_period lp where lp.level_id = dp.level_id))
      from exam_daily_program dp join exam_program_supervisors ps on ps.program_id = dp.id
     where dp.exam_date = v_day;

    -- مسؤولو المقاييس: تسجيل فترة تسييرهم كحضور، ثم محاولة إكمال يومهم (إن كان ممكنا بلا فجوة)
    for v_prof in select * from t_lead loop
      insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select v_day, v_prof.period, esr.room_id, v_prof.professor_id, true
        from exam_daily_program dp join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
        join exam_program_supervisors ps on ps.program_id = dp.id and ps.professor_id = v_prof.professor_id
       where dp.exam_date = v_day
      on conflict do nothing;
      v_used_today := v_used_today || v_prof.professor_id;

      if v_prof.period = v_min_p or v_prof.period = v_max_p or array_length(v_active, 1) <= 1 then
        -- فترة التسيير على طرف اليوم (أو يوم بفترة واحدة): يمكن إكمال الباقي بلا فجوة
        for v_period in select x from unnest(v_active) x where x <> v_prof.period loop
          update t_need n set filled = n.filled + 1
           where n.ctid = (select ctid from t_need where period = v_period and filled < need
                             and not exists (select 1 from exam_room_supervisors x
                                              where x.exam_date = v_day and x.period_number = v_period and x.professor_id = v_prof.professor_id)
                           order by need desc limit 1);
          insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
          select v_day, v_period, n.room_id, v_prof.professor_id, false
            from t_need n where n.period = v_period and n.filled > 0
              and not exists (select 1 from exam_room_supervisors x where x.exam_date = v_day and x.period_number = v_period
                                and x.room_id = n.room_id and x.professor_id = v_prof.professor_id)
            order by n.filled desc limit 1
          on conflict do nothing;
        end loop;
      else
        v_warnings := v_warnings || jsonb_build_object('date', v_day, 'professor_id', v_prof.professor_id,
          'note', 'فترة تسيير هذا الأستاذ في وسط اليوم — يستحيل إكمال يومه بلا فجوة، رجاء المراجعة اليدوية');
      end if;
    end loop;

    -- الدائمون العاديون: يوم كامل دفعة واحدة، بالعدالة (الأقل إجمالي أياما ثم الأقل في نوع القاعات الناقصة)
    loop
      exit when not exists (select 1 from t_need where filled < need);
      v_pid := null;
      select pr.id into v_pid from professors pr
       where coalesce(pr.is_active, true) and upper(coalesce(pr.username, '')) not like 'V%'
         and pr.id <> all(v_excluded) and pr.id <> all(v_used_today)
       order by coalesce((v_counters->pr.id::text->>'total')::int, 0),
                coalesce((v_counters->pr.id::text->>(select type_key from t_need where filled < need order by need desc limit 1))::int, 0)
       limit 1;
      exit when v_pid is null;
      v_used_today := v_used_today || v_pid;
      for v_period in select unnest(v_active) loop
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
        select v_day, v_period, n.room_id, v_pid, false from t_need n
         where n.period = v_period and n.filled < n.need
         order by n.need desc limit 1
        on conflict do nothing;
        update t_need n set filled = filled + 1
         where n.ctid = (select ctid from t_need where period = v_period and filled < need order by need desc limit 1);
        v_type_key := (select type_key from t_need where period = v_period order by filled desc limit 1);
        v_counters := jsonb_set(v_counters, array[v_pid::text],
                       coalesce(v_counters->v_pid::text, '{}'::jsonb) || jsonb_build_object(v_type_key,
                         coalesce((v_counters->v_pid::text->>v_type_key)::int, 0) + 1));
      end loop;
      v_counters := jsonb_set(v_counters, array[v_pid::text],
                     coalesce(v_counters->v_pid::text, '{}'::jsonb) || jsonb_build_object('total',
                       coalesce((v_counters->v_pid::text->>'total')::int, 0) + 1));
    end loop;

    -- مؤقَّتون يسدّون أي عجز متبقٍ، فترة بفترة، بلا قيد عدالة
    for v_period in select unnest(v_active) loop
      loop
        exit when not exists (select 1 from t_need where period = v_period and filled < need);
        v_pid := null;
        select pr.id into v_pid from professors pr
         where coalesce(pr.is_active, true) and upper(coalesce(pr.username, '')) like 'V%' and pr.id <> all(v_excluded)
           and not exists (select 1 from exam_room_supervisors x where x.exam_date = v_day and x.period_number = v_period and x.professor_id = pr.id)
         order by random() limit 1;
        exit when v_pid is null;
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
        select v_day, v_period, n.room_id, v_pid, false from t_need n
         where n.period = v_period and n.filled < n.need order by n.need desc limit 1
        on conflict do nothing;
        update t_need n set filled = filled + 1
         where n.ctid = (select ctid from t_need where period = v_period and filled < need order by need desc limit 1);
      end loop;
    end loop;

    if exists (select 1 from t_need where filled < need) then
      v_warnings := v_warnings || jsonb_build_object('date', v_day,
        'note', 'نقص في عدد المراقبين رغم الدائمين والمؤقَّتين — راجع القاعات غير المكتملة يدويا');
    end if;

    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
    select x.professor_id, v_day, array_agg(distinct x.period_number order by x.period_number),
           not exists (select 1 from professors pr where pr.id = x.professor_id and pr.username like 'V%')
      from exam_room_supervisors x where x.exam_date = v_day
     group by x.professor_id
    on conflict (professor_id, exam_date) do update set periods = excluded.periods;
  end loop;

  return jsonb_build_object('warnings', to_jsonb(v_warnings), 'counters', v_counters);
end;
$function$;

CREATE OR REPLACE FUNCTION public.pv_approve(p_spec text, p_ok boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tc_member_dept() is null or tc_member_dept() is distinct from pv_spec_dept(p_spec) then
    raise exception 'هذه الخدمة لأعضاء اللجنة العلمية للقسم';
  end if;
  if pv_session_postponed() then raise exception 'تأجلت الجلسة، سيُعلن عن موعد جديد'; end if;
  if now() < pv_approve_from() then raise exception 'لم تُفتح المصادقة بعد'; end if;
  if now() >= pv_approve_until() then raise exception 'انتهت جلسة المصادقة'; end if;
  if pv_info(p_spec)->>'status' <> 'confirmed' then raise exception 'المحضر غير مؤكد، أو اتُّخذ القرار'; end if;
  if p_ok then
    insert into thesis_pv_approvals (spec_id, academic_year, member_id) values (p_spec, tc_year(), tc_me())
    on conflict do nothing;
  else
    delete from thesis_pv_approvals where spec_id = p_spec and academic_year = tc_year() and member_id = tc_me();
  end if;
end; $function$;

-- ═══ صلاحيات الجداول ═══════════════════════════════════════════════════════
-- مستويات القسم: رئيس القسم يقرأ ويكتب
do $$
declare t text;
begin
  foreach t in array array['exam_level_period', 'exam_level_period_exceptions', 'exam_section_rooms', 'exam_student_room', 'exam_daily_program'] loop
    execute format('drop policy if exists dept_manage on public.%I', t);
    execute format('create policy dept_manage on public.%I for all to authenticated using (public.exam_can_level(level_id)) with check (public.exam_can_level(level_id))', t);
  end loop;
end $$;
drop policy if exists dept_manage on public.exam_program_supervisors;
create policy dept_manage on public.exam_program_supervisors for all to authenticated
  using (exists (select 1 from public.exam_daily_program dp where dp.id = program_id and public.exam_can_level(dp.level_id)))
  with check (exists (select 1 from public.exam_daily_program dp where dp.id = program_id and public.exam_can_level(dp.level_id)));
drop policy if exists dept_manage on public.exam_exclusions;
create policy dept_manage on public.exam_exclusions for all to authenticated
  using (exists (select 1 from public.exam_daily_program dp where dp.id = program_id and public.exam_can_level(dp.level_id)))
  with check (exists (select 1 from public.exam_daily_program dp where dp.id = program_id and public.exam_can_level(dp.level_id)));
-- الإعدادات العامة وتوزيع المراقبين: رئيس القسم يطّلع فقط (الكتابة للإدارة كما كانت)
do $$
declare t text;
begin
  foreach t in array array['exam_period_settings', 'exam_supervision_days', 'exam_room_supervisors'] loop
    execute format('drop policy if exists managers_read on public.%I', t);
    execute format('create policy managers_read on public.%I for select to authenticated using (public.exam_is_manager())', t);
  end loop;
end $$;

-- ═══ جلسة المصادقة: الموعد في جدول ═════════════════════════════════════════
create table if not exists public.thesis_pv_session (
  academic_year text primary key default '2026-2027',
  approve_from  timestamptz not null,   -- افتتاح الجلسة: يُغلق رفع محضر الميدان وتُفتح المصادقة
  approve_until timestamptz not null    -- نهاية المصادقة
);
alter table public.thesis_pv_session enable row level security;
revoke all on public.thesis_pv_session from anon, authenticated;
insert into public.thesis_pv_session (academic_year, approve_from, approve_until)
values ('2026-2027', '2026-12-16 10:00:00+01', '2026-12-16 17:00:00+01')
on conflict (academic_year) do nothing;

create or replace function public.pv_approve_from() returns timestamptz language sql stable security definer set search_path = public as $$
  select coalesce((select approve_from from thesis_pv_session where academic_year = tc_year()), 'infinity'::timestamptz)
$$;
create or replace function public.pv_approve_until() returns timestamptz language sql stable security definer set search_path = public as $$
  select coalesce((select approve_until from thesis_pv_session where academic_year = tc_year()), 'infinity'::timestamptz)
$$;
-- للواجهة: موعد الجلسة وحالتها
create or replace function public.pv_session() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('approve_from', pv_approve_from(), 'approve_until', pv_approve_until(),
                            'postponed', pv_session_postponed(), 'now', now())
$$;

-- ═══ الصلاحيات ═════════════════════════════════════════════════════════════
revoke all on function public.exam_can_level(uuid), public.exam_is_manager(), public.pv_session() from public, anon;
grant execute on function public.exam_can_level(uuid), public.exam_is_manager(), public.pv_session() to authenticated;

select 'exam_security_pv_session ok' as status;

-- ── لاحقا، حين يتحدد موعد الجلسة الجديد (مثال، لا يُشغَّل الآن):
-- update public.thesis_pv_session set approve_from = '2027-01-06 10:00:00+01', approve_until = '2027-01-06 17:00:00+01';
-- update public.thesis_pv_single set postponed = false;
