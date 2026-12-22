-- ═══════════════════════════════════════════════════════════════════════════
-- الإقصاء من المقاييس — تبويب «الإقصاء» في قوائم الطلبة
--   • القرار لرئيس القسم وحده (لمستويات قسمه): تثبيت، إلغاء، عدم الإقصاء (مع سبب)، إقصاء يدوي (مع سبب).
--   • الإدارة تطّلع فقط.
--   • الإقصاء نفسه يبقى في attendance_exclusions (نفس جدول صفحة الغيابات) فلا تكرار ولا تعارض.
--   • عدم الإقصاء وسبب الإقصاء اليدوي في جدول جديد attendance_exclusion_decisions.
--   • عدّ الغيابات بنفس قاعدة صفحة الغيابات: كل غياب (ولو مبرر)، إلا حصص الفوج الحالي قبل تاريخ إدراج الطالب فيه.
-- + توزيع عشوائي لكل المستويات دفعة واحدة.
-- لا يحذف أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.attendance_exclusion_decisions (
  student_id    uuid not null references public.students(id) on delete cascade,
  module_id     uuid not null,
  academic_year text not null default '2026-2027',
  decision      text not null check (decision in ('waived', 'manual')),
  reason        text,
  decided_by    uuid default auth.uid(),
  decided_by_name text,
  decided_at    timestamptz not null default now(),
  primary key (student_id, module_id, academic_year)
);
alter table public.attendance_exclusion_decisions enable row level security;
drop policy if exists managers_read on public.attendance_exclusion_decisions;
create policy managers_read on public.attendance_exclusion_decisions for select to authenticated using (public.exam_is_manager());

-- رئيس قسم المستوى (وليس الإدارة)
create or replace function public.exam_is_dept_head(p_level uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins a where a.user_id = auth.uid() and coalesce(a.is_active, true)
                   and a.role = 'dept_head' and a.department = (select department from levels where id = p_level))
      or exists (select 1 from professor_roles r left join levels l on l.id::text = r.speciality
                  where r.professor_id = tc_me() and r.role = 'dept_head'
                    and (r.speciality = (select department from levels where id = p_level)
                         or l.department = (select department from levels where id = p_level)))
$$;

create or replace function public.exam_my_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select coalesce(to_jsonb(a)->>'full_name', to_jsonb(a)->>'username') from admins a where a.user_id = auth.uid() limit 1),
    (select p.last_name || ' ' || p.first_name from professors p where p.id = tc_me()),
    'رئيس القسم')
$$;

-- لوحة الإقصاء لمستوى: كل (طالب، مقياس) بلغ الحد أو له إقصاء أو قرار
create or replace function public.exam_exclusion_board(p_level uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with st as (
    select s.id, s.last_name, s.first_name, s.mat_etudiant, s.section, s.groupe, s.groupe_since
      from students s
     where exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))
       and s.sit_ins = 'Validée' and exam_can_level(p_level)
  ), abs as (
    select ar.student_id, ses.module_id, count(*) as n,
           jsonb_agg(ses.session_date order by ses.session_date) as dates
      from attendance_records ar
      join attendance_sessions ses on ses.id = ar.session_id and ses.academic_year = '2026-2027'
      join st on st.id = ar.student_id
     where ar.status = 'غائب'
       and not (st.groupe_since is not null and ses.group_number = st.groupe
                and ses.session_date::date < st.groupe_since::date)
     group by ar.student_id, ses.module_id
  ), keys as (
    select student_id, module_id from abs where n >= 5
    union select e.student_id, e.module_id from attendance_exclusions e join st on st.id = e.student_id where e.academic_year = '2026-2027'
    union select d.student_id, d.module_id from attendance_exclusion_decisions d join st on st.id = d.student_id where d.academic_year = '2026-2027'
  )
  select jsonb_build_object(
    'can_decide', exam_is_dept_head(p_level),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'student_id', st.id, 'last_name', st.last_name, 'first_name', st.first_name, 'mat', st.mat_etudiant,
        'section', st.section, 'groupe', st.groupe,
        'module_id', k.module_id, 'module', m.name_ar,
        'absences', coalesce(abs.n, 0), 'dates', coalesce(abs.dates, '[]'::jsonb),
        'excluded', e.id is not null, 'confirmed_by', e.confirmed_by, 'confirmed_at', e.confirmed_at,
        'decision', d.decision, 'reason', d.reason, 'decided_by_name', d.decided_by_name, 'decided_at', d.decided_at)
        order by m.name_ar, st.last_name, st.first_name)
      from keys k join st on st.id = k.student_id
      left join modules m on m.id = k.module_id
      left join abs on abs.student_id = k.student_id and abs.module_id = k.module_id
      left join lateral (select x.* from attendance_exclusions x where x.student_id = k.student_id and x.module_id = k.module_id
                          and x.academic_year = '2026-2027' limit 1) e on true
      left join attendance_exclusion_decisions d on d.student_id = k.student_id and d.module_id = k.module_id and d.academic_year = '2026-2027'
    ), '[]'::jsonb),
    'modules', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name_ar) order by m.name_ar)
                           from modules m where m.level_id = p_level and coalesce(m.is_active, true) and m.semester = 1), '[]'::jsonb)
  )
