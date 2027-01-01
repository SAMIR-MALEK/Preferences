-- حراساتي: المؤقت لا يُعلَن له مكان الحراسة ولا الاحتياط — فقط أيام وفترات الحضور (حراسة أو احتياط).
-- الدائم كما كان (القاعة، المسؤولية).
create or replace function public.exam_my_supervision() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (select supervision_published from exam_publication where id = 1) or tc_me() is null
    then jsonb_build_object('published', coalesce((select supervision_published from exam_publication where id = 1), false), 'items', '[]'::jsonb)
  when upper(coalesce((select username from professors where id = tc_me()), '')) like 'V%' then
    jsonb_build_object('published', true, 'vacataire', true, 'items',
      coalesce((
      select jsonb_agg(jsonb_build_object('date', z.exam_date, 'period', z.period_number, 'room', null, 'room_type', null,
                                          'leading', false, 'presence', true, 'exams', '[]'::jsonb) order by z.exam_date, z.period_number)
        from (select x.exam_date, x.period_number from exam_room_supervisors x where x.professor_id = tc_me() and not x.is_leading
              union select r.exam_date, r.period_number from exam_vac_reserve r where r.professor_id = tc_me()) z), '[]'::jsonb)
      -- المسؤولية عن مقياس تظهر كاملة (القاعات والامتحان) كما عند الدائم
      || coalesce((
      select jsonb_agg(jsonb_build_object(
               'date', x.exam_date, 'period', x.period_number, 'room', r.name, 'room_type', r.type, 'leading', true,
               'exams', (select coalesce(jsonb_agg(distinct jsonb_build_object('level', l.name_ar, 'section', dp.section, 'module', m.name_ar)), '[]'::jsonb)
                           from exam_section_rooms esr
                           join exam_daily_program dp on dp.level_id = esr.level_id and dp.section = esr.section and dp.exam_date = x.exam_date
                           join levels l on l.id = esr.level_id
                           left join modules m on m.id = dp.module_id
                           left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
                           left join exam_level_period lp on lp.level_id = dp.level_id
                          where esr.room_id = x.room_id and coalesce(exc.period_number, lp.period_number) = x.period_number))
             order by x.exam_date, x.period_number, r.name)
        from exam_room_supervisors x join rooms r on r.id = x.room_id
       where x.professor_id = tc_me() and x.is_leading), '[]'::jsonb))
  else jsonb_build_object('published', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'date', x.exam_date, 'period', x.period_number, 'room', r.name, 'room_type', r.type, 'leading', x.is_leading,
             'exams', (select coalesce(jsonb_agg(distinct jsonb_build_object('level', l.name_ar, 'section', dp.section, 'module', m.name_ar)), '[]'::jsonb)
                         from exam_section_rooms esr
                         join exam_daily_program dp on dp.level_id = esr.level_id and dp.section = esr.section and dp.exam_date = x.exam_date
                         join levels l on l.id = esr.level_id
                         left join modules m on m.id = dp.module_id
                         left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
                         left join exam_level_period lp on lp.level_id = dp.level_id
                        where esr.room_id = x.room_id and coalesce(exc.period_number, lp.period_number) = x.period_number))
           order by x.exam_date, x.period_number, x.is_leading desc, r.name)
      from exam_room_supervisors x join rooms r on r.id = x.room_id
     where x.professor_id = tc_me()), '[]'::jsonb)) end
$$;
revoke execute on function public.exam_my_supervision() from public, anon;
grant execute on function public.exam_my_supervision() to authenticated;
select 'exam_my_supervision (vac) ok' as status;
