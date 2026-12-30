-- ═══════════════════════════════════════════════════════════════════════════
-- طاقة الامتحان = حد أقصى مطلق (من ملف عدد الطلبة في القاعات)، بلا هامش 5%
-- 1) تحديث طاقة القاعات  2) التوزيع العشوائي والتوزيع الأمثل بلا هامش  3) إصلاح موضعي (معاينة)
-- المعاينة في آخر الملف. التطبيق بعد الاتفاق:  select * from exam_repair_rooms(true);
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_n int;
begin
  create temp table t_cap (nm text, cap int) on commit drop;
  insert into t_cap values
  ('القاعة 01', 21),
  ('القاعة 02', 21),
  ('القاعة 03', 21),
  ('القاعة 04', 21),
  ('القاعة 05', 21),
  ('القاعة 06', 21),
  ('القاعة 07', 21),
  ('القاعة 08', 24),
  ('القاعة 09', 21),
  ('القاعة 10', 21),
  ('القاعة 11', 21),
  ('القاعة 12', 21),
  ('القاعة 13', 21),
  ('القاعة 14', 21),
  ('القاعة 15', 21),
  ('القاعة 16', 21),
  ('القاعة 17', 21),
  ('القاعة 18', 21),
  ('القاعة 19', 21),
  ('القاعة 20', 21),
  ('القاعة 21', 21),
  ('القاعة 22', 21),
  ('القاعة 23', 21),
  ('القاعة 24', 28),
  ('القاعة 25', 20),
  ('القاعة 26', 20),
  ('القاعة 27', 20),
  ('القاعة 28', 20),
  ('المدرج 01', 82),
  ('المدرج 02', 82),
  ('قاعة المحاضرات 01', 28),
  ('قاعة المحاضرات 02', 40),
  ('قاعة المحاضرات 03', 42),
  ('قاعة المحاضرات 04', 40),
  ('قاعة المحاضرات 05', 45),
  ('قاعة المحاضرات 06', 45),
  ('قاعة المحاضرات 07', 45);
  select count(*) into v_n from t_cap c join rooms r on trim(r.name) = c.nm;
  if v_n <> (select count(*) from t_cap) then
    raise exception 'لم تُطابَق كل القاعات بالاسم (% من %) — لم يتغير شيء', v_n, (select count(*) from t_cap);
  end if;
  update rooms r set exam_capacity = c.cap from t_cap c where trim(r.name) = c.nm;
end $$;

