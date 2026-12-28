-- ═══════════════════════════════════════════════════════════════════════════
-- التوزيع الأمثل: التخصصات على الفترات + القاعات لكل مجموعة بمقاسها (أقل ضياع للمقاعد)
--   • لا خلط بين مجموعتين في قاعة، ولا بين تخصصين.
--   • الطاقة = طاقة الامتحان + 5%؛ المحلات ذات الطاقة 0 (المدرجان 3 و4) لا تُستعمل.
--   • الطوابق لا تؤثر.
--   • لكل مجموعة: أقل مجموع مقاعد يسعها من مقاسات المحلات الشاغرة (حساب دقيق)، مع تجربة عدة ترتيبات
--     للمجموعات في كل فترة والاحتفاظ بأقلها ضياعا.
--   • إن بقي عجز: يُحاكى رفع طاقة القاعات العادية +1 ثم +2 ثم +3، ويُقترح أقل رفع يزيل العجز.
--   • التخصصات على الفترات: توازن أولي ثم تحسين بالنقل والتبديل حتى يزول العجز أو يتعذر.
-- المعاينة (لا تغير شيئا):  select * from exam_optimize(false);
-- التطبيق:                 select * from exam_optimize(true);
--   التطبيق يمسح الفترات والقاعات وتوزيع الطلبة الحالية ويضع الجديدة، ويُرفض إن بقي عجز.
--   بعده: «توزيع عشوائي لكل المستويات» في صفحة الإعداد لتوزيع الطلبة.
-- ═══════════════════════════════════════════════════════════════════════════

-- تعبئة فترة واحدة (تعمل على الجداول المؤقتة لـ exam_optimize) — تعيد عدد المقاعد الناقصة
create or replace function public.exam_opt_pack(p int) returns int
language plpgsql set search_path = public as $$
declare g record; v_rem int; v_room uuid; v_capt int; v_def int := 0;
begin
  delete from t_plan where period = p;
  delete from t_def where period = p;
  for g in select gr.* from t_gr gr join t_lv lv on lv.level_id = gr.level_id
            where lv.period = p order by gr.n desc, gr.level_id, gr.section loop
    v_rem := g.n;
    while v_rem > 0 loop
      -- أصغر محل يسع الباقي كله
      select rm.id, rm.capt into v_room, v_capt from t_rm rm
       where rm.capt >= v_rem and not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id)
       order by rm.capt, rm.ord limit 1;
      if v_room is null then
        -- وإلا أكبر محل شاغر
        select rm.id, rm.capt into v_room, v_capt from t_rm rm
         where not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id)
         order by rm.capt desc, rm.ord limit 1;
      end if;
      if v_room is null then
        insert into t_def values (p, g.level_id, g.section, v_rem);
        v_def := v_def + v_rem; exit;
      end if;
      insert into t_plan values (p, g.level_id, g.section, v_room, v_capt);
      v_rem := v_rem - v_capt;
      v_room := null;
    end loop;
  end loop;
  return v_def;
end $$;
revoke all on function public.exam_opt_pack(int) from public, anon, authenticated;


-- تعبئة دقيقة لفترة: لكل مجموعة أقل مجموع مقاعد يسعها من المحلات الشاغرة (حقيبة محدودة على المقاسات)،
-- بترتيب مجموعات محدد (p_mode: 0 الأكبر أولا، 1 الأصغر أولا، ≥2 ترتيب شبه عشوائي ثابت). تعيد: العجز*10000 + الضياع
create or replace function public.exam_opt_pack_dp(p int, p_mode int) returns int
language plpgsql set search_path = public as $$
declare
  g record; v_rem int; sz int[]; ct int[]; ni int; U int; i int; s int; k int; v int; best int; bk int;
  cur int[]; prev int[]; ch int[]; v_inf int := 100000; v_tot int; v_s int; v_def int := 0; v_waste int := 0; v_take int; r record;
