-- ═══════════════════════════════════════════════════════════════════════════
-- إحصائيات لوحة الإدارة (قراءة فقط): امتحانات السداسي الأول، الإقصاء والطعون، محاضر عناوين المذكرات
--   select admin_home_stats(null);     -- الإدارة: الكلية كلها
--   select admin_home_stats('عام');    -- رئيس القسم: مستويات قسمه
-- لا يغير أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.admin_home_stats(p_dept text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not (pc_is_admin() or (p_dept is not null and pc_my_dept() = p_dept)) then raise exception 'غير مصرح'; end if;

  with lv as (select id from levels where p_dept is null or department = p_dept),
  prog as (
    select dp.*, coalesce(exc.period_number, lp.period_number) as per
      from exam_daily_program dp
      left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
      left join exam_level_period lp on lp.level_id = dp.level_id
     where dp.level_id in (select id from lv)),
  seat as (
    select distinct p.exam_date as day, p.per, esr.room_id
      from prog p join exam_section_rooms esr on esr.level_id = p.level_id and esr.section = p.section
     where p.per is not null),
  sup as (
    select rs.*, upper(coalesce(pr.username, '')) like 'V%' as vac
      from exam_room_supervisors rs join professors pr on pr.id = rs.professor_id
     where not rs.is_leading
       and exists (select 1 from seat s where s.day = rs.exam_date and s.per = rs.period_number and s.room_id = rs.room_id)),
  ap as (
    select a.* from exclusion_appeals a join modules m on m.id = a.module_id
     where a.academic_year = '2026-2027' and m.level_id in (select id from lv)),
  ex as (
    select e.student_id, e.module_id from attendance_exclusions e join modules m on m.id = e.module_id
     where e.academic_year = '2026-2027' and m.level_id in (select id from lv)
       and not exists (select 1 from attendance_exclusion_decisions d where d.student_id = e.student_id
                         and d.module_id = e.module_id and d.academic_year = '2026-2027' and d.decision = 'waived')),
  sp as (
    select s.spec_id, s.n, coalesce(v.status, 'draft') as status,
           coalesce((pv_approval_info(s.spec_id)->>'done')::boolean, false) as approved
      from tfo_specs() s
      left join thesis_pv v on v.spec_id = s.spec_id and v.academic_year = tc_year()
     where p_dept is null or s.department = p_dept)
  select jsonb_build_object(
    'exams', jsonb_build_object(
      'first_day', (select min(exam_date) from prog), 'last_day', (select max(exam_date) from prog),
      'days', (select count(distinct exam_date) from prog),
      'periods', (select count(distinct (exam_date, per)) from prog where per is not null),
      'exams', (select count(*) from prog),
      'rooms', (select count(distinct room_id) from seat),
      'students', (select count(distinct esr.student_id) from exam_student_room esr where esr.level_id in (select id from lv)),
      'perm', (select count(distinct professor_id) from sup where not vac),
      'vac', (select count(distinct professor_id) from sup where vac),
      'reserve', case when p_dept is null then (select count(*) from exam_vac_reserve) end,
      'no_lead', (select count(*) from prog p where not exists (select 1 from exam_program_supervisors ps where ps.program_id = p.id)),
      'no_perm', (select count(*) from seat s where not exists (
                    select 1 from sup x where x.exam_date = s.day and x.period_number = s.per and x.room_id = s.room_id
                      and (not x.vac or x.professor_id in (select professor_id from exam_vac_priority where as_permanent)))),
      'pub_program', (select program_published from exam_publication where id = 1),
      'pub_rooms', (select rooms_published from exam_publication where id = 1),
      'pub_supervision', (select supervision_published from exam_publication where id = 1)),
    'excl', jsonb_build_object(
      'excluded', (select count(*) from ex),
      'students', (select count(distinct student_id) from ex),
      'appeals', (select count(*) from ap),
      'pending', (select count(*) from ap where status = 'pending' and (referred_to is null or prof_answer is not null)),
      'waiting_prof', (select count(*) from ap where status = 'pending' and referred_to is not null and prof_answer is null),
      'overdue', (select count(*) from ap where status = 'pending' and referred_to is not null and prof_answer is null
                    and referral_deadline is not null and referral_deadline < now()),
      'accepted', (select count(*) from ap where status = 'accepted'),
      'rejected', (select count(*) from ap where status = 'rejected')),
    'thesis', jsonb_build_object(
      'specs', (select count(*) from sp),
      'titles', (select coalesce(sum(n), 0) from sp),
      'draft', (select count(*) from sp where status = 'draft'),
      'submitted', (select count(*) from sp where status = 'submitted'),
      'confirmed', (select count(*) from sp where status in ('confirmed', 'decided')),
      'approved', (select count(*) from sp where approved),
      'decided', (select count(*) from sp where status = 'decided'))
  ) into v;
  return v;
end $$;
revoke all on function public.admin_home_stats(text) from public, anon;
grant execute on function public.admin_home_stats(text) to authenticated;

select 'admin_home_stats ok' as status;
