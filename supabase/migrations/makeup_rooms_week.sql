-- ═══════════════════════════════════════════════════════════════════════════
-- 1) الأستاذ يستطيع ألا يقترح قاعة؛ رئيس القسم يختار القاعة أو يغيّرها عند الموافقة.
-- 2) mk_review: موافقة/رفض رئيس القسم (مع القاعة والملاحظة) دون مسح ملاحظة الأستاذ.
-- 3) tt_week_sessions: الحصص المقبولة لأسبوع معيّن (تعويضية، إضافية، تجمع، عن بعد) لصفحة التوقيت وفضاء الطالب.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.makeup_requests alter column room_id drop not null;

-- 1) طلب الأستاذ: القاعة اختيارية
create or replace function public.mk_prof_request(p_assignment uuid, p_date date, p_slot uuid, p_room uuid, p_notes text,
                                                  p_kind text default 'تعويضية', p_groups jsonb default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_prof uuid; v_id uuid;
begin
  select id into v_prof from professors where user_id = auth.uid() limit 1;
  if v_prof is null then raise exception 'غير مصرح'; end if;
  if not exists (select 1 from assignments where id = p_assignment and professor_id = v_prof) then
    raise exception 'هذا المقياس ليس من مقاييسك';
  end if;
  if p_date is null then raise exception 'اختر التاريخ'; end if;
  if p_slot is null then raise exception 'اختر الساعة'; end if;
  if p_date < (now() at time zone 'Africa/Algiers')::date + 2 then raise exception 'التاريخ يجب أن يكون بعد 48 ساعة على الأقل'; end if;
  if coalesce(p_kind, 'تعويضية') not in ('تعويضية', 'إضافية', 'تجمع') then raise exception 'نوع الحصة غير صحيح'; end if;
  if p_kind = 'تجمع' and (p_groups is null or jsonb_array_length(p_groups) = 0) then
    raise exception 'اختر فوجا أو مجموعة واحدة على الأقل للتجمع';
  end if;
  if p_room is not null and (
       exists (select 1 from makeup_requests where time_slot_id in (select t2.id from time_slots t1 join time_slots t2 on t2.start_time = t1.start_time and t2.end_time = t1.end_time
                    and lower(replace(trim(t2.day), 'إ', 'ا')) = lower(replace(trim(t1.day), 'إ', 'ا')) where t1.id = p_slot) and requested_date = p_date
                 and room_id = p_room and status in ('pending', 'approved'))
    or exists (select 1 from schedules where time_slot_id in (select t2.id from time_slots t1 join time_slots t2 on t2.start_time = t1.start_time and t2.end_time = t1.end_time
                    and lower(replace(trim(t2.day), 'إ', 'ا')) = lower(replace(trim(t1.day), 'إ', 'ا')) where t1.id = p_slot) and room_id = p_room and academic_year = '2026-2027')) then
    raise exception 'القاعة المقترحة مشغولة في هذا التوقيت، اختر غيرها أو اتركها لرئيس القسم';
  end if;
  insert into makeup_requests (professor_id, assignment_id, time_slot_id, room_id, requested_date, academic_year,
                               status, notes, created_by_admin, kind, group_list)
  values (v_prof, p_assignment, p_slot, p_room, p_date, '2026-2027', 'pending', nullif(trim(p_notes), ''), false,
          coalesce(p_kind, 'تعويضية'), case when p_kind = 'تجمع' then p_groups else null end)
  returning id into v_id;
  return v_id;
end $$;

-- 2) مراجعة رئيس القسم
create or replace function public.mk_review(p_id uuid, p_ok boolean, p_room uuid default null, p_note text default null,
                                            p_force boolean default false)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_admin record; r record; v_room uuid;