begin
  delete from t_plan where period = p;
  delete from t_def where period = p;
  for g in select gr.* from t_gr gr join t_lv lv on lv.level_id = gr.level_id where lv.period = p
            order by case when p_mode = 0 then -gr.n when p_mode = 1 then gr.n
                          else ('x' || substr(md5(gr.level_id::text || gr.section || p_mode), 1, 7))::bit(28)::int end,
                     gr.level_id, gr.section loop
    v_rem := g.n;
    select array_agg(c order by c desc), array_agg(n order by c desc) into sz, ct
      from (select rm.capt as c, count(*)::int as n from t_rm rm
             where not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id)
             group by rm.capt) z;
    if sz is null then insert into t_def values (p, g.level_id, g.section, v_rem); v_def := v_def + v_rem; continue; end if;
    ni := array_length(sz, 1);
    select coalesce(sum(capt), 0) into v_tot from t_rm rm
     where not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id);
    if v_tot < v_rem then
      -- لا يسعها الشاغر: تأخذه كله والباقي عجز
      insert into t_plan select p, g.level_id, g.section, rm.id, rm.capt from t_rm rm
       where not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id);
      insert into t_def values (p, g.level_id, g.section, v_rem - v_tot); v_def := v_def + v_rem - v_tot; continue;
    end if;
    U := v_rem + sz[1];
    prev := array_fill(v_inf, array[U + 1]); prev[1] := 0;        -- prev[s+1] = أقل عدد محلات لمجموع s
    ch := array_fill(0, array[ni * (U + 1)]);
    for i in 1..ni loop
      cur := array_fill(v_inf, array[U + 1]);
      for s in 0..U loop
        best := v_inf; bk := 0;
        for k in 0..least(ct[i], s / sz[i]) loop
          v := prev[s - k * sz[i] + 1];
          if v < v_inf and v + k < best then best := v + k; bk := k; end if;
        end loop;
        cur[s + 1] := best; ch[(i - 1) * (U + 1) + s + 1] := bk;
      end loop;
      prev := cur;
    end loop;
    v_s := null;
    for s in v_rem..U loop
      if prev[s + 1] < v_inf then v_s := s; exit; end if;
    end loop;
    v_waste := v_waste + v_s - v_rem;
    -- استرجاع عدد المحلات من كل مقاس
    s := v_s;
    for i in reverse ni..1 loop
      v_take := ch[(i - 1) * (U + 1) + s + 1];
      if v_take > 0 then
        insert into t_plan
          select p, g.level_id, g.section, rm.id, rm.capt from t_rm rm
           where rm.capt = sz[i] and not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id)
           order by rm.ord limit v_take;
      end if;
      s := s - v_take * sz[i];
    end loop;
  end loop;
  return v_def * 10000 + v_waste;
end $$;
revoke all on function public.exam_opt_pack_dp(int, int) from public, anon, authenticated;

-- أفضل تعبئة دقيقة لفترة بين عدة ترتيبات للمجموعات؛ تترك أفضلها في t_plan/t_def وتعيد العجز*10000+الضياع
create or replace function public.exam_opt_refine(p int) returns int
language plpgsql set search_path = public as $$
declare m int; v int; v_best int := null; v_bm int := 0;
begin
  for m in 0..7 loop
    v := exam_opt_pack_dp(p, m);
    if v_best is null or v < v_best then v_best := v; v_bm := m; end if;
  end loop;
  return exam_opt_pack_dp(p, v_bm);
end $$;
revoke all on function public.exam_opt_refine(int) from public, anon, authenticated;

