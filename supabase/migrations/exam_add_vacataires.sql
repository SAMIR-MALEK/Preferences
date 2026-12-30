-- ═══════════════════════════════════════════════════════════════════════════
-- إضافة المؤقتين الجدد إلى الحراسة دون أي تغيير في التوزيع الحالي (ولا في التعديلات اليدوية)
--   • المعنيون: كل مؤقت (اسم المستخدم يبدأ بـ V) نشط، غير معفى، في كل فترة اختارها ولم يُكلَّف فيها بعد
--     (المؤقت الجديد، أو من أضيفت له أيام بعد التوزيع).
--   • لكل فترة متاحة له: يوضع في مكان مؤقت ناقص («؟») — المدرجات ثم قاعات المحاضرات
--     (القاعة ≤ 30 لدائم فقط؛ المدرج: دائمان على الأقل؛ قاعة المحاضرات: دائم على الأقل)،
--     والأقل امتلاء أولا. إن لم يبق «؟»: مراقب إضافي في مدرج أو قاعة محاضرات (حتى الحاجة + 1).
--   • لا يُحذف أحد ولا يُنقل أحد. إن لم يجد مكانا يُذكر في التقرير فقط.
-- المعاينة (لا تغير شيئا):  select * from exam_add_vacataires(false);
-- التطبيق:                 select * from exam_add_vacataires(true);
-- لمؤقتين بعينهم فقط: select * from exam_add_vacataires(false, array['مصطفاوي','زيداني']);
-- ═══════════════════════════════════════════════════════════════════════════
drop function if exists public.exam_add_vacataires(boolean);
create or replace function public.exam_add_vacataires(p_apply boolean default false, p_names text[] default null)
returns table (المؤقت text, التاريخ date, الفترة int, القاعة text, ملاحظة text)
language plpgsql security definer set search_path = public as $$
declare v record; s record; v_room uuid; v_excl uuid[];
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  v_excl := coalesce((select array_agg(professor_id) from exam_excluded_professors()), '{}');

  drop table if exists t_seat; drop table if exists t_rep; drop table if exists t_add;
  -- المقاعد: كل قاعة مستعملة في يوم وفترة، بحاجتها وعدد مراقبيها الآن (دون المسؤولين)
  create temp table t_seat on commit drop as
    select x.day, x.period, x.room_id, x.type_key, x.need,
           (select count(*) from exam_room_supervisors rs
             where rs.exam_date = x.day and rs.period_number = x.period and rs.room_id = x.room_id and not rs.is_leading)::int as filled
           , (select count(*) from exam_room_supervisors rs join professors pv on pv.id = rs.professor_id
             where rs.exam_date = x.day and rs.period_number = x.period and rs.room_id = x.room_id and not rs.is_leading
               and upper(coalesce(pv.username, '')) like 'V%')::int as vac
      from (select distinct dp.exam_date as day, coalesce(exc.period_number, lp.period_number) as period, rm.id as room_id,
                   case when rm.type = 'مدرج' then 'madraj' when exam_room_need(rm.type, rm.exam_capacity) > 1 then 'mohadarat' else 'qaaa' end as type_key,
                   exam_room_need(rm.type, rm.exam_capacity) as need
              from exam_daily_program dp
              join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
              join rooms rm on rm.id = esr.room_id
              left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
              left join exam_level_period lp on lp.level_id = dp.level_id
             where coalesce(exc.period_number, lp.period_number) is not null) x;
  create temp table t_rep (nm text, day date, period int, room text, note text) on commit drop;
  create temp table t_add (day date, period int, room_id uuid, professor_id uuid) on commit drop;

  for v in select pr.id, trim(coalesce(pr.last_name, '') || ' ' || coalesce(pr.first_name, '')) as nm
             from professors pr
            where coalesce(pr.is_active, true) and upper(coalesce(pr.username, '')) like 'V%'
              and pr.id <> all(v_excl)
              and exists (select 1 from exam_vacataire_availability a where a.professor_id = pr.id)
              -- دون أسماء: من ليس له أي حراسة؛ بأسماء (ألقاب): هؤلاء فقط، في فتراتهم المتاحة غير المكلفين فيها
              -- كل المؤقتين (أو الأسماء المحددة فقط): فتراتهم المتاحة التي لم يُكلَّفوا فيها بعد
              and (p_names is null or exists (select 1 from unnest(p_names) nm
                                      where trim(pr.last_name) = trim(nm) or trim(pr.last_name || ' ' || pr.first_name) = trim(nm)))
            order by pr.last_name, pr.first_name loop
    for s in select a.exam_date, a.period_number from exam_vacataire_availability a
              where a.professor_id = v.id order by a.exam_date, a.period_number loop
      -- اليوم/الفترة بلا امتحانات
      if not exists (select 1 from t_seat t where t.day = s.exam_date and t.period = s.period_number) then
        continue;
      end if;
      -- مكلف أصلا في هذه الفترة (مسؤول امتحان مثلا)
      if exists (select 1 from exam_room_supervisors rs where rs.professor_id = v.id
                  and rs.exam_date = s.exam_date and rs.period_number = s.period_number) then continue; end if;
      v_room := null;
      select t.room_id into v_room from t_seat t
       where t.day = s.exam_date and t.period = s.period_number and t.filled < t.need
         and t.vac < t.need - exam_room_min_perm(t.type_key)   -- أماكن الدائمين لا يأخذها مؤقت
       order by case t.type_key when 'madraj' then 0 when 'mohadarat' then 1 else 2 end, t.filled::numeric / t.need, t.room_id
       limit 1;
      if v_room is null then
        select t.room_id into v_room from t_seat t
         where t.day = s.exam_date and t.period = s.period_number and t.type_key <> 'qaaa' and t.filled < t.need + 1
           and t.vac < t.need + 1 - exam_room_min_perm(t.type_key)
         order by case t.type_key when 'madraj' then 0 else 1 end, t.filled::numeric / t.need, t.room_id
         limit 1;
      end if;
      -- آخر حل: قاعة ≤ 30 فارغة تماما (لا دائم متاح لها) خير من بقائها «؟»
      if v_room is null then
        select t.room_id into v_room from t_seat t
         where t.day = s.exam_date and t.period = s.period_number and t.type_key = 'qaaa' and t.filled = 0
         order by t.room_id limit 1;
      end if;
      if v_room is null then
        insert into t_rep values (v.nm, s.exam_date, s.period_number, null, 'لا مقعد شاغر — لم يُضف'); continue;
      end if;
      update t_seat set filled = filled + 1, vac = vac + 1 where day = s.exam_date and period = s.period_number and room_id = v_room;
      insert into t_add values (s.exam_date, s.period_number, v_room, v.id);
      insert into t_rep select v.nm, s.exam_date, s.period_number, rm.name,
                               case when t.type_key = 'qaaa' then 'قاعة بلا دائم (مؤقتا)' when t.filled <= t.need then 'مكان «؟»' else 'مراقب إضافي' end
                          from rooms rm join t_seat t on t.room_id = rm.id and t.day = s.exam_date and t.period = s.period_number
                         where rm.id = v_room;
    end loop;
  end loop;

  if p_apply then
    insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select day, period, room_id, professor_id, false from t_add;
    -- أيام الحراسة للمؤقتين المضافين فقط
    delete from exam_supervision_days d using (select distinct professor_id, day from t_add) a
     where d.professor_id = a.professor_id and d.exam_date = a.day;
    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
      select x.professor_id, x.exam_date, array_agg(distinct x.period_number order by x.period_number), false
        from exam_room_supervisors x
       where not x.is_leading and (x.professor_id, x.exam_date) in (select distinct professor_id, day from t_add)
       group by x.professor_id, x.exam_date;
  end if;

  return query select r.nm, r.day, r.period, r.room, r.note from t_rep r order by r.nm, r.day, r.period;
end $$;
revoke all on function public.exam_add_vacataires(boolean, text[]) from public, anon;
grant execute on function public.exam_add_vacataires(boolean, text[]) to authenticated;

select 'exam_add_vacataires ok' as status;
