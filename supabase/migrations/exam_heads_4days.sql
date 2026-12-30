-- ═══════════════════════════════════════════════════════════════════════════
-- مسؤولو الميادين والشعب والتخصصات: 4 أيام (2+2) = 12 حصة.
-- من له أكثر من يومين في أسبوع يُرفع منه يوم كامل:
--   • لا يُرفع يوم فيه مسؤولية عن مقياس (يوم المسؤولية يبقى ويُحسب)
--   • يُفضَّل اليوم الذي حراسته فيه في المدرجات وقاعات المحاضرات (تملؤها المؤقتون)، لا في القاعات الصغيرة
--   • أماكنه تبقى «؟»، ثم تُسد بـ«إضافة المؤقتين» وبـ exam_apply_need_rules
-- المثبَّتون يدويا (exam_supervision_locked، مثل درارجة عبد الجليل) لا يُمسّون.
-- المعاينة: select * from exam_heads_4days(false);   التطبيق: select * from exam_heads_4days(true);
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.exam_heads_4days(p_apply boolean default false)
returns table (الأستاذ text, المنصب text, قبل text, اليوم_المرفوع date, حراساته_فيه text, بعد text)
language plpgsql security definer set search_path = public as $$
declare h record; v_sunday date; v_day date; w int;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  v_sunday := (select min(exam_date) from exam_room_supervisors);
  v_sunday := v_sunday - extract(dow from v_sunday)::int;

  drop table if exists t_rs, t_rm;
  create temp table t_rs on commit drop as
    select rs.exam_date, rs.period_number, rs.room_id, rs.professor_id, rs.is_leading, ((rs.exam_date - v_sunday) / 7) as wk
      from exam_room_supervisors rs;
  create temp table t_rm (prof uuid, day date) on commit drop;

  for h in select p.id, trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) as nm,
                  string_agg(distinct case r.role when 'field_head' then 'مسؤول ميدان' when 'branch_head' then 'مسؤول شعبة'
                                                  else 'مسؤول تخصص' end, '، ') as roles
             from professor_roles r join professors p on p.id = r.professor_id
            where r.role in ('field_head', 'branch_head', 'spec_head')
              and p.id not in (select professor_id from exam_supervision_locked)
              and p.id not in (select professor_id from exam_excluded_professors() where professor_id is not null)
            group by p.id, p.last_name, p.first_name loop
    for w in select x.wk from t_rs x where x.professor_id = h.id
              group by x.wk having count(distinct x.exam_date) > 2 loop
      loop
        exit when (select count(distinct exam_date) from t_rs where professor_id = h.id and wk = w) <= 2;
        select d.exam_date into v_day
          from (select distinct exam_date from t_rs where professor_id = h.id and wk = w) d
         where not exists (select 1 from t_rs x where x.professor_id = h.id and x.exam_date = d.exam_date and x.is_leading)
         order by (select count(*) from t_rs x join rooms rm on rm.id = x.room_id
                    where x.professor_id = h.id and x.exam_date = d.exam_date and not x.is_leading
                      and rm.type <> 'مدرج' and coalesce(rm.exam_capacity, 0) <= 30),
                  d.exam_date desc
         limit 1;
        exit when v_day is null;   -- كل أيامه في هذا الأسبوع فيها مسؤولية
        insert into t_rm values (h.id, v_day);
        delete from t_rs where professor_id = h.id and exam_date = v_day;
      end loop;
    end loop;
  end loop;

  return query
    with b as (select rs.professor_id, count(distinct (rs.exam_date, rs.period_number)) as n, count(distinct rs.exam_date) as d,
                      count(distinct rs.exam_date) filter (where (rs.exam_date - v_sunday) / 7 = 0) as w1,
                      count(distinct rs.exam_date) filter (where (rs.exam_date - v_sunday) / 7 > 0) as w2
                 from exam_room_supervisors rs group by rs.professor_id),
         a as (select x.professor_id, count(distinct (x.exam_date, x.period_number)) as n, count(distinct x.exam_date) as d,
                      count(distinct x.exam_date) filter (where x.wk = 0) as w1, count(distinct x.exam_date) filter (where x.wk > 0) as w2
                 from t_rs x group by x.professor_id)
    select trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')),
           (select string_agg(distinct case r.role when 'field_head' then 'مسؤول ميدان' when 'branch_head' then 'مسؤول شعبة' else 'مسؤول تخصص' end, '، ')
              from professor_roles r where r.professor_id = m.prof and r.role in ('field_head', 'branch_head', 'spec_head')),
           b.n || ' حصة، ' || b.d || ' أيام (' || b.w1 || '+' || b.w2 || ')',
           m.day,
           (select string_agg(rs.period_number || ': ' || rm.name, '، ' order by rs.period_number)
              from exam_room_supervisors rs join rooms rm on rm.id = rs.room_id
             where rs.professor_id = m.prof and rs.exam_date = m.day and not rs.is_leading),
           a.n || ' حصة، ' || a.d || ' أيام (' || a.w1 || '+' || a.w2 || ')'
      from t_rm m join professors p on p.id = m.prof
      left join b on b.professor_id = m.prof left join a on a.professor_id = m.prof
     order by 1, m.day;

  if p_apply then
    delete from exam_room_supervisors rs using t_rm m
     where rs.professor_id = m.prof and rs.exam_date = m.day and not rs.is_leading;
    delete from exam_supervision_days d using t_rm m
     where d.professor_id = m.prof and d.exam_date = m.day;
  end if;
end $$;
revoke all on function public.exam_heads_4days(boolean) from public, anon;
grant execute on function public.exam_heads_4days(boolean) to authenticated;

select 'exam_heads_4days ok' as status;
