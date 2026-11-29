-- ═══════════════════════════════════════════════════════════════════════════
-- الحصص عن بعد: قائمة الإدارة تُرجع الرابط أيضا (ليُكتب في منشور فيسبوك)
-- يُنفَّذ مرة واحدة بعد session_programming.sql
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.rs_admin_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_admin record;
begin
  select role, department into v_admin from admins where user_id = auth.uid() and coalesce(is_active, true) limit 1;
  if not found or v_admin.role not in ('super_admin', 'admin', 'dept_head') then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(j order by starts_at) from (
    select r.starts_at, jsonb_build_object(
      'id', r.id, 'starts_at', r.starts_at, 'link', r.link, 'status', r.status, 'fb_post_id', r.fb_post_id,
      'teaching_type', a.teaching_type, 'section_number', a.section_number, 'group_number', a.group_number,
      'module', m.name_ar, 'level', l.name_ar,
      'professor', trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, ''))) as j
    from remote_sessions r
    join assignments a on a.id = r.assignment_id
    join levels l on l.id = a.level_id
    left join modules m on m.id = a.module_id
    left join professors p on p.id = a.professor_id
    where r.status = 'scheduled' and r.starts_at >= now() - interval '1 day'
      and (v_admin.role <> 'dept_head' or l.department = v_admin.department)
  ) t), '[]'::jsonb);
end; $$;

select 'remote_link ok' as status;