begin
  select id, role, department into v_admin from admins where user_id = auth.uid() and coalesce(is_active, true) limit 1;
  if not found or v_admin.role not in ('super_admin', 'admin', 'dept_head') then raise exception 'غير مصرح'; end if;
  select m.*, l.department into r from makeup_requests m join assignments a on a.id = m.assignment_id
    join levels l on l.id = a.level_id where m.id = p_id for update of m;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if v_admin.role = 'dept_head' and r.department is distinct from v_admin.department then raise exception 'ليس من قسمك'; end if;
  if r.status <> 'pending' then raise exception 'خطأ، يجب تحديث الصفحة'; end if;

  if p_ok then
    v_room := coalesce(p_room, r.room_id);
    if v_room is null then raise exception 'اختر القاعة قبل الموافقة'; end if;
    if not coalesce(p_force, false) and (
         exists (select 1 from makeup_requests where id <> p_id and time_slot_id in (select t2.id from time_slots t1 join time_slots t2 on t2.start_time = t1.start_time and t2.end_time = t1.end_time
                    and lower(replace(trim(t2.day), 'إ', 'ا')) = lower(replace(trim(t1.day), 'إ', 'ا')) where t1.id = r.time_slot_id) and requested_date = r.requested_date
                   and room_id = v_room and status = 'approved')
      or exists (select 1 from schedules where time_slot_id in (select t2.id from time_slots t1 join time_slots t2 on t2.start_time = t1.start_time and t2.end_time = t1.end_time
                    and lower(replace(trim(t2.day), 'إ', 'ا')) = lower(replace(trim(t1.day), 'إ', 'ا')) where t1.id = r.time_slot_id) and room_id = v_room and academic_year = '2026-2027')) then
      raise exception 'القاعة مشغولة في هذا التوقيت';
    end if;
  end if;

  update makeup_requests set
    status = case when p_ok then 'approved' else 'rejected' end,
    room_id = case when p_ok then v_room else room_id end,
    reviewed_by = v_admin.id, reviewed_at = now(),
    notes = case when nullif(trim(coalesce(p_note, '')), '') is null then notes
                 else concat_ws(E'\n', notes, 'رئيس القسم: ' || trim(p_note)) end
  where id = p_id;
end $$;

-- 3) حصص الأسبوع المقبولة لمستوى/مجموعة/فوج (صفحة التوقيت العامة وفضاء الطالب)
create or replace function public.tt_week_sessions(p_level uuid, p_section int, p_group int, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'makeup', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', m.id, 'kind', m.kind, 'date', m.requested_date,
          'start_time', left(ts.start_time::text, 5), 'end_time', left(ts.end_time::text, 5),
          'room', rm.name, 'module', md.name_ar, 'teaching_type', a.teaching_type,
          'section', a.section_number, 'group', a.group_number,
          'prof', trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')))
        order by m.requested_date, ts.start_time)
        from makeup_requests m
        join assignments a on a.id = m.assignment_id
        left join time_slots ts on ts.id = m.time_slot_id
        left join rooms rm on rm.id = m.room_id
        left join modules md on md.id = a.module_id
        left join professors p on p.id = a.professor_id
       where m.status = 'approved' and m.requested_date between p_from and p_to
         and a.level_id = p_level
         and (
           (m.kind = 'تجمع' and exists (select 1 from jsonb_array_elements(coalesce(m.group_list, '[]'::jsonb)) g
                where (g->>'section')::int = p_section
                  and (g->>'group' is null or coalesce(p_group, 0) = 0 or (g->>'group')::int = p_group)))
           or (coalesce(m.kind, 'تعويضية') <> 'تجمع' and a.section_number = p_section
               and (a.teaching_type in ('محاضرة', 'lecture') or coalesce(p_group, 0) = 0 or a.group_number = p_group))
         )), '[]'::jsonb),
    'remote', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', r.id, 'starts_at', r.starts_at, 'link', r.link, 'module', md.name_ar, 'teaching_type', a.teaching_type,
          'section', a.section_number, 'group', a.group_number,
          'prof', trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')))
        order by r.starts_at)
        from remote_sessions r
        join assignments a on a.id = r.assignment_id
        left join modules md on md.id = a.module_id
        left join professors p on p.id = a.professor_id
       where r.status in ('scheduled', 'done')
         and (r.starts_at at time zone 'Africa/Algiers')::date between p_from and p_to
         and a.level_id = p_level and a.section_number = p_section
         and (a.teaching_type in ('محاضرة', 'lecture') or coalesce(p_group, 0) = 0 or a.group_number = p_group)), '[]'::jsonb));
$$;

revoke all on function public.mk_review(uuid, boolean, uuid, text, boolean) from public, anon;
grant execute on function public.mk_review(uuid, boolean, uuid, text, boolean) to authenticated;
grant execute on function public.tt_week_sessions(uuid, integer, integer, date, date) to anon, authenticated;

select 'makeup_rooms_week ok' as status;
