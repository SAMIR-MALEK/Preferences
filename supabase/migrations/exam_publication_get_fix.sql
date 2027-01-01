-- إصلاح: exam_public_exclusions.sql أعاد تعريف exam_publication_get دون مفتاح الحراسة،
-- فكان زر «نشر الحراسة» يبقى أبيض دائما وكل ضغطة تنشر.
create or replace function public.exam_publication_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('program', program_published, 'rooms', rooms_published,
           'exclusions', exclusions_published,
           'supervision', supervision_published,
           'program_at', program_published_at, 'rooms_at', rooms_published_at, 'exclusions_at', exclusions_published_at,
           'supervision_at', supervision_published_at,
           'can_publish', coalesce(pc_is_admin(), false))
    from exam_publication where id = 1
$$;
select supervision_published as الحراسة_منشورة from exam_publication where id = 1;
