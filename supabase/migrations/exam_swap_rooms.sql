-- ═══════════════════════════════════════════════════════════════════════════
-- مبادلة قاعة بقاعتين في فترة واحدة (كل أيام الامتحان):
--   الفوج الذي في p_room (مثلا قاعة المحاضرات 03، الفترة 3 = ماستر 2 قانون جنائي) ينتقل إلى قاعتين،
--   والفوج الذي في القاعتين ينتقل إلى p_room.
-- اختيار القاعتين (إن لم تُسمَّيا في p_pair): في الطابق الأرضي، لفوج واحد، طلبته فيهما ≤ سعة p_room،
--   وسعتهما ≥ طلبة الفوج المنقول؛ الفوج الذي لا يملك غيرهما أولا، ثم المتجاورتان، ثم الأصغر رقما.
-- الطلبة: يُعاد توزيع الفوجين على قاعاتهما الجديدة. المسؤول عن المقياس يتبع فوجه.
-- الحراسة تبقى مع القاعات؛ في يوم يمتحن فيه فوج واحد فقط تنتقل مع الامتحان. الحصص لا تتغير.
-- المعاينة: select * from exam_swap_rooms(false);
-- التطبيق:  select * from exam_swap_rooms(true);
-- بقاعتين محددتين: select * from exam_swap_rooms(false, array['القاعة 01', 'القاعة 02']);
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.exam_swap_rooms(p_apply boolean default false, p_pair text[] default null,
                                                  p_room text default 'قاعة المحاضرات 03', p_period int default 3)