-- 2) التوزيع العشوائي بلا هامش
create or replace function public.exam_assign_students(p_level uuid, p_section integer, p_only_unplaced boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_spec text; v_total int; v_sumcap int; v_n int; v_placed int; v_sid uuid; v_room uuid;
begin
  if auth.uid() is not null and not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  v_spec := exam_norm((select name_ar from levels where id = p_level));

  -- إخراج المنقطعين ومن قاعته لم تعد من محلات المجموعة
  delete from exam_student_room sr where sr.level_id = p_level and sr.section = p_section
     and (exists (select 1 from exam_withdrawals w where w.student_id = sr.student_id)
          or not exists (select 1 from exam_section_rooms e where e.level_id = p_level and e.section = p_section and e.room_id = sr.room_id));
  if not p_only_unplaced then
    delete from exam_student_room where level_id = p_level and section = p_section;
  end if;

  select count(*) into v_total from students st
   where exam_norm(st.specialite) = v_spec and st.section = p_section and st.sit_ins = 'Validée'
     and not exists (select 1 from exam_withdrawals w where w.student_id = st.id);

  -- أهداف المحلات: بالتناسب مع الطاقة، بأكبر الباقي، دون تجاوز الطاقة + 5%
  drop table if exists t_rooms;
  create temp table t_rooms on commit drop as
    select r.id, coalesce(r.exam_capacity, 0) as cap, coalesce(r.exam_capacity, 0)::int as capt,
           0 as target, 0::numeric as rem,
           (select count(*) from exam_student_room x where x.room_id = r.id and x.level_id = p_level and x.section = p_section)::int as cur
      from exam_section_rooms esr join rooms r on r.id = esr.room_id
     where esr.level_id = p_level and esr.section = p_section and coalesce(r.exam_capacity, 0) > 0;
  select coalesce(sum(cap), 0) into v_sumcap from t_rooms;
  if v_sumcap > 0 then
    update t_rooms set target = least(capt, floor(v_total::numeric * cap / v_sumcap)::int),
                       rem = v_total::numeric * cap / v_sumcap - floor(v_total::numeric * cap / v_sumcap) where true;
    v_n := v_total - (select sum(target) from t_rooms);
    while v_n > 0 loop
      update t_rooms set target = target + 1
       where id = (select id from t_rooms where target < capt order by rem desc, cap desc limit 1);
      exit when not found;
      update t_rooms set rem = rem - 1 where id = (select id from t_rooms order by rem desc, cap desc limit 1);
      v_n := v_n - 1;
    end loop;
  end if;

  -- الطلبة غير الموزعين، عشوائيا، إلى المحل الأبعد عن هدفه
  for v_sid in
    select st.id from students st
     where exam_norm(st.specialite) = v_spec and st.section = p_section and st.sit_ins = 'Validée'
       and not exists (select 1 from exam_student_room sr where sr.student_id = st.id)
       and not exists (select 1 from exam_withdrawals w where w.student_id = st.id)
     order by random()
  loop
    select id into v_room from t_rooms where cur < capt
     order by (target - cur) desc, cur::numeric / nullif(cap, 0), random() limit 1;
    exit when v_room is null;
    insert into exam_student_room (student_id, level_id, section, room_id) values (v_sid, p_level, p_section, v_room);
    update t_rooms set cur = cur + 1 where id = v_room;
    v_room := null;
  end loop;

  select count(*) into v_placed from exam_student_room where level_id = p_level and section = p_section;
  return jsonb_build_object('placed', v_placed, 'total', v_total, 'unplaced', v_total - v_placed);
end $$;
revoke execute on function public.exam_assign_students(uuid, integer, boolean) from anon, public;
grant execute on function public.exam_assign_students(uuid, integer, boolean) to authenticated;



-- التوزيع الأمثل بلا هامش
-- فترات ممنوعة: التخصص لا يُوضع في هذه الفترة
create table if not exists public.exam_period_rules (
  level_id uuid not null references public.levels(id) on delete cascade,
  period int not null check (period between 1 and 3),
  primary key (level_id, period)
);
alter table public.exam_period_rules enable row level security;
do $$
declare v_n int;
begin
  insert into exam_period_rules (level_id, period)
    select id, 1 from levels where trim(name_ar) in ('أولى ليسانس', 'ماستر 2 قانون جنائي')
  on conflict do nothing;
  select count(*) into v_n from exam_period_rules r join levels l on l.id = r.level_id
   where r.period = 1 and trim(l.name_ar) in ('أولى ليسانس', 'ماستر 2 قانون جنائي');
  if v_n <> 2 then raise exception 'لم أجد «أولى ليسانس» و«ماستر 2 قانون جنائي» بالاسم — أرسل الخطأ لـ Claude'; end if;
end $$;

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
-- بترتيب مجموعات محدد (p_mode: 0 الأكبر أولا، 1 الأصغر أولا، ≥2 ترتيب شبه عشوائي ثابت).
-- تعيد: العجز×1000000 + الضياع×1000 + تباعد المحلات (للمفاضلة عند التساوي)
create or replace function public.exam_opt_pack_dp(p int, p_mode int) returns int
language plpgsql set search_path = public as $$
declare
  g record; v_rem int; sz int[]; ct int[]; ni int; U int; i int; s int; k int; v int; best int; bk int;
  cur int[]; prev int[]; ch int[]; tk int[]; v_c int; v_bc int; v_span int; v_bspan int; v_spans int := 0; v_inf int := 100000; v_tot int; v_s int; v_def int := 0; v_waste int := 0; v_take int; r record;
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
    s := v_s; tk := array_fill(0, array[ni]);
    for i in reverse ni..1 loop
      v_take := ch[(i - 1) * (U + 1) + s + 1];
      tk[i] := v_take;
      s := s - v_take * sz[i];
    end loop;
    -- بنفس المقاسات: أقرب المحلات بعضها من بعض (أصغر مدى في الترتيب)
    v_bc := null; v_bspan := null;
    for v_c in select rm.ord from t_rm rm where not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id) loop
      select max(x.ord) - min(x.ord) into v_span from (
        select rm.ord, rm.capt, row_number() over (partition by rm.capt order by abs(rm.ord - v_c), rm.ord) as rn
          from t_rm rm where not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id)
      ) x join unnest(sz, tk) t(c2, k2) on x.capt = t.c2 and x.rn <= t.k2;
      if v_bspan is null or v_span < v_bspan then v_bspan := v_span; v_bc := v_c; end if;
    end loop;
    v_spans := v_spans + coalesce(v_bspan, 0);
    insert into t_plan
      select p, g.level_id, g.section, x.id, x.capt from (
        select rm.id, rm.capt, row_number() over (partition by rm.capt order by abs(rm.ord - v_bc), rm.ord) as rn
          from t_rm rm where not exists (select 1 from t_plan pl where pl.period = p and pl.room_id = rm.id)
      ) x join unnest(sz, tk) t(c2, k2) on x.capt = t.c2 and x.rn <= t.k2;
  end loop;
  return v_def * 1000000 + v_waste * 1000 + least(v_spans, 999);
