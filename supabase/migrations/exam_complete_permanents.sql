-- ═══════════════════════════════════════════════════════════════════════════
-- تكميل الدائمين: كل دائم 5 أيام كاملة (مسؤولو التخصصات والشعب والميادين: 3 أيام = 9) (3 فترات في اليوم: حراسة أو مسؤولية) = 15، و3+2 أو 2+3،
-- دون إعادة التوزيع. لا يُمس المسؤولون ولا من بلغ 15 بأيامه الخمسة.
--   الحالة 1 — يوم ناقص: تُكمل فتراته في اليوم نفسه.
--   الحالة 2 — يوم استُعمل فيه مرة واحدة (حراسة لا مسؤولية): يُنقل كليا إلى يوم آخر من الأسبوع نفسه
--              يُستعمل فيه 3 مرات؛ مكانه القديم يبقى «؟». إن تعذر النقل يُكمل في يومه.
--   يوم ناقص تماما (أقل من 5 أيام): يُضاف يوم يحترم 3+2.
--   مكان الدائم في الفترة، بالترتيب:
--     (1) قاعة بلا أحد («؟» في قاعة بلا دائم)
--     (2) قاعة بلا دائم فيها مؤقت ← يدخل الدائم ويُرفع المؤقت (يصير احتياطا في تلك الفترة)
--     (2ب) مكان مؤقت في المدرج ← يصير المؤقت احتياطا (الفائض يذهب إلى المدرج)
--     (3) «؟» في مدرج أو قاعة محاضرات
--     (4) دائم ثان في مدرج أو قاعة محاضرات (فيها أقل من دائمين)
-- المعاينة: select * from exam_complete_permanents(false);   التطبيق: select * from exam_complete_permanents(true);
-- ═══════════════════════════════════════════════════════════════════════════
-- مسؤولو التخصصات والشعب والميادين غير معفين: 3 أيام = 9 حصص
update exam_period_settings set exclude_field_branch_heads = false where true;

-- أساتذة مثبَّتون يدويا (لا يمسهم التكميل)
create table if not exists public.exam_supervision_locked (
  professor_id uuid primary key references public.professors(id) on delete cascade,
  note text
);
alter table public.exam_supervision_locked enable row level security;
insert into exam_supervision_locked (professor_id, note)
  select id, 'تعديل يدوي بطلبه' from professors where trim(last_name) like 'درارجة%'
on conflict do nothing;

