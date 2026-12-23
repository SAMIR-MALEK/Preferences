-- ═══════════════════════════════════════════════════════════════════════════
-- الحراسة
--   • الحد الأدنى: مدرج 3، قاعة محاضرات 2، قاعة 1 — وفي كل قاعة أستاذ دائم واحد على الأقل.
--   • الدائم يحرس يوما كاملا (كل فترات اليوم). كل الدائمين يُوزَّعون بالتساوي في عدد الأيام؛
--     الفائض فوق الحد الأدنى يُضاف إلى المدرجات ثم قاعات المحاضرات. العدالة أيضا في نوع القاعات.
--   • مسؤول المقياس يُعفى في فترة امتحانه فقط ويحرس باقي فترات اليوم.
--   • المؤقتون يسدّون النقص فقط، في الأيام/الفترات التي حدّدتها الإدارة لكل واحد.
--   • المعفون: العميد ونوابه ورئيسا القسمين تلقائيا + من تضيفه الإدارة.
--   • «حراساتي» في فضاء الأستاذ بعد نشر الحراسة.
-- يعيد التوزيع كاملا عند كل تشغيل (يحذف التوزيع السابق للحراسة فقط).
-- ═══════════════════════════════════════════════════════════════════════════

-- 1) المعفون يدويا
create table if not exists public.exam_supervision_exempt (
  professor_id uuid primary key references public.professors(id) on delete cascade,
  reason text, added_by uuid default auth.uid(), added_at timestamptz not null default now()
);
alter table public.exam_supervision_exempt enable row level security;
drop policy if exists admin_all on public.exam_supervision_exempt;
create policy admin_all on public.exam_supervision_exempt for all to authenticated using (pc_is_admin()) with check (pc_is_admin());

-- نفس الدالة الحالية + المعفون يدويا
create or replace function public.exam_excluded_professors()
 returns table(professor_id uuid)
 language sql stable security definer set search_path to 'public'
as $function$
  select p.id from professors p
   where exists (select 1 from admins a
                  where a.user_id = p.user_id and coalesce(a.is_active, true)
                    and a.role in ('dean', 'vice_dean', 'vice_dean_research', 'dept_head'))
      or exists (select 1 from professor_roles r
                  where r.professor_id = p.id
                    and r.role in ('dean', 'vice_dean', 'vice_dean_research', 'dept_head'))
      or ((select exclude_field_branch_heads from exam_period_settings limit 1) and exists (
            select 1 from professor_roles r
             where r.professor_id = p.id and r.role in ('field_head', 'branch_head')))
      or exists (select 1 from exam_supervision_exempt e where e.professor_id = p.id)
$function$;

-- 2) أيام/فترات مجيء المؤقتين (تحددها الإدارة)
create table if not exists public.exam_vacataire_availability (
  professor_id uuid not null references public.professors(id) on delete cascade,
  exam_date date not null, period_number int not null check (period_number between 1 and 3),
  primary key (professor_id, exam_date, period_number)
);
alter table public.exam_vacataire_availability enable row level security;
drop policy if exists admin_all on public.exam_vacataire_availability;
create policy admin_all on public.exam_vacataire_availability for all to authenticated using (pc_is_admin()) with check (pc_is_admin());

-- 3) نشر الحراسة
alter table public.exam_publication add column if not exists supervision_published boolean not null default false;
alter table public.exam_publication add column if not exists supervision_published_at timestamptz;

create or replace function public.exam_publication_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('program', program_published, 'rooms', rooms_published,
           'program_at', program_published_at, 'rooms_at', rooms_published_at,
           'supervision', supervision_published, 'supervision_at', supervision_published_at,
           'can_publish', coalesce(pc_is_admin(), false))
    from exam_publication where id = 1
$$;

