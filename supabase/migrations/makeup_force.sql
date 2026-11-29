-- ═══════════════════════════════════════════════════════════════════════════
-- إضافة حصة تعويضية: السماح بقاعة مشغولة بعد تأكيد رئيس القسم
-- (قد تكون القاعة فارغة فعلا ذلك اليوم: غياب الأستاذ، إلغاء الحصة...)
-- يُنفَّذ مرة واحدة بعد makeup_fb.sql
-- ═══════════════════════════════════════════════════════════════════════════

drop function if exists public.mk_admin_add(uuid, date, uuid, uuid, text);

create or replace function public.mk_admin_add(p_assignment uuid, p_date date, p_slot uuid, p_room uuid, p_notes text,
                                           p_force boolean default false)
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

  -- القاعة شاغرة، إلا إذا أكّد رئيس القسم أنها متاحة فعلا (p_force)
  if not coalesce(p_force, false) and (exists (select 1 from makeup_requests where time_slot_id = p_slot and requested_date = p_date
               and room_id = p_room and status in ('pending', 'approved'))
     or exists (select 1 from schedules where time_slot_id = p_slot and room_id = p_room and academic_year = '2026-2027')) then
    raise exception 'القاعة مشغولة في هذا التوقيت';
  end if;

  insert into makeup_requests (professor_id, assignment_id, time_slot_id, room_id, requested_date, academic_year,
                               status, reviewed_by, reviewed_at, notes, created_by_admin)
  values (v_ass.professor_id, p_assignment, p_slot, p_room, p_date, '2026-2027',
          'approved', v_admin.id, now(), nullif(trim(p_notes), ''), true)
  returning id into v_id;
  return v_id;
end; $$;

revoke all on function public.mk_admin_add(uuid, date, uuid, uuid, text, boolean) from public, anon;
grant execute on function public.mk_admin_add(uuid, date, uuid, uuid, text, boolean) to authenticated;

select 'makeup_force ok' as status;
