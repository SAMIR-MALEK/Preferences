-- ═══════════════════════════════════════════════════════════════════════════
-- تدقيق شامل لتوزيع المراقبة (قراءة فقط، لا يغير شيئا):
--   select * from exam_audit();
-- كل سطر = خلل واحد. لا أسطر = التوزيع سليم 100% حسب القواعد.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.exam_audit()
returns table (الخلل text, المعني text, التفاصيل text)
language sql stable security definer set search_path = public as $$
with seat as (
  select distinct dpg.exam_date as day, coalesce(exc.period_number, lp.period_number) as period, rm.id as room_id, rm.name,
         exam_room_need(rm.type, rm.exam_capacity) as need
    from exam_daily_program dpg
    join exam_section_rooms esr on esr.level_id = dpg.level_id and esr.section = dpg.section
    join rooms rm on rm.id = esr.room_id
    left join exam_level_period_exceptions exc on exc.level_id = dpg.level_id and exc.exam_date = dpg.exam_date
    left join exam_level_period lp on lp.level_id = dpg.level_id
   where coalesce(exc.period_number, lp.period_number) is not null),
dayper as (select day, count(distinct period) as nper from seat group by day),
sunday as (select min(day) - extract(dow from min(day))::int as d0 from seat),
prof as (
  select p.id, trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) as nm,
         upper(coalesce(p.username, '')) like 'V%' as vac,
         p.id in (select professor_id from exam_excluded_professors() where professor_id is not null) as exempt,
         p.id in (select professor_id from exam_supervision_locked) as locked,
         (select week from exam_supervision_week_only w where w.professor_id = p.id) as only_wk,
         exists (select 1 from professor_roles r where r.professor_id = p.id and r.role in ('field_head', 'branch_head', 'spec_head')) as head
    from professors p),
rs as (select x.*, (x.exam_date - (select d0 from sunday)) / 7 as wk from exam_room_supervisors x),
perm as (select * from prof where not vac and not exempt),
pstat as (
  select pr.id, pr.nm, pr.head, pr.locked, pr.only_wk,
         count(distinct (r.exam_date, r.period_number)) as sessions,
         count(distinct r.exam_date) as days,
         count(distinct r.exam_date) filter (where r.wk = 0) as w1,
         count(distinct r.exam_date) filter (where r.wk > 0) as w2
    from perm pr join rs r on r.professor_id = pr.id group by pr.id, pr.nm, pr.head, pr.locked, pr.only_wk)
-- 1) يوم ناقص: دائم حاضر في يوم دون كل فتراته
select 'يوم ناقص', pr.nm, to_char(r.exam_date, 'DD/MM') || ': الفترات ' || string_agg(distinct r.period_number::text, '، ') || ' من ' || dp.nper
  from perm pr join rs r on r.professor_id = pr.id join dayper dp on dp.day = r.exam_date
 where not pr.locked
 group by pr.nm, r.exam_date, dp.nper having count(distinct r.period_number) < dp.nper
union all
-- 2) مجموع الحصص غير المطلوب (15، أو 9 للمسؤولين، أو 9 لمن يحرس أسبوعا واحدا)
select 'عدد الحصص', s.nm, s.sessions || ' حصة في ' || s.days || ' أيام — المطلوب ' || (case when s.head or s.only_wk is not null then 9 else 15 end)
  from pstat s where not s.locked and s.sessions <> (case when s.head or s.only_wk is not null then 9 else 15 end)
union all
-- 3) توزيع الأيام على الأسبوعين
select 'توزيع الأسبوعين', s.nm, s.w1 || '+' || s.w2 || case when s.only_wk is not null then ' — المطلوب: الأسبوع الأول فقط' else ' — المطلوب 3+2 أو 2+3' end
  from pstat s
 where not s.locked and ((s.only_wk is not null and (case when s.only_wk = 0 then s.w2 else s.w1 end) > 0)
                          or (s.only_wk is null and not s.head and not ((s.w1 = 3 and s.w2 = 2) or (s.w1 = 2 and s.w2 = 3))))