$$;

-- القرار: confirm (تثبيت) | manual (إقصاء يدوي بسبب) | waive (عدم الإقصاء بسبب) | cancel (إلغاء أي قرار)
create or replace function public.exam_exclusion_decide(p_level uuid, p_student uuid, p_module uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_n int; v_name text := exam_my_name(); v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not exam_is_dept_head(p_level) then raise exception 'القرار لرئيس القسم وحده'; end if;
  if not exists (select 1 from students s where s.id = p_student
                   and exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))) then
    raise exception 'الطالب ليس من هذا المستوى';
  end if;
  if not exists (select 1 from modules m where m.id = p_module and m.level_id = p_level) then
    raise exception 'المقياس ليس من هذا المستوى';
  end if;

  if p_action in ('confirm', 'manual') then
    if p_action = 'manual' and v_reason is null then raise exception 'اكتب سبب الإقصاء اليدوي'; end if;
    select count(*) into v_n from attendance_records ar
      join attendance_sessions ses on ses.id = ar.session_id and ses.academic_year = '2026-2027'
     where ar.student_id = p_student and ses.module_id = p_module and ar.status = 'غائب';
    if not exists (select 1 from attendance_exclusions where student_id = p_student and module_id = p_module and academic_year = '2026-2027') then
      insert into attendance_exclusions (student_id, module_id, academic_year, absences_count, confirmed_by)
      values (p_student, p_module, '2026-2027', v_n, v_name);
    end if;
    delete from attendance_exclusion_decisions where student_id = p_student and module_id = p_module and academic_year = '2026-2027';
    if p_action = 'manual' then
      insert into attendance_exclusion_decisions (student_id, module_id, decision, reason, decided_by_name)
      values (p_student, p_module, 'manual', v_reason, v_name);
    end if;
  elsif p_action = 'waive' then
    if v_reason is null then raise exception 'اكتب سبب عدم الإقصاء'; end if;
    delete from attendance_exclusions where student_id = p_student and module_id = p_module and academic_year = '2026-2027';
    insert into attendance_exclusion_decisions (student_id, module_id, decision, reason, decided_by_name)
    values (p_student, p_module, 'waived', v_reason, v_name)
    on conflict (student_id, module_id, academic_year) do update
      set decision = 'waived', reason = excluded.reason, decided_by = auth.uid(), decided_by_name = excluded.decided_by_name, decided_at = now();
  elsif p_action = 'cancel' then
    delete from attendance_exclusions where student_id = p_student and module_id = p_module and academic_year = '2026-2027';
    delete from attendance_exclusion_decisions where student_id = p_student and module_id = p_module and academic_year = '2026-2027';
  else
    raise exception 'إجراء غير معروف';
  end if;
end $$;

-- توزيع عشوائي لكل المجموعات التي لها قاعات، في كل المستويات التي يسيّرها المستخدم
create or replace function public.exam_assign_all(p_only_unplaced boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g record; r jsonb; v_groups int := 0; v_placed int := 0; v_total int := 0; v_short jsonb := '[]'::jsonb;
begin
  for g in select distinct esr.level_id, esr.section, l.name_ar, l.display_order
             from exam_section_rooms esr join levels l on l.id = esr.level_id
            where exam_can_level(esr.level_id)
            order by l.display_order, esr.section
  loop
    r := exam_assign_students(g.level_id, g.section, p_only_unplaced);
    v_groups := v_groups + 1;
    v_placed := v_placed + (r->>'placed')::int;
    v_total := v_total + (r->>'total')::int;
    if (r->>'unplaced')::int > 0 then
      v_short := v_short || jsonb_build_object('level', g.name_ar, 'section', g.section, 'unplaced', (r->>'unplaced')::int);
    end if;
  end loop;
  return jsonb_build_object('groups', v_groups, 'placed', v_placed, 'total', v_total, 'short', v_short);
end $$;

revoke execute on function public.exam_exclusion_board(uuid) from anon, public;
revoke execute on function public.exam_exclusion_decide(uuid, uuid, uuid, text, text) from anon, public;
revoke execute on function public.exam_assign_all(boolean) from anon, public;
revoke execute on function public.exam_is_dept_head(uuid) from anon, public;
revoke execute on function public.exam_my_name() from anon, public;
grant execute on function public.exam_exclusion_board(uuid) to authenticated;
grant execute on function public.exam_exclusion_decide(uuid, uuid, uuid, text, text) to authenticated;
grant execute on function public.exam_assign_all(boolean) to authenticated;
grant execute on function public.exam_is_dept_head(uuid) to authenticated;
grant execute on function public.exam_my_name() to authenticated;

select 'exam_exclusions_board ok' as status;
