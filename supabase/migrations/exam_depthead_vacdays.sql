-- رئيسا القسمين: تحديد أيام كل المؤقتين يدويا (قراءة وإضافة وحذف الأيام فقط)
drop policy if exists admin_all on public.exam_vacataire_availability;
create policy admin_all on public.exam_vacataire_availability for all to authenticated
  using (pc_is_admin() or pc_my_dept() is not null)
  with check (pc_is_admin() or pc_my_dept() is not null);

-- قائمة المؤقتين وحالة إرسالهم: للإدارة ولرئيسي القسمين
create or replace function public.exam_vac_admin_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (coalesce(pc_is_admin(), false) or pc_my_dept() is not null) then null else jsonb_build_object(
    'open', (select vac_choice_open from exam_publication where id = 1),
    'deadline', (select vac_choice_deadline from exam_publication where id = 1),
    'eligible', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'submitted_at', s.submitted_at, 'slots', s.slots))
                            from professors p left join exam_vacataire_submissions s on s.professor_id = p.id
                           where exam_vac_eligible(p.id)), '[]'::jsonb)) end
$$;
select 'exam_depthead_vacdays ok' as status;
