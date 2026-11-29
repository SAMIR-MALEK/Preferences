-- ═══════════════════════════════════════════════════════════════════════════
-- برمجة الحصص: الأنواع (تعويضية، إضافية، تجمع) + نشر الحصص عن بعد في فيسبوك
-- يُنفَّذ مرة واحدة بعد makeup_force.sql. لا يغيّر أي بيانات قائمة.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.makeup_requests
  add column if not exists kind       text  not null default 'تعويضية',
  add column if not exists group_list jsonb;          -- التجمع: [{"section":1,"group":3}, ...] أو [{"section":1}, ...]

do $$ begin
  alter table public.makeup_requests add constraint makeup_kind_chk check (kind in ('تعويضية', 'إضافية', 'تجمع'));
exception when duplicate_object then null; end $$;

alter table public.remote_sessions
  add column if not exists fb_post_id      text,
  add column if not exists fb_published_at timestamptz,
  add column if not exists fb_published_by uuid;

drop function if exists public.mk_admin_add(uuid, date, uuid, uuid, text, boolean);

create or replace function public.mk_admin_add(p_assignment uuid, p_date date, p_slot uuid, p_room uuid, p_notes text,
                                           p_force boolean default false,
                                           p_kind text default 'تعويضية', p_groups jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_admin record; v_ass record; v_id uuid;
begin
  select id, role, department into v_admin from admins
   where user_id = auth.uid() and coalesce(is_active, true) limit 1;
  if not found or v_admin.role not in ('dept_head', 'super_admin') then
    raise exception 'إضافة الحصص التعويضية من صلاحية رئيسي القسمين';
  end if;

  select a.id, a.professor_id, l.department into v_ass
    from assignments a join levels l on l.id = a.level_id
   where a.id = p_assignment;
  if not found then raise exception 'الإسناد غير موجود'; end if;
  if v_ass.professor_id is null then raise exception 'هذا المقياس غير مسند لأستاذ'; end if;
  if v_admin.role = 'dept_head' and v_ass.department is distinct from v_admin.department then
    raise exception 'هذا المقياس ليس من قسمك';
  end if;
  if p_date < (now() at time zone 'Africa/Algiers')::date then raise exception 'التاريخ في الماضي'; end if;
  if coalesce(p_kind, 'تعويضية') not in ('تعويضية', 'إضافية', 'تجمع') then raise exception 'نوع الحصة غير صحيح'; end if;
  if p_kind = 'تجمع' and (p_groups is null or jsonb_array_length(p_groups) = 0) then
    raise exception 'اختر فوجا أو مجموعة واحدة على الأقل للتجمع';
  end if;

  -- القاعة شاغرة، إلا إذا أكّد رئيس القسم أنها متاحة فعلا (p_force)
  if not coalesce(p_force, false) and (exists (select 1 from makeup_requests where time_slot_id = p_slot and requested_date = p_date
               and room_id = p_room and status in ('pending', 'approved'))
     or exists (select 1 from schedules where time_slot_id = p_slot and room_id = p_room and academic_year = '2026-2027')) then
    raise exception 'القاعة مشغولة في هذا التوقيت';
  end if;

  insert into makeup_requests (professor_id, assignment_id, time_slot_id, room_id, requested_date, academic_year,
                               status, reviewed_by, reviewed_at, notes, created_by_admin, kind, group_list)
  values (v_ass.professor_id, p_assignment, p_slot, p_room, p_date, '2026-2027',
          'approved', v_admin.id, now(), nullif(trim(p_notes), ''), true,
          coalesce(p_kind, 'تعويضية'), case when p_kind = 'تجمع' then p_groups else null end)
  returning id into v_id;
  return v_id;
end; $$;

revoke all on function public.mk_admin_add(uuid, date, uuid, uuid, text, boolean, text, jsonb) from public, anon;
grant execute on function public.mk_admin_add(uuid, date, uuid, uuid, text, boolean, text, jsonb) to authenticated;

-- الحصص عن بعد القادمة في نطاق الحساب (رئيس القسم: قسمه، المشرف والإدارة: الكل)
create or replace function public.rs_admin_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_admin record;
begin
  select role, department into v_admin from admins where user_id = auth.uid() and coalesce(is_active, true) limit 1;
  if not found or v_admin.role not in ('super_admin', 'admin', 'dept_head') then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(j order by starts_at) from (
    select r.starts_at, jsonb_build_object(
      'id', r.id, 'starts_at', r.starts_at, 'status', r.status, 'fb_post_id', r.fb_post_id,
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

revoke all on function public.rs_admin_list() from public, anon;
grant execute on function public.rs_admin_list() to authenticated;

select 'session_programming ok' as status;
