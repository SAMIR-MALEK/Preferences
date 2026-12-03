-- ═══════════════════════════════════════════════════════════════════════════
-- إظهار حساب Moodle للطالب من طرف المسؤولين (كل حسابات الإدارة ورئيسي القسمين وحسابات المصالح)
-- لمساعدة الطالب الذي لا يعرف اسم مستخدمه أو كلمة سره. كل إظهار يُسجَّل، والسجل للمشرف العام.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.moodle_reveal_log (
  id          bigserial primary key,
  student_id  uuid not null,
  viewer_id   uuid not null,                 -- auth.uid() للمسؤول
  viewer_name text,
  at          timestamptz not null default now()
);
create index if not exists moodle_reveal_log_at on public.moodle_reveal_log(at desc);
alter table public.moodle_reveal_log enable row level security;
revoke all on public.moodle_reveal_log from anon, authenticated;

-- اسم المسؤول إن كان من الإدارة أو المصالح، وإلا null (غير مسموح)
create or replace function public.ms_viewer_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select coalesce(nullif(to_jsonb(a)->>'full_name', ''), nullif(to_jsonb(a)->>'username', ''), 'إدارة') from admins a
      where a.user_id = auth.uid() and coalesce((to_jsonb(a)->>'is_active')::boolean, true) limit 1),
    (select coalesce(nullif(to_jsonb(v)->>'full_name', ''), nullif(to_jsonb(v)->>'username', ''), 'مصلحة') from staff_viewers v
      where v.user_id = auth.uid() and coalesce((to_jsonb(v)->>'is_active')::boolean, true) limit 1));
$$;

create or replace function public.ms_reveal(p_student uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text := ms_viewer_name(); a student_moodle_accounts%rowtype; s students%rowtype;
begin
  if v_name is null then raise exception 'غير مصرح'; end if;
  select * into s from students where id = p_student;
  if not found then raise exception 'الطالب غير موجود'; end if;
  select * into a from student_moodle_accounts where student_id = p_student;
  if not found then return jsonb_build_object('status', 'no_account'); end if;
  insert into moodle_reveal_log (student_id, viewer_id, viewer_name) values (p_student, auth.uid(), v_name);
  return jsonb_build_object('status', 'ok', 'username', a.moodle_username, 'password', a.moodle_password,
    'name', trim(coalesce(s.last_name, '') || ' ' || coalesce(s.first_name, '')),
    'specialite', s.specialite, 'section', s.section, 'groupe', s.groupe, 'mat', s.mat_etudiant);
end; $$;

-- السجل: للمشرف العام فقط
create or replace function public.ms_reveal_log(p_limit int default 300) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid() and role = 'super_admin' and coalesce(is_active, true)) then
    raise exception 'للمشرف العام فقط';
  end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('at', l.at, 'viewer', l.viewer_name,
             'student', trim(coalesce(s.last_name, '') || ' ' || coalesce(s.first_name, '')), 'specialite', s.specialite) as x
      from moodle_reveal_log l left join students s on s.id = l.student_id
     order by l.at desc limit greatest(1, least(p_limit, 2000))) z), '[]'::jsonb);
end; $$;

revoke all on function public.ms_viewer_name(), public.ms_reveal(uuid), public.ms_reveal_log(integer) from public, anon, authenticated;
grant execute on function public.ms_reveal(uuid), public.ms_reveal_log(integer) to authenticated;

select 'moodle_staff_reveal ok' as status,
  (select count(*) from admins) as admin_accounts,
  (select count(*) from staff_viewers) as staff_accounts;
