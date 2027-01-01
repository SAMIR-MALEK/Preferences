-- ═══════════════════════════════════════════════════════════════════════════
-- إعادة توزيع المؤقتين كلهم (الدائمون لا يُمسّون):
--   • الأماكن: في كل محل = الحاجة − الدائمون فيه (المدرج 4، قاعة المحاضرات 2، القاعة 1)
--   • exam_vac_priority: ترتيب المؤقتين الأقرب للدائمين؛ as_permanent = «يُعامل كالدائم»
--     (يأخذ كل فتراته المختارة، يوضع أولا في المحلات التي ليس فيها دائم، ويُحسب دائما في قواعد المحلات)
--   • ثم المحلات التي ليس فيها دائم: للمرتَّبين أولا، ثم لمن اختار فترات أكثر
--   • العدل: بالتناسب مع عدد الفترات التي اختارها كل مؤقت؛ من اختار 6 فترات أو أقل يأخذها كلها
--   • التوقيت: لا يُوضع أحد خارج فتراته المختارة
--   • التجميع: فترتان على الأقل في كل يوم حضور (فترة واحدة فقط عند الضرورة لسد مكان)
--   • التنقل: لا يحرس القاعة نفسها في فترتين من اليوم نفسه إن أمكن
--   • الاحتياط يتناوب: في كل فترة يراقب الأقل مراقبة حتى الآن، فلا يبقى مؤقت احتياطا في كل فتراته
--   • يوم مسؤولية المؤقت عن مقياس يُفضَّل لحضوره في فترات أخرى منه
--   • الاحتياط الرسمي: 5 في كل فترة (exam_vac_reserve)، يُختار بالعدل نفسه ويُحسب حصة كاملة لأنه يأتي
--     من لم يُعيَّن حارسا ولا احتياطا غير مطالب بالحضور
-- المعاينة: select * from exam_redistribute_vacataires(false);   التطبيق: (true)
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.exam_vac_priority (
  professor_id uuid primary key references public.professors(id) on delete cascade,
  rank int not null,
  as_permanent boolean not null default false
);
alter table public.exam_vac_priority enable row level security;
drop policy if exists "admin all" on public.exam_vac_priority;
create policy "admin all" on public.exam_vac_priority for all using (pc_is_admin()) with check (pc_is_admin());

-- الترتيب المحدد (الأسماء تُطابَق دون اعتبار المسافات المكررة)
with lst(rk, nm, perm) as (values
  (1, 'مشري جمال', true), (2, 'تيقرين زهيرة', true), (3, 'بوادي صندرة', true), (4, 'مصطفاوي كمال', true),
  (5, 'زيداني عبد المطلب', false), (6, 'بوزيان صلاح الدين', false), (7, 'أبو طير فتح', false),
  (8, 'دفاف محمد', false), (9, 'عاشور ميلود', false))
