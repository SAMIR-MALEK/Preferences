-- قوائم الطلبة المقصيين في صفحة التوقيت العامة (حسب المستوى والمجموعة) — تُنشر بقرار من الإدارة
alter table public.exam_publication add column if not exists exclusions_published boolean not null default false;
alter table public.exam_publication add column if not exists exclusions_published_at timestamptz;

create or replace function public.exam_publication_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('program', program_published, 'rooms', rooms_published,
           'exclusions', exclusions_published,
           'program_at', program_published_at, 'rooms_at', rooms_published_at, 'exclusions_at', exclusions_published_at,
           'can_publish', coalesce(pc_is_admin(), false))
    from exam_publication where id = 1
$$;

create or replace function public.exam_set_exclusions_published(p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'النشر للإدارة فقط'; end if;
  update exam_publication set
    exclusions_published_at = case when p_on and not exclusions_published then now() else exclusions_published_at end,
    exclusions_published = p_on, updated_by = auth.uid(), updated_at = now()
   where id = 1;
  return exam_publication_get();
end $$;

-- القائمة العامة: المقاييس، وتحت كل مقياس الطلبة المقصيون (اللقب، الاسم، رقم التسجيل) — الإقصاء المثبّت فقط
create or replace function public.exam_public_exclusions(p_level uuid, p_section int) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not coalesce((select exclusions_published from exam_publication where id = 1), false)
              then jsonb_build_object('published', false)
         else jsonb_build_object(
    'published', true,
    'deadline', (select appeals_end from exam_appeal_settings where id = 1),
    'total', (select count(distinct e.student_id) from attendance_exclusions e join students s on s.id = e.student_id
               where e.academic_year = '2026-2027' and s.section = p_section
                 and exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))),
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object('module', x.module, 'students', x.students) order by x.module)
        from (select m.name_ar as module,
                     jsonb_agg(jsonb_build_object('last_name', s.last_name, 'first_name', s.first_name, 'mat', s.mat_etudiant)
                               order by s.last_name, s.first_name) as students
                from attendance_exclusions e
                join students s on s.id = e.student_id
                left join modules m on m.id = e.module_id
               where e.academic_year = '2026-2027' and s.section = p_section
                 and exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))
               group by m.name_ar) x), '[]'::jsonb)) end
$$;

revoke execute on function public.exam_set_exclusions_published(boolean) from anon, public;
grant execute on function public.exam_set_exclusions_published(boolean) to authenticated;
grant execute on function public.exam_publication_get() to anon, authenticated;
grant execute on function public.exam_public_exclusions(uuid, int) to anon, authenticated;
select 'exam_public_exclusions ok' as status;
