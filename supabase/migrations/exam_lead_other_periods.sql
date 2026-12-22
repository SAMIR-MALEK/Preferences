-- مسؤول المقياس يُعفى من الحراسة في فترة تسيير امتحانه فقط، ويحرس باقي فترات اليوم
-- (حتى لو كانت فترته في وسط اليوم). إن كان مسؤولا عن امتحانين في نفس اليوم، يُعفى في فترتيهما.
-- حراسته في الفترات الأخرى تُحسب في العدالة مثل غيره.
CREATE OR REPLACE FUNCTION public.exam_build_supervision()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_day date;
  v_excluded uuid[];
  v_counters jsonb := '{}'::jsonb;
  v_warnings jsonb[] := '{}';
  v_active int[]; v_min_p int; v_max_p int;
  v_prof record; v_period int; v_type_key text;
  v_used_today uuid[];
  v_pid uuid;
  v_ctid tid; v_room uuid;
begin
  if not pc_is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;

  delete from exam_room_supervisors;
  delete from exam_supervision_days;
  drop table if exists t_need; drop table if exists t_lead;
  create temp table t_need (room_id uuid, period int, type text, type_key text, need int, filled int default 0) on commit drop;
  create temp table t_lead (professor_id uuid, period int, handled boolean default false) on commit drop;

  select array_agg(professor_id) into v_excluded from exam_excluded_professors();
  v_excluded := coalesce(v_excluded, '{}');

  for v_day in select distinct exam_date from exam_daily_program order by exam_date
  loop
    delete from t_need; delete from t_lead;
    v_used_today := '{}';

    select array_agg(distinct p) into v_active from (
      select coalesce(
               (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = v_day),
               (select period_number from exam_level_period lp where lp.level_id = dp.level_id)) as p
        from exam_daily_program dp where dp.exam_date = v_day
    ) q;
    if v_active is null or array_length(v_active, 1) = 0 then continue; end if;
    select min(x), max(x) into v_min_p, v_max_p from unnest(v_active) x;

    insert into t_need (room_id, period, type, type_key, need)
    select r.id, coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = esr.level_id and x.exam_date = v_day),
             (select period_number from exam_level_period lp where lp.level_id = esr.level_id)),
           r.type, case r.type when 'مدرج' then 'madraj' when 'قاعة محاضرات' then 'mohadarat' else 'qaaa' end,
           case r.type when 'مدرج' then 3 when 'قاعة محاضرات' then 2 else 1 end
      from exam_daily_program dp
      join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
      join rooms r on r.id = esr.room_id
     where dp.exam_date = v_day;

    insert into t_lead (professor_id, period)
    select distinct ps.professor_id, coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = v_day),
             (select period_number from exam_level_period lp where lp.level_id = dp.level_id))
      from exam_daily_program dp join exam_program_supervisors ps on ps.program_id = dp.id
     where dp.exam_date = v_day;

    -- مسؤولو المقاييس: يُعفَون من الحراسة في فترة تسيير امتحانهم فقط، ويحرسون باقي فترات اليوم
    for v_prof in select professor_id, array_agg(distinct period) as periods from t_lead group by professor_id loop
      insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select v_day, coalesce(
               (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = v_day),
               (select period_number from exam_level_period lp where lp.level_id = dp.level_id)),
             esr.room_id, v_prof.professor_id, true
        from exam_daily_program dp join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
        join exam_program_supervisors ps on ps.program_id = dp.id and ps.professor_id = v_prof.professor_id
       where dp.exam_date = v_day
      on conflict do nothing;
      v_used_today := v_used_today || v_prof.professor_id;
      continue when v_prof.professor_id = any(v_excluded);

      for v_period in select x from unnest(v_active) x where x <> all(v_prof.periods) order by x loop
        select n.ctid, n.room_id, n.type_key into v_ctid, v_room, v_type_key
          from t_need n where n.period = v_period and n.filled < n.need order by n.need - n.filled desc, n.need desc limit 1;
        continue when v_ctid is null;
        update t_need set filled = filled + 1 where ctid = v_ctid;
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
        values (v_day, v_period, v_room, v_prof.professor_id, false) on conflict do nothing;
        v_counters := jsonb_set(v_counters, array[v_prof.professor_id::text],
                       coalesce(v_counters->v_prof.professor_id::text, '{}'::jsonb) || jsonb_build_object(v_type_key,
                         coalesce((v_counters->v_prof.professor_id::text->>v_type_key)::int, 0) + 1));
        v_ctid := null;
      end loop;
      v_counters := jsonb_set(v_counters, array[v_prof.professor_id::text],
                     coalesce(v_counters->v_prof.professor_id::text, '{}'::jsonb) || jsonb_build_object('total',
                       coalesce((v_counters->v_prof.professor_id::text->>'total')::int, 0) + 1));
    end loop;

    -- الدائمون العاديون: يوم كامل دفعة واحدة، بالعدالة (الأقل إجمالي أياما ثم الأقل في نوع القاعات الناقصة)
    loop
      exit when not exists (select 1 from t_need where filled < need);
      v_pid := null;
      select pr.id into v_pid from professors pr
       where coalesce(pr.is_active, true) and upper(coalesce(pr.username, '')) not like 'V%'
         and pr.id <> all(v_excluded) and pr.id <> all(v_used_today)
       order by coalesce((v_counters->pr.id::text->>'total')::int, 0),
                coalesce((v_counters->pr.id::text->>(select type_key from t_need where filled < need order by need desc limit 1))::int, 0)
       limit 1;
      exit when v_pid is null;
      v_used_today := v_used_today || v_pid;
      for v_period in select unnest(v_active) loop
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
        select v_day, v_period, n.room_id, v_pid, false from t_need n
         where n.period = v_period and n.filled < n.need
         order by n.need desc limit 1
        on conflict do nothing;
        update t_need n set filled = filled + 1
         where n.ctid = (select ctid from t_need where period = v_period and filled < need order by need desc limit 1);
        v_type_key := (select type_key from t_need where period = v_period order by filled desc limit 1);
        v_counters := jsonb_set(v_counters, array[v_pid::text],
                       coalesce(v_counters->v_pid::text, '{}'::jsonb) || jsonb_build_object(v_type_key,
                         coalesce((v_counters->v_pid::text->>v_type_key)::int, 0) + 1));
      end loop;
      v_counters := jsonb_set(v_counters, array[v_pid::text],
                     coalesce(v_counters->v_pid::text, '{}'::jsonb) || jsonb_build_object('total',
                       coalesce((v_counters->v_pid::text->>'total')::int, 0) + 1));
    end loop;

    -- مؤقَّتون يسدّون أي عجز متبقٍ، فترة بفترة، بلا قيد عدالة
    for v_period in select unnest(v_active) loop
      loop
        exit when not exists (select 1 from t_need where period = v_period and filled < need);
        v_pid := null;
        select pr.id into v_pid from professors pr
         where coalesce(pr.is_active, true) and upper(coalesce(pr.username, '')) like 'V%' and pr.id <> all(v_excluded)
           and not exists (select 1 from exam_room_supervisors x where x.exam_date = v_day and x.period_number = v_period and x.professor_id = pr.id)
         order by random() limit 1;
        exit when v_pid is null;
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
        select v_day, v_period, n.room_id, v_pid, false from t_need n
         where n.period = v_period and n.filled < n.need order by n.need desc limit 1
        on conflict do nothing;
        update t_need n set filled = filled + 1
         where n.ctid = (select ctid from t_need where period = v_period and filled < need order by need desc limit 1);
      end loop;
    end loop;

    if exists (select 1 from t_need where filled < need) then
      v_warnings := v_warnings || jsonb_build_object('date', v_day,
        'note', 'نقص في عدد المراقبين رغم الدائمين والمؤقَّتين — راجع القاعات غير المكتملة يدويا');
    end if;

    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
    select x.professor_id, v_day, array_agg(distinct x.period_number order by x.period_number),
           not exists (select 1 from professors pr where pr.id = x.professor_id and pr.username like 'V%')
      from exam_room_supervisors x where x.exam_date = v_day
     group by x.professor_id
    on conflict (professor_id, exam_date) do update set periods = excluded.periods;
  end loop;

  return jsonb_build_object('warnings', to_jsonb(v_warnings), 'counters', v_counters);
end;
$function$;

select 'exam_lead_other_periods ok' as status;
