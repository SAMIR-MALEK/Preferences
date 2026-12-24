-- ═══════════════════════════════════════════════════════════════════════════
-- توزيع المراقبين — الصيغة 4
--   • دائم واحد فقط في كل قاعة (مدرج، قاعة محاضرات، قاعة) — لا أكثر أبدا.
--   • باقي العدد (المدرج 3، قاعة المحاضرات 2) للمؤقتين في أيامهم؛ ما لم يُغطَّ يبقى «؟» إلى أن يوجد مؤقت.
--   • الدائم يوما كاملا، الأقل أياما أولا، والعدالة في نوع القاعات. مسؤول المقياس يُعفى في فترة امتحانه فقط.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.exam_build_supervision() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_excl uuid[]; v_perms uuid[]; v_np int;
  v_day date; v_p int; v_active int[]; v_leads uuid[]; v_chosen uuid[]; v_pool uuid[]; v_slots int; v_need int;
  v_pid uuid; v_room uuid; r record; v_warn jsonb := '[]'::jsonb;
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'هذه العملية للإدارة فقط'; end if;

  delete from exam_room_supervisors where true;
  delete from exam_supervision_days where true;
  drop table if exists t_pos; drop table if exists t_cnt; drop table if exists t_used;
  create temp table t_pos (day date, room_id uuid, period int, type_key text, need int, filled int default 0, perms int default 0) on commit drop;
  create temp table t_cnt (professor_id uuid primary key, days int default 0, madraj int default 0, mohadarat int default 0, qaaa int default 0, vac int default 0) on commit drop;
  create temp table t_used (professor_id uuid, period int) on commit drop;

  v_excl := coalesce((select array_agg(professor_id) from exam_excluded_professors()), '{}');
  v_perms := array(select id from professors where coalesce(is_active, true)
                     and upper(coalesce(username, '')) not like 'V%' and id <> all(v_excl));
  v_np := coalesce(array_length(v_perms, 1), 0);
  if v_np = 0 then raise exception 'لا أساتذة دائمين متاحين للحراسة'; end if;
  insert into t_cnt (professor_id) select unnest(v_perms);

  insert into t_pos (day, room_id, period, type_key, need)
  select distinct on (dp.exam_date, coalesce(exc.period_number, lp.period_number), rm.id)
         dp.exam_date, rm.id, coalesce(exc.period_number, lp.period_number),
         case rm.type when 'مدرج' then 'madraj' when 'قاعة محاضرات' then 'mohadarat' else 'qaaa' end,
         case rm.type when 'مدرج' then 3 when 'قاعة محاضرات' then 2 else 1 end
    from exam_daily_program dp
    join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
    join rooms rm on rm.id = esr.room_id
    left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
    left join exam_level_period lp on lp.level_id = dp.level_id
   where coalesce(exc.period_number, lp.period_number) is not null;
  if not exists (select 1 from t_pos) then raise exception 'لا امتحانات بقاعات: أكمل البرنامج اليومي وقاعات المجموعات أولا'; end if;

  for v_day in select distinct day from t_pos order by day loop
    delete from t_used where true;
    v_active := array(select distinct period from t_pos where day = v_day order by 1);

    -- 1) مسؤولو المقاييس
    v_leads := '{}';
    for r in
      select ps.professor_id, array_agg(distinct coalesce(exc.period_number, lp.period_number)) as periods
        from exam_daily_program dp join exam_program_supervisors ps on ps.program_id = dp.id
        left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
        left join exam_level_period lp on lp.level_id = dp.level_id
       where dp.exam_date = v_day group by ps.professor_id
    loop
      insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select distinct v_day, coalesce(exc.period_number, lp.period_number), esr.room_id, r.professor_id, true
        from exam_daily_program dp
        join exam_program_supervisors ps on ps.program_id = dp.id and ps.professor_id = r.professor_id
        join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
        left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
        left join exam_level_period lp on lp.level_id = dp.level_id
       where dp.exam_date = v_day;
      insert into t_used (professor_id, period) select r.professor_id, unnest(r.periods);
      if r.professor_id <> all(v_excl) then v_leads := v_leads || r.professor_id; end if;
    end loop;

    -- 2) المؤقتون أولا: كل فترة من يومهم
    foreach v_p in array v_active loop
      -- أ) مقاعد المؤقتين: المدرج 2، قاعة المحاضرات 1
      loop
        r := null;
        select a.professor_id as pid into r from exam_vacataire_availability a
          join professors pr on pr.id = a.professor_id and coalesce(pr.is_active, true)
          left join t_cnt c on c.professor_id = a.professor_id
         where a.exam_date = v_day and a.period_number = v_p and a.professor_id <> all(v_excl)
           and not exists (select 1 from t_used u where u.professor_id = a.professor_id and u.period = v_p)
         order by coalesce(c.vac, 0), random() limit 1;
        exit when r.pid is null;
        v_room := null;
        select t.room_id into v_room from t_pos t
         where t.day = v_day and t.period = v_p and t.filled < t.need - 1
         order by t.filled, case t.type_key when 'madraj' then 0 else 1 end, random() limit 1;   -- مؤقت لكل قاعة أولا، ثم الثاني في المدرج
        -- ب) الزائد: مراقب إضافي واحد في المدرج أو قاعة المحاضرات
        if v_room is null then
          select t.room_id into v_room from t_pos t
           where t.day = v_day and t.period = v_p and t.type_key <> 'qaaa' and t.filled < t.need
           order by case t.type_key when 'madraj' then 0 else 1 end, t.filled, random() limit 1;
        end if;
        exit when v_room is null;
        perform exam_sup_assign(v_day, v_p, v_room, r.pid, false);
      end loop;
    end loop;

    -- 3) عدد الدائمين اللازم لليوم = عدد القاعات في أكبر فترة (دائم واحد فقط في كل قاعة)، ناقص المسؤولين المتاحين
    v_slots := 0;
    foreach v_p in array v_active loop
      select count(*) into v_need from t_pos t where t.day = v_day and t.period = v_p;
      v_need := v_need - coalesce((select count(*) from unnest(v_leads) x
                                    where x = any(v_perms) and not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p)), 0);
      v_slots := greatest(v_slots, v_need);
    end loop;
    v_chosen := array(select c.professor_id from t_cnt c
                       where c.professor_id = any(v_perms) and c.professor_id <> all(v_leads)
                       order by c.days, random() limit greatest(v_slots, 0));

    -- 4) الدائمون في كل فترة
    foreach v_p in array v_active loop
      v_pool := array(select x from unnest(v_leads || v_chosen) x
                       where not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p));
      -- أ) دائم في كل قاعة
      for r in select room_id, type_key from t_pos where day = v_day and period = v_p and perms = 0
                order by case type_key when 'madraj' then 0 when 'mohadarat' then 1 else 2 end, random() loop
        v_pid := null;
        select x into v_pid from unnest(v_pool) x left join t_cnt c on c.professor_id = x
         where x = any(v_perms) and not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p)
         order by case r.type_key when 'madraj' then c.madraj when 'mohadarat' then c.mohadarat else c.qaaa end,
                  c.madraj + c.mohadarat + c.qaaa, random()
         limit 1;
        exit when v_pid is null;
        perform exam_sup_assign(v_day, v_p, r.room_id, v_pid, true);
      end loop;
    end loop;

    -- يوم حراسة لكل دائم شارك فعلا (المختارون والمسؤولون الذين حرسوا)
    update t_cnt set days = days + 1
     where professor_id = any(v_perms)
       and exists (select 1 from exam_room_supervisors x where x.exam_date = v_day and x.professor_id = t_cnt.professor_id and not x.is_leading);

    for r in select t.period, rm.name, t.need, t.filled, t.perms from t_pos t join rooms rm on rm.id = t.room_id
              where t.day = v_day and (t.perms = 0 or t.filled < t.need) order by t.period, rm.name loop
      v_warn := v_warn || jsonb_build_object('date', v_day, 'period', r.period, 'room', r.name,
                 'note', case when r.perms = 0 then 'بلا أستاذ دائم' else format('ينقص %s مؤقت', r.need - r.filled) end);
    end loop;

    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
    select x.professor_id, v_day, array_agg(distinct x.period_number order by x.period_number), bool_or(x.professor_id = any(v_perms))
      from exam_room_supervisors x where x.exam_date = v_day and not x.is_leading
     group by x.professor_id;
  end loop;

  return jsonb_build_object(
    'permanents', v_np, 'days', (select count(distinct day) from t_pos),
    'min_days', (select min(days) from t_cnt where professor_id = any(v_perms)),
    'max_days', (select max(days) from t_cnt where professor_id = any(v_perms)),
    'vacataire_slots', (select coalesce(sum(vac), 0) from t_cnt),
    'warnings', v_warn);
end $$;
revoke execute on function public.exam_build_supervision() from public, anon;
grant execute on function public.exam_build_supervision() to authenticated;

select 'exam_supervision_v4 ok' as status;