insert into exam_vac_priority (professor_id, rank, as_permanent)
  select p.id, l.rk, l.perm from lst l
    join professors p on regexp_replace(trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')), '\s+', ' ', 'g') = l.nm
   where upper(coalesce(p.username, '')) like 'V%'
  on conflict (professor_id) do update set rank = excluded.rank, as_permanent = excluded.as_permanent;

create table if not exists public.exam_vac_reserve (
  exam_date date not null, period_number int not null,
  professor_id uuid not null references public.professors(id) on delete cascade,
  primary key (exam_date, period_number, professor_id)
);
alter table public.exam_vac_reserve enable row level security;
drop policy if exists "admin all" on public.exam_vac_reserve;
create policy "admin all" on public.exam_vac_reserve for all using (pc_is_admin()) with check (pc_is_admin());
drop policy if exists "read dept" on public.exam_vac_reserve;
create policy "read dept" on public.exam_vac_reserve for select using (pc_is_admin() or pc_my_dept() is not null);

drop function if exists public.exam_redistribute_vacataires(boolean);
create or replace function public.exam_redistribute_vacataires(p_apply boolean default false, p_reserve int default 5)
returns table (القسم text, البيان text, قبل text, بعد text, ملاحظة text)
language plpgsql security definer set search_path = public as $$
declare
  v_cap int; v_chosen int; v_ratio numeric; rvv record; rc record; v_it int; v_room uuid; v_prev uuid; v_n int;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  drop table if exists rv_seat, rv_vac, rv_av, rv_cap, rv_x, rv_rep, rv_old, rv_pick;

  -- المحلات وأماكن المؤقتين فيها
  create temp table rv_seat on commit drop as
    select distinct dpg.exam_date as day, coalesce(exc.period_number, lp.period_number) as period, rm.id as room_id, rm.name,
           case when rm.type = 'مدرج' then 0 when exam_room_need(rm.type, rm.exam_capacity) > 1 then 1 else 2 end as tord,
           exam_room_need(rm.type, rm.exam_capacity) as need, 0 as perms, 0 as slots, 0 as used
      from exam_daily_program dpg
      join exam_section_rooms esr on esr.level_id = dpg.level_id and esr.section = dpg.section
      join rooms rm on rm.id = esr.room_id
      left join exam_level_period_exceptions exc on exc.level_id = dpg.level_id and exc.exam_date = dpg.exam_date
      left join exam_level_period lp on lp.level_id = dpg.level_id
     where coalesce(exc.period_number, lp.period_number) is not null;
  update rv_seat t set perms = (select count(*) from exam_room_supervisors rs join professors p on p.id = rs.professor_id
                                 where rs.exam_date = t.day and rs.period_number = t.period and rs.room_id = t.room_id
                                   and not rs.is_leading and upper(coalesce(p.username, '')) not like 'V%')
   where true;
  update rv_seat set slots = greatest(0, need - perms) where true;

  -- المؤقتون واختياراتهم (في الفترات التي فيها امتحان فقط)
  create temp table rv_av on commit drop as
    select distinct a.professor_id as vac, a.exam_date as day, a.period_number as period
      from exam_vacataire_availability a join professors p on p.id = a.professor_id
     where upper(coalesce(p.username, '')) like 'V%' and coalesce(p.is_active, true)
       and p.id not in (select professor_id from exam_excluded_professors() where professor_id is not null)
       and exists (select 1 from rv_seat t where t.day = a.exam_date and t.period = a.period_number)
       -- المؤقت المسؤول عن مقياس في تلك الفترة لا يحرس فيها
       and not exists (select 1 from exam_room_supervisors l where l.professor_id = a.professor_id and l.exam_date = a.exam_date
                        and l.period_number = a.period_number and l.is_leading);
  create temp table rv_vac on commit drop as
    select a.vac, trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) as nm, count(*)::int as chosen,
           coalesce(q.as_permanent, false) as asperm,
           coalesce(q.rank, 1000 - count(*)::int) as rk, 0 as target, 0 as got, (q.professor_id is not null) as ranked, 0 as sup
      from rv_av a join professors p on p.id = a.vac left join exam_vac_priority q on q.professor_id = a.vac
     group by a.vac, p.last_name, p.first_name, q.as_permanent, q.rank, q.professor_id;
  create temp table rv_old on commit drop as
    select rs.professor_id as vac, count(*)::int as n, count(distinct rs.exam_date)::int as d
      from exam_room_supervisors rs join rv_vac x on x.vac = rs.professor_id where not rs.is_leading
     group by rs.professor_id;

  -- السعة في كل فترة، والتعيين (من يأتي متى)
  create temp table rv_cap on commit drop as
    select day, period, sum(slots)::int + p_reserve as cap, sum(case when perms = 0 then 1 else 0 end)::int as noperm,
           sum(slots)::int as seats from rv_seat group by day, period;
  create temp table rv_x (vac uuid, day date, period int, primary key (vac, day, period)) on commit drop;

  -- (1) من يُعامل كالدائم: كل فتراته المختارة
  insert into rv_x select a.vac, a.day, a.period from rv_av a join rv_vac v on v.vac = a.vac where v.asperm;
  update rv_cap kk set cap = cap - (select count(*) from rv_x x where x.day = kk.day and x.period = kk.period) where true;

  -- (2) المحلات التي ليس فيها دائم: المرتبون أولا (ومن يأتي ذلك اليوم أصلا)
  for rc in select * from rv_cap where noperm > 0 order by day, period loop
    v_n := rc.noperm - (select count(*) from rv_x x join rv_vac v on v.vac = x.vac where x.day = rc.day and x.period = rc.period and v.asperm);
    while v_n > 0 and (select cap from rv_cap where day = rc.day and period = rc.period) > 0 loop
      select a.vac into v_room from rv_av a join rv_vac v on v.vac = a.vac
       where a.day = rc.day and a.period = rc.period
         and not exists (select 1 from rv_x x where x.vac = a.vac and x.day = a.day and x.period = a.period)
       order by v.rk, v.chosen desc limit 1;
      exit when v_room is null;
      insert into rv_x values (v_room, rc.day, rc.period);
      update rv_cap set cap = cap - 1 where day = rc.day and period = rc.period;
      v_n := v_n - 1; v_room := null;
    end loop;
  end loop;

  -- (3) الأهداف: بالتناسب مع ما اختاره كل مؤقت (من اختار ≤ 6 يأخذها كلها)
  update rv_vac v set got = (select count(*) from rv_x x where x.vac = v.vac) where true;
  update rv_vac set target = chosen where asperm or chosen <= 6;
  v_cap := (select coalesce(sum(cap), 0) from rv_cap) + (select coalesce(sum(got), 0) from rv_vac where not asperm and chosen > 6);
  v_cap := v_cap - (select coalesce(sum(chosen - got), 0) from rv_vac where not asperm and chosen <= 6);
  v_chosen := (select coalesce(sum(chosen), 0) from rv_vac where not asperm and chosen > 6);
  v_ratio := case when v_chosen > 0 then least(1, greatest(0, v_cap)::numeric / v_chosen) else 0 end;
  update rv_vac set target = greatest(got, round(chosen * v_ratio)::int) where not asperm and chosen > 6;

  -- (4) الملء: من له أكبر نقص نسبة إلى هدفه أولا؛ يُكمَّل يوم حاضر فيه، وإلا يوم جديد بفترتين على الأقل
  v_it := 0;
  loop
    v_it := v_it + 1; exit when v_it > 3000;
    select x.* into rc from (
      select v.vac, a.day, a.period,
             (exists (select 1 from rv_x y where y.vac = v.vac and y.day = a.day)
              or exists (select 1 from exam_room_supervisors l where l.professor_id = v.vac and l.exam_date = a.day and l.is_leading)) as onday,
             (select count(*) from rv_av a2 join rv_cap k on k.day = a2.day and k.period = a2.period and k.cap > 0
               where a2.vac = v.vac and a2.day = a.day
                 and not exists (select 1 from rv_x y where y.vac = v.vac and y.day = a2.day and y.period = a2.period)) as free_day,
             (v.target - v.got)::numeric / greatest(v.target, 1) as need_ratio,
             (select count(*) from rv_x y where y.vac = v.vac and y.day = a.day) as on_n
        from rv_vac v
        join rv_av a on a.vac = v.vac
        join rv_cap k on k.day = a.day and k.period = a.period and k.cap > 0
       where v.got < v.target
         and not exists (select 1 from rv_x y where y.vac = v.vac and y.day = a.day and y.period = a.period)
    ) x
    where x.onday or x.free_day >= 2 or (x.free_day >= 1 and (select count(*) from rv_av a3 where a3.vac = x.vac and a3.day = x.day) = 1)
    order by (x.on_n = 1) desc,            -- يوم فيه فترة واحدة: يُكمَّل أولا
             x.need_ratio desc, x.onday desc, x.free_day desc, x.day, x.period
    limit 1;
    exit when rc.vac is null;
    insert into rv_x values (rc.vac, rc.day, rc.period);
    update rv_cap set cap = cap - 1 where day = rc.day and period = rc.period;
    update rv_vac set got = got + 1 where vac = rc.vac;
    -- يوم جديد: فترة ثانية في اليوم نفسه مباشرة
    if not rc.onday then
      select a.period into v_n from rv_av a join rv_cap k on k.day = a.day and k.period = a.period and k.cap > 0
       where a.vac = rc.vac and a.day = rc.day
         and not exists (select 1 from rv_x y where y.vac = rc.vac and y.day = a.day and y.period = a.period)
       order by abs(a.period - rc.period) limit 1;
      if v_n is not null then
        insert into rv_x values (rc.vac, rc.day, v_n);
        update rv_cap set cap = cap - 1 where day = rc.day and period = v_n;
        update rv_vac set got = got + 1 where vac = rc.vac;
      end if;
      v_n := null;
    end if;
    rc := null;
  end loop;

  -- (5) ما بقي من أماكن: لمن اختارها، الأقل حصصا نسبة إلى اختياره، ومن يأتي ذلك اليوم أولا
  for rc in select * from rv_cap where cap > 0 order by day, period loop
    while (select cap from rv_cap where day = rc.day and period = rc.period) > 0 loop
      select a.vac into v_room from rv_av a join rv_vac v on v.vac = a.vac
       where a.day = rc.day and a.period = rc.period
         and not exists (select 1 from rv_x x where x.vac = a.vac and x.day = a.day and x.period = a.period)
       order by exists (select 1 from rv_x y where y.vac = a.vac and y.day = a.day) desc, v.got::numeric / v.chosen, v.rk
       limit 1;
      exit when v_room is null;
      insert into rv_x values (v_room, rc.day, rc.period);
      update rv_cap set cap = cap - 1 where day = rc.day and period = rc.period;
      update rv_vac set got = got + 1 where vac = v_room;
      v_room := null;
    end loop;
  end loop;

  -- التقرير
  create temp table rv_rep (ord int, sec text, item text, b text, a text, note text) on commit drop;
  insert into rv_rep
    select 1, 'المؤقت', v.nm || case when v.asperm then ' (يُعامل كالدائم)' when v.rk < 1000 - v.chosen then ' (مرتَّب ' || v.rk || ')' else '' end,
           coalesce(o.n, 0) || ' حصة / ' || coalesce(o.d, 0) || ' أيام',
           (select count(*) from rv_x x where x.vac = v.vac) || ' حصة / ' || (select count(distinct day) from rv_x x where x.vac = v.vac) || ' أيام',
           'اختار ' || v.chosen || ' فترة'
             || case when exists (select 1 from rv_x x where x.vac = v.vac group by x.day having count(*) = 1)
                     then ' — يوم بفترة واحدة: ' || (select string_agg(to_char(day, 'DD/MM'), '، ') from (select x.day from rv_x x where x.vac = v.vac group by x.day having count(*) = 1) z)
                     else '' end
      from rv_vac v left join rv_old o on o.vac = v.vac;
  insert into rv_rep
    select 2, 'الفترات', to_char(k2.day, 'DD/MM') || ' الفترة ' || k2.period,
           (select sum(slots) from rv_seat t where t.day = k2.day and t.period = k2.period) || ' مكانا للمؤقتين',
           least(k2.seats, (select count(*) from rv_x x where x.day = k2.day and x.period = k2.period)) || ' حارسا',
           case when (select count(*) from rv_x x where x.day = k2.day and x.period = k2.period) < k2.seats
                then 'يبقى ' || (k2.seats - (select count(*) from rv_x x where x.day = k2.day and x.period = k2.period)) || ' «؟»' else 'مكتمل' end
             || ' · احتياط ' || greatest(0, (select count(*) from rv_x x where x.day = k2.day and x.period = k2.period) - k2.seats)
      from rv_cap k2;

  if p_apply then
    delete from exam_room_supervisors rs using professors p
     where p.id = rs.professor_id and not rs.is_leading and upper(coalesce(p.username, '')) like 'V%';
    delete from exam_vac_reserve where true;
    -- التوزيع على المحلات: في كل فترة، المرتَّبون أولا إلى المحلات التي ليس فيها دائم، ثم المدرجات وقاعات المحاضرات؛
    -- ولا يعود المؤقت إلى القاعة التي حرسها في فترة سابقة من اليوم نفسه إن أمكن
    for rc in select distinct day, period from rv_x order by day, period loop
      v_n := (select coalesce(sum(slots), 0) from rv_seat where day = rc.day and period = rc.period);
      -- من يراقب ومن يكون احتياطا: «يُعامل كالدائم» ثم المرتبون، ثم الأقل مراقبة حتى الآن (لا يبقى أحد احتياطا دائما)
      drop table if exists rv_pick;
      create temp table rv_pick on commit drop as
        select x.vac, w.rk, w.asperm, w.ranked,
               row_number() over (order by w.asperm desc, w.ranked desc, w.sup asc, w.rk) as rn
          from rv_x x join rv_vac w on w.vac = x.vac where x.day = rc.day and x.period = rc.period;
      insert into exam_vac_reserve select rc.day, rc.period, vac from rv_pick where rn > v_n on conflict do nothing;
      for rvv in select vac, rk, asperm from rv_pick where rn <= v_n order by asperm desc, ranked desc, rk loop
        select t.room_id into v_room from rv_seat t
         where t.day = rc.day and t.period = rc.period and t.used < t.slots
         order by (t.perms = 0 and t.used = 0) desc,
                  exists (select 1 from exam_room_supervisors rs where rs.professor_id = rvv.vac and rs.exam_date = rc.day and rs.room_id = t.room_id),
                  t.used::numeric / greatest(t.slots, 1), t.tord, t.name
         limit 1;
        if v_room is null then
          insert into exam_vac_reserve values (rc.day, rc.period, rvv.vac) on conflict do nothing;
          continue;
        end if;
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading) values (rc.day, rc.period, v_room, rvv.vac, false);
        update rv_seat set used = used + 1 where day = rc.day and period = rc.period and room_id = v_room;
        update rv_vac set sup = sup + 1 where vac = rvv.vac;
      end loop;
    end loop;
    -- سد الفراغ: من حضر الفترتين 1 و3 من يوم واختار الفترة 2 يُضاف إليها احتياطا (لا ينتظر ساعتين دون عمل)
    insert into exam_vac_reserve (exam_date, period_number, professor_id)
      select distinct a.exam_date, 2, a.professor_id
        from (select professor_id, exam_date, period_number from exam_room_supervisors
              union select professor_id, exam_date, period_number from exam_vac_reserve) a
        join professors p on p.id = a.professor_id
       where upper(coalesce(p.username, '')) like 'V%' and a.period_number = 1
         and exists (select 1 from exam_room_supervisors b where b.professor_id = a.professor_id and b.exam_date = a.exam_date and b.period_number = 3
                     union all select 1 from exam_vac_reserve b where b.professor_id = a.professor_id and b.exam_date = a.exam_date and b.period_number = 3)
         and not exists (select 1 from exam_room_supervisors c where c.professor_id = a.professor_id and c.exam_date = a.exam_date and c.period_number = 2)
         and exists (select 1 from exam_vacataire_availability v where v.professor_id = a.professor_id and v.exam_date = a.exam_date and v.period_number = 2)
      on conflict do nothing;
    delete from exam_supervision_days d using professors p
     where p.id = d.professor_id and upper(coalesce(p.username, '')) like 'V%';
    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
      select z.professor_id, z.exam_date, array_agg(distinct z.period_number order by z.period_number), false
        from (select rs.professor_id, rs.exam_date, rs.period_number
                from exam_room_supervisors rs join professors p on p.id = rs.professor_id
               where not rs.is_leading and upper(coalesce(p.username, '')) like 'V%'
              union select professor_id, exam_date, period_number from exam_vac_reserve) z
       group by z.professor_id, z.exam_date;
  end if;

  return query select r.sec, r.item, r.b, r.a, r.note from rv_rep r order by r.ord, r.item;
end $$;
revoke all on function public.exam_redistribute_vacataires(boolean, int) from public, anon;
grant execute on function public.exam_redistribute_vacataires(boolean, int) to authenticated;

select 'exam_redistribute_vacataires ok' as status,
       (select string_agg(regexp_replace(trim(p.last_name || ' ' || p.first_name), '\s+', ' ', 'g') || ' = ' || q.rank, '، ' order by q.rank)
          from exam_vac_priority q join professors p on p.id = q.professor_id) as الترتيب;
