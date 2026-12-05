-- ═══════════════════════════════════════════════════════════════════════════
-- الأستاذ يبرمج كل أنواع الحصص (تعويضية، إضافية، تجمع، عن بعد) لمقاييسه، محاضرة أو أعمالا موجهة.
-- كل ما يبرمجه الأستاذ يمر بموافقة رئيس القسم. ما يبرمجه رئيس القسم والإدارة يُقبل مباشرة.
-- الطالب يرى الحصص عن بعد لمحاضرات مجموعته ولأعمال فوجه.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1) الحصص عن بعد: حالتان جديدتان «pending» (تنتظر الموافقة) و«rejected» (مرفوضة)
alter table public.remote_sessions drop constraint if exists remote_sessions_status_check;
alter table public.remote_sessions add constraint remote_sessions_status_check
  check (status in ('pending', 'scheduled', 'done', 'cancelled', 'rejected'));

-- 2) حفظ حصة عن بعد: محاضرة أو أعمال موجهة. الأستاذ ← «pending»، الإدارة ← «scheduled»
create or replace function public.remote_session_save(p_id uuid, p_assignment_id uuid, p_starts_at timestamp with time zone, p_link text)
 returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v_who text; v_new uuid; v_asg_id uuid; v_admin boolean;
begin
  v_asg_id := p_assignment_id;
  if p_id is not null then
    select assignment_id into v_asg_id from remote_sessions where id = p_id;
    if v_asg_id is null then raise exception 'الجلسة غير موجودة'; end if;
  end if;
  v_who := remote_can_manage(v_asg_id);
  if v_who is null then raise exception 'غير مسموح'; end if;
  v_admin := exists (select 1 from admins where user_id = auth.uid() and coalesce(is_active, true));
  if p_starts_at is null then raise exception 'حدّد التاريخ والساعة'; end if;
  if p_link is null or trim(p_link) !~* '^https?://\S+$' then raise exception 'الرابط غير صحيح: يجب أن يبدأ بـ https://'; end if;
  if not exists (select 1 from assignments a where a.id = v_asg_id) then
    raise exception 'الإسناد غير موجود';
  end if;

  if p_id is null then
    insert into remote_sessions (assignment_id, starts_at, link, created_by_name, status)
    values (v_asg_id, p_starts_at, trim(p_link), v_who, case when v_admin then 'scheduled' else 'pending' end)
    returning id into v_new;
    return v_new;
  end if;
  -- تعديل الأستاذ يعيد الحصة إلى المراجعة
  update remote_sessions set starts_at = p_starts_at, link = trim(p_link), updated_at = now(),
         status = case when v_admin then status else 'pending' end
   where id = p_id and status in ('pending', 'scheduled');
  if not found then raise exception 'لا يمكن تعديل جلسة تمّت أو أُلغيت أو رُفضت'; end if;
  return p_id;
end $function$;

-- 3) رئيس القسم (أو الإدارة) يقبل أو يرفض حصة عن بعد اقترحها أستاذ
create or replace function public.remote_session_decide(p_id uuid, p_ok boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_admin record; v_dept text;
begin
  select role, department into v_admin from admins where user_id = auth.uid() and coalesce(is_active, true) limit 1;
  if not found or v_admin.role not in ('super_admin', 'admin', 'dept_head') then raise exception 'غير مصرح'; end if;
  select l.department into v_dept from remote_sessions r join assignments a on a.id = r.assignment_id
    join levels l on l.id = a.level_id where r.id = p_id;
  if v_dept is null then raise exception 'الجلسة غير موجودة'; end if;
  if v_admin.role = 'dept_head' and v_dept is distinct from v_admin.department then raise exception 'ليست من قسمك'; end if;
  update remote_sessions set status = case when p_ok then 'scheduled' else 'rejected' end, updated_at = now()
   where id = p_id and status = 'pending';
  if not found then raise exception 'خطأ، يجب تحديث الصفحة'; end if;
end $$;

-- 3ب) إنجاز/إلغاء: يشمل الحصة التي تنتظر الموافقة (يلغيها الأستاذ قبل الموافقة)
create or replace function public.remote_session_status(p_id uuid, p_status text)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_asg uuid;
begin
  if p_status not in ('done', 'cancelled') then raise exception 'حالة غير صحيحة'; end if;
  select assignment_id into v_asg from remote_sessions where id = p_id;
  if v_asg is null then raise exception 'الجلسة غير موجودة'; end if;
  if remote_can_manage(v_asg) is null then raise exception 'غير مسموح'; end if;
  update remote_sessions set status = p_status, updated_at = now()
   where id = p_id and (status = 'scheduled' or (status = 'pending' and p_status = 'cancelled'));
end $function$;

