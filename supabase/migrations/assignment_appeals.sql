-- ═══════════════════════════════════════════════════════════════════════════
-- الطعون والطلبات بعد إعلان الإسناد (لكل سداسي) + إعلام الأستاذ
--   semester_settings: فتح الطعون وأجلها لكل موسم وسداسي (يتحكم فيها نائب العميد)
--   asg_appeals_state(سداسي)          — للأستاذ: هل الطعون مفتوحة الآن
--   asg_appeals_set(سداسي، مفتوح، أجل) — نائب العميد
--   asg_appeals_list(سداسي)           — الطعون والطلبات مع الأسماء (الإدارة ورئيسا القسمين)
--   asg_appeal_reply(طعن، الحالة، الرد) — نائب العميد أو رئيس القسم
--   asg_request_decide(طلب، قبول، مجموعة، فوج) — القبول يُسند الخانة مباشرة
--   الإعلام: كل إعلان يُنشئ تنبيها للأستاذ المعني (أول إعلان أو تعديل)، ويراه في فضائه
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.semester_settings (
  academic_year    text not null,
  semester         int  not null check (semester in (1, 2)),
  appeals_open     boolean not null default false,
  appeals_deadline timestamptz,
  updated_at       timestamptz not null default now(),
  primary key (academic_year, semester)
);
alter table public.semester_settings enable row level security;
drop policy if exists semester_settings_read on public.semester_settings;
create policy semester_settings_read on public.semester_settings for select to authenticated using (true);

create table if not exists public.asg_notices (
  id            uuid primary key default gen_random_uuid(),
  professor_id  uuid not null,
  academic_year text not null,
  semester      int  not null,
  kind          text not null check (kind in ('first', 'changed')),
  created_at    timestamptz not null default now(),
  seen_at       timestamptz
);
create index if not exists asg_notices_prof on public.asg_notices (professor_id) where seen_at is null;
alter table public.asg_notices enable row level security;

-- أساتذة تغيّر إسنادهم المعلن (سُحبت منهم خانة معلنة) — يُعلَمون في الإعلان التالي
create table if not exists public.asg_pending_changes (
  academic_year text not null, semester int not null, professor_id uuid not null,
  primary key (academic_year, semester, professor_id)
);
alter table public.asg_pending_changes enable row level security;

create or replace function public.asg_appeals_state(p_semester int) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'open', coalesce(s.appeals_open, false) and (s.appeals_deadline is null or now() < s.appeals_deadline),
    'deadline', s.appeals_deadline)
    from (select 1) x left join semester_settings s on s.academic_year = ctx_year() and s.semester = p_semester
$$;
grant execute on function public.asg_appeals_state(int) to authenticated;

create or replace function public.asg_appeals_set(p_semester int, p_open boolean, p_deadline timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not asg_is_vdp() then raise exception 'فتح الطعون لنائب العميد'; end if;
  insert into semester_settings (academic_year, semester, appeals_open, appeals_deadline, updated_at)
  values (ctx_year(), p_semester, p_open, p_deadline, now())
  on conflict (academic_year, semester) do update
    set appeals_open = excluded.appeals_open, appeals_deadline = excluded.appeals_deadline, updated_at = now();
  return asg_appeals_state(p_semester);
end $$;
revoke all on function public.asg_appeals_set(int, boolean, timestamptz) from public, anon;
grant execute on function public.asg_appeals_set(int, boolean, timestamptz) to authenticated;

create or replace function public.asg_can_decide() returns boolean
language sql stable security definer set search_path = public as $$
  select asg_is_vdp() or pc_my_dept() is not null
$$;

create or replace function public.asg_appeals_list(p_semester int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (pc_is_admin() or pc_my_dept() is not null) then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'appeals', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'professor_id', a.professor_id, 'prof', p.last_name || ' ' || p.first_name,
        'type', a.appeal_type, 'wish_orders', coalesce(to_jsonb(a.wish_orders), case when a.wish_order is not null then jsonb_build_array(a.wish_order) end),
        'assignment_ids', to_jsonb(a.assignment_ids), 'reason', a.reason, 'status', a.status, 'reply', a.admin_reply,
        'replied_at', a.replied_at, 'created_at', a.created_at) order by (a.status = 'معلّق') desc, a.created_at)
      from assignment_appeals a join professors p on p.id = a.professor_id
     where a.academic_year = ctx_year() and a.semester = p_semester), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'professor_id', r.professor_id, 'prof', p.last_name || ' ' || p.first_name,
        'module_id', r.module_id, 'type', r.teaching_type, 'status', r.status, 'created_at', r.created_at) order by (r.status = 'معلّق') desc, r.created_at)
      from assignment_requests r join professors p on p.id = r.professor_id
     where r.academic_year = ctx_year() and r.semester = p_semester), '[]'::jsonb));
end $$;
revoke all on function public.asg_appeals_list(int) from public, anon;
grant execute on function public.asg_appeals_list(int) to authenticated;