create or replace function public.exam_cp_slot(p_prof uuid, p_day date, p_period int, p_dry boolean)
returns text language plpgsql set search_path = public as $$
-- يضع الدائم في الفترة على النسخة المؤقتة (أو يختبر فقط إن p_dry). يعيد وصف المكان أو null
declare r record; v_vac uuid;
begin
  if exists (select 1 from t_sup where professor_id = p_prof and exam_date = p_day and period_number = p_period) then return null; end if;
  -- (1)
  select t.* into r from t_seat t where t.day = p_day and t.period = p_period
     and not exists (select 1 from t_sup s where s.exam_date = t.day and s.period_number = t.period and s.room_id = t.room_id and not s.is_leading)
   order by t.prio, t.room_id limit 1;
  if r.room_id is not null then
    if not p_dry then insert into t_sup values (p_day, p_period, r.room_id, p_prof, false);
      insert into t_op values (p_prof, 'add', p_day, p_period, r.room_id, null, 'قاعة بلا مراقب'); end if;
    return 'قاعة بلا مراقب';
  end if;
  -- (2)
  select t.room_id, s.professor_id as vac into r from t_seat t
    join t_sup s on s.exam_date = t.day and s.period_number = t.period and s.room_id = t.room_id and not s.is_leading and s.is_vac
   where t.day = p_day and t.period = p_period
     and not exists (select 1 from t_sup s2 where s2.exam_date = t.day and s2.period_number = t.period and s2.room_id = t.room_id
                      and not s2.is_leading and not s2.is_vac)
   order by t.prio desc, t.room_id limit 1;
  if r.room_id is not null then
    if not p_dry then
      delete from t_sup where exam_date = p_day and period_number = p_period and room_id = r.room_id and professor_id = r.vac;
      insert into t_sup values (p_day, p_period, r.room_id, p_prof, false);
      insert into t_op values (p_prof, 'swap', p_day, p_period, r.room_id, r.vac, 'مكان مؤقت ← يصير احتياطا');
    end if;
    return 'مكان مؤقت';
  end if;
  -- (2ب) مكان مؤقت في مدرج ← يدخل الدائم ويصير المؤقت احتياطا
  select t.room_id, s.professor_id as vac into r from t_seat t
    join t_sup s on s.exam_date = t.day and s.period_number = t.period and s.room_id = t.room_id and not s.is_leading and s.is_vac
   where t.day = p_day and t.period = p_period and t.typ = 'madraj'
   order by (select count(*) from t_sup s2 where s2.exam_date = t.day and s2.period_number = t.period and s2.room_id = t.room_id
              and not s2.is_leading and not s2.is_vac), t.room_id limit 1;
  if r.room_id is not null then
    if not p_dry then
      delete from t_sup where exam_date = p_day and period_number = p_period and room_id = r.room_id and professor_id = r.vac;
      insert into t_sup values (p_day, p_period, r.room_id, p_prof, false);
      insert into t_op values (p_prof, 'swap', p_day, p_period, r.room_id, r.vac, 'مكان مؤقت في المدرج ← يصير احتياطا');
    end if;
    return 'مكان مؤقت في المدرج';
  end if;
  -- (3) و(4)
  select t.* into r from t_seat t where t.day = p_day and t.period = p_period and t.typ <> 'qaaa'
     and (select count(*) from t_sup s where s.exam_date = t.day and s.period_number = t.period and s.room_id = t.room_id and not s.is_leading and not s.is_vac) < case t.typ when 'madraj' then 4 else 2 end
   order by ((select count(*) from t_sup s where s.exam_date = t.day and s.period_number = t.period and s.room_id = t.room_id and not s.is_leading) >= t.need),
            t.prio, t.room_id limit 1;
  if r.room_id is not null then
    if not p_dry then insert into t_sup values (p_day, p_period, r.room_id, p_prof, false);
      insert into t_op values (p_prof, 'add', p_day, p_period, r.room_id, null, 'دائم ثان'); end if;
    return 'دائم ثان';
  end if;
  return null;
end $$;
revoke all on function public.exam_cp_slot(uuid, date, int, boolean) from public, anon, authenticated;