end $$;
revoke all on function public.exam_opt_pack_dp(int, int) from public, anon, authenticated;

-- أفضل تعبئة دقيقة لفترة بين عدة ترتيبات للمجموعات (أقل عجز ثم ضياع ثم تباعد)؛ تتركها في t_plan/t_def
create or replace function public.exam_opt_refine(p int) returns int
language plpgsql set search_path = public as $$
declare m int; v int; v_best int := null; v_bm int := 0;
begin
  for m in 0..11 loop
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

  drop table if exists t_lv, t_gr, t_rm, t_plan, t_def, t_sug, t_forb;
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
    select r.id, r.name, r.type, r.exam_capacity, r.exam_capacity::int,
           row_number() over (order by (r.type <> 'مدرج'), coalesce(r.floor, 0), coalesce(substring(r.name from '\d+')::int, 9999), r.name)
      from rooms r where coalesce(r.is_active, true) and coalesce(r.exam_capacity, 0) > 0;

  -- فترات ممنوعة لبعض التخصصات (exam_period_rules)
  create temp table t_forb on commit drop as select level_id, period from exam_period_rules;

  -- 1) توزيع أولي متوازن: الأكبر أولا إلى الفترة الأقل حِملا (من الفترات المسموحة)
  for v_lv in select * from t_lv order by n desc, ord loop
    update t_lv set period = (
      select x from generate_series(1, 3) x
       where not exists (select 1 from t_forb f where f.level_id = v_lv.level_id and f.period = x)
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
        continue when exists (select 1 from t_forb f where f.level_id = v_lv.level_id and f.period = q);
        update t_lv set period = q where level_id = v_lv.level_id;
        v_try := v_cur - d[v_lv.period] - d[q] + exam_opt_pack(v_lv.period) + exam_opt_pack(q);
        update t_lv set period = v_lv.period where level_id = v_lv.level_id;
        perform exam_opt_pack(v_lv.period); perform exam_opt_pack(q);
        if v_try < v_best then v_best := v_try; v_kind := 'move'; v_bl := v_lv.level_id; v_bq := q; end if;
      end loop;
      -- تبديل
      for v_lv2 in select * from t_lv l2 where l2.period > v_lv.period
                     and not exists (select 1 from t_forb f where f.level_id = v_lv.level_id and f.period = l2.period)
                     and not exists (select 1 from t_forb f where f.level_id = l2.level_id and f.period = v_lv.period) loop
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
  for q in 1..3 loop d[q] := exam_opt_refine(q) / 1000000; v_cur := v_cur + d[q]; end loop;

  -- 4) إن بقي عجز: أقل زيادة في طاقة القاعات العادية تزيله (محاكاة فقط، لا تغيّر شيئا)
  if v_cur > 0 then
    for v_it in 1..3 loop
      update t_rm set capt = (cap + v_it) where typ = 'قاعة';
      v_try := 0;
      for q in 1..3 loop v_try := v_try + exam_opt_refine(q) / 1000000; end loop;
      insert into t_sug values (v_it, v_try);
      exit when v_try = 0;
    end loop;
    update t_rm set capt = cap;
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