create or replace function public.asg_appeal_reply(p_id uuid, p_status text, p_reply text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not asg_can_decide() then raise exception 'الرد على الطعون لنائب العميد ورئيسي القسمين'; end if;
  if p_status not in ('مقبول', 'مرفوض') then raise exception 'حالة غير صالحة'; end if;
  update assignment_appeals
     set status = p_status, admin_reply = nullif(trim(p_reply), ''), replied_at = now(),
         replied_by = (select id from admins where user_id = auth.uid() limit 1)
   where id = p_id;
end $$;
revoke all on function public.asg_appeal_reply(uuid, text, text) from public, anon;
grant execute on function public.asg_appeal_reply(uuid, text, text) to authenticated;

create or replace function public.asg_request_decide(p_id uuid, p_accept boolean, p_section int default null, p_group int default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not asg_can_decide() then raise exception 'القرار لنائب العميد ورئيسي القسمين'; end if;
  select * into r from assignment_requests where id = p_id;
  if r.id is null then raise exception 'طلب غير موجود'; end if;
  if p_accept then
    if p_section is null then raise exception 'اختر الخانة'; end if;
    perform asg_set(r.module_id, r.teaching_type, p_section, p_group, r.professor_id);
  end if;
  update assignment_requests set status = case when p_accept then 'مقبول' else 'مرفوض' end where id = p_id;
end $$;
revoke all on function public.asg_request_decide(uuid, boolean, int, int) from public, anon;
grant execute on function public.asg_request_decide(uuid, boolean, int, int) to authenticated;

-- asg_set: سحب خانة معلنة من أستاذ يُسجَّل ليُعلَم في الإعلان التالي
create or replace function public.asg_set(p_module uuid, p_type text, p_section int, p_group int, p_prof uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m record; v_id uuid; v_hours numeric; v_wish int; v_old uuid; v_status text;
begin
  select id, level_id, semester into m from modules where id = p_module;
  if m.id is null then raise exception 'مقياس غير موجود'; end if;
  if not asg_can_edit(m.level_id) then raise exception 'الإسناد لرئيس القسم المعني أو نائب العميد'; end if;
  if p_type not in ('محاضرة', 'أعمال موجهة') then raise exception 'نوع غير صالح'; end if;
  if p_type = 'محاضرة' then p_group := null; end if;
  v_hours := case when p_type = 'محاضرة' then 2.25 else 1.5 end;

  select id, professor_id, status into v_id, v_old, v_status from assignments
   where academic_year = ctx_year() and semester = m.semester and module_id = p_module and teaching_type = p_type
     and section_number = p_section and group_number is not distinct from p_group
   order by (professor_id is null) limit 1;

  if v_old is not null and v_status = 'نهائي' and v_old is distinct from p_prof then
    insert into asg_pending_changes values (ctx_year(), m.semester, v_old) on conflict do nothing;
  end if;

  if p_prof is null then
    if v_id is not null then
      update assignments set professor_id = null, wish_order_satisfied = 0, status = 'مؤقت' where id = v_id;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  select wish_order into v_wish from wishes
   where professor_id = p_prof and module_id = p_module and teaching_type = p_type
     and academic_year = ctx_year() and semester = m.semester
   order by wish_order limit 1;

  if v_id is null then
    insert into assignments (academic_year, semester, module_id, level_id, teaching_type, section_number, group_number,
                             professor_id, weekly_hours, wish_order_satisfied, status)
    values (ctx_year(), m.semester, p_module, m.level_id, p_type, p_section, p_group,
            p_prof, v_hours, coalesce(v_wish, 0), 'مؤقت');
  else
    update assignments
       set professor_id = p_prof, weekly_hours = v_hours, wish_order_satisfied = coalesce(v_wish, 0), level_id = m.level_id,
           status = case when professor_id is distinct from p_prof then 'مؤقت' else status end
     where id = v_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- asg_announce: الإعلان + تنبيه كل أستاذ معني (أول إعلان أو تعديل)
create or replace function public.asg_announce(p_semester int, p_profs uuid[] default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not asg_is_vdp() then raise exception 'الإعلان لنائب العميد'; end if;
  with affected as (
    select distinct a.professor_id from assignments a
     where a.academic_year = ctx_year() and a.semester = p_semester and a.status = 'مؤقت' and a.professor_id is not null
       and (p_profs is null or a.professor_id = any(p_profs))
    union
    select professor_id from asg_pending_changes
     where academic_year = ctx_year() and semester = p_semester and (p_profs is null or professor_id = any(p_profs))
  )
  insert into asg_notices (professor_id, academic_year, semester, kind)
  select f.professor_id, ctx_year(), p_semester,
         case when exists (select 1 from asg_notices x where x.professor_id = f.professor_id and x.academic_year = ctx_year() and x.semester = p_semester)
                or exists (select 1 from assignments b where b.professor_id = f.professor_id and b.academic_year = ctx_year() and b.semester = p_semester and b.status = 'نهائي')
              then 'changed' else 'first' end
    from affected f;

  update assignments a set status = 'نهائي'
   where a.academic_year = ctx_year() and a.semester = p_semester and a.status = 'مؤقت' and a.professor_id is not null
     and (p_profs is null or a.professor_id = any(p_profs));
  get diagnostics n = row_count;
  delete from asg_pending_changes where academic_year = ctx_year() and semester = p_semester and (p_profs is null or professor_id = any(p_profs));
  return n;
end $$;

-- تنبيهات الأستاذ
create or replace function public.asg_my_notice() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(x) from (
    select n.id, n.semester, n.kind, n.created_at from asg_notices n join professors p on p.id = n.professor_id
     where p.user_id = auth.uid() and n.seen_at is null order by n.created_at desc limit 1) x
$$;
grant execute on function public.asg_my_notice() to authenticated;

create or replace function public.asg_notice_seen() returns void
language sql security definer set search_path = public as $$
  update asg_notices n set seen_at = now() from professors p where p.id = n.professor_id and p.user_id = auth.uid() and n.seen_at is null
$$;
grant execute on function public.asg_notice_seen() to authenticated;

select 'assignment_appeals ok' as status;
