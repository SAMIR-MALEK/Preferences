-- ═══════════════════════════════════════════════════════════════════════════
-- اختيار المؤقتين لأيام الحراسة (التزام، 3 أيام على الأقل)
--   • يراه: المؤقتون النشطون الذين يدرّسون (لهم إسناد في السداسي الأول 2026-2027)، غير المعفين.
--   • يختار من فضائه حتى الأجل؛ الإدارة تفتح/تغلق وتعدّل، وتوزع يدويا من لم يختر.
--   • التوزيع: المؤقت يُكلَّف في كل حصة اختارها — يسد العجز أولا، والزائد مراقب إضافي في المدرجات ثم قاعات المحاضرات.
--   • الدائمون لا يتغير عليهم شيء.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.exam_publication add column if not exists vac_choice_open boolean not null default false;
alter table public.exam_publication add column if not exists vac_choice_deadline timestamptz;

create table if not exists public.exam_vacataire_submissions (
  professor_id uuid primary key references public.professors(id) on delete cascade,
  slots int not null, submitted_at timestamptz not null default now()
);
alter table public.exam_vacataire_submissions enable row level security;
drop policy if exists admin_all on public.exam_vacataire_submissions;
create policy admin_all on public.exam_vacataire_submissions for all to authenticated using (pc_is_admin()) with check (pc_is_admin());

-- المؤقت المعني: نشط، يدرّس في السداسي الأول، غير معفى
create or replace function public.exam_vac_eligible(p_prof uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from professors p where p.id = p_prof and coalesce(p.is_active, true)
                   and upper(coalesce(p.username, '')) like 'V%')
     and exists (select 1 from assignments a where a.professor_id = p_prof and a.academic_year = '2026-2027' and a.semester = 1)
     and not exists (select 1 from exam_excluded_professors() x where x.professor_id = p_prof)
$$;

-- أيام الامتحانات وفتراتها
create or replace function public.exam_days_periods() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', d, 'periods', ps) order by d), '[]'::jsonb) from (
    select dp.exam_date as d, jsonb_agg(distinct coalesce(exc.period_number, lp.period_number) order by coalesce(exc.period_number, lp.period_number)) as ps
      from exam_daily_program dp
      left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
      left join exam_level_period lp on lp.level_id = dp.level_id
     where coalesce(exc.period_number, lp.period_number) is not null
     group by dp.exam_date) t
$$;

-- فضاء المؤقت
create or replace function public.exam_vac_choice_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when tc_me() is null or not exam_vac_eligible(tc_me()) then jsonb_build_object('eligible', false)
  else jsonb_build_object(
    'eligible', true,
    'open', pub.vac_choice_open and (pub.vac_choice_deadline is null or now() < pub.vac_choice_deadline),
    'deadline', pub.vac_choice_deadline, 'min_days', 3,
    'days', exam_days_periods(),
    'chosen', coalesce((select jsonb_agg(jsonb_build_object('date', a.exam_date, 'period', a.period_number))
                          from exam_vacataire_availability a where a.professor_id = tc_me()), '[]'::jsonb),
    'submitted_at', (select submitted_at from exam_vacataire_submissions where professor_id = tc_me()))
  end
  from exam_publication pub where pub.id = 1
$$;

