-- توزيع الطلبة على محلات المجموعة بالتناسب مع طاقة كل محل (لا «املأ الأول ثم الثاني»)،
-- مع هامش تجاوز 5% (محل 50 → 52). فلا يبقى محل فيه بقايا قليلة.
-- p_only_unplaced: يوزع غير الموزعين فقط على المحلات الأقل امتلاء نسبيا، دون المساس بالموزعين.
create or replace function public.exam_assign_students(p_level uuid, p_section integer, p_only_unplaced boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_spec text; v_total int; v_sumcap int; v_n int; v_placed int; v_sid uuid; v_room uuid;
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  v_spec := exam_norm((select name_ar from levels where id = p_level));

  -- إخراج المنقطعين ومن قاعته لم تعد من محلات المجموعة
  delete from exam_student_room sr where sr.level_id = p_level and sr.section = p_section
     and (exists (select 1 from exam_withdrawals w where w.student_id = sr.student_id)
          or not exists (select 1 from exam_section_rooms e where e.level_id = p_level and e.section = p_section and e.room_id = sr.room_id));
  if not p_only_unplaced then
    delete from exam_student_room where level_id = p_level and section = p_section;
  end if;

  select count(*) into v_total from students st
   where exam_norm(st.specialite) = v_spec and st.section = p_section and st.sit_ins = 'Validée'
     and not exists (select 1 from exam_withdrawals w where w.student_id = st.id);

  -- أهداف المحلات: بالتناسب مع الطاقة، بأكبر الباقي، دون تجاوز الطاقة + 5%
  drop table if exists t_rooms;
  create temp table t_rooms on commit drop as
    select r.id, coalesce(r.exam_capacity, 0) as cap, floor(coalesce(r.exam_capacity, 0) * 1.05)::int as capt,
           0 as target, 0::numeric as rem,
           (select count(*) from exam_student_room x where x.room_id = r.id and x.level_id = p_level and x.section = p_section)::int as cur
      from exam_section_rooms esr join rooms r on r.id = esr.room_id
     where esr.level_id = p_level and esr.section = p_section and coalesce(r.exam_capacity, 0) > 0;
  select coalesce(sum(cap), 0) into v_sumcap from t_rooms;
  if v_sumcap > 0 then
    update t_rooms set target = least(capt, floor(v_total::numeric * cap / v_sumcap)::int),
                       rem = v_total::numeric * cap / v_sumcap - floor(v_total::numeric * cap / v_sumcap) where true;
    v_n := v_total - (select sum(target) from t_rooms);
    while v_n > 0 loop
      update t_rooms set target = target + 1
       where id = (select id from t_rooms where target < capt order by rem desc, cap desc limit 1);
      exit when not found;
      update t_rooms set rem = rem - 1 where id = (select id from t_rooms order by rem desc, cap desc limit 1);
      v_n := v_n - 1;
    end loop;
  end if;

  -- الطلبة غير الموزعين، عشوائيا، إلى المحل الأبعد عن هدفه
  for v_sid in
    select st.id from students st
     where exam_norm(st.specialite) = v_spec and st.section = p_section and st.sit_ins = 'Validée'
       and not exists (select 1 from exam_student_room sr where sr.student_id = st.id)
       and not exists (select 1 from exam_withdrawals w where w.student_id = st.id)
     order by random()
  loop
    select id into v_room from t_rooms where cur < capt
     order by (target - cur) desc, cur::numeric / nullif(cap, 0), random() limit 1;
    exit when v_room is null;
    insert into exam_student_room (student_id, level_id, section, room_id) values (v_sid, p_level, p_section, v_room);
    update t_rooms set cur = cur + 1 where id = v_room;
    v_room := null;
  end loop;

  select count(*) into v_placed from exam_student_room where level_id = p_level and section = p_section;
  return jsonb_build_object('placed', v_placed, 'total', v_total, 'unplaced', v_total - v_placed);
end $$;
revoke execute on function public.exam_assign_students(uuid, integer, boolean) from anon, public;
grant execute on function public.exam_assign_students(uuid, integer, boolean) to authenticated;

select 'exam_assign_proportional ok' as status;
