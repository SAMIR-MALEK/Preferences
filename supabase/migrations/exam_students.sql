-- ═══════════════════════════════════════════════════════════════════════════
-- الامتحانات — قوائم الطلبة: الانقطاع عن الدراسة، نقل الطلبة بين القاعات، توزيع غير الموزعين
--   • الانقطاع: طالب لم يحضر أي حصة طيلة السداسي (له حصص مسجلة وصفر حضور) → مرشح.
--     رئيس القسم يثبّت أو يلغي. المنقطع يُمنع من كل الامتحانات: لا يُعدّ ولا يوزَّع.
--   • الإقصاء من مقياس: يُقرأ من attendance_exclusions (المثبَّت من رئيس القسم في صفحة الغيابات).
-- لا يحذف أي بيانات (سوى إخراج المنقطع المثبَّت من توزيع القاعات).
-- ═══════════════════════════════════════════════════════════════════════════

-- 1) جدول الانقطاع
create table if not exists public.exam_withdrawals (
  student_id    uuid primary key references public.students(id) on delete cascade,
  level_id      uuid not null references public.levels(id) on delete cascade,
  academic_year text not null default '2026-2027',
  sessions_count int,
  note          text,
  decided_by    uuid default auth.uid(),
  decided_at    timestamptz not null default now()
);
alter table public.exam_withdrawals enable row level security;
drop policy if exists dept_manage on public.exam_withdrawals;
create policy dept_manage on public.exam_withdrawals for all to authenticated
  using (public.exam_can_level(level_id)) with check (public.exam_can_level(level_id));

-- من نقل الطالب يدويا
alter table public.exam_student_room add column if not exists moved_by uuid;
alter table public.exam_student_room add column if not exists moved_at timestamptz;

-- 2) المستويات التي يسيّرها المستخدم
create or replace function public.exam_my_levels() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from levels where coalesce(is_active, true) and exam_can_level(id)
$$;

-- 3) كل طلبة المستوى مع القاعة، الانقطاع، الإقصاء من المقاييس، وحضورهم
create or replace function public.exam_level_students(p_level uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with st as (
    select s.* from students s
     where exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))
       and s.sit_ins = 'Validée' and s.section is not null
       and exam_can_level(p_level)
  ), att as (
    select ar.student_id, count(*) as n, count(*) filter (where ar.status = 'حاضر') as present
      from attendance_records ar
      join attendance_sessions ses on ses.id = ar.session_id and ses.academic_year = '2026-2027'
     where ar.student_id in (select id from st)
     group by ar.student_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', st.id, 'last_name', st.last_name, 'first_name', st.first_name,
           'mat', st.mat_etudiant, 'section', st.section, 'groupe', st.groupe,
           'room_id', sr.room_id, 'moved', sr.moved_at is not null,
           'sessions', coalesce(att.n, 0), 'present', coalesce(att.present, 0),
           'withdrawn', w.student_id is not null, 'withdrawn_note', w.note,
           'exclusions', (select coalesce(jsonb_agg(jsonb_build_object('module_id', e.module_id, 'module', m.name_ar)), '[]'::jsonb)
                            from attendance_exclusions e left join modules m on m.id = e.module_id
                           where e.student_id = st.id and e.academic_year = '2026-2027'))
         order by st.last_name, st.first_name), '[]'::jsonb)
    from st
    left join exam_student_room sr on sr.student_id = st.id
    left join att on att.student_id = st.id
    left join exam_withdrawals w on w.student_id = st.id
$$;

-- 4) تثبيت / إلغاء الانقطاع
create or replace function public.exam_set_withdrawal(p_level uuid, p_student uuid, p_on boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  if not exists (select 1 from students s where s.id = p_student
                   and exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))) then
    raise exception 'الطالب ليس من هذا المستوى';
  end if;
  if p_on then
    select count(*) into v_n from attendance_records ar
      join attendance_sessions ses on ses.id = ar.session_id and ses.academic_year = '2026-2027'
     where ar.student_id = p_student;
    insert into exam_withdrawals (student_id, level_id, sessions_count, note)
    values (p_student, p_level, v_n, nullif(trim(coalesce(p_note, '')), ''))
    on conflict (student_id) do update set note = excluded.note, decided_by = auth.uid(), decided_at = now();
    delete from exam_student_room where student_id = p_student;
  else
    delete from exam_withdrawals where student_id = p_student;
  end if;
end $$;

-- 5) نقل طلبة إلى قاعة (يجب أن تكون القاعة من قاعات مجموعة كل طالب)
create or replace function public.exam_move_students(p_level uuid, p_students uuid[], p_room uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_bad int; v_n int;
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  select count(*) into v_bad from students s
   where s.id = any(p_students)
     and (exam_norm(s.specialite) <> exam_norm((select name_ar from levels where id = p_level))
          or not exists (select 1 from exam_section_rooms e where e.level_id = p_level and e.section = s.section and e.room_id = p_room)
          or exists (select 1 from exam_withdrawals w where w.student_id = s.id));
  if v_bad > 0 then raise exception 'القاعة ليست من قاعات مجموعة % طالب محدَّد، أو منهم منقطعون', v_bad; end if;
  insert into exam_student_room (student_id, level_id, section, room_id, moved_by, moved_at)
  select s.id, p_level, s.section, p_room, auth.uid(), now() from students s where s.id = any(p_students)
  on conflict (student_id) do update set room_id = excluded.room_id, level_id = excluded.level_id,
    section = excluded.section, moved_by = excluded.moved_by, moved_at = excluded.moved_at;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 6) التوزيع: يستبعد المنقطعين؛ p_only_unplaced = وزّع غير الموزعين فقط في الأماكن الشاغرة
