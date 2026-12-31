-- ═══════════════════════════════════════════════════════════════════════════
-- عدد المراقبين المطلوب في كل محل حسب السعة (دون المسؤول عن المقياس):
--   المدرج: 4 — دائم على الأقل، والباقي مؤقتون؛ الدائمون الفائضون في الفترة يذهبون إلى المدرج
--   سعة ≤ 30: مراقب واحد دائم
--   سعة 31–49 (قاعات المحاضرات 02–07): 2 — دائم على الأقل
--   سعة 50 فأكثر (غير المدرج): 3 — دائم على الأقل
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.exam_room_need(p_type text, p_cap int)
returns int language sql immutable as $$
  select case when p_type = 'مدرج' then 4 when coalesce(p_cap, 0) <= 30 then 1 when p_cap < 50 then 2 else 3 end $$;

-- أقل عدد من الدائمين حسب نوع المقعد: madraj = مدرج، mohadarat = أكثر من 30، qaaa = ≤ 30
create or replace function public.exam_room_min_perm(p_key text)
returns int language sql immutable as $$
  select 1 $$;

-- يُخرج مؤقتا من محله: إلى «؟» في الفترة نفسها (قاعة فارغة تماما أولا، ثم مدرج أو قاعة محاضرات ناقصة)، وإلا يصير احتياطا
create or replace function public.exam_nr_evict(p_day date, p_period int, p_room uuid, p_vac uuid, p_why text)
returns void language plpgsql set search_path = public as $$
declare v_room uuid;
begin
  select t.room_id into v_room from t_seat t
   where t.day = p_day and t.period = p_period and t.room_id <> p_room
     and (select count(*) from t_sup s where s.day = t.day and s.period = t.period and s.room_id = t.room_id) < t.need
     and (t.typ <> 'qaaa' or not exists (select 1 from t_sup s where s.day = t.day and s.period = t.period and s.room_id = t.room_id))
   order by case t.typ when 'qaaa' then 0 when 'madraj' then 1 else 2 end, t.room_id limit 1;
  if v_room is not null then
    update t_sup s set room_id = v_room where s.day = p_day and s.period = p_period and s.room_id = p_room and s.prof = p_vac;
    insert into t_op values (p_day, p_period, v_room, 'نقل مؤقت', p_vac, p_why || ' في ' || (select name from rooms where id = p_room) || ' ← «؟» هنا');
  else
    delete from t_sup s where s.day = p_day and s.period = p_period and s.room_id = p_room and s.prof = p_vac;
    insert into t_op values (p_day, p_period, p_room, 'رفع مؤقت', p_vac, p_why || ' ← احتياط');
  end if;