union all
-- 4) أستاذ في مكانين في الفترة نفسها
select 'مكانان في فترة واحدة', pr.nm, to_char(r.exam_date, 'DD/MM') || ' الفترة ' || r.period_number || ': ' || string_agg(rm.name, '، ')
  from prof pr join rs r on r.professor_id = pr.id join rooms rm on rm.id = r.room_id
 where not r.is_leading
 group by pr.nm, r.exam_date, r.period_number having count(*) > 1
union all
select 'مراقب ومسؤول معا', pr.nm, to_char(r.exam_date, 'DD/MM') || ' الفترة ' || r.period_number
  from prof pr join rs r on r.professor_id = pr.id
 group by pr.nm, r.exam_date, r.period_number having bool_or(r.is_leading) and bool_or(not r.is_leading)
union all
-- 5) معفى يراقب
select 'معفى يراقب', pr.nm, count(*) || ' حصة مراقبة'
  from prof pr join rs r on r.professor_id = pr.id where pr.exempt and not r.is_leading group by pr.nm
union all
-- 6) مؤقت خارج الفترات التي اختارها
select 'مؤقت خارج اختياره', pr.nm, to_char(r.exam_date, 'DD/MM') || ' الفترة ' || r.period_number
  from prof pr join rs r on r.professor_id = pr.id
 where pr.vac and not r.is_leading
   and not exists (select 1 from exam_vacataire_availability a where a.professor_id = pr.id and a.exam_date = r.exam_date and a.period_number = r.period_number)
union all
-- 7) احتياط وهو مراقب في الفترة نفسها
select 'احتياط ومراقب معا', pr.nm, to_char(v.exam_date, 'DD/MM') || ' الفترة ' || v.period_number
  from exam_vac_reserve v join prof pr on pr.id = v.professor_id
 where exists (select 1 from rs r where r.professor_id = v.professor_id and r.exam_date = v.exam_date and r.period_number = v.period_number)
union all
-- 8) مراقب في قاعة لا امتحان فيها
select 'قاعة دون امتحان', pr.nm, to_char(r.exam_date, 'DD/MM') || ' الفترة ' || r.period_number || ': ' || rm.name
  from rs r join prof pr on pr.id = r.professor_id join rooms rm on rm.id = r.room_id
 where not exists (select 1 from seat s where s.day = r.exam_date and s.period = r.period_number and s.room_id = r.room_id)
union all
-- 9) المحلات: «؟» أو زائد عن الحاجة
select case when c.n < s.need then 'مكان شاغر «؟»' else 'مراقب زائد' end, s.name,
       to_char(s.day, 'DD/MM') || ' الفترة ' || s.period || ': ' || c.n || ' من ' || s.need
  from seat s cross join lateral (select count(*) as n from rs r where r.exam_date = s.day and r.period_number = s.period
                                  and r.room_id = s.room_id and not r.is_leading) c
 where c.n <> s.need
union all
-- 10) محل دون دائم (للعلم: المؤقتون الذين «يُعاملون كالدائم» يُعدّون دائمين)
select 'محل دون دائم', s.name, to_char(s.day, 'DD/MM') || ' الفترة ' || s.period
  from seat s
 where not exists (select 1 from rs r join prof pr on pr.id = r.professor_id
                    where r.exam_date = s.day and r.period_number = s.period and r.room_id = s.room_id and not r.is_leading
                      and (not pr.vac or pr.id in (select professor_id from exam_vac_priority where as_permanent)))
order by 1, 2, 3
$$;
revoke all on function public.exam_audit() from public, anon;
grant execute on function public.exam_audit() to authenticated;

-- ملخص سريع
select الخلل, count(*) as العدد from exam_audit() group by 1 order by 2 desc;
