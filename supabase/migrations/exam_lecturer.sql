-- ═══════════════════════════════════════════════════════════════════════════
-- أستاذ المحاضرة في كل مقياس: يظهر في برنامج الامتحانات (صفحة التوقيت، فضاء الطالب، الطباعة)
-- المصدر: إسناد «محاضرة» في السداسي الأول للمجموعة نفسها (وإلا لأي مجموعة من المستوى)
-- لا يغير أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.exam_lecturer(p_level uuid, p_module uuid, p_section int) returns text
language sql stable security definer set search_path = public as $$
  select nullif(trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')), '')
    from assignments a
    join modules m on m.id = a.module_id
    join professors p on p.id = a.professor_id
   where a.module_id = p_module and m.level_id = p_level and a.teaching_type = 'محاضرة'
     and a.semester = 1 and a.academic_year = '2026-2027'
   order by (a.section_number is distinct from p_section), a.section_number
   limit 1
$$;
revoke execute on function public.exam_lecturer(uuid, uuid, int) from anon, public, authenticated;

create or replace function public.exam_public_program(p_level uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not pub.program_published then jsonb_build_object('published', false)
  else jsonb_build_object(
    'published', true, 'rooms_published', pub.rooms_published,
    'period', (select period_number from exam_level_period where level_id = p_level),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('date', x.exam_date, 'module', x.module,
                                   'lecturers', (select jsonb_object_agg(dp2.section::text, exam_lecturer(p_level, x.module_id, dp2.section))
                                                   from (select distinct section from exam_daily_program
                                                          where level_id = p_level and exam_date = x.exam_date and module_id = x.module_id) dp2))
                                 order by x.exam_date)
                         from (select distinct dp.exam_date, dp.module_id, m.name_ar as module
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
    'exams', coalesce((select jsonb_agg(jsonb_build_object('date', x.exam_date, 'module', x.module, 'excluded', x.excluded,
                                   'professor', exam_lecturer(v_level, x.module_id, s.section)) order by x.exam_date)
                         from (select distinct dp.exam_date, dp.module_id, m.name_ar as module,
                                      exists (select 1 from attendance_exclusions e where e.student_id = s.id and e.module_id = dp.module_id
                                                and e.academic_year = '2026-2027') as excluded
                                 from exam_daily_program dp left join modules m on m.id = dp.module_id
                                where dp.level_id = v_level and (s.section is null or dp.section = s.section)) x), '[]'::jsonb));
end $$;


select 'exam_lecturer ok' as status;
