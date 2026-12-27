-- ═══════════════════════════════════════════════════════════════════════════
-- ترتيب القاعات وقاعات المحاضرات حسب الطوابق — المدرجات لا تُمس، والفترات لا تتغير.
--   في كل فترة، لكل مجموعة (بترتيبها الحالي):
--     1) طابق واحد: كل قاعاتها (غير المدرجات) في الطابق نفسه، ولا تُقسم على طابقين
--        إلا إذا لم يتسع لها أي طابق وحده (استثناءً: طابقان متجاوران).
--     2) متتالية داخل الطابق: قاعات المحاضرات أولا ثم القاعات بالترقيم.
--     3) المجموعة الصغيرة (≤ 45 طالبا في غير المدرجات) في محل واحد يسعها إن وُجد.
--     4) تُستعمل القاعات الشاغرة في الفترة عند الحاجة؛ الطاقة = طاقة الامتحان + 5%.
--   (طلبة قاعة لم تعد محجوزة لمجموعتهم — مدرج سُحب — يُعاد توزيعهم أيضا)
--   الطلبة: طلبة كل مجموعة تغيرت قاعاتها يُعاد توزيعهم (عشوائيا، بالتناسب مع الطاقة)
--   على قاعاتها الجديدة؛ طلبة المدرجات لا يُمسّون.
--   إن لم تتسع القاعات لمجموعة يُرفض كل شيء ولا يتغير شيء.
-- الاستعمال:  select * from exam_floor_rooms();      -- كل الفترات
--             select * from exam_floor_rooms(2);     -- فترة واحدة
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.exam_floor_rooms(p_period int default null)
returns table (الفترة int, المجموعة text, قبل text, بعد text)
language plpgsql security definer set search_path = public as $$
declare
  v_p int; g record; f int; v_need int; v_room uuid; v_sum int; v_cur int; v_done boolean; rr record;
  v_floors int[];
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;

  create temp table if not exists t_rep (p int, g text, a text, b text) on commit drop;
  create temp table if not exists t_pool (room_id uuid, floor int, ord int, capt int, used boolean) on commit drop;
  create temp table if not exists t_grp (level_id uuid, section int, nm text, need int, anchor int, lorder int) on commit drop;
  create temp table if not exists t_new (level_id uuid, section int, room_id uuid) on commit drop;
  create temp table if not exists t_old (level_id uuid, section int, room_id uuid) on commit drop;
  truncate t_rep;

  for v_p in select x from generate_series(1, 3) x where p_period is null or x = p_period loop
    truncate t_pool, t_grp, t_new, t_old;

    -- الحجوزات الحالية غير المدرجات في الفترة
    insert into t_old
      select sr.level_id, sr.section, sr.room_id
        from exam_section_rooms sr
        join exam_level_period lp on lp.level_id = sr.level_id and lp.period_number = v_p
        join rooms r on r.id = sr.room_id
       where r.type <> 'مدرج';

    -- كل القاعات غير المدرجات الصالحة: الطابق ← قاعات المحاضرات ← القاعات بالترقيم
    insert into t_pool
      select r.id, coalesce(r.floor, 0),
             row_number() over (order by coalesce(r.floor, 0), (r.type <> 'قاعة محاضرات'),
                                coalesce(substring(r.name from '\d+')::int, 9999), r.name),
             floor(r.exam_capacity * 1.05)::int, false
        from rooms r
       where coalesce(r.is_active, true) and r.type <> 'مدرج' and coalesce(r.exam_capacity, 0) > 0;

    -- المجموعات وحاجتها من المقاعد خارج المدرجات
    insert into t_grp
      select q.level_id, q.section, l.name_ar || ' م' || q.section,
             greatest(q.total - q.amphi_seats, 0),
             coalesce((select min(tp.ord) from t_old o join t_pool tp on tp.room_id = o.room_id
                        where o.level_id = q.level_id and o.section = q.section), 1000000),
             l_ord
        from (
          select lv.id as level_id, sec.section,
                 coalesce(nullif((select count(*) from exam_student_room st where st.level_id = lv.id and st.section = sec.section), 0),
                          (select count(*) from students s where exam_norm(s.specialite) = exam_norm(lv.name_ar)
                              and s.section = sec.section and s.sit_ins = 'Validée'))::int as total,
                 case when exists (select 1 from exam_student_room st where st.level_id = lv.id and st.section = sec.section)
                      then (select count(*) from exam_student_room st
                             where st.level_id = lv.id and st.section = sec.section and exists (select 1 from exam_section_rooms sx join rooms rx on rx.id = sx.room_id where sx.room_id = st.room_id and sx.level_id = st.level_id and sx.section = st.section and rx.type = 'مدرج'))
                      else (select coalesce(sum(floor(r.exam_capacity * 1.05)), 0) from exam_section_rooms sr join rooms r on r.id = sr.room_id
                             where sr.level_id = lv.id and sr.section = sec.section and r.type = 'مدرج')
                 end::int as amphi_seats,
                 row_number() over (order by lv.name_ar, sec.section) as l_ord
            from exam_level_period lp
            join levels lv on lv.id = lp.level_id and lp.period_number = v_p
            join lateral (select distinct sr.section from exam_section_rooms sr where sr.level_id = lv.id) sec on true
        ) q join levels l on l.id = q.level_id;

    delete from t_grp where need <= 0 and not exists
      (select 1 from t_old o where o.level_id = t_grp.level_id and o.section = t_grp.section);
    if not exists (select 1 from t_grp) then continue; end if;

    select array_agg(distinct tp.floor order by tp.floor) into v_floors from t_pool tp;
    v_cur := coalesce((select tp.floor from t_grp tg join t_pool tp on tp.ord = tg.anchor order by tg.anchor limit 1), v_floors[1]);

    for g in select * from t_grp order by anchor, lorder loop
      v_need := g.need;
      if v_need <= 0 then continue; end if;
      v_done := false;

      -- ترتيب الطوابق المرشحة: الحالي، ثم الأعلى، ثم الأدنى
      -- 1) مجموعة صغيرة: محل واحد يسعها
      if v_need <= 45 then
        for f in select x from unnest(v_floors) x order by (x < v_cur), case when x >= v_cur then x - v_cur else v_cur - x end loop
          select tp.room_id into v_room from t_pool tp
           where tp.floor = f and not tp.used and tp.capt >= v_need
           order by tp.ord limit 1;
          if v_room is not null then
            update t_pool set used = true where room_id = v_room;
            insert into t_new values (g.level_id, g.section, v_room);
            v_cur := f; v_done := true; exit;
          end if;
        end loop;
      end if;

      -- 2) طابق واحد يسعها: قاعات متتالية من أول قاعة شاغرة
      if not v_done then
        for f in select x from unnest(v_floors) x order by (x < v_cur), case when x >= v_cur then x - v_cur else v_cur - x end loop
          if (select coalesce(sum(capt), 0) from t_pool where floor = f and not used) >= v_need then
            v_sum := 0;
            for rr in select * from t_pool where floor = f and not used order by ord loop
              exit when v_sum >= v_need;
              update t_pool set used = true where room_id = rr.room_id;
              insert into t_new values (g.level_id, g.section, rr.room_id);
              v_sum := v_sum + rr.capt;
            end loop;
            v_cur := f; v_done := true; exit;
          end if;
        end loop;
      end if;

      -- 3) استثناء: طابقان متجاوران
      if not v_done then
        for f in select x from unnest(v_floors) x order by (x < v_cur), case when x >= v_cur then x - v_cur else v_cur - x end loop
          if (select coalesce(sum(capt), 0) from t_pool where floor in (f, f + 1) and not used) >= v_need then
            v_sum := 0;
            for rr in select * from t_pool where floor in (f, f + 1) and not used order by ord loop
              exit when v_sum >= v_need;
              update t_pool set used = true where room_id = rr.room_id;
              insert into t_new values (g.level_id, g.section, rr.room_id);
              v_sum := v_sum + rr.capt;
            end loop;
            v_cur := f + 1; v_done := true; exit;
          end if;
        end loop;
      end if;

      if not v_done then
        raise exception 'لا تتسع القاعات الشاغرة في الفترة % لـ % (% مقعدا خارج المدرجات) — لم يتغير شيء', v_p, g.nm, v_need;
      end if;
    end loop;

    -- التقرير: المجموعات التي تغيرت قاعاتها
    insert into t_rep
      select v_p, tg.nm,
             (select string_agg(r.name, '، ' order by tp.ord) from t_old o join rooms r on r.id = o.room_id
                left join t_pool tp on tp.room_id = o.room_id where o.level_id = tg.level_id and o.section = tg.section),
             (select string_agg(r.name || ' (ط' || coalesce(r.floor, 0) || ')', '، ' order by tp.ord) from t_new n join rooms r on r.id = n.room_id
                join t_pool tp on tp.room_id = n.room_id where n.level_id = tg.level_id and n.section = tg.section)
        from t_grp tg
       where exists (select room_id from t_old o where o.level_id = tg.level_id and o.section = tg.section
                     except select room_id from t_new n where n.level_id = tg.level_id and n.section = tg.section)
          or exists (select room_id from t_new n where n.level_id = tg.level_id and n.section = tg.section
                     except select room_id from t_old o where o.level_id = tg.level_id and o.section = tg.section)
          -- طلبة في قاعة لم تعد محجوزة لمجموعتهم (مدرج سُحب مثلا)
          or exists (select 1 from exam_student_room st where st.level_id = tg.level_id and st.section = tg.section
                       and not exists (select 1 from exam_section_rooms sx where sx.room_id = st.room_id
                                        and sx.level_id = st.level_id and sx.section = st.section));

    if not exists (select 1 from t_rep where t_rep.p = v_p) then continue; end if;

    -- الحجز: نزع غير المدرجات للفترة ثم وضع القسمة الجديدة
    delete from exam_section_rooms sr using t_old o
     where sr.level_id = o.level_id and sr.section = o.section and sr.room_id = o.room_id;
    insert into exam_section_rooms (level_id, section, room_id) select level_id, section, room_id from t_new;

    -- الطلبة: لكل مجموعة تغيرت قاعاتها، طلبتها خارج المدرجات يوزَّعون بالتناسب على قاعاتها الجديدة
    for g in select tg.* from t_grp tg join t_rep tr on tr.p = v_p and tr.g = tg.nm loop
      with rm as (
        select n.room_id, tp.capt, tp.ord,
               (select coalesce(sum(capt), 0) from t_new n2 join t_pool p2 on p2.room_id = n2.room_id
                 where n2.level_id = g.level_id and n2.section = g.section) as totcap
          from t_new n join t_pool tp on tp.room_id = n.room_id
         where n.level_id = g.level_id and n.section = g.section
      ), stu as (
        select st.student_id, row_number() over (order by random()) as k, count(*) over () as n
          from exam_student_room st
         where st.level_id = g.level_id and st.section = g.section and not exists (select 1 from exam_section_rooms sx join rooms rx on rx.id = sx.room_id where sx.room_id = st.room_id and sx.level_id = st.level_id and sx.section = st.section and rx.type = 'مدرج')
      ), base as (
        select rm.*, (select max(n) from stu) as n,
               least(rm.capt, floor((select max(n) from stu) * rm.capt::numeric / nullif(rm.totcap, 0)))::int as b,
               ((select max(n) from stu) * rm.capt::numeric / nullif(rm.totcap, 0))
                 - floor((select max(n) from stu) * rm.capt::numeric / nullif(rm.totcap, 0)) as frac
          from rm
      ), tgt as (
        select b.room_id, b.ord,
               b.b + case when row_number() over (order by (b.b < b.capt) desc, b.frac desc, b.ord)
                              <= coalesce(b.n, 0) - sum(b.b) over () and b.b < b.capt then 1 else 0 end as t
          from base b
      ), rng as (
        select room_id, sum(t) over (order by ord) - t as lo, sum(t) over (order by ord) as hi from tgt
      )
      update exam_student_room st set room_id = rng.room_id
        from stu, rng
       where st.student_id = stu.student_id and stu.k > rng.lo and stu.k <= rng.hi;

      if exists (select 1 from exam_student_room st
                  where st.level_id = g.level_id and st.section = g.section and not exists (select 1 from exam_section_rooms sx join rooms rx on rx.id = sx.room_id where sx.room_id = st.room_id and sx.level_id = st.level_id and sx.section = st.section and rx.type = 'مدرج')
                    and st.room_id not in (select room_id from t_new where level_id = g.level_id and section = g.section)) then
        raise exception 'تعذّر توزيع طلبة % على قاعاتها الجديدة — لم يتغير شيء', g.nm;
      end if;
    end loop;
  end loop;

  return query select tr.p, tr.g, tr.a, tr.b from t_rep tr order by tr.p, tr.g;