create or replace function public.exam_optimize(p_apply boolean default false)
returns table (الفترة int, البند text, الطلبة int, المقاعد int, العجز int, القاعات text)
language plpgsql security definer set search_path = public as $$
declare
  v_lv record; v_lv2 record; q int; v_best int; v_cur int; v_try int; v_it int := 0;
  v_bl uuid; v_bq int; v_bl2 uuid; v_kind text; d int[] := array[0,0,0]; v_old int; v_old2 int;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;

  drop table if exists t_lv, t_gr, t_rm, t_plan, t_def, t_sug;
  create temp table t_lv (level_id uuid primary key, nm text, ord int, n int, period int) on commit drop;
  create temp table t_gr (level_id uuid, section int, n int) on commit drop;
  create temp table t_rm (id uuid primary key, nm text, typ text, cap int, capt int, ord int) on commit drop;
  create temp table t_sug (b int, d int) on commit drop;
  create temp table t_plan (period int, level_id uuid, section int, room_id uuid, capt int) on commit drop;
  create temp table t_def (period int, level_id uuid, section int, short int) on commit drop;

  insert into t_gr
    select l.id, s.section, count(*)::int
      from levels l join students s on exam_norm(s.specialite) = exam_norm(l.name_ar)
     where coalesce(l.is_active, true) and s.sit_ins = 'Validée' and s.section is not null
       and not exists (select 1 from exam_withdrawals w where w.student_id = s.id)
     group by l.id, s.section;
  insert into t_lv
    select l.id, l.name_ar, coalesce(l.display_order, 999), sum(g.n)::int, null
      from levels l join t_gr g on g.level_id = l.id group by l.id, l.name_ar, l.display_order;
  insert into t_rm
    select r.id, r.name, r.type, r.exam_capacity, floor(r.exam_capacity * 1.05)::int,
           row_number() over (order by (r.type <> 'مدرج'), coalesce(substring(r.name from '\d+')::int, 9999), r.name)
      from rooms r where coalesce(r.is_active, true) and coalesce(r.exam_capacity, 0) > 0;

  -- 1) توزيع أولي متوازن: الأكبر أولا إلى الفترة الأقل حِملا
  for v_lv in select * from t_lv order by n desc, ord loop
    update t_lv set period = (
      select x from generate_series(1, 3) x
       order by (select coalesce(sum(n), 0) from t_lv where period = x), x limit 1)
     where level_id = v_lv.level_id;
  end loop;
  for q in 1..3 loop d[q] := exam_opt_pack(q); end loop;
  v_cur := d[1] + d[2] + d[3];

  -- 2) تحسين: أفضل نقل أو تبديل لتخصص بين فترتين، ما دام العجز ينقص
  while v_cur > 0 and v_it < 25 loop
    v_it := v_it + 1; v_best := v_cur; v_kind := null;
    for v_lv in select * from t_lv loop
      -- نقل
      for q in 1..3 loop
        continue when q = v_lv.period;
        update t_lv set period = q where level_id = v_lv.level_id;
        v_try := v_cur - d[v_lv.period] - d[q] + exam_opt_pack(v_lv.period) + exam_opt_pack(q);
        update t_lv set period = v_lv.period where level_id = v_lv.level_id;
        perform exam_opt_pack(v_lv.period); perform exam_opt_pack(q);
        if v_try < v_best then v_best := v_try; v_kind := 'move'; v_bl := v_lv.level_id; v_bq := q; end if;
      end loop;
      -- تبديل
      for v_lv2 in select * from t_lv where period > v_lv.period loop
        update t_lv set period = v_lv2.period where level_id = v_lv.level_id;
        update t_lv set period = v_lv.period where level_id = v_lv2.level_id;
        v_try := v_cur - d[v_lv.period] - d[v_lv2.period] + exam_opt_pack(v_lv.period) + exam_opt_pack(v_lv2.period);
        update t_lv set period = v_lv.period where level_id = v_lv.level_id;
        update t_lv set period = v_lv2.period where level_id = v_lv2.level_id;
        perform exam_opt_pack(v_lv.period); perform exam_opt_pack(v_lv2.period);
        if v_try < v_best then v_best := v_try; v_kind := 'swap'; v_bl := v_lv.level_id; v_bl2 := v_lv2.level_id; end if;
      end loop;
    end loop;
    exit when v_kind is null;
    if v_kind = 'move' then
      update t_lv set period = v_bq where level_id = v_bl;
    else
      select period into v_old from t_lv where level_id = v_bl;
      select period into v_old2 from t_lv where level_id = v_bl2;
      update t_lv set period = v_old2 where level_id = v_bl;
      update t_lv set period = v_old where level_id = v_bl2;
    end if;
    for q in 1..3 loop d[q] := exam_opt_pack(q); end loop;
    v_cur := d[1] + d[2] + d[3];
  end loop;

  -- 3) تعبئة دقيقة لكل فترة (أقل ضياع)
  v_cur := 0;
  for q in 1..3 loop d[q] := exam_opt_refine(q) / 10000; v_cur := v_cur + d[q]; end loop;

  -- 4) إن بقي عجز: أقل زيادة في طاقة القاعات العادية تزيله (محاكاة فقط، لا تغيّر شيئا)
  if v_cur > 0 then
    for v_it in 1..3 loop
      update t_rm set capt = floor((cap + v_it) * 1.05)::int where typ = 'قاعة';
      v_try := 0;
      for q in 1..3 loop v_try := v_try + exam_opt_refine(q) / 10000; end loop;
      insert into t_sug values (v_it, v_try);
      exit when v_try = 0;
    end loop;
    update t_rm set capt = floor(cap * 1.05)::int;
    for q in 1..3 loop perform exam_opt_refine(q); end loop;
  end if;

  -- 5) التطبيق
  if p_apply then
    if v_cur > 0 then raise exception 'بقي عجز % مقعد — لم يُطبَّق شيء. راجع المعاينة', v_cur; end if;
    delete from exam_student_room where true;
    delete from exam_section_rooms where true;
    delete from exam_level_period where true;
    insert into exam_level_period (level_id, period_number) select level_id, period from t_lv;
    insert into exam_section_rooms (level_id, section, room_id) select level_id, section, room_id from t_plan;
  end if;

  -- 6) التقرير: ملخص كل فترة ثم كل مجموعة، ثم اقتراح الزيادة إن بقي عجز
  return query
    select x.p, x.b, x.n, x.s, x.d, x.r from (
      select lv.period as p, 0 as k, ''::text as srt,
             '═ ' || string_agg(lv.nm, '، ' order by lv.ord) as b,
             sum(lv.n)::int as n,
             (select coalesce(sum(pl.capt), 0)::int from t_plan pl where pl.period = lv.period) as s,
             (select coalesce(sum(df.short), 0)::int from t_def df where df.period = lv.period) as d,
             'الضياع: ' || ((select coalesce(sum(pl.capt), 0) from t_plan pl where pl.period = lv.period)
                            - sum(lv.n) + (select coalesce(sum(df.short), 0) from t_def df where df.period = lv.period))
               || ' مقعد — محلات شاغرة: ' || ((select count(*) from t_rm) - (select count(*) from t_plan pl where pl.period = lv.period)) as r
        from t_lv lv group by lv.period
      union all
      select lv.period, 1, lv.nm || lpad(gr.section::text, 3, '0'),
             lv.nm || ' م' || gr.section, gr.n,
             (select coalesce(sum(pl.capt), 0)::int from t_plan pl where pl.level_id = gr.level_id and pl.section = gr.section),
             (select coalesce(sum(df.short), 0)::int from t_def df where df.level_id = gr.level_id and df.section = gr.section),
             (select string_agg(rm.nm || ' (' || rm.capt || ')', '، ' order by rm.ord) from t_plan pl join t_rm rm on rm.id = pl.room_id
               where pl.level_id = gr.level_id and pl.section = gr.section)
        from t_gr gr join t_lv lv on lv.level_id = gr.level_id
      union all
      select null::int, 2, lpad(sg.b::text, 2, '0'),
             'اقتراح: +' || sg.b || ' في طاقة امتحان كل قاعة عادية (' || (select count(*) from t_rm where typ = 'قاعة') || ' قاعة)',
             null::int, null::int, sg.d,
             case when sg.d = 0 then 'يزول العجز — للتنفيذ: update rooms set exam_capacity = exam_capacity + ' || sg.b
                                     || ' where type = ''قاعة'' and exam_capacity > 0; ثم أعد المعاينة'
                  else 'يبقى عجز ' || sg.d end
        from t_sug sg
    ) x order by coalesce(x.p, 9), x.k, x.srt;
end $$;
revoke all on function public.exam_optimize(boolean) from public, anon;
grant execute on function public.exam_optimize(boolean) to authenticated;

-- المعاينة الآن (لا تغير شيئا)
select * from exam_optimize(false);
