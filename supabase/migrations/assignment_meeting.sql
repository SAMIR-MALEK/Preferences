-- ═══════════════════════════════════════════════════════════════════════════
-- اجتماع الإسناد: صلاحيات وتحديث لحظي
--   الإسناد: نائب العميد (حساب vdp) والمهندس الرئيسي في القسمين، رئيس القسم في قسمه.
--   الإعلان: نائب العميد (والمهندس الرئيسي) مرة واحدة للقسمين.
--   التحديث اللحظي: جدول الإسنادات في نشر realtime.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.asg_is_vdp() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and is_active
                  and (role = 'super_admin' or lower(coalesce(username, '')) like 'vdp%'))
$$;
grant execute on function public.asg_is_vdp() to authenticated;

create or replace function public.asg_can_edit(p_level uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select asg_is_vdp()
      or exists (select 1 from levels l where l.id = p_level and l.department = pc_my_dept())
$$;

create or replace function public.asg_announce(p_semester int, p_profs uuid[] default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not asg_is_vdp() then raise exception 'الإعلان لنائب العميد'; end if;
  update assignments a set status = 'نهائي'
   where a.academic_year = ctx_year() and a.semester = p_semester and a.status = 'مؤقت' and a.professor_id is not null
     and (p_profs is null or a.professor_id = any(p_profs));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.asg_announce(int, uuid[]) from public, anon;
grant execute on function public.asg_announce(int, uuid[]) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'assignments') then
    execute 'alter publication supabase_realtime add table public.assignments';
  end if;
end $$;

select 'assignment_meeting ok' as status,
       (select string_agg(username, '، ') from admins where lower(coalesce(username, '')) like 'vdp%' and is_active) as حساب_نائب_العميد;
