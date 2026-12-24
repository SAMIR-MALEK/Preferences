-- ═══════════════════════════════════════════════════════════════════════════
-- توزيع المراقبين — الصيغة 5
--   • كل أستاذ دائم 5 أيام بالضبط: 3 في أسبوع و2 في الآخر (يوم المسؤولية يُحسب يوما كاملا).
--   • مسؤول المقياس: مسؤول في فترة امتحانه، ويحرس باقي فترات ذلك اليوم.
--   • دائم واحد في كل قاعة؛ المؤقتون في مقاعدهم (المدرج 2، قاعة المحاضرات 1) في أيامهم؛
--     الدائمون الزائدون في اليوم يأخذون مقاعد «؟» الباقية (المدرجات أولا)، ثم مراقبا إضافيا.
--   • العدالة في نوع القاعات.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.exam_build_supervision() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_excl uuid[]; v_perms uuid[]; v_np int; v_first date; v_nweeks int;
  v_day date; v_wk int; v_p int; v_active int[]; v_leads uuid[]; v_chosen uuid[]; v_pool uuid[];
  v_need1 int; v_need2 int; v_b int; v_bmin int; v_bmax int; v_best numeric; v_i int; v_tot int; v_sur int; v_nd int;
  v_pid uuid; v_room uuid; r record; v_warn jsonb := '[]'::jsonb;
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'هذه العملية للإدارة فقط'; end if;

  delete from exam_room_supervisors where true;
  delete from exam_supervision_days where true;
  drop table if exists t_pos; drop table if exists t_cnt; drop table if exists t_used; drop table if exists t_day;
  drop table if exists t_lead; drop table if exists t_q; drop table if exists t_pick;
  create temp table t_pos (day date, room_id uuid, period int, type_key text, need int, filled int default 0, perms int default 0) on commit drop;
  create temp table t_cnt (professor_id uuid primary key, days int default 0, madraj int default 0, mohadarat int default 0, qaaa int default 0, vac int default 0) on commit drop;
  create temp table t_used (professor_id uuid, period int) on commit drop;
  create temp table t_day (day date primary key, wk int, rooms int, leads int default 0, target int default 0) on commit drop;
  create temp table t_lead (professor_id uuid, day date, periods int[]) on commit drop;
  create temp table t_q (professor_id uuid primary key, l1 int default 0, l2 int default 0, q1 int default 0, q2 int default 0, r1 int default 0, r2 int default 0) on commit drop;
  create temp table t_pick (professor_id uuid, day date) on commit drop;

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

  -- الأسابيع (الأسبوع يبدأ يوم الأحد)
  select min(day) into v_first from t_pos;
  v_first := v_first - extract(dow from v_first)::int;
  insert into t_day (day, wk, rooms)
  select day, ((day - v_first) / 7) + 1, max(n) from (select day, period, count(*) n from t_pos group by day, period) x group by day;
  select count(distinct wk) into v_nweeks from t_day;
  if v_nweeks <> 2 then raise exception 'قاعدة «3 أيام في أسبوع و2 في الآخر» تحتاج أسبوعين بالضبط، والبرنامج فيه % أسابيع', v_nweeks; end if;
  update t_day set wk = case when wk = (select min(wk) from t_day) then 1 else 2 end where true;

  -- أيام المسؤولية
  insert into t_lead (professor_id, day, periods)
  select ps.professor_id, dp.exam_date, array_agg(distinct coalesce(exc.period_number, lp.period_number))
    from exam_daily_program dp join exam_program_supervisors ps on ps.program_id = dp.id
    left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
    left join exam_level_period lp on lp.level_id = dp.level_id
   where dp.exam_date in (select day from t_day)
   group by ps.professor_id, dp.exam_date;
  update t_day d set leads = (select count(*) from t_lead l where l.day = d.day and l.professor_id = any(v_perms)) where true;

  -- حصص كل دائم: 3 في أسبوع و2 في الآخر
  insert into t_q (professor_id, l1, l2)
  select p, coalesce((select count(*) from t_lead l join t_day d on d.day = l.day where l.professor_id = p and d.wk = 1), 0),
            coalesce((select count(*) from t_lead l join t_day d on d.day = l.day where l.professor_id = p and d.wk = 2), 0)
    from unnest(v_perms) p;
  select sum(rooms - leads) into v_need1 from t_day where wk = 1;
  select sum(rooms - leads) into v_need2 from t_day where wk = 2;
  v_need1 := v_need1 + (select coalesce(sum(l1), 0) from t_q);   -- الحاجة الكلية بالأيام (مع أيام المسؤولية)
  v_need2 := v_need2 + (select coalesce(sum(l2), 0) from t_q);
  -- b = عدد من يأخذ 3 أيام في الأسبوع الثاني؛ يُختار ليتوازن الفائض بين الأسبوعين
  v_bmin := greatest(0, v_need2 - 2 * v_np);
  v_bmax := least(v_np, 3 * v_np - v_need1);
  if v_bmin > v_bmax then
    v_warn := v_warn || jsonb_build_object('note', 'عدد الدائمين لا يكفي لدائم في كل قاعة بـ5 أيام لكل واحد');
    v_bmin := least(v_bmin, v_np); v_bmax := v_bmin;
  end if;
  v_b := v_bmin; v_best := null;
  for v_i in v_bmin .. v_bmax loop
    if v_best is null or abs((3 * v_np - v_i - v_need1)::numeric / (select count(*) from t_day where wk = 1)
                             - (2 * v_np + v_i - v_need2)::numeric / (select count(*) from t_day where wk = 2)) < v_best then
      v_best := abs((3 * v_np - v_i - v_need1)::numeric / (select count(*) from t_day where wk = 1)
                    - (2 * v_np + v_i - v_need2)::numeric / (select count(*) from t_day where wk = 2));
      v_b := v_i;
    end if;
  end loop;
  -- من يأخذ 3 أيام في الأسبوع الثاني: الأكثر مسؤولية فيه أولا
  update t_q set q1 = 3, q2 = 2 where true;
  update t_q set q1 = 2, q2 = 3
   where professor_id in (select professor_id from t_q order by l2 - l1 desc, random() limit v_b);
  -- أيام مسؤولية أكثر من الحصة: تُحترم كما هي (تنبيه)
  for r in select q.professor_id, q.l1, q.l2 from t_q q where q.l1 > q.q1 or q.l2 > q.q2 loop
    update t_q set q1 = greatest(q1, r.l1), q2 = greatest(q2, r.l2) where professor_id = r.professor_id;
    if r.l1 + r.l2 > 5 or r.l1 > 3 or r.l2 > 3 then
      v_warn := v_warn || jsonb_build_object('note', format('%s: مسؤول في %s أيام (%s + %s) — لا يمكن احترام 3+2',
                  (select last_name || ' ' || first_name from professors where id = r.professor_id), r.l1 + r.l2, r.l1, r.l2));
    end if;
  end loop;
  update t_q set r1 = greatest(q1 - l1, 0), r2 = greatest(q2 - l2, 0) where true;

  -- أهداف الأيام: دائم لكل قاعة + الفائض موزع بالتساوي على أيام الأسبوع
  for v_wk in 1 .. 2 loop
    update t_day set target = greatest(rooms - leads, 0) where wk = v_wk;
    select (case when v_wk = 1 then sum(r1) else sum(r2) end) into v_tot from t_q;
    v_sur := v_tot - (select sum(target) from t_day where wk = v_wk);
    if v_sur < 0 then
      v_warn := v_warn || jsonb_build_object('note', format('الأسبوع %s: ينقص %s يوم دائم', v_wk, -v_sur));
    end if;
    while v_sur > 0 loop
      update t_day set target = target + 1
       where day = (select day from t_day where wk = v_wk order by target - (rooms - leads), day limit 1);
      v_sur := v_sur - 1;
    end loop;
  end loop;

  -- اختيار أيام كل دائم: الأكثر استعجالا أولا (ما بقي له = الأيام المتاحة الباقية)، ثم الأكثر حصة
  for v_wk in 1 .. 2 loop
    for v_day in select day from t_day where wk = v_wk order by day loop
      select count(*) into v_nd from t_day where wk = v_wk and day > v_day;
      insert into t_pick (professor_id, day)
      select q.professor_id, v_day from t_q q
       where (case when v_wk = 1 then q.r1 else q.r2 end) > 0
         and not exists (select 1 from t_lead l where l.professor_id = q.professor_id and l.day = v_day)
       order by ((case when v_wk = 1 then q.r1 else q.r2 end)
                 - (v_nd - (select count(*) from t_lead l join t_day d on d.day = l.day
                             where l.professor_id = q.professor_id and d.wk = v_wk and d.day > v_day))) desc,
                (case when v_wk = 1 then q.r1 else q.r2 end) desc, random()
       limit (select target from t_day where day = v_day);
      update t_q set r1 = r1 - case when v_wk = 1 then 1 else 0 end, r2 = r2 - case when v_wk = 2 then 1 else 0 end
       where professor_id in (select professor_id from t_pick where day = v_day);
    end loop;
  end loop;

  -- التوزيع في القاعات، يوما بيوم
  for v_day in select day from t_day order by day loop
    delete from t_used where true;
    v_active := array(select distinct period from t_pos where day = v_day order by 1);
    v_leads := '{}';
    for r in select professor_id, periods from t_lead where day = v_day loop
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
    v_chosen := array(select professor_id from t_pick where day = v_day);

    foreach v_p in array v_active loop
      -- 1) المؤقتون في مقاعدهم: مؤقت لكل مدرج وقاعة محاضرات، ثم الثاني في المدرج، ثم إضافي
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
         order by t.filled, case t.type_key when 'madraj' then 0 else 1 end, random() limit 1;
        if v_room is null then
          select t.room_id into v_room from t_pos t
           where t.day = v_day and t.period = v_p and t.type_key <> 'qaaa' and t.filled < t.need
           order by case t.type_key when 'madraj' then 0 else 1 end, t.filled, random() limit 1;
        end if;
        exit when v_room is null;
        perform exam_sup_assign(v_day, v_p, v_room, r.pid, false);
      end loop;

      v_pool := array(select x from unnest(v_leads || v_chosen) x
                       where x = any(v_perms) and not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p));
      -- 2) دائم واحد في كل قاعة
      for r in select room_id, type_key from t_pos where day = v_day and period = v_p and perms = 0
                order by case type_key when 'madraj' then 0 when 'mohadarat' then 1 else 2 end, random() loop
        v_pid := null;
        select x into v_pid from unnest(v_pool) x left join t_cnt c on c.professor_id = x
         where not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p)
         order by case r.type_key when 'madraj' then c.madraj when 'mohadarat' then c.mohadarat else c.qaaa end,
                  c.madraj + c.mohadarat + c.qaaa, random()
         limit 1;
        exit when v_pid is null;
        perform exam_sup_assign(v_day, v_p, r.room_id, v_pid, true);
      end loop;
      -- 3) الدائمون الزائدون: مقاعد «؟» الباقية (المدرجات أولا)، ثم مراقب إضافي في المدرج أو قاعة المحاضرات
      loop
        v_pid := null;
        select x into v_pid from unnest(v_pool) x left join t_cnt c on c.professor_id = x
         where not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p)
         order by c.madraj + c.mohadarat + c.qaaa, random() limit 1;
        exit when v_pid is null;
        v_room := null;
        select t.room_id into v_room from t_pos t
         where t.day = v_day and t.period = v_p
           and t.filled < t.need + case when t.type_key = 'qaaa' then 0 else 1 end
         order by (t.filled >= t.need), case t.type_key when 'madraj' then 0 when 'mohadarat' then 1 else 2 end,
                  t.filled::numeric / t.need, random() limit 1;
        exit when v_room is null;
        perform exam_sup_assign(v_day, v_p, v_room, v_pid, true);
      end loop;
    end loop;

    update t_cnt set days = days + 1
     where professor_id = any(v_perms)
       and (professor_id = any(v_chosen) or exists (select 1 from t_lead l where l.professor_id = t_cnt.professor_id and l.day = v_day));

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
    'permanents', v_np, 'days', (select count(*) from t_day),
    'min_days', (select min(days) from t_cnt where professor_id = any(v_perms)),
    'max_days', (select max(days) from t_cnt where professor_id = any(v_perms)),
    'week2_three', v_b,
    'vacataire_slots', (select coalesce(sum(vac), 0) from t_cnt),
    'warnings', v_warn);
end $$;
revoke execute on function public.exam_build_supervision() from public, anon;
grant execute on function public.exam_build_supervision() to authenticated;

select 'exam_supervision_v5 ok' as status;
