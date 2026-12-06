-- ═══════════════════════════════════════════════════════════════════════════
-- منع تعارض الحصص المبرمجة مع وقت الطلبة ووقت الأستاذ
--   sess_busy(...) : كل الأوقات المشغولة في تاريخ معيّن لطلبة الحصة (المجموعة/الفوج/التجمع)
--                    ولأستاذها: التوقيت الثابت + الحصص التعويضية/الإضافية/التجمع + الحصص عن بعد.
--   • الأستاذ: الأوقات المتعارضة لا تظهر له أصلا، والخادم يرفض الطلب إن وُجد تعارض.
--   • رئيس القسم والإدارة: تنبيه مع تأكيد (مثل القاعة المشغولة).
-- لا يغيّر أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════

-- اسم اليوم كما يُحفظ في time_slots (بالعربية أو بالإنجليزية)
create or replace function public.sess_dow_names(p_date date) returns text[] language sql immutable as $$
  select case extract(dow from p_date)::int
    when 0 then array['الأحد', 'sunday']   when 1 then array['الاثنين', 'monday']
    when 2 then array['الثلاثاء', 'tuesday'] when 3 then array['الأربعاء', 'wednesday']
    when 4 then array['الخميس', 'thursday']  when 5 then array['الجمعة', 'friday']
    else array['السبت', 'saturday'] end
$$;

-- الطلبة المعنيون بحصة: (المستوى، المجموعة، الفوج) — الفوج فارغ = المجموعة كلها
create or replace function public.sess_units(p_assignment uuid, p_groups jsonb)
returns table (level_id uuid, s int, g int) language sql stable security definer set search_path = public as $$
  select a.level_id, (x->>'section')::int, nullif(x->>'group', '')::int
    from assignments a, jsonb_array_elements(p_groups) x
   where a.id = p_assignment and jsonb_typeof(p_groups) = 'array' and jsonb_array_length(p_groups) > 0
  union all
  select a.level_id, a.section_number,
         case when a.teaching_type in ('محاضرة', 'lecture') then null else a.group_number end
    from assignments a
   where a.id = p_assignment and (p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) = 0)
$$;

-- هل تتقاطع حصة (إسناد + قائمة أفواج) مع طلبة الحصة الجديدة؟
create or replace function public.sess_overlap(p_assignment uuid, p_groups jsonb, q_assignment uuid, q_groups jsonb)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from sess_units(p_assignment, p_groups) u join sess_units(q_assignment, q_groups) v
                   on v.level_id = u.level_id and v.s = u.s and (u.g is null or v.g is null or u.g = v.g))
$$;

create or replace function public.sess_busy(p_assignment uuid, p_groups jsonb, p_date date, p_exclude uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (select professor_id from assignments where id = p_assignment),
  items as (
    -- 1) التوقيت الثابت (السداسي الأول)
    select left(ts.start_time::text, 5) st, left(ts.end_time::text, 5) en, a.id aid, a.professor_id pid,
           coalesce(sc.custom_module, md.name_ar) module, a.teaching_type tt, 'التوقيت' src
      from schedules sc
      join assignments a on a.id = sc.assignment_id
      join time_slots ts on ts.id = sc.time_slot_id
      left join modules md on md.id = a.module_id
     where sc.academic_year = '2026-2027' and coalesce(sc.semester, 1) = 1
       and lower(replace(trim(coalesce(ts.day, '')), 'إ', 'ا')) = any (sess_dow_names(p_date))
       and (sess_overlap(p_assignment, p_groups, a.id, null) or a.professor_id = (select professor_id from me))
    union all
    -- 2) الحصص المبرمجة (مقبولة أو تنتظر الموافقة)
    select left(ts.start_time::text, 5), left(ts.end_time::text, 5), a.id, a.professor_id, md.name_ar, a.teaching_type,
           case when m.status = 'pending' then coalesce(m.kind, 'تعويضية') || ' (طلب قيد المراجعة)' else coalesce(m.kind, 'تعويضية') end
      from makeup_requests m
      join assignments a on a.id = m.assignment_id
      join time_slots ts on ts.id = m.time_slot_id
      left join modules md on md.id = a.module_id
     where m.requested_date = p_date and m.status in ('pending', 'approved')
       and m.id is distinct from p_exclude
       and (sess_overlap(p_assignment, p_groups, a.id, case when m.kind = 'تجمع' then m.group_list end)
            or a.professor_id = (select professor_id from me))
    union all
    -- 3) الحصص عن بعد (ساعة ونصف)
    select to_char(r.starts_at at time zone 'Africa/Algiers', 'HH24:MI'),
           to_char((r.starts_at + interval '90 minutes') at time zone 'Africa/Algiers', 'HH24:MI'),
           a.id, a.professor_id, md.name_ar, a.teaching_type, 'عن بعد'
      from remote_sessions r
      join assignments a on a.id = r.assignment_id
      left join modules md on md.id = a.module_id
     where (r.starts_at at time zone 'Africa/Algiers')::date = p_date and r.status in ('pending', 'scheduled')
       and r.id is distinct from p_exclude
       and (sess_overlap(p_assignment, p_groups, a.id, null) or a.professor_id = (select professor_id from me))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'start', i.st, 'end', i.en,
           'why', case when i.pid = (select professor_id from me) and not sess_overlap(p_assignment, p_groups, i.aid, null)
                       then 'الأستاذ يدرّس في هذا الوقت: ' else 'للطلبة في هذا الوقت: ' end
                  || coalesce(i.module, '—')
                  || case when i.tt in ('محاضرة', 'lecture') then ' (محاضرة)' else ' (أعمال موجهة)' end
                  || case when i.src = 'التوقيت' then '' else ' — ' || i.src end
                  || coalesce(' — أ. ' || nullif(trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')), ''), ''))
           order by i.st), '[]'::jsonb)
    from items i left join professors p on p.id = i.pid