create or replace function public.exam_set_supervision_publication(p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'النشر للإدارة فقط'; end if;
  update exam_publication set
    supervision_published_at = case when p_on and not supervision_published then now() else supervision_published_at end,
    supervision_published = p_on, updated_by = auth.uid(), updated_at = now()
   where id = 1;
  return exam_publication_get();
end $$;

-- 4) إسناد مراقب (داخلي: يعمل على الجداول المؤقتة لـ exam_build_supervision)
create or replace function public.exam_sup_assign(p_day date, p_period int, p_room uuid, p_prof uuid, p_perm boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_key text;
begin
  insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
  values (p_day, p_period, p_room, p_prof, false);
  insert into t_used (professor_id, period) values (p_prof, p_period);
  update t_pos set filled = filled + 1, perms = perms + case when p_perm then 1 else 0 end
   where day = p_day and period = p_period and room_id = p_room
  returning type_key into v_key;
  insert into t_cnt (professor_id) values (p_prof) on conflict do nothing;
  update t_cnt set madraj = madraj + (v_key = 'madraj')::int, mohadarat = mohadarat + (v_key = 'mohadarat')::int,
                   qaaa = qaaa + (v_key = 'qaaa')::int, vac = vac + (not p_perm)::int
   where professor_id = p_prof;
end $$;
revoke execute on function public.exam_sup_assign(date, int, uuid, uuid, boolean) from public, anon, authenticated;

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

-- 6) تبديل مراقب
create or replace function public.exam_supervisor_replace(p_date date, p_period int, p_room uuid, p_old uuid, p_new uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  if exists (select 1 from exam_room_supervisors where exam_date = p_date and period_number = p_period and professor_id = p_new) then
    raise exception 'هذا الأستاذ مكلف في نفس الفترة';
  end if;
  update exam_room_supervisors set professor_id = p_new
   where exam_date = p_date and period_number = p_period and room_id = p_room and professor_id = p_old and not is_leading;
  if not found then raise exception 'لم يُعثر على هذا المراقب في هذه القاعة'; end if;
  delete from exam_supervision_days where exam_date = p_date and professor_id in (p_old, p_new);
  insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
  select x.professor_id, p_date, array_agg(distinct x.period_number order by x.period_number),
         not exists (select 1 from professors pr where pr.id = x.professor_id and upper(coalesce(pr.username, '')) like 'V%')
    from exam_room_supervisors x where x.exam_date = p_date and not x.is_leading and x.professor_id in (p_old, p_new)
   group by x.professor_id;
end $$;
revoke execute on function public.exam_supervisor_replace(date, int, uuid, uuid, uuid) from public, anon;
grant execute on function public.exam_supervisor_replace(date, int, uuid, uuid, uuid) to authenticated;

-- 7) حراساتي (فضاء الأستاذ)
create or replace function public.exam_my_supervision() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (select supervision_published from exam_publication where id = 1) or tc_me() is null
    then jsonb_build_object('published', coalesce((select supervision_published from exam_publication where id = 1), false), 'items', '[]'::jsonb)
  else jsonb_build_object('published', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'date', x.exam_date, 'period', x.period_number, 'room', r.name, 'room_type', r.type, 'leading', x.is_leading,
             'exams', (select coalesce(jsonb_agg(distinct jsonb_build_object('level', l.name_ar, 'section', dp.section, 'module', m.name_ar)), '[]'::jsonb)
                         from exam_section_rooms esr
                         join exam_daily_program dp on dp.level_id = esr.level_id and dp.section = esr.section and dp.exam_date = x.exam_date
                         join levels l on l.id = esr.level_id
                         left join modules m on m.id = dp.module_id
                         left join exam_level_period_exceptions exc on exc.level_id = dp.level_id and exc.exam_date = dp.exam_date
                         left join exam_level_period lp on lp.level_id = dp.level_id
                        where esr.room_id = x.room_id and coalesce(exc.period_number, lp.period_number) = x.period_number))
           order by x.exam_date, x.period_number, x.is_leading desc, r.name)
      from exam_room_supervisors x join rooms r on r.id = x.room_id
     where x.professor_id = tc_me()), '[]'::jsonb)) end
$$;
revoke execute on function public.exam_my_supervision() from public, anon;
grant execute on function public.exam_my_supervision() to authenticated;
revoke execute on function public.exam_set_supervision_publication(boolean) from public, anon;
grant execute on function public.exam_set_supervision_publication(boolean) to authenticated;

select 'exam_supervision ok' as status;