create or replace function public.exam_complete_permanents(p_apply boolean default false)
returns table (الأستاذ text, قبل text, بعد text, العملية text, التاريخ date, الفترة int, القاعة text, ملاحظة text)
language plpgsql security definer set search_path = public as $$
declare
  pr record; d record; v_excl uuid[]; v_heads uuid[]; v_tdays int; v_sunday date; v_n int; v_k int; v_ok boolean; v_best date; v_bscore int; v_score int;
  q int; v_new date; v_w int;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  v_excl := coalesce((select array_agg(professor_id) from exam_excluded_professors()), '{}');
  -- المثبَّتون يدويا لا يُمسّون (exam_supervision_locked)
  v_excl := v_excl || coalesce((select array_agg(professor_id) from exam_supervision_locked), '{}');
  -- مسؤولو الميادين والشعب والتخصصات: 3 أيام = 9 حصص
  v_heads := coalesce((select array_agg(distinct professor_id) from professor_roles where role in ('field_head', 'branch_head', 'spec_head')), '{}');

  drop table if exists t_seat, t_sup, t_op, t_before;
  create temp table t_seat on commit drop as
    select distinct dp.exam_date as day, coalesce(exc.period_number, lp.period_number) as period, rm.id as room_id,
           case when rm.type = 'مدرج' then 'madraj' when exam_room_need(rm.type, rm.exam_capacity) > 1 then 'mohadarat' else 'qaaa' end as typ,
           exam_room_need(rm.type, rm.exam_capacity) as need,
           case when rm.type = 'مدرج' then 0 when exam_room_need(rm.type, rm.exam_capacity) > 1 then 1 else 2 end as prio
      from exam_daily_program dp
      join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
      join rooms rm on rm.id = esr.room_id
      left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
      left join exam_level_period lp on lp.level_id = dp.level_id
     where coalesce(exc.period_number, lp.period_number) is not null;
  create temp table t_sup on commit drop as
    select rs.exam_date, rs.period_number, rs.room_id, rs.professor_id, rs.is_leading,
           upper(coalesce(p.username, '')) like 'V%' as is_vac
      from exam_room_supervisors rs left join professors p on p.id = rs.professor_id;
  alter table t_sup alter column is_vac set default false;
  create temp table t_op (prof uuid, op text, day date, period int, room_id uuid, vac uuid, note text) on commit drop;
  -- t_sup columns order for inserts: exam_date, period_number, room_id, professor_id, is_leading (is_vac=false default)

  v_sunday := (select min(day) from t_seat) - extract(dow from (select min(day) from t_seat))::int;

  create temp table t_before on commit drop as
    select professor_id, count(distinct (exam_date, period_number)) filter (where not is_leading) as sup,
           count(distinct (exam_date, period_number)) filter (where is_leading) as lead,
           count(distinct exam_date) as days
      from t_sup group by professor_id;

  for pr in select p.id, trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) as nm
              from professors p
             where coalesce(p.is_active, true) and upper(coalesce(p.username, '')) not like 'V%' and p.id <> all(v_excl)
             order by (select count(distinct (exam_date, period_number)) from t_sup s where s.professor_id = p.id), p.last_name, p.first_name loop
    v_tdays := case when pr.id = any(v_heads) then 3 else 5 end;
    -- الحالة 2: يوم استُعمل فيه مرة واحدة (حراسة) ← نقله إلى يوم من الأسبوع نفسه يُستعمل فيه 3 مرات
    for d in select s.exam_date as day, min(s.period_number) as period, min(s.room_id::text)::uuid as room_id
               from t_sup s where s.professor_id = pr.id
              group by s.exam_date
             having count(distinct s.period_number) = 1 and bool_and(not s.is_leading) loop
      v_w := (d.day - v_sunday) / 7; v_best := null; v_bscore := -1;
      for v_new in select distinct t.day from t_seat t
                    where (t.day - v_sunday) / 7 = v_w
                      and not exists (select 1 from t_sup s where s.professor_id = pr.id and s.exam_date = t.day) loop
        v_score := 0;
        for q in 1..3 loop
          if exam_cp_slot(pr.id, v_new, q, true) is not null then v_score := v_score + 1; end if;
        end loop;
        if v_score = 3 and v_score > v_bscore then v_bscore := v_score; v_best := v_new; end if;
      end loop;
      if v_best is not null then
        delete from t_sup where professor_id = pr.id and exam_date = d.day;
        insert into t_op values (pr.id, 'del', d.day, d.period, d.room_id, null, 'نُقل يومه ← المكان «؟»');
        for q in 1..3 loop perform exam_cp_slot(pr.id, v_best, q, false); end loop;
      end if;
    end loop;

    -- الحالة 1: إكمال كل يوم ناقص في يومه
    for d in select s.exam_date as day from t_sup s where s.professor_id = pr.id
              group by s.exam_date having count(distinct s.period_number) < 3 loop
      for q in 1..3 loop perform exam_cp_slot(pr.id, d.day, q, false); end loop;
    end loop;

    -- أقل من 5 أيام: إضافة يوم كامل في الأسبوع الذي ينقصه (3+2)
    loop
      v_n := (select count(distinct exam_date) from t_sup where professor_id = pr.id);
      exit when v_n >= v_tdays;
      v_k := (select count(distinct exam_date) from t_sup where professor_id = pr.id and (exam_date - v_sunday) / 7 = 0);
      -- الأسبوع المستهدف: إن كان في الأسبوع 1 ثلاثة فالثاني، وإلا الأسبوع الذي يبقى فيه التقسيم ممكنا
      v_w := case when v_tdays = 3 then (case when v_k >= 2 then 1 else 0 end)
                  when v_k >= 3 then 1 when (v_n - v_k) >= 3 then 0 when v_k <= (v_n - v_k) then 0 else 1 end;
      v_best := null;
      for v_new in select distinct t.day from t_seat t
                    where (t.day - v_sunday) / 7 = v_w
                      and not exists (select 1 from t_sup s where s.professor_id = pr.id and s.exam_date = t.day) order by t.day loop
        v_ok := true;
        for q in 1..3 loop
          if exam_cp_slot(pr.id, v_new, q, true) is null then v_ok := false; end if;
        end loop;
        if v_ok then v_best := v_new; exit; end if;
      end loop;
      exit when v_best is null;
      for q in 1..3 loop perform exam_cp_slot(pr.id, v_best, q, false); end loop;
    end loop;
  end loop;

  if p_apply then
    delete from exam_room_supervisors rs using t_op o
     where o.op = 'del' and rs.professor_id = o.prof and rs.exam_date = o.day and not rs.is_leading;
    delete from exam_room_supervisors rs using t_op o
     where o.op = 'swap' and rs.professor_id = o.vac and rs.exam_date = o.day and rs.period_number = o.period and rs.room_id = o.room_id;
    insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select day, period, room_id, prof, false from t_op where op in ('add', 'swap');
    -- أيام الحراسة لكل من تغيّر
    delete from exam_supervision_days esd
     where esd.professor_id in (select prof from t_op union select vac from t_op where vac is not null);
    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
      select rs.professor_id, rs.exam_date, array_agg(distinct rs.period_number order by rs.period_number),
             not exists (select 1 from professors p where p.id = rs.professor_id and upper(coalesce(p.username, '')) like 'V%')
        from exam_room_supervisors rs
       where not rs.is_leading and rs.professor_id in (select prof from t_op union select vac from t_op where vac is not null)
       group by rs.professor_id, rs.exam_date;
  end if;

  return query
    select trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')),
           coalesce(b.sup, 0) || ' + ' || coalesce(b.lead, 0) || ' = ' || (coalesce(b.sup, 0) + coalesce(b.lead, 0)) || ' (' || coalesce(b.days, 0) || ' أيام)',
           (select count(distinct (exam_date, period_number)) filter (where not is_leading) || ' + ' ||
                   count(distinct (exam_date, period_number)) filter (where is_leading) || ' = ' ||
                   count(distinct (exam_date, period_number)) || ' (' || count(distinct exam_date) || ' أيام)'
              from t_sup s where s.professor_id = o.prof),
           case o.op when 'add' then 'إضافة' when 'swap' then 'إضافة (رفع مؤقت)' else 'رفع (نقل اليوم)' end,
           o.day, o.period, rm.name,
           o.note || coalesce(' — ' || nullif(trim(coalesce(v.last_name, '') || ' ' || coalesce(v.first_name, '')), ''), '')
      from t_op o
      join professors p on p.id = o.prof
      left join t_before b on b.professor_id = o.prof
      left join rooms rm on rm.id = o.room_id
      left join professors v on v.id = o.vac
    union all
    -- من بقي دون 15 بعد التكميل (للعلم)
    select trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')),
           coalesce(b.sup, 0) || ' + ' || coalesce(b.lead, 0) || ' = ' || (coalesce(b.sup, 0) + coalesce(b.lead, 0)) || ' (' || coalesce(b.days, 0) || ' أيام)',
           x.sup || ' + ' || x.lead || ' = ' || (x.sup + x.lead) || ' (' || x.days || ' أيام)',
           'لم يكتمل', null::date, null::int, null::text, 'لا مكان متاح — يحتاج قرارك'
      from (select pp.id as professor_id,
                   count(distinct (s.exam_date, s.period_number)) filter (where s.professor_id is not null and not s.is_leading)::int as sup,
                   count(distinct (s.exam_date, s.period_number)) filter (where s.professor_id is not null and s.is_leading)::int as lead,
                   count(distinct s.exam_date)::int as days
              from professors pp left join t_sup s on s.professor_id = pp.id group by pp.id) x
      join professors p on p.id = x.professor_id
      left join t_before b on b.professor_id = x.professor_id
     where coalesce(p.is_active, true) and upper(coalesce(p.username, '')) not like 'V%' and p.id <> all(v_excl)
       and (x.sup + x.lead) < case when p.id = any(v_heads) then 9 else 15 end
    order by 1, 5 nulls last, 6;
end $$;
revoke all on function public.exam_complete_permanents(boolean) from public, anon;
grant execute on function public.exam_complete_permanents(boolean) to authenticated;
select 'exam_complete_permanents ok' as status;
-- للتحقق: المثبَّتون، ومسؤولو الميادين والشعب
select 'مثبَّت' as الحالة, p.last_name || ' ' || p.first_name as الأستاذ from exam_supervision_locked l join professors p on p.id = l.professor_id
union all
select distinct 'مسؤول ميدان/شعبة/تخصص (9 حصص)', p.last_name || ' ' || p.first_name from professor_roles r join professors p on p.id = r.professor_id
 where r.role in ('field_head', 'branch_head', 'spec_head');