-- 4) قائمة الإدارة: المقبولة القادمة + التي تنتظر الموافقة
create or replace function public.rs_admin_list()
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_admin record;
begin
  select role, department into v_admin from admins where user_id = auth.uid() and coalesce(is_active, true) limit 1;
  if not found or v_admin.role not in ('super_admin', 'admin', 'dept_head') then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(j order by starts_at) from (
    select r.starts_at, jsonb_build_object(
      'id', r.id, 'starts_at', r.starts_at, 'link', r.link, 'status', r.status, 'fb_post_id', r.fb_post_id,
      'teaching_type', a.teaching_type, 'section_number', a.section_number, 'group_number', a.group_number,
      'module', m.name_ar, 'level', l.name_ar, 'created_by_name', r.created_by_name,
      'professor', trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, ''))) as j
    from remote_sessions r
    join assignments a on a.id = r.assignment_id
    join levels l on l.id = a.level_id
    left join modules m on m.id = a.module_id
    left join professors p on p.id = a.professor_id
    where r.status in ('scheduled', 'pending') and r.starts_at >= now() - interval '1 day'
      and (v_admin.role <> 'dept_head' or l.department = v_admin.department)
  ) t), '[]'::jsonb);
end; $function$;

-- 5) الأستاذ: حصصه عن بعد بحالاتها
create or replace function public.rs_prof_list()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'starts_at', r.starts_at, 'link', r.link, 'status', r.status, 'created_at', r.created_at,
      'teaching_type', a.teaching_type, 'section_number', a.section_number, 'group_number', a.group_number,
      'module', m.name_ar, 'level', l.name_ar) order by r.starts_at desc), '[]'::jsonb)
    from remote_sessions r
    join assignments a on a.id = r.assignment_id
    join professors p on p.id = a.professor_id and p.user_id = auth.uid()
    join levels l on l.id = a.level_id
    left join modules m on m.id = a.module_id
   where r.starts_at >= now() - interval '30 days';
$$;

-- 6) الأستاذ يطلب حصة حضورية (تعويضية، إضافية، تجمع) — تنتظر موافقة رئيس القسم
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
  if p_date is null or p_slot is null or p_room is null then raise exception 'أكمل كل الخانات'; end if;
  if p_date < (now() at time zone 'Africa/Algiers')::date + 2 then raise exception 'التاريخ يجب أن يكون بعد 48 ساعة على الأقل'; end if;
  if coalesce(p_kind, 'تعويضية') not in ('تعويضية', 'إضافية', 'تجمع') then raise exception 'نوع الحصة غير صحيح'; end if;
  if p_kind = 'تجمع' and (p_groups is null or jsonb_array_length(p_groups) = 0) then
    raise exception 'اختر فوجا أو مجموعة واحدة على الأقل للتجمع';
  end if;
  if exists (select 1 from makeup_requests where time_slot_id = p_slot and requested_date = p_date
               and room_id = p_room and status in ('pending', 'approved'))
     or exists (select 1 from schedules where time_slot_id = p_slot and room_id = p_room and academic_year = '2026-2027') then
    raise exception 'القاعة مشغولة في هذا التوقيت';
  end if;
  insert into makeup_requests (professor_id, assignment_id, time_slot_id, room_id, requested_date, academic_year,
                               status, notes, created_by_admin, kind, group_list)
  values (v_prof, p_assignment, p_slot, p_room, p_date, '2026-2027', 'pending', nullif(trim(p_notes), ''), false,
          coalesce(p_kind, 'تعويضية'), case when p_kind = 'تجمع' then p_groups else null end)
  returning id into v_id;
  return v_id;
end $$;

-- 7) الطالب: الحصص عن بعد لمحاضرات مجموعته ولأعمال فوجه (مع مقارنة التخصص المتسامحة)
create or replace function public.student_remote_sessions(p_bac text, p_year integer)
 returns json language plpgsql security definer set search_path to 'public' as $function$
declare s record;
begin
  select id, section, groupe, specialite, sit_ins into s from students
   where trim(mat_bac) = trim(coalesce(p_bac, '')) and annee_bac = p_year limit 1;
  if not found or lower(coalesce(s.sit_ins, '')) not like 'valid%' then return '[]'::json; end if;
  return coalesce((
    select json_agg(json_build_object(
             'id', rs.id, 'starts_at', rs.starts_at, 'link', rs.link,
             'module_name', m.name_ar, 'teaching_type', a.teaching_type, 'group_number', a.group_number,
             'professor_name', trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')))
           order by rs.starts_at)
      from remote_sessions rs
      join assignments a on a.id = rs.assignment_id
      join levels l on l.id = a.level_id
      join modules m on m.id = a.module_id
      left join professors p on p.id = a.professor_id
     where rs.status = 'scheduled'
       and rs.starts_at + interval '2 hours' > now()
       and a.academic_year = '2026-2027' and a.semester = 1
       and a.section_number = s.section
       and (a.teaching_type in ('محاضرة', 'lecture') or a.group_number = s.groupe)
       and tm_norm(l.name_ar) = tm_norm(s.specialite)
  ), '[]'::json);
end $function$;

revoke all on function public.remote_session_decide(uuid, boolean), public.rs_prof_list(),
  public.mk_prof_request(uuid, date, uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.remote_session_decide(uuid, boolean), public.rs_prof_list(),
  public.mk_prof_request(uuid, date, uuid, uuid, text, text, jsonb) to authenticated;

select 'prof_sessions_all_kinds ok' as status;