create or replace function public.exam_vac_choice_submit(p_slots jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := tc_me(); v_pub exam_publication; v_n int; v_bad int;
begin
  if v_me is null or not exam_vac_eligible(v_me) then raise exception 'هذا الاختيار للأساتذة المؤقتين المدرّسين فقط'; end if;
  select * into v_pub from exam_publication where id = 1;
  if not v_pub.vac_choice_open or (v_pub.vac_choice_deadline is not null and now() >= v_pub.vac_choice_deadline) then
    raise exception 'الاختيار مغلق — تقرّب من الإدارة';
  end if;
  create temp table t_slots on commit drop as
    select distinct (x->>'date')::date as d, (x->>'period')::int as p from jsonb_array_elements(coalesce(p_slots, '[]'::jsonb)) x;
  -- الاختيار باليوم: 3 أيام على الأقل، واليوم المختار يشمل كل فتراته
  insert into t_slots (d, p)
  select (dd.v->>'date')::date, (pp.v)::text::int
    from jsonb_array_elements(exam_days_periods()) dd(v), jsonb_array_elements(dd.v->'periods') pp(v)
   where (dd.v->>'date')::date in (select d from t_slots)
     and not exists (select 1 from t_slots s where s.d = (dd.v->>'date')::date and s.p = (pp.v)::text::int);
  select count(distinct d) into v_n from t_slots;
  if v_n < 3 then raise exception 'اختر 3 أيام على الأقل (اخترت %)', v_n; end if;
  select count(*) into v_bad from t_slots s
   where not exists (select 1 from jsonb_array_elements(exam_days_periods()) dd(v), jsonb_array_elements(dd.v->'periods') pp(v)
                      where (dd.v->>'date')::date = s.d and (pp.v)::text::int = s.p);
  if v_bad > 0 then raise exception 'حصص غير موجودة في برنامج الامتحانات'; end if;
  delete from exam_vacataire_availability where professor_id = v_me;
  insert into exam_vacataire_availability (professor_id, exam_date, period_number) select v_me, d, p from t_slots;
  insert into exam_vacataire_submissions (professor_id, slots, submitted_at) values (v_me, (select count(*) from t_slots), now())
  on conflict (professor_id) do update set slots = excluded.slots, submitted_at = now();
  return exam_vac_choice_get();
end $$;

-- الإدارة: فتح/إغلاق، والقائمة
create or replace function public.exam_set_vac_choice(p_open boolean, p_deadline timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  update exam_publication set vac_choice_open = p_open, vac_choice_deadline = p_deadline, updated_by = auth.uid(), updated_at = now() where id = 1;
  return (select jsonb_build_object('open', vac_choice_open, 'deadline', vac_choice_deadline) from exam_publication where id = 1);
end $$;

create or replace function public.exam_vac_admin_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not coalesce(pc_is_admin(), false) then null else jsonb_build_object(
    'open', (select vac_choice_open from exam_publication where id = 1),
    'deadline', (select vac_choice_deadline from exam_publication where id = 1),
    'eligible', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'submitted_at', s.submitted_at, 'slots', s.slots))
                            from professors p left join exam_vacataire_submissions s on s.professor_id = p.id
                           where exam_vac_eligible(p.id)), '[]'::jsonb)) end
$$;

revoke execute on function public.exam_vac_eligible(uuid) from public, anon;
revoke execute on function public.exam_vac_choice_get() from public, anon;
revoke execute on function public.exam_vac_choice_submit(jsonb) from public, anon;
revoke execute on function public.exam_set_vac_choice(boolean, timestamptz) from public, anon;
revoke execute on function public.exam_vac_admin_list() from public, anon;
revoke execute on function public.exam_days_periods() from public, anon;
grant execute on function public.exam_vac_eligible(uuid), public.exam_vac_choice_get(), public.exam_vac_choice_submit(jsonb),
  public.exam_set_vac_choice(boolean, timestamptz), public.exam_vac_admin_list(), public.exam_days_periods() to authenticated;