$$;

-- أول تعارض مع وقت معيّن (للرفض في الخادم)
create or replace function public.sess_conflict(p_assignment uuid, p_groups jsonb, p_date date, p_start text, p_end text,
                                                p_exclude uuid default null)
returns text language sql stable security definer set search_path = public as $$
  select x->>'why' from jsonb_array_elements(sess_busy(p_assignment, p_groups, p_date, p_exclude)) x
   where x->>'start' < p_end and p_start < x->>'end'
   limit 1
$$;

-- الأستاذ: يُرفض الطلب إن تعارض (الإدارة تُنبَّه في الواجهة فقط)
create or replace function public.mk_prof_request(p_assignment uuid, p_date date, p_slot uuid, p_room uuid, p_notes text,
                                                  p_kind text default 'تعويضية', p_groups jsonb default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_prof uuid; v_id uuid; v_ts record; v_c text;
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
  select left(start_time::text, 5) st, left(end_time::text, 5) en into v_ts from time_slots where id = p_slot;
  v_c := sess_conflict(p_assignment, case when p_kind = 'تجمع' then p_groups end, p_date, v_ts.st, v_ts.en);
  if v_c is not null then raise exception 'لا يمكن برمجة الحصة في هذا الوقت. %', v_c; end if;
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

-- الحصة عن بعد: الأستاذ يُرفض إن تعارضت (الإدارة تُنبَّه في الواجهة)
create or replace function public.remote_session_save(p_id uuid, p_assignment_id uuid, p_starts_at timestamp with time zone, p_link text)
 returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v_who text; v_new uuid; v_asg_id uuid; v_admin boolean; v_c text; v_loc timestamp;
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
  if not v_admin then
    v_loc := p_starts_at at time zone 'Africa/Algiers';
    v_c := sess_conflict(v_asg_id, null, v_loc::date, to_char(v_loc, 'HH24:MI'),
                         to_char(v_loc + interval '90 minutes', 'HH24:MI'), p_id);
    if v_c is not null then raise exception 'لا يمكن برمجة الحصة في هذا الوقت. %', v_c; end if;
  end if;

  if p_id is null then
    insert into remote_sessions (assignment_id, starts_at, link, created_by_name, status)
    values (v_asg_id, p_starts_at, trim(p_link), v_who, case when v_admin then 'scheduled' else 'pending' end)
    returning id into v_new;
    return v_new;
  end if;
  update remote_sessions set starts_at = p_starts_at, link = trim(p_link), updated_at = now(),
         status = case when v_admin then status else 'pending' end
   where id = p_id and status in ('pending', 'scheduled');
  if not found then raise exception 'لا يمكن تعديل جلسة تمّت أو أُلغيت أو رُفضت'; end if;
  return p_id;
end $function$;

revoke all on function public.sess_units(uuid, jsonb), public.sess_overlap(uuid, jsonb, uuid, jsonb),
  public.sess_conflict(uuid, jsonb, date, text, text, uuid) from public, anon, authenticated;
revoke all on function public.sess_busy(uuid, jsonb, date, uuid) from public, anon;
grant execute on function public.sess_busy(uuid, jsonb, date, uuid) to authenticated;

select 'session_conflicts ok' as status;