-- ═══ إعادة تعبئة القاعات بالطاقات الجديدة، مع إبقاء كل تخصص في فترته ═══
--   الحراسة مربوطة بالقاعة واليوم والفترة لا بالمجموعة: تبقى كما هي. المسؤولون يُعاد بناؤهم على القاعات الجديدة.
create or replace function public.exam_repair_rooms(p_apply boolean default false)
returns table (الفترة int, المجموعة text, الطلبة int, قبل text, بعد text, ملاحظة text)
language plpgsql security definer set search_path = public as $$
declare q int; v_def int := 0; vg record;
begin
  if auth.uid() is not null and not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  drop table if exists t_lv, t_gr, t_rm, t_plan, t_def, t_old;
  create temp table t_lv (level_id uuid primary key, nm text, ord int, n int, period int) on commit drop;
  create temp table t_gr (level_id uuid, section int, n int) on commit drop;
  create temp table t_rm (id uuid primary key, nm text, typ text, cap int, capt int, ord int) on commit drop;
  create temp table t_plan (period int, level_id uuid, section int, room_id uuid, capt int) on commit drop;
  create temp table t_def (period int, level_id uuid, section int, short int) on commit drop;
  create temp table t_old on commit drop as select level_id, section, room_id from exam_section_rooms;

  insert into t_gr
    select l.id, s.section, count(*)::int
      from levels l join students s on exam_norm(s.specialite) = exam_norm(l.name_ar)
     where coalesce(l.is_active, true) and s.sit_ins = 'Validée' and s.section is not null
       and not exists (select 1 from exam_withdrawals w where w.student_id = s.id)
       and exists (select 1 from exam_level_period lp where lp.level_id = l.id)
     group by l.id, s.section;
  insert into t_lv
    select l.id, l.name_ar, coalesce(l.display_order, 999), sum(g.n)::int, lp.period_number
      from levels l join t_gr g on g.level_id = l.id join exam_level_period lp on lp.level_id = l.id
     group by l.id, l.name_ar, l.display_order, lp.period_number;
  insert into t_rm
    select r.id, r.name, r.type, r.exam_capacity, r.exam_capacity::int,
           row_number() over (order by (r.type <> 'مدرج'), coalesce(r.floor, 0), coalesce(substring(r.name from '\d+')::int, 9999), r.name)
      from rooms r where coalesce(r.is_active, true) and coalesce(r.exam_capacity, 0) > 0;

  for q in 1..3 loop v_def := v_def + exam_opt_refine(q) / 1000000; end loop;

  if p_apply then
    if v_def > 0 then raise exception 'بقي عجز % مقعد — لم يُطبَّق شيء', v_def; end if;
    delete from exam_section_rooms where true;
    insert into exam_section_rooms (level_id, section, room_id) select level_id, section, room_id from t_plan;
    delete from exam_room_supervisors where is_leading;
    insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select distinct dp.exam_date, coalesce(exc.period_number, lp.period_number), esr.room_id, ps.professor_id, true
        from exam_daily_program dp
        join exam_program_supervisors ps on ps.program_id = dp.id
        join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
        left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
        left join exam_level_period lp on lp.level_id = dp.level_id
       where coalesce(exc.period_number, lp.period_number) is not null;
    for vg in select level_id, section from t_gr loop perform exam_assign_students(vg.level_id, vg.section, false); end loop;
  end if;

  return query
    select lv.period, lv.nm || ' م' || gr.section, gr.n,
           (select string_agg(rm.name, '، ' order by rm.name) from t_old o join rooms rm on rm.id = o.room_id
             where o.level_id = gr.level_id and o.section = gr.section),
           (select string_agg(rm.nm || ' (' || rm.cap || ')', '، ' order by rm.ord) from t_plan pl join t_rm rm on rm.id = pl.room_id
             where pl.level_id = gr.level_id and pl.section = gr.section),
           case when exists (select 1 from t_def d where d.level_id = gr.level_id and d.section = gr.section)
                then 'عجز ' || (select sum(short) from t_def d where d.level_id = gr.level_id and d.section = gr.section) || ' مقعد'
                when not exists (select room_id from t_old o where o.level_id = gr.level_id and o.section = gr.section
                                 except select room_id from t_plan pl where pl.level_id = gr.level_id and pl.section = gr.section)
                 and not exists (select room_id from t_plan pl where pl.level_id = gr.level_id and pl.section = gr.section
                                 except select room_id from t_old o where o.level_id = gr.level_id and o.section = gr.section)
                then 'بلا تغيير' else 'تغيرت القاعات' end
      from t_gr gr join t_lv lv on lv.level_id = gr.level_id
     order by 1, 2;
end $$;
revoke all on function public.exam_repair_rooms(boolean) from public, anon;
grant execute on function public.exam_repair_rooms(boolean) to authenticated;

-- المعاينة الآن (لا تغير التوزيع)
select * from exam_repair_rooms(false);