-- التوزيع: نفس الدالة + الخطوة (هـ)
-- 5) التوزيع
create or replace function public.exam_build_supervision() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_excl uuid[]; v_perms uuid[]; v_np int; v_sneed int; v_T int; v_extra int;
  v_day date; v_p int; v_active int[]; v_leads uuid[]; v_chosen uuid[]; v_pool uuid[]; v_slots int;
  v_pid uuid; r record; v_warn jsonb := '[]'::jsonb; v_lead_perm int;
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'هذه العملية للإدارة فقط'; end if;

  delete from exam_room_supervisors where true;   -- «where true»: Supabase يرفض DELETE بلا WHERE
  delete from exam_supervision_days where true;
  drop table if exists t_pos; drop table if exists t_cnt; drop table if exists t_day; drop table if exists t_used;
  create temp table t_pos (day date, room_id uuid, period int, type_key text, need int, filled int default 0, perms int default 0) on commit drop;
  create temp table t_cnt (professor_id uuid primary key, days int default 0, madraj int default 0, mohadarat int default 0, qaaa int default 0, vac int default 0) on commit drop;
  create temp table t_day (day date primary key, need int, slots int) on commit drop;
  create temp table t_used (professor_id uuid, period int) on commit drop;

  v_excl := coalesce((select array_agg(professor_id) from exam_excluded_professors()), '{}');
  v_perms := array(select id from professors where coalesce(is_active, true)
                     and upper(coalesce(username, '')) not like 'V%' and id <> all(v_excl));
  v_np := coalesce(array_length(v_perms, 1), 0);
  if v_np = 0 then raise exception 'لا أساتذة دائمين متاحين للحراسة'; end if;
  insert into t_cnt (professor_id) select unnest(v_perms);

  -- المحلات: (اليوم، الفترة، القاعة) والحد الأدنى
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

  -- عدد الدائمين اللازم كل يوم = أكبر عدد محلات في فترة من فتراته (الدائم يغطي كل فترات اليوم)
  insert into t_day (day, need)
  select day, max(s) from (select day, period, sum(need) s from t_pos group by day, period) x group by day;
  select sum(need) into v_sneed from t_day;
  -- كل الدائمين يُوزَّعون بالتساوي: T أيام لكل واحد، والفائض يتوزع على الأيام بالتناسب
  v_T := ceil(v_sneed::numeric / v_np);
  v_extra := v_np * v_T - v_sneed;
  update t_day set slots = need where true;
  while v_extra > 0 loop
    update t_day set slots = slots + 1
     where day = (select day from t_day where slots < v_np order by slots::numeric / greatest(need, 1), day limit 1);
    exit when not found;
    v_extra := v_extra - 1;
  end loop;

  for v_day in select day from t_day order by day loop
    delete from t_used where true;
    v_active := array(select distinct period from t_pos where day = v_day order by 1);
    v_leads := '{}';

    -- مسؤولو المقاييس: «مسؤول» في قاعات امتحانهم، ومشغولون في فترته فقط
    for r in
      select ps.professor_id, array_agg(distinct coalesce(exc.period_number, lp.period_number)) as periods
        from exam_daily_program dp join exam_program_supervisors ps on ps.program_id = dp.id
        left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
        left join exam_level_period lp on lp.level_id = dp.level_id
       where dp.exam_date = v_day group by ps.professor_id
    loop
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

    -- الدائمون لهذا اليوم: الأقل أياما أولا
    v_lead_perm := coalesce((select count(*) from unnest(v_leads) x where x = any(v_perms)), 0);
    v_slots := greatest((select slots from t_day where day = v_day) - v_lead_perm, 0);
    v_chosen := array(select c.professor_id from t_cnt c
                       where c.professor_id = any(v_perms) and c.professor_id <> all(v_leads)
                       order by c.days, random() limit v_slots);
    update t_cnt set days = days + 1
     where professor_id = any(v_chosen) or (professor_id = any(v_leads) and professor_id = any(v_perms));

    foreach v_p in array v_active loop
      v_pool := array(select x from unnest(v_chosen || v_leads) x
                       where not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p));

      -- أ) دائم واحد في كل قاعة
      for r in select room_id, type_key from t_pos where day = v_day and period = v_p order by need, random() loop
        select x into v_pid from unnest(v_pool) x left join t_cnt c on c.professor_id = x
         where x = any(v_perms) and not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p)
         order by case r.type_key when 'madraj' then c.madraj when 'mohadarat' then c.mohadarat else c.qaaa end,
                  c.madraj + c.mohadarat + c.qaaa, random()
         limit 1;
        exit when v_pid is null;
        perform exam_sup_assign(v_day, v_p, r.room_id, v_pid, true);
        v_pid := null;
      end loop;

      -- ب) إكمال الحد الأدنى، ثم ج) الفائض إلى المدرجات ثم قاعات المحاضرات (لا يبقى دائم بلا محل)
      loop
        r := null;
        select t.room_id, t.type_key into r from t_pos t
         where t.day = v_day and t.period = v_p
           and t.filled < t.need + case when t.type_key = 'qaaa' then 0 else 1 end   -- سقف: مراقب إضافي واحد في المدرج وقاعة المحاضرات
         order by (t.filled >= t.need), case t.type_key when 'madraj' then 0 when 'mohadarat' then 1 else 2 end,
                  t.filled::numeric / t.need, random()
         limit 1;
        exit when r.room_id is null;
        select x into v_pid from unnest(v_pool) x left join t_cnt c on c.professor_id = x
         where not exists (select 1 from t_used u where u.professor_id = x and u.period = v_p)
         order by case r.type_key when 'madraj' then coalesce(c.madraj, 0) when 'mohadarat' then coalesce(c.mohadarat, 0) else coalesce(c.qaaa, 0) end,
                  coalesce(c.madraj + c.mohadarat + c.qaaa, 0), random()
         limit 1;
        exit when v_pid is null;
        perform exam_sup_assign(v_day, v_p, r.room_id, v_pid, v_pid = any(v_perms));
        v_pid := null;
      end loop;

      -- د) المؤقتون يسدّون النقص في أيامهم وفتراتهم
      loop
        select t.room_id into v_pid from t_pos t where t.day = v_day and t.period = v_p and t.filled < t.need
         order by t.need - t.filled desc, random() limit 1;
        exit when v_pid is null;
        r := null;
        select a.professor_id as pid, v_pid as room into r from exam_vacataire_availability a
          left join t_cnt c on c.professor_id = a.professor_id
          join professors pr on pr.id = a.professor_id and coalesce(pr.is_active, true)
         where a.exam_date = v_day and a.period_number = v_p and a.professor_id <> all(v_excl)
           and not exists (select 1 from t_used u where u.professor_id = a.professor_id and u.period = v_p)
         order by coalesce(c.vac, 0), random() limit 1;
        exit when r.pid is null;
        perform exam_sup_assign(v_day, v_p, r.room, r.pid, false);
        v_pid := null;
      end loop;
      -- هـ) التزام المؤقت: يُكلَّف في كل حصة اختارها — الزائد مراقب إضافي في المدرجات ثم قاعات المحاضرات
      loop
        r := null;
        select a.professor_id as pid into r from exam_vacataire_availability a
          join professors pr on pr.id = a.professor_id and coalesce(pr.is_active, true)
         where a.exam_date = v_day and a.period_number = v_p and a.professor_id <> all(v_excl)
           and not exists (select 1 from t_used u where u.professor_id = a.professor_id and u.period = v_p)
         order by random() limit 1;
        exit when r.pid is null;
        select t.room_id into v_pid from t_pos t where t.day = v_day and t.period = v_p
           and t.filled < t.need + case when t.type_key = 'qaaa' then 0 else 1 end
         order by case t.type_key when 'madraj' then 0 when 'mohadarat' then 1 else 2 end, t.filled::numeric / t.need, random() limit 1;
        exit when v_pid is null;
        perform exam_sup_assign(v_day, v_p, v_pid, r.pid, false);
        v_pid := null;
      end loop;
      v_pid := null;
    end loop;

    -- تحذيرات اليوم
    for r in select t.period, rm.name, t.need, t.filled, t.perms from t_pos t join rooms rm on rm.id = t.room_id
              where t.day = v_day and (t.perms = 0 or t.filled < t.need) order by t.period, rm.name loop
      v_warn := v_warn || jsonb_build_object('date', v_day, 'period', r.period, 'room', r.name,
                 'note', case when r.perms = 0 then 'بلا أستاذ دائم' else format('%s من %s مراقبين', r.filled, r.need) end);
    end loop;

    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
    select x.professor_id, v_day, array_agg(distinct x.period_number order by x.period_number), bool_or(x.professor_id = any(v_perms))
      from exam_room_supervisors x where x.exam_date = v_day and not x.is_leading
     group by x.professor_id;
  end loop;

  return jsonb_build_object(
    'permanents', v_np, 'target_days', v_T, 'days', (select count(*) from t_day),
    'min_days', (select min(days) from t_cnt where professor_id = any(v_perms)),
    'max_days', (select max(days) from t_cnt where professor_id = any(v_perms)),
    'vacataire_slots', (select coalesce(sum(vac), 0) from t_cnt),
    'warnings', v_warn);
end $$;
revoke execute on function public.exam_build_supervision() from public, anon;
grant execute on function public.exam_build_supervision() to authenticated;

select 'exam_vac_choice ok' as status;