end $$;
revoke all on function public.exam_nr_evict(date, int, uuid, uuid, text) from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- تطبيق القاعدة على التوزيع الحالي، في كل يوم وفترة، دون تغيير حصص أي دائم:
--   (0) مراقب في قاعة لم تعد مستعملة في الفترة: الدائم يصير فائضا يُوزَّع، والمؤقت يُنقل إلى «؟».
--   (1) محل فيه أكثر من حاجته: يُنقل المؤقت الزائد إلى «؟» في الفترة نفسها (قاعة فارغة أولا)،
--       وإلا يصير احتياطا. الدائم الزائد يُنقل إلى محل آخر.
--   (2) محل ليس فيه دائم: يأخذ دائما زائدا، أو يبادل مؤقتَه بدائم من محل فيه أكثر من دائم.
--       إن لم يكن فيه مؤقت، يُنقل الدائم ويبقى مكانه «؟». إن لم يوجد دائم فائض: يبقى المؤقت.
--   (3) الفائض يذهب إلى المدرج: الدائم الزائد، والدائم الثاني في قاعة محاضرات،
--       يأخذ مكان مؤقت في المدرج (مبادلة إن كان من قاعة محاضرات، وإلا يصير المؤقت احتياطا)،
--       ثم «؟» في المدرج، حتى 4 دائمين. وإلا يبقى في محله.
--   (4) قاعة ≤ 30 بقيت فارغة تماما: يُنقل إليها مؤقت من مدرج أو قاعة محاضرات، ويبقى مكانه «؟».
--   المدرج يصير 4 تلقائيا: المكان الرابع يظهر «؟» ويُملأ بالمؤقتين.
-- المعاينة: select * from exam_apply_need_rules(false);   التطبيق: select * from exam_apply_need_rules(true);
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.exam_apply_need_rules(p_apply boolean default false)
returns table (التاريخ date, الفترة int, القاعة text, العملية text, الأستاذ text, ملاحظة text)
language plpgsql security definer set search_path = public as $$
declare
  dp record; st record; v_cnt int; v_p int; v_v int; v_x uuid; v_room uuid; v_donor uuid; v_vac uuid; v_loop int;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;

  drop table if exists t_seat, t_sup, t_orig, t_free, t_op;
  create temp table t_seat on commit drop as
    select distinct dpg.exam_date as day, coalesce(exc.period_number, lp.period_number) as period, rm.id as room_id,
           case when rm.type = 'مدرج' then 'madraj' when exam_room_need(rm.type, rm.exam_capacity) > 1 then 'mohadarat' else 'qaaa' end as typ,
           exam_room_need(rm.type, rm.exam_capacity) as need
      from exam_daily_program dpg
      join exam_section_rooms esr on esr.level_id = dpg.level_id and esr.section = dpg.section
      join rooms rm on rm.id = esr.room_id
      left join exam_level_period_exceptions exc on exc.level_id = dpg.level_id and exc.exam_date = dpg.exam_date
      left join exam_level_period lp on lp.level_id = dpg.level_id
     where coalesce(exc.period_number, lp.period_number) is not null;
  create temp table t_sup on commit drop as
    select rs.exam_date as day, rs.period_number as period, rs.room_id, rs.professor_id as prof,
           upper(coalesce(p.username, '')) like 'V%'
             and p.id not in (select professor_id from exam_vac_priority where as_permanent) as is_vac   -- «يُعامل كالدائم»
      from exam_room_supervisors rs join professors p on p.id = rs.professor_id
     where not rs.is_leading;
  create temp table t_orig on commit drop as select * from t_sup;
  create temp table t_free (prof uuid, from_room uuid) on commit drop;
  create temp table t_op (day date, period int, room_id uuid, op text, prof uuid, note text) on commit drop;

  for dp in select distinct day, period from t_seat order by day, period loop
    delete from t_free;

    -- (0) مراقبون في قاعة لم تعد مستعملة في هذه الفترة (بعد إعادة توزيع القاعات)
    for st in select s.prof, s.room_id, s.is_vac from t_sup s
               where s.day = dp.day and s.period = dp.period
                 and not exists (select 1 from t_seat t where t.day = s.day and t.period = s.period and t.room_id = s.room_id) loop
      if st.is_vac then
        perform exam_nr_evict(dp.day, dp.period, st.room_id, st.prof, 'قاعة غير مستعملة');
      else
        delete from t_sup s where s.day = dp.day and s.period = dp.period and s.room_id = st.room_id and s.prof = st.prof;
        insert into t_free values (st.prof, st.room_id);
      end if;
    end loop;

    -- (1) الزائد عن الحاجة
    for st in select t.* from t_seat t where t.day = dp.day and t.period = dp.period loop
      loop
        select count(*), count(*) filter (where is_vac) into v_cnt, v_v from t_sup s
         where s.day = st.day and s.period = st.period and s.room_id = st.room_id;
        exit when v_cnt <= st.need;
        if v_v > 0 then
          select s.prof into v_x from t_sup s where s.day = st.day and s.period = st.period and s.room_id = st.room_id and s.is_vac limit 1;
          perform exam_nr_evict(st.day, st.period, st.room_id, v_x, 'زائد');
        else
          select s.prof into v_x from t_sup s where s.day = st.day and s.period = st.period and s.room_id = st.room_id limit 1;
          delete from t_sup s where s.day = st.day and s.period = st.period and s.room_id = st.room_id and s.prof = v_x;
          insert into t_free values (v_x, st.room_id);
        end if;
      end loop;
    end loop;

    -- (2) محل ينقصه دائم (القاعات ≤ 30 أولا)
    for st in select t.* from t_seat t where t.day = dp.day and t.period = dp.period
               order by case t.typ when 'qaaa' then 0 when 'madraj' then 1 else 2 end, t.room_id loop
      v_loop := 0;
      loop
        v_loop := v_loop + 1; exit when v_loop > 5;
        select count(*), count(*) filter (where not is_vac), count(*) filter (where is_vac) into v_cnt, v_p, v_v from t_sup s
         where s.day = st.day and s.period = st.period and s.room_id = st.room_id;
        exit when v_p >= exam_room_min_perm(st.typ);
        -- (أ) دائم زائد
        select f.prof into v_x from t_free f limit 1;
        if v_x is not null then
          delete from t_free where prof = v_x;
          if v_cnt >= st.need and v_v > 0 then
            select s.prof into v_vac from t_sup s where s.day = st.day and s.period = st.period and s.room_id = st.room_id and s.is_vac limit 1;
            perform exam_nr_evict(st.day, st.period, st.room_id, v_vac, 'أُخلي مكانه لدائم');
          end if;
          insert into t_sup values (st.day, st.period, st.room_id, v_x, false);
          insert into t_op values (st.day, st.period, st.room_id, 'نقل دائم', v_x, 'من محل زائد');
          continue;
        end if;
        -- (ب) دائم من محل فيه أكثر من حده الأدنى
        v_donor := null; v_x := null;
        select t.room_id, s.prof into v_donor, v_x
          from t_seat t join t_sup s on s.day = t.day and s.period = t.period and s.room_id = t.room_id and not s.is_vac
         where t.day = dp.day and t.period = dp.period and t.room_id <> st.room_id
           and (select count(*) from t_sup s2 where s2.day = t.day and s2.period = t.period and s2.room_id = t.room_id and not s2.is_vac)
               > exam_room_min_perm(t.typ)
         order by (select count(*) from t_sup s2 where s2.day = t.day and s2.period = t.period and s2.room_id = t.room_id and not s2.is_vac)
                  - exam_room_min_perm(t.typ) desc, t.room_id
         limit 1;
        if v_donor is null then
          insert into t_op values (st.day, st.period, st.room_id, 'لم يُحل', null,
            case when v_v > 0 then 'مؤقت دون دائم، ولا دائم زائد في الفترة' else 'ينقصه دائم، ولا دائم زائد في الفترة' end);
          exit;
        end if;
        delete from t_sup s where s.day = st.day and s.period = st.period and s.room_id = v_donor and s.prof = v_x;
        if v_v > 0 then
          select s.prof into v_vac from t_sup s where s.day = st.day and s.period = st.period and s.room_id = st.room_id and s.is_vac limit 1;
          update t_sup s set room_id = v_donor where s.day = st.day and s.period = st.period and s.room_id = st.room_id and s.prof = v_vac;
          insert into t_op values (st.day, st.period, v_donor, 'مبادلة', v_vac, 'المؤقت أخذ مكان الدائم');
        end if;
        insert into t_sup values (st.day, st.period, st.room_id, v_x, false);
        insert into t_op values (st.day, st.period, st.room_id, case when v_v > 0 then 'مبادلة' else 'نقل دائم' end, v_x,
          case when v_v > 0 then 'الدائم أخذ مكان المؤقت' else 'مكانه القديم يبقى «؟»' end);
      end loop;
    end loop;

    -- (3) الفائض إلى المدرج: الزائدون، ثم الدائم الثاني فما فوق في قاعات المحاضرات
    for st in select f.prof, f.from_room, true as free from t_free f
              union all
              select s.prof, s.room_id, false from t_sup s join t_seat t on t.day = s.day and t.period = s.period and t.room_id = s.room_id
               where s.day = dp.day and s.period = dp.period and t.typ = 'mohadarat' and not s.is_vac
                 and (select count(*) from t_sup s2 where s2.day = s.day and s2.period = s.period and s2.room_id = s.room_id and not s2.is_vac) > 1
    loop
      -- دائم قاعة محاضرات: ما زال فيها أكثر من دائم؟
      if not st.free and (select count(*) from t_sup s2 where s2.day = dp.day and s2.period = dp.period and s2.room_id = st.from_room and not s2.is_vac) <= 1 then
        continue;
      end if;
      v_room := null; v_vac := null;
      -- (أ) مكان مؤقت في مدرج فيه أقل من 4 دائمين
      select t.room_id, s.prof into v_room, v_vac
        from t_seat t join t_sup s on s.day = t.day and s.period = t.period and s.room_id = t.room_id and s.is_vac
       where t.day = dp.day and t.period = dp.period and t.typ = 'madraj'
       order by (select count(*) from t_sup s2 where s2.day = t.day and s2.period = t.period and s2.room_id = t.room_id and not s2.is_vac), t.room_id
       limit 1;
      if v_room is not null then
        if st.free then
          perform exam_nr_evict(dp.day, dp.period, v_room, v_vac, 'أُخلي مكانه لدائم فائض');
        else
          delete from t_sup s where s.day = dp.day and s.period = dp.period and s.room_id = st.from_room and s.prof = st.prof;
          update t_sup s set room_id = st.from_room where s.day = dp.day and s.period = dp.period and s.room_id = v_room and s.prof = v_vac;
          insert into t_op values (dp.day, dp.period, st.from_room, 'مبادلة', v_vac, 'المؤقت أخذ مكان الدائم الفائض');
        end if;
        insert into t_sup values (dp.day, dp.period, v_room, st.prof, false);
        insert into t_op values (dp.day, dp.period, v_room, 'نقل دائم', st.prof, 'فائض ← مكان مؤقت في المدرج');
        continue;
      end if;
      -- (ب) «؟» في مدرج
      select t.room_id into v_room from t_seat t where t.day = dp.day and t.period = dp.period and t.typ = 'madraj'
         and (select count(*) from t_sup s where s.day = t.day and s.period = t.period and s.room_id = t.room_id) < t.need
       order by t.room_id limit 1;
      if v_room is not null then
        if not st.free then
          delete from t_sup s where s.day = dp.day and s.period = dp.period and s.room_id = st.from_room and s.prof = st.prof;
        end if;
        insert into t_sup values (dp.day, dp.period, v_room, st.prof, false);
        insert into t_op values (dp.day, dp.period, v_room, 'نقل دائم', st.prof,
          case when st.free then 'فائض ← «؟» في المدرج' else 'فائض ← «؟» في المدرج (مكانه القديم «؟»)' end);
        continue;
      end if;
      -- لا مكان في المدرجات: الزائد يبقى في محله، ودائم قاعة المحاضرات لا يتحرك
      if st.free then
        insert into t_sup values (dp.day, dp.period, st.from_room, st.prof, false);
        insert into t_op values (dp.day, dp.period, st.from_room, 'أُبقي', st.prof, 'دائم زائد لا مكان له — بقي في محله');
      end if;
    end loop;

    -- (4) قاعة ≤ 30 فارغة تماما: يُنقل إليها مؤقت من مدرج أو قاعة محاضرات (الأكثر امتلاء)، ويبقى مكانه «؟»
    for st in select t.room_id from t_seat t where t.day = dp.day and t.period = dp.period and t.typ = 'qaaa'
                 and not exists (select 1 from t_sup s where s.day = t.day and s.period = t.period and s.room_id = t.room_id)
               order by t.room_id loop
      v_room := null; v_vac := null;
      select t.room_id, s.prof into v_room, v_vac
        from t_seat t join t_sup s on s.day = t.day and s.period = t.period and s.room_id = t.room_id and s.is_vac
       where t.day = dp.day and t.period = dp.period and t.typ <> 'qaaa'
       order by (select count(*) from t_sup s2 where s2.day = t.day and s2.period = t.period and s2.room_id = t.room_id)::numeric / t.need desc,
                case t.typ when 'madraj' then 0 else 1 end, t.room_id
       limit 1;
      if v_room is null then
        insert into t_op values (dp.day, dp.period, st.room_id, 'لم يُحل', null, 'قاعة فارغة، ولا مؤقت في المدرجات وقاعات المحاضرات');
        continue;
      end if;
      update t_sup s set room_id = st.room_id where s.day = dp.day and s.period = dp.period and s.room_id = v_room and s.prof = v_vac;
      update t_op o set note = 'ينقصه دائم، ولا دائم زائد — أُعطي مؤقتا'
       where o.day = dp.day and o.period = dp.period and o.room_id = st.room_id and o.op = 'لم يُحل';
      insert into t_op values (dp.day, dp.period, st.room_id, 'نقل مؤقت', v_vac,
        'من ' || (select name from rooms where id = v_room) || ' إلى قاعة فارغة (مكانه هناك «؟»)');
    end loop;
  end loop;

  if p_apply then
    delete from exam_room_supervisors rs
     where not rs.is_leading
       and exists (select 1 from t_orig o where o.day = rs.exam_date and o.period = rs.period_number and o.room_id = rs.room_id and o.prof = rs.professor_id)
       and not exists (select 1 from t_sup s where s.day = rs.exam_date and s.period = rs.period_number and s.room_id = rs.room_id and s.prof = rs.professor_id);
    insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select s.day, s.period, s.room_id, s.prof, false from t_sup s
       where not exists (select 1 from t_orig o where o.day = s.day and o.period = s.period and o.room_id = s.room_id and o.prof = s.prof);
    -- أيام الحراسة للمؤقتين المرفوعين فقط (الدائمون لم تتغير فتراتهم)
    delete from exam_supervision_days esd using (select distinct prof, day from t_op where op = 'رفع مؤقت') x
     where esd.professor_id = x.prof and esd.exam_date = x.day;
    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
      select rs.professor_id, rs.exam_date, array_agg(distinct rs.period_number order by rs.period_number), false
        from exam_room_supervisors rs
       where not rs.is_leading and (rs.professor_id, rs.exam_date) in (select distinct prof, day from t_op where op = 'رفع مؤقت')
       group by rs.professor_id, rs.exam_date;
  end if;

  return query
    select o.day, o.period, rm.name, o.op, trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')), o.note
      from t_op o left join rooms rm on rm.id = o.room_id left join professors p on p.id = o.prof
     order by o.day, o.period, rm.name, o.op;
end $$;
revoke all on function public.exam_apply_need_rules(boolean) from public, anon;
grant execute on function public.exam_apply_need_rules(boolean) to authenticated;

select 'exam_need_rules ok' as status;
