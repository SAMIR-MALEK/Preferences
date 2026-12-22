-- الانقطاع: لا يكون الطالب مرشحا إلا إذا سجّل كل أساتذة الأعمال الموجهة لفوجه الحضور، وكان غائبا في كل الحصص.
-- يضيف لكل طالب: عدد مقاييس الأعمال الموجهة المسندة لفوجه، والمقاييس التي لم يُسجَّل فيها أي حضور بعد.
create or replace function public.exam_level_students(p_level uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with st as (
    select s.* from students s
     where exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))
       and s.sit_ins = 'Validée' and s.section is not null
       and exam_can_level(p_level)
  ), att as (
    select ar.student_id, count(*) as n, count(*) filter (where ar.status = 'حاضر') as present
      from attendance_records ar
      join attendance_sessions ses on ses.id = ar.session_id and ses.academic_year = '2026-2027'
     where ar.student_id in (select id from st)
     group by ar.student_id
  ), td as (   -- مقاييس الأعمال الموجهة لكل فوج، وهل سُجّل فيها حضور
    select a.section_number as section, a.group_number as groupe, a.module_id, m.name_ar,
           exists (select 1 from attendance_sessions ses
                    where ses.module_id = a.module_id and ses.group_number = a.group_number
                      and ses.academic_year = '2026-2027'
                      and (ses.section_number is null or ses.section_number = a.section_number)
                      and (ses.level_id is null or ses.level_id = p_level)) as recorded
      from (select distinct section_number, group_number, module_id from assignments
             where level_id = p_level and teaching_type = 'أعمال موجهة'
               and academic_year = '2026-2027' and semester = 1) a
      left join modules m on m.id = a.module_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', st.id, 'last_name', st.last_name, 'first_name', st.first_name,
           'mat', st.mat_etudiant, 'section', st.section, 'groupe', st.groupe,
           'room_id', sr.room_id, 'moved', sr.moved_at is not null,
           'sessions', coalesce(att.n, 0), 'present', coalesce(att.present, 0),
           'td_expected', (select count(*) from td where td.section = st.section and td.groupe = st.groupe),
           'td_missing', (select coalesce(jsonb_agg(coalesce(td.name_ar, 'مقياس')), '[]'::jsonb) from td
                           where td.section = st.section and td.groupe = st.groupe and not td.recorded),
           'withdrawn', w.student_id is not null, 'withdrawn_note', w.note,
           'exclusions', (select coalesce(jsonb_agg(jsonb_build_object('module_id', e.module_id, 'module', m.name_ar)), '[]'::jsonb)
                            from attendance_exclusions e left join modules m on m.id = e.module_id
                           where e.student_id = st.id and e.academic_year = '2026-2027'))
         order by st.last_name, st.first_name), '[]'::jsonb)
    from st
    left join exam_student_room sr on sr.student_id = st.id
    left join att on att.student_id = st.id
    left join exam_withdrawals w on w.student_id = st.id
$$;
select 'exam_withdrawal_coverage ok' as status;
