-- ═══════════════════════════════════════════════════════════════════════════
-- إعادة توزيع أيام الدائمين (قرار: مسؤولو التخصصات والشعب والميادين 3 أيام = 9 حصص)
--   • مسؤول تخصص/شعبة/ميدان: 3 أيام (2+1 أو 3+0)؛ أيام المسؤولية عن مقياس تبقى وتُحسب
--   • exam_supervision_week_only: من يحرس في أسبوع واحد فقط (درارجة عبد الجليل: 3 أيام في الأسبوع الأول)
--   • بقية الدائمين: عدد أيامهم كما هو (5)، و3+2 أو 2+3
--   • الهدف الأول: كل محل فيه دائم واحد على الأقل (في كل فترة: الدائمون الحاضرون ≥ عدد المحلات)
--     تُنقل أيام كاملة من أيام فيها فائض إلى أيام فيها نقص.
--   • الهدف الثاني: الأيام المتتالية قدر الإمكان (دون أن ينقص أي محل دائمه)
--   • بعد التطبيق: exam_apply_need_rules ثم exam_add_vacataires تلقائيا.
-- المعاينة: select * from exam_reoptimize_permanents(false);   التطبيق: select * from exam_reoptimize_permanents(true);
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.exam_supervision_week_only (
  professor_id uuid primary key references public.professors(id) on delete cascade,
  week int not null check (week in (0, 1)),
  note text
);
alter table public.exam_supervision_week_only enable row level security;
drop policy if exists "admin all" on public.exam_supervision_week_only;
create policy "admin all" on public.exam_supervision_week_only for all using (pc_is_admin()) with check (pc_is_admin());
insert into exam_supervision_week_only (professor_id, week, note)
  select id, 0, 'الأسبوع الأول فقط (3 أيام)' from professors
   where trim(last_name) = 'درارجة' and trim(first_name) = 'عبد الجليل'
  on conflict (professor_id) do update set week = 0;

-- نقل يوم كامل لدائم (داخلي، على الجداول المؤقتة)
create or replace function public.exam_ro_move(p_prof uuid, p_f date, p_e date)
returns void language plpgsql set search_path = public as $$
begin
  delete from ro_days where prof = p_prof and day = p_f;
  insert into ro_days select p_prof, p_e, idx, wk from ro_xd where day = p_e;
  update ro_wk w set n = n - 1 where w.prof = p_prof and w.wk = (select wk from ro_xd where day = p_f);
  update ro_wk w set n = n + 1 where w.prof = p_prof and w.wk = (select wk from ro_xd where day = p_e);
  update ro_cov set cov = cov - 1 where day = p_f;
  update ro_cov set cov = cov + 1 where day = p_e;
  update ro_dsc d set gain = x.g, loss = x.l, sur = x.s
    from (select day, count(*) filter (where cov < seats) as g, count(*) filter (where seats > 0 and cov <= seats) as l,
                 coalesce(min(cov - seats) filter (where seats > 0), 999) as s
            from ro_cov where day in (p_f, p_e) group by day) x
   where x.day = d.day;
end $$;
revoke all on function public.exam_ro_move(uuid, date, date) from public, anon, authenticated;

