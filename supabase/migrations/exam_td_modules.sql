-- مقاييس الأعمال الموجهة لمستوى (السداسي الأول) مع إسنادها لكل فوج والأستاذ — للإقصاء اليدوي
create or replace function public.exam_td_modules(p_level uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'module_id', a.module_id, 'module', m.name_ar, 'section', a.section_number, 'groupe', a.group_number,
           'professor', nullif(trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')), ''))
           order by m.name_ar, a.section_number, a.group_number), '[]'::jsonb)
    from assignments a
    join modules m on m.id = a.module_id
    left join professors p on p.id = a.professor_id
   where m.level_id = p_level and a.teaching_type = 'أعمال موجهة'
     and a.semester = 1 and a.academic_year = '2026-2027'
     and exam_can_level(p_level)
$$;
revoke execute on function public.exam_td_modules(uuid) from anon, public;
grant execute on function public.exam_td_modules(uuid) to authenticated;
select 'exam_td_modules ok' as status;