drop function if exists public.exam_assign_students(uuid, integer);
create or replace function public.exam_assign_students(p_level uuid, p_section integer, p_only_unplaced boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_room record; v_student record; v_remaining int; v_total int := 0; v_placed int := 0; v_spec text;
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  v_spec := exam_norm((select name_ar from levels where id = p_level));
  -- إخراج المنقطعين ومن لم يعد في المجموعة
  delete from exam_student_room sr where sr.level_id = p_level and sr.section = p_section
     and (exists (select 1 from exam_withdrawals w where w.student_id = sr.student_id)
          or not exists (select 1 from exam_section_rooms e where e.level_id = p_level and e.section = p_section and e.room_id = sr.room_id));
  if not p_only_unplaced then
    delete from exam_student_room where level_id = p_level and section = p_section;
  end if;
  for v_room in
    select r.id, coalesce(r.exam_capacity, 0)
             - (select count(*) from exam_student_room x where x.room_id = r.id and x.level_id = p_level and x.section = p_section) as cap
      from exam_section_rooms esr join rooms r on r.id = esr.room_id
     where esr.level_id = p_level and esr.section = p_section
     order by r.exam_capacity desc nulls last
  loop
    v_remaining := greatest(v_room.cap, 0);
    continue when v_remaining = 0;
    for v_student in
      select st.id from students st
       where exam_norm(st.specialite) = v_spec and st.section = p_section and st.sit_ins = 'Validée'
         and not exists (select 1 from exam_student_room sr where sr.student_id = st.id)
         and not exists (select 1 from exam_withdrawals w where w.student_id = st.id)
       order by random()
       limit v_remaining
    loop
      insert into exam_student_room (student_id, level_id, section, room_id)
      values (v_student.id, p_level, p_section, v_room.id);
      v_placed := v_placed + 1;
    end loop;
  end loop;
  select count(*) into v_total from students st
   where exam_norm(st.specialite) = v_spec and st.section = p_section and st.sit_ins = 'Validée'
     and not exists (select 1 from exam_withdrawals w where w.student_id = st.id);
  select count(*) into v_placed from exam_student_room where level_id = p_level and section = p_section;
  return jsonb_build_object('placed', v_placed, 'total', v_total, 'unplaced', v_total - v_placed);
end $$;

-- 7) العدّ لا يشمل المنقطعين
create or replace function public.exam_level_sections(p_level uuid)
returns table(section integer, student_count integer)
language sql stable security definer set search_path = public as $$
  select st.section, count(*)::int
    from students st
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.sit_ins = 'Validée' and st.section is not null
     and not exists (select 1 from exam_withdrawals w where w.student_id = st.id)
     and exam_can_level(p_level)
   group by st.section
   order by st.section
$$;

create or replace function public.exam_section_count(p_level uuid, p_section integer, p_program uuid default null)
returns integer language sql stable security definer set search_path = public as $$
  select case when not exam_can_level(p_level) then 0 else (select count(*) from students st
           where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
             and st.section = p_section and st.sit_ins = 'Validée'
             and not exists (select 1 from exam_withdrawals w where w.student_id = st.id))
       - coalesce((select count(*) from exam_exclusions e where e.program_id = p_program), 0) end
$$;

create or replace function public.exam_section_assignment(p_level uuid, p_section integer)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'student_id', st.id, 'last_name', st.last_name, 'first_name', st.first_name,
           'mat_etudiant', st.mat_etudiant, 'room_id', sr.room_id, 'room_name', r.name)
         order by st.last_name, st.first_name), '[]'::jsonb)
    from students st
    left join exam_student_room sr on sr.student_id = st.id
    left join rooms r on r.id = sr.room_id
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.section = p_section and st.sit_ins = 'Validée'
     and not exists (select 1 from exam_withdrawals w where w.student_id = st.id)
     and exam_can_level(p_level)
$$;

-- لا تنفيذ للزائر غير المسجَّل
revoke execute on function public.exam_my_levels() from anon, public;
revoke execute on function public.exam_level_students(uuid) from anon, public;
revoke execute on function public.exam_set_withdrawal(uuid, uuid, boolean, text) from anon, public;
revoke execute on function public.exam_move_students(uuid, uuid[], uuid) from anon, public;
revoke execute on function public.exam_assign_students(uuid, integer, boolean) from anon, public;
grant execute on function public.exam_my_levels() to authenticated;
grant execute on function public.exam_level_students(uuid) to authenticated;
grant execute on function public.exam_set_withdrawal(uuid, uuid, boolean, text) to authenticated;
grant execute on function public.exam_move_students(uuid, uuid[], uuid) to authenticated;
grant execute on function public.exam_assign_students(uuid, integer, boolean) to authenticated;

select 'exam_students ok' as status;
