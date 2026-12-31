-- أستاذ المحاضرة لكل امتحان في البرنامج اليومي (لعرض الحراسة: التخصص، الفوج، المقياس، الأستاذ)
create or replace function public.exam_program_lecturers()
returns table (exam_date date, level_id uuid, section int, module_id uuid, lecturer text)
language sql stable security definer set search_path = public as $$
  select dp.exam_date, dp.level_id, dp.section, dp.module_id, exam_lecturer(dp.level_id, dp.module_id, dp.section)
    from exam_daily_program dp
   where auth.uid() is null or pc_is_admin() or pc_my_dept() is not null
$$;
revoke all on function public.exam_program_lecturers() from public, anon;
grant execute on function public.exam_program_lecturers() to authenticated;
select 'exam_program_lecturers ok' as status;
