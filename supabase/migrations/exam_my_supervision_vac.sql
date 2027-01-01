-- حراساتي (فضاء الأستاذ):
--   • الدائم: القاعة وطابقها؛ مسؤول المقياس: قاعاته بطوابقها وعدد الطلبة في كل قاعة (لطباعة الأوراق وتقسيمها)
--   • المؤقت: أيام وفترات الحضور فقط (حراسة أو احتياط) — القاعة تُعرف يوم الامتحان؛ مسؤوليته عن مقياس تظهر كاملة
-- عدد الطلبة: كل طلبة المجموعة الموزعين على القاعة (دون طرح أحد).

-- نشر تجريبي لأساتذة بأعينهم قبل النشر العام
create table if not exists public.exam_supervision_preview (
  professor_id uuid primary key references public.professors(id) on delete cascade,
  added_at timestamptz default now()
);
alter table public.exam_supervision_preview enable row level security;
drop policy if exists "admin all" on public.exam_supervision_preview;
create policy "admin all" on public.exam_supervision_preview for all using (pc_is_admin()) with check (pc_is_admin());

create or replace function public.exam_room_students(p_date date, p_period int, p_room uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(distinct sr.student_id)::int
    from exam_student_room sr
    join exam_daily_program dp on dp.level_id = sr.level_id and dp.section = sr.section and dp.exam_date = p_date
    left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
    left join exam_level_period lp on lp.level_id = dp.level_id
   where sr.room_id = p_room and coalesce(exc.period_number, lp.period_number) = p_period
$$;
revoke all on function public.exam_room_students(date, int, uuid) from public, anon, authenticated;

create or replace function public.exam_my_supervision() returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select tc_me() as id),
  items as (
    select x.exam_date, x.period_number, x.is_leading, r.name, r.type, r.floor,
           exam_room_students(x.exam_date, x.period_number, x.room_id) as students,
           (select coalesce(jsonb_agg(distinct jsonb_build_object('level', l.name_ar, 'section', dp.section, 'module', m.name_ar)), '[]'::jsonb)
              from exam_section_rooms esr
              join exam_daily_program dp on dp.level_id = esr.level_id and dp.section = esr.section and dp.exam_date = x.exam_date
              join levels l on l.id = esr.level_id
              left join modules m on m.id = dp.module_id
              left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
              left join exam_level_period lp on lp.level_id = dp.level_id
             where esr.room_id = x.room_id and coalesce(exc.period_number, lp.period_number) = x.period_number) as exams
      from exam_room_supervisors x join rooms r on r.id = x.room_id
     where x.professor_id = (select id from me))
  , pub as (select coalesce((select supervision_published from exam_publication where id = 1), false)
                  or exists (select 1 from exam_supervision_preview v where v.professor_id = (select id from me)) as on_)
  select case when not (select on_ from pub) or (select id from me) is null
    then jsonb_build_object('published', false, 'items', '[]'::jsonb)
  when upper(coalesce((select username from professors where id = (select id from me)), '')) like 'V%' then
    jsonb_build_object('published', true, 'vacataire', true, 'items',
      coalesce((
        select jsonb_agg(jsonb_build_object('date', z.exam_date, 'period', z.period_number, 'room', null, 'room_type', null,
                                            'leading', false, 'presence', true, 'exams', '[]'::jsonb) order by z.exam_date, z.period_number)
          from (select i.exam_date, i.period_number from items i where not i.is_leading
                union select r.exam_date, r.period_number from exam_vac_reserve r where r.professor_id = (select id from me)) z), '[]'::jsonb)
      || coalesce((
        select jsonb_agg(jsonb_build_object('date', i.exam_date, 'period', i.period_number, 'room', i.name, 'room_type', i.type,
                                            'floor', i.floor, 'students', i.students, 'leading', true, 'exams', i.exams)
                         order by i.exam_date, i.period_number, i.name)
          from items i where i.is_leading), '[]'::jsonb))
  else jsonb_build_object('published', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('date', i.exam_date, 'period', i.period_number, 'room', i.name, 'room_type', i.type,
                                        'floor', i.floor, 'students', i.students, 'leading', i.is_leading, 'exams', i.exams)
                     order by i.exam_date, i.period_number, i.is_leading desc, i.name)
      from items i), '[]'::jsonb)) end
$$;
revoke execute on function public.exam_my_supervision() from public, anon;
grant execute on function public.exam_my_supervision() to authenticated;
select 'exam_my_supervision ok' as status;