end $$;

revoke all on function public.exam_floor_rooms(int) from public, anon;
grant execute on function public.exam_floor_rooms(int) to authenticated;


-- ═══ سحب مدرجات من الامتحانات: طاقة الامتحان = 0، رفع حجوزاتها، ثم تعويض مجموعاتها بقاعات حسب الطوابق ═══
create or replace function public.exam_drop_rooms(p_rooms uuid[])
returns table (الفترة int, المجموعة text, قبل text, بعد text)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  update rooms set exam_capacity = 0 where id = any(p_rooms);
  delete from exam_section_rooms where room_id = any(p_rooms);
  return query select * from exam_floor_rooms();
end $$;
revoke all on function public.exam_drop_rooms(uuid[]) from public, anon;
grant execute on function public.exam_drop_rooms(uuid[]) to authenticated;

-- المدرجان 3 و4: من يشغلهما الآن (للاطلاع)
select r.name as المدرج, lp.period_number as الفترة, l.name_ar || ' م' || sr.section as المجموعة,
       (select count(*) from exam_student_room st where st.room_id = r.id and st.level_id = sr.level_id and st.section = sr.section) as الطلبة
  from rooms r
  left join exam_section_rooms sr on sr.room_id = r.id
  left join levels l on l.id = sr.level_id
  left join exam_level_period lp on lp.level_id = sr.level_id
 where r.type = 'مدرج' and substring(r.name from '\d+')::int in (3, 4)
 order by 1, 2;

-- التنفيذ (عملية واحدة: إن لم تتسع القاعات يُرفض كل شيء)
select * from exam_drop_rooms(array(
  select id from rooms where type = 'مدرج' and substring(name from '\d+')::int in (3, 4)));