returns table (القسم text, البيان text, ملاحظة text)
language plpgsql security definer set search_path = public as $$
declare
  v_big uuid; v_bigcap int; v_ground int;
  a record; b record; v_na int; v_r1 uuid; v_r2 uuid; v_nb int; v_c12 int;
  d record; s2 record; v_moved int;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  drop table if exists sw_rep, sw_cand, sw_days;
  create temp table sw_rep (ord int, sec text, item text, note text) on commit drop;

  select id, coalesce(exam_capacity, 0) into v_big, v_bigcap from rooms where trim(name) = p_room;
  if v_big is null then raise exception 'لا توجد قاعة باسم %', p_room; end if;

  -- الفوج الحالي في القاعة الكبيرة
  select esr.level_id, esr.section, l.name_ar into a
    from exam_section_rooms esr join exam_level_period lp on lp.level_id = esr.level_id and lp.period_number = p_period
    join levels l on l.id = esr.level_id
   where esr.room_id = v_big limit 1;
  if a.level_id is null then raise exception '% غير مستعملة في الفترة %', p_room, p_period; end if;
  v_na := (select count(*) from exam_student_room x where x.level_id = a.level_id and x.section = a.section and x.room_id = v_big);

  v_ground := (select min(coalesce(floor, 0)) from rooms where type = 'قاعة' and coalesce(exam_capacity, 0) > 0);

  -- أزواج القاعات المرشحة
  create temp table sw_cand on commit drop as
    select e1.level_id, e1.section, l.name_ar as nm, r1.id as r1, r2.id as r2, r1.name as n1, r2.name as n2,
           coalesce(r1.exam_capacity, 0) + coalesce(r2.exam_capacity, 0) as cap12,
           (select count(*) from exam_student_room x where x.level_id = e1.level_id and x.section = e1.section and x.room_id in (r1.id, r2.id))::int as nb,
           (select count(*) from exam_section_rooms e3 where e3.level_id = e1.level_id and e3.section = e1.section)::int as nrooms,
           abs(coalesce(substring(r1.name from '\d+')::int, 0) - coalesce(substring(r2.name from '\d+')::int, 0)) as dist,
           coalesce(substring(r1.name from '\d+')::int, 999) as num1
      from exam_section_rooms e1
      join exam_section_rooms e2 on e2.level_id = e1.level_id and e2.section = e1.section and e2.room_id <> e1.room_id
      join exam_level_period lp on lp.level_id = e1.level_id and lp.period_number = p_period
      join rooms r1 on r1.id = e1.room_id join rooms r2 on r2.id = e2.room_id
      join levels l on l.id = e1.level_id
     where not (e1.level_id = a.level_id and e1.section = a.section)
       and r1.type = 'قاعة' and r2.type = 'قاعة'
       and ((p_pair is null and coalesce(r1.floor, 0) = v_ground and coalesce(r2.floor, 0) = v_ground and r1.name < r2.name)
            or (p_pair is not null and trim(r1.name) = p_pair[1] and trim(r2.name) = p_pair[2]));
  delete from sw_cand where nb > v_bigcap or cap12 < v_na;

  insert into sw_rep values (1, 'القاعة الكبيرة', p_room || ' (' || v_bigcap || ') — الفترة ' || p_period,
                             a.name_ar || ' م' || a.section || ': ' || v_na || ' طالبا فيها');
  if not exists (select 1 from sw_cand) then
    insert into sw_rep values (2, 'لا مرشح', 'لا توجد قاعتان ' || coalesce('(' || array_to_string(p_pair, '، ') || ')', 'في الطابق الأرضي')
                               || ' لفوج واحد تتحقق فيهما الشروط', 'سمِّ قاعتين في p_pair');
    return query select r.sec, r.item, r.note from sw_rep r order by r.ord, r.item;
    return;
  end if;
  insert into sw_rep
    select 3, 'بدائل', c.n1 || ' + ' || c.n2 || ' (' || c.cap12 || ')', c.nm || ' م' || c.section || ': ' || c.nb || ' طالبا'
      from sw_cand c order by (c.nrooms = 2) desc, c.dist, c.num1 limit 5;
  select * into b from sw_cand c order by (c.nrooms = 2) desc, c.dist, c.num1 limit 1;
  v_r1 := b.r1; v_r2 := b.r2;
  insert into sw_rep values (2, 'الاختيار', b.n1 || ' + ' || b.n2 || ' (' || b.cap12 || ')',
                             b.nm || ' م' || b.section || ' (' || b.nb || ' طالبا) ← ' || p_room || '؛ و' || a.name_ar || ' م' || a.section
                             || ' (' || v_na || ') ← ' || b.n1 || ' + ' || b.n2);

  -- أيام الامتحان للفوجين في هذه الفترة
  create temp table sw_days on commit drop as
    select x.exam_date, x.per,
           bool_or(x.level_id = a.level_id and x.section = a.section) as has_a,
           bool_or(x.level_id = b.level_id and x.section = b.section) as has_b
      from (select dp.exam_date, dp.level_id, dp.section, coalesce(exc.period_number, lp.period_number) as per
              from exam_daily_program dp
              left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
              left join exam_level_period lp on lp.level_id = dp.level_id
             where (dp.level_id = a.level_id and dp.section = a.section) or (dp.level_id = b.level_id and dp.section = b.section)) x
     group by x.exam_date, x.per;

  insert into sw_rep
    select 4, 'الحراسة', to_char(s.exam_date, 'DD/MM') || ' الفترة ' || s.per,
           case when s.has_a and s.has_b then 'الفوجان معا: كل مراقب يبقى في قاعته'
                when s.has_a then a.name_ar || ' وحده: مراقبو ' || p_room || ' ← ' || b.n1 || ' و' || b.n2 || ' ('
                     || coalesce((select string_agg(trim(p.last_name || ' ' || p.first_name), '، ') from exam_room_supervisors rs join professors p on p.id = rs.professor_id
                                   where rs.exam_date = s.exam_date and rs.period_number = s.per and rs.room_id = v_big and not rs.is_leading), '—') || ')'
                else b.nm || ' وحده: مراقبو ' || b.n1 || ' و' || b.n2 || ' ← ' || p_room || ' ('
                     || coalesce((select string_agg(trim(p.last_name || ' ' || p.first_name), '، ') from exam_room_supervisors rs join professors p on p.id = rs.professor_id
                                   where rs.exam_date = s.exam_date and rs.period_number = s.per and rs.room_id in (v_r1, v_r2) and not rs.is_leading), '—') || ')'
           end
      from sw_days s;

  if p_apply then
    -- (1) القاعات
    delete from exam_section_rooms where level_id = a.level_id and section = a.section and room_id = v_big;
    delete from exam_section_rooms where level_id = b.level_id and section = b.section and room_id in (v_r1, v_r2);
    insert into exam_section_rooms (level_id, section, room_id) values (a.level_id, a.section, v_r1), (a.level_id, a.section, v_r2);
    insert into exam_section_rooms (level_id, section, room_id) values (b.level_id, b.section, v_big);
    -- (2) الحراسة في الأيام التي يمتحن فيها فوج واحد
    for d in select * from sw_days where has_a <> has_b loop
      if d.has_a then
        -- مراقبو القاعة الكبيرة ← القاعتان (الدائم أولا إلى الأولى)
        v_moved := 0;
        for s2 in select rs.professor_id from exam_room_supervisors rs join professors p on p.id = rs.professor_id
                  where rs.exam_date = d.exam_date and rs.period_number = d.per and rs.room_id = v_big and not rs.is_leading
                  order by (upper(coalesce(p.username, '')) like 'V%'), p.last_name loop
          update exam_room_supervisors set room_id = case when v_moved = 0 then v_r1 else v_r2 end
           where exam_date = d.exam_date and period_number = d.per and room_id = v_big and professor_id = s2.professor_id and not is_leading;
          v_moved := v_moved + 1;
        end loop;
      else
        update exam_room_supervisors set room_id = v_big
         where exam_date = d.exam_date and period_number = d.per and room_id in (v_r1, v_r2) and not is_leading;
      end if;
    end loop;
    -- (3) المسؤولون عن المقاييس يتبعون أفواجهم
    delete from exam_room_supervisors rs using sw_days s
     where rs.is_leading and rs.exam_date = s.exam_date and rs.period_number = s.per and rs.room_id in (v_big, v_r1, v_r2);
    insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select distinct dp.exam_date, coalesce(exc.period_number, lp.period_number), esr.room_id, ps.professor_id, true
        from exam_daily_program dp
        join exam_program_supervisors ps on ps.program_id = dp.id
        join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section and esr.room_id in (v_big, v_r1, v_r2)
        left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
        left join exam_level_period lp on lp.level_id = dp.level_id
       where coalesce(exc.period_number, lp.period_number) is not null
         and not exists (select 1 from exam_room_supervisors x where x.exam_date = dp.exam_date and x.room_id = esr.room_id
                          and x.professor_id = ps.professor_id and x.is_leading);
    -- (4) الطلبة
    perform exam_assign_students(a.level_id, a.section, false);
    perform exam_assign_students(b.level_id, b.section, false);
    -- (5) ضبط الحاجة (دائم في كل قاعة إن أمكن)
    perform exam_apply_need_rules(true);
    insert into sw_rep
      select 5, 'بعد التطبيق', rm.name, count(*) || ' طالبا'
        from exam_student_room x join rooms rm on rm.id = x.room_id
       where x.room_id in (v_big, v_r1, v_r2)
         and ((x.level_id = a.level_id and x.section = a.section) or (x.level_id = b.level_id and x.section = b.section))
       group by rm.name;
  end if;

  return query select r.sec, r.item, r.note from sw_rep r order by r.ord, r.item;
end $$;
revoke all on function public.exam_swap_rooms(boolean, text[], text, int) from public, anon;
grant execute on function public.exam_swap_rooms(boolean, text[], text, int) to authenticated;

select 'exam_swap_rooms ok' as status;