create or replace function public.exam_reoptimize_permanents(p_apply boolean default false)
returns table (القسم text, البيان text, قبل text, بعد text, ملاحظة text)
language plpgsql security definer set search_path = public as $$
declare
  v_sunday date; h record; mv record; v_it int; v_f date; v_e date; q int; v_room uuid; v_n int;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;

  drop table if exists ro_seat, ro_xd, ro_prof, ro_days, ro_days0, ro_lead, ro_cov, ro_rep, ro_dsc, ro_wk;
  create temp table ro_seat on commit drop as
    select distinct dpg.exam_date as day, coalesce(exc.period_number, lp.period_number) as period, rm.id as room_id,
           case when rm.type = 'مدرج' then 'madraj' when exam_room_need(rm.type, rm.exam_capacity) > 1 then 'mohadarat' else 'qaaa' end as typ
      from exam_daily_program dpg
      join exam_section_rooms esr on esr.level_id = dpg.level_id and esr.section = dpg.section
      join rooms rm on rm.id = esr.room_id
      left join exam_level_period_exceptions exc on exc.level_id = dpg.level_id and exc.exam_date = dpg.exam_date
      left join exam_level_period lp on lp.level_id = dpg.level_id
     where coalesce(exc.period_number, lp.period_number) is not null;
  v_sunday := (select min(day) from ro_seat);
  v_sunday := v_sunday - extract(dow from v_sunday)::int;
  create temp table ro_xd on commit drop as
    select day, row_number() over (order by day)::int as idx, ((day - v_sunday) / 7)::int as wk
      from (select distinct day from ro_seat) x;

  -- الدائمون المعنيون
  create temp table ro_prof on commit drop as
    select p.id as prof, trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) as nm,
           case when w.professor_id is not null then 'w1'
                when l.professor_id is not null then 'fixed'
                when exists (select 1 from professor_roles r where r.professor_id = p.id and r.role in ('field_head', 'branch_head', 'spec_head')) then 'head'
                else 'std' end as kind,
           w.week as only_wk
      from professors p
      left join exam_supervision_week_only w on w.professor_id = p.id
      left join exam_supervision_locked l on l.professor_id = p.id
     where coalesce(p.is_active, true) and upper(coalesce(p.username, '')) not like 'V%'
       and p.id not in (select professor_id from exam_excluded_professors() where professor_id is not null)
       and exists (select 1 from exam_room_supervisors rs where rs.professor_id = p.id);
  create temp table ro_days on commit drop as
    select distinct rs.professor_id as prof, rs.exam_date as day, x.idx, x.wk
      from exam_room_supervisors rs join ro_prof r on r.prof = rs.professor_id
      join ro_xd x on x.day = rs.exam_date;
  create index on ro_days (prof, day); create index on ro_days (prof, idx);
  create temp table ro_days0 on commit drop as select prof, day from ro_days;
  create temp table ro_lead on commit drop as
    select distinct rs.professor_id as prof, rs.exam_date as day, rs.period_number as period
      from exam_room_supervisors rs join ro_prof r on r.prof = rs.professor_id where rs.is_leading;
  create index on ro_lead (prof, day);
  -- التغطية: في كل يوم وفترة، الدائمون الحاضرون غير المسؤولين في تلك الفترة مقابل عدد المحلات
  create temp table ro_cov on commit drop as
    select x.day, q.period,
           (select count(*) from ro_seat s where s.day = x.day and s.period = q.period)::int as seats,
           (select count(*) from ro_days d where d.day = x.day
               and not exists (select 1 from ro_lead l where l.prof = d.prof and l.day = d.day and l.period = q.period))::int as cov
      from ro_xd x cross join (values (1), (2), (3)) q(period);
  alter table ro_cov add column cov0 int; update ro_cov set cov0 = cov where true;
  create index on ro_cov (day);
  -- لكل يوم: gain = خانات فيها نقص (يكسبها من يأتي)، loss = خانات تنقص إن غاب دائم
  create temp table ro_dsc (day date primary key, gain int, loss int, sur int) on commit drop;
  insert into ro_dsc select day, count(*) filter (where cov < seats), count(*) filter (where seats > 0 and cov <= seats),
                            coalesce(min(cov - seats) filter (where seats > 0), 999) from ro_cov group by day;
  create temp table ro_rep (sec text, item text, b text, a text, note text, ord int) on commit drop;

  -- (أ) المسؤولون: 3 أيام — يُرفع اليوم الذي يُحدث أقل نقص (لا يوم مسؤولية)
  for h in select * from ro_prof where kind in ('head', 'w1') loop
    if h.kind = 'w1' then
      if exists (select 1 from ro_days d join ro_xd x on x.day = d.day
                  where d.prof = h.prof and x.wk <> h.only_wk
                    and exists (select 1 from ro_lead l where l.prof = d.prof and l.day = d.day)) then
        insert into ro_rep values ('تنبيه', h.nm, null, null, 'له مسؤولية عن مقياس خارج أسبوعه — بقي ذلك اليوم', 9);
      end if;
      delete from ro_days d using ro_xd x
       where d.prof = h.prof and x.day = d.day and x.wk <> h.only_wk
         and not exists (select 1 from ro_lead l where l.prof = d.prof and l.day = d.day);
    end if;
    loop
      exit when (select count(*) from ro_days where prof = h.prof) <= 3;
      select d.day into v_f from ro_days d join ro_xd x on x.day = d.day
       where d.prof = h.prof and not exists (select 1 from ro_lead l where l.prof = d.prof and l.day = d.day)
       order by (select min(c.cov - c.seats) from ro_cov c where c.day = d.day and c.seats > 0) desc nulls first,
                -- الأيام المتتالية: يُرفع اليوم الطرفي لا الأوسط
                (select count(*) from ro_days d2 join ro_xd x2 on x2.day = d2.day where d2.prof = h.prof and abs(x2.idx - x.idx) = 1) asc,
                d.day desc
       limit 1;
      if v_f is null then
        insert into ro_rep values ('تنبيه', h.nm, null, null, 'أيام مسؤوليته أكثر من 3 — بقيت كلها', 9);
        exit;
      end if;
      delete from ro_days where prof = h.prof and day = v_f;
      update ro_cov c set cov = cov - 1 where c.day = v_f
         and not exists (select 1 from ro_lead l where l.prof = h.prof and l.day = v_f and l.period = c.period);
      v_f := null;
    end loop;
    -- أقل من 3 (نادر): يضاف يوم فيه نقص
    loop
      exit when (select count(*) from ro_days where prof = h.prof) >= 3;
      select x.day into v_e from ro_xd x
       where (h.only_wk is null or x.wk = h.only_wk)
         and not exists (select 1 from ro_days d where d.prof = h.prof and d.day = x.day)
       order by (select count(*) from ro_cov c where c.day = x.day and c.cov < c.seats) desc, x.day limit 1;
      exit when v_e is null;
      insert into ro_days select h.prof, v_e, idx, wk from ro_xd where day = v_e;
      update ro_cov set cov = cov + 1 where day = v_e;
      v_e := null;
    end loop;
  end loop;

  update ro_dsc d set gain = x.g, loss = x.l, sur = x.s
    from (select day, count(*) filter (where cov < seats) as g, count(*) filter (where seats > 0 and cov <= seats) as l,
                 coalesce(min(cov - seats) filter (where seats > 0), 999) as s from ro_cov group by day) x
   where x.day = d.day;
  create temp table ro_wk on commit drop as
    select r.prof, w.wk, (select count(*) from ro_days d where d.prof = r.prof and d.wk = w.wk)::int as n
      from ro_prof r cross join (select distinct wk from ro_xd) w;
  create index on ro_wk (prof, wk);

  -- (ب) سد النقص: نقل يوم كامل لدائم من يوم فيه فائض إلى يوم فيه نقص
  v_it := 0;
  loop
    v_it := v_it + 1; exit when v_it > 600;
    select m.* into mv from (
      select x.prof, e.day as e, f.day as f, de.gain - df.loss as net,
             (select count(*) from ro_days n where n.prof = x.prof and n.idx in (e.idx - 1, e.idx + 1) and n.day <> f.day)
             - (select count(*) from ro_days n where n.prof = x.prof and n.idx in (f.idx - 1, f.idx + 1)) as consec,
             (e.wk = f.wk) as samewk
        from ro_dsc de join ro_xd e on e.day = de.day
        cross join ro_prof x
        join ro_days f on f.prof = x.prof
        join ro_dsc df on df.day = f.day
       where de.gain > 0 and de.gain > df.loss
         and x.kind in ('std', 'head', 'w1')
         and not exists (select 1 from ro_days d where d.prof = x.prof and d.day = e.day)
         and not exists (select 1 from ro_lead l where l.prof = x.prof and l.day = f.day)
         and (x.only_wk is null or e.wk = x.only_wk)
         and (x.kind <> 'std' or e.wk = f.wk or (
               (select n from ro_wk w where w.prof = x.prof and w.wk = e.wk) + 1 between 2 and 3
               and (select n from ro_wk w where w.prof = x.prof and w.wk = f.wk) - 1 between 2 and 3))
    ) m
    order by m.net desc, m.consec desc, m.samewk desc, m.prof, m.e, m.f
    limit 1;
    exit when mv.prof is null;
    perform exam_ro_move(mv.prof, mv.f, mv.e);
    mv := null;
  end loop;

  -- (ب2) توزيع الفائض بين الأيام: من اليوم الأغنى إلى الأفقر (لتأخذ المدرجات دائمين في كل الأيام)، دون كسر التتالي
  v_it := 0;
  loop
    v_it := v_it + 1; exit when v_it > 400;
    select m.* into mv from (
      select x.prof, e.day as e, f.day as f, df.sur - de.sur as gap,
             (select count(*) from ro_days n where n.prof = x.prof and n.idx in (e.idx - 1, e.idx + 1) and n.day <> f.day)
             - (select count(*) from ro_days n where n.prof = x.prof and n.idx in (f.idx - 1, f.idx + 1)) as consec
        from ro_prof x
        join ro_days f on f.prof = x.prof
        join ro_dsc df on df.day = f.day
        join ro_xd e on e.day <> f.day
        join ro_dsc de on de.day = e.day and df.sur - de.sur >= 2
       where x.kind in ('std', 'head', 'w1')
         and not exists (select 1 from ro_days d where d.prof = x.prof and d.day = e.day)
         and not exists (select 1 from ro_lead l where l.prof = x.prof and l.day = f.day)
         and (x.only_wk is null or e.wk = x.only_wk)
         and (x.kind <> 'std' or e.wk = f.wk or (
               (select n from ro_wk w where w.prof = x.prof and w.wk = e.wk) + 1 between 2 and 3
               and (select n from ro_wk w where w.prof = x.prof and w.wk = f.wk) - 1 between 2 and 3))
    ) m
    where m.consec >= 0
    order by m.gap desc, m.consec desc, m.prof, m.e, m.f
    limit 1;
    exit when mv.prof is null;
    perform exam_ro_move(mv.prof, mv.f, mv.e);
    mv := null;
  end loop;

  -- (ج) الأيام المتتالية: نقل يوم في الأسبوع نفسه إن لم يُحدث أي نقص
  v_it := 0;
  loop
    v_it := v_it + 1; exit when v_it > 300;
    select m.* into mv from (
      select x.prof, e.day as e, f.day as f,
             (select count(*) from ro_days n where n.prof = x.prof and n.idx in (e.idx - 1, e.idx + 1) and n.day <> f.day)
             - (select count(*) from ro_days n where n.prof = x.prof and n.idx in (f.idx - 1, f.idx + 1)) as consec
        from ro_prof x
        join ro_days f on f.prof = x.prof
        join ro_dsc df on df.day = f.day and df.loss = 0
        join ro_xd e on e.wk = f.wk and e.day <> f.day
        join ro_dsc de on de.day = e.day and de.sur < df.sur   -- من يوم أغنى إلى يوم أفقر فقط (الفائض يبقى موزعا)
       where x.kind in ('std', 'head', 'w1')
         and not exists (select 1 from ro_days d where d.prof = x.prof and d.day = e.day)
         and not exists (select 1 from ro_lead l where l.prof = x.prof and l.day = f.day)
    ) m
    where m.consec > 0
    order by m.consec desc, m.prof, m.e, m.f
    limit 1;
    exit when mv.prof is null;
    perform exam_ro_move(mv.prof, mv.f, mv.e);
    mv := null;
  end loop;

  -- التقرير
  insert into ro_rep
    select 'تغيير', r.nm || case r.kind when 'head' then ' (مسؤول)' when 'w1' then ' (الأسبوع الأول فقط)' else '' end,
           (select string_agg(to_char(d.day, 'DD/MM'), '، ' order by d.day) from ro_days0 d where d.prof = r.prof),
           (select string_agg(to_char(d.day, 'DD/MM'), '، ' order by d.day) from ro_days d where d.prof = r.prof),
           (select count(*) from ro_days d where d.prof = r.prof) || ' أيام', 1
      from ro_prof r
     where exists (select day from ro_days0 where prof = r.prof except select day from ro_days where prof = r.prof)
        or exists (select day from ro_days where prof = r.prof except select day from ro_days0 where prof = r.prof);
  insert into ro_rep
    select 'التغطية', to_char(c.day, 'DD/MM') || ' الفترة ' || c.period || ' — ' || c.seats || ' محلا',
           c.cov0 || ' دائما', c.cov || ' دائما',
           case when c.cov < c.seats then 'ينقص ' || (c.seats - c.cov) || ' دائم' else 'مغطى' end, 2
      from ro_cov c where c.seats > 0;

  if p_apply then
    -- رفع الأيام المحذوفة
    delete from exam_room_supervisors rs using (select prof, day from ro_days0 except select prof, day from ro_days) x
     where rs.professor_id = x.prof and rs.exam_date = x.day and not rs.is_leading;
    -- الأيام المضافة: في كل فترة، محل ليس فيه دائم أولا (القاعات ثم قاعات المحاضرات ثم المدرجات)
    for h in select prof, day from ro_days except select prof, day from ro_days0 loop
      for q in 1..3 loop
        continue when exists (select 1 from ro_lead l where l.prof = h.prof and l.day = h.day and l.period = q);
        continue when exists (select 1 from exam_room_supervisors rs where rs.professor_id = h.prof and rs.exam_date = h.day and rs.period_number = q);
        v_room := null;
        select s.room_id into v_room from ro_seat s
         where s.day = h.day and s.period = q
         order by (select count(*) from exam_room_supervisors rs join professors p on p.id = rs.professor_id
                    where rs.exam_date = s.day and rs.period_number = s.period and rs.room_id = s.room_id and not rs.is_leading
                      and upper(coalesce(p.username, '')) not like 'V%'),
                  case s.typ when 'qaaa' then 0 when 'mohadarat' then 1 else 2 end, s.room_id
         limit 1;
        continue when v_room is null;
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
          values (h.day, q, v_room, h.prof, false);
      end loop;
    end loop;
    -- أيام الحراسة لكل دائم تغيّر
    delete from exam_supervision_days esd
     where esd.professor_id in (select distinct prof from ((select prof, day from ro_days0 except select prof, day from ro_days) union all (select prof, day from ro_days except select prof, day from ro_days0)) z);
    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
      select rs.professor_id, rs.exam_date, array_agg(distinct rs.period_number order by rs.period_number), true
        from exam_room_supervisors rs
       where not rs.is_leading
         and rs.professor_id in (select distinct prof from ((select prof, day from ro_days0 except select prof, day from ro_days) union all (select prof, day from ro_days except select prof, day from ro_days0)) z)
       group by rs.professor_id, rs.exam_date;
    -- ضبط المحلات: المؤقت الزائد إلى «؟»، الدائم الفائض إلى المدرج، القاعات الفارغة؛ ثم الاحتياط
    perform exam_apply_need_rules(true);
    perform exam_add_vacataires(true);
  end if;

  return query select r.sec, r.item, r.b, r.a, r.note from ro_rep r order by r.ord, r.sec, r.item;
end $$;
revoke all on function public.exam_reoptimize_permanents(boolean) from public, anon;
grant execute on function public.exam_reoptimize_permanents(boolean) to authenticated;

select 'exam_reoptimize_permanents ok' as status;
