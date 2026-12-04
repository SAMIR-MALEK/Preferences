-- ═══════════════════════════════════════════════════════════════════════════
-- اختيار العناوين: إعدادات واحدة للكلية بدل إعدادات لكل قسم
--   • عدد الطلبة في الفريق، عدد الطلبات، حد الأستاذ، المهلة، الدورات وتواريخها: واحدة للقسمين.
--   • يعدّلها ويفتح الدورات: الإدارة فقط (المشرف العام، العميد، نائب العميد). رئيسا القسمين يريانها.
--   • تبقى لرئيس القسم على قسمه: المذكرة الفردية، تعديل الفرق، مشاريع 1275، حد الأستاذ الخاص.
--   • القيم تبدأ بالقيم الافتراضية: 2–3 طلبة، 1–5 طلبات، 5 فرق لكل أستاذ، 3 أيام، الدورة 1، دون تواريخ.
-- لا يمس الفرق ولا الطلبات ولا العناوين.
-- ═══════════════════════════════════════════════════════════════════════════

insert into public.tm_settings (department, academic_year) values ('كلية', '2026-2027')
on conflict (department, academic_year) do nothing;

-- إعدادات الكلية، أيا كان القسم المطلوب
create or replace function public.tm_cfg(p_dept text) returns public.tm_settings
language plpgsql stable security definer set search_path = public as $$
declare r tm_settings;
begin
  select * into r from tm_settings where department = 'كلية' and academic_year = tm_year();
  if not found then
    r.department := 'كلية'; r.academic_year := tm_year();
    r.team_min := 2; r.team_max := 3; r.req_min := 1; r.req_max := 5;
    r.prof_cap := 5; r.wait_days := 3; r.round := 1;
  end if;
  return r;
end; $$;

create or replace function public.tm_can_settings() returns boolean
language sql stable security definer set search_path = public as $$ select pc_is_admin(); $$;

create or replace function public.tm_admin_set(p_dept text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c tm_settings := tm_cfg('كلية'); v_me uuid;
begin
  if not tm_can_settings() then raise exception 'إعدادات الكلية من صلاحية الإدارة'; end if;
  select coalesce((select id from admins where user_id = auth.uid() limit 1), tc_me()) into v_me;
  insert into tm_settings (department, academic_year, team_min, team_max, req_min, req_max, prof_cap, wait_days,
                           round, opens_on, closes_on, updated_by, updated_at)
  values ('كلية', tm_year(),
          coalesce((p->>'team_min')::int, c.team_min), coalesce((p->>'team_max')::int, c.team_max),
          coalesce((p->>'req_min')::int, c.req_min),   coalesce((p->>'req_max')::int, c.req_max),
          coalesce((p->>'prof_cap')::int, c.prof_cap), coalesce((p->>'wait_days')::int, c.wait_days),
          c.round,
          case when p ? 'opens_on'  then nullif(p->>'opens_on', '')::date  else c.opens_on end,
          case when p ? 'closes_on' then nullif(p->>'closes_on', '')::date else c.closes_on end,
          v_me, now())
  on conflict (department, academic_year) do update set
    team_min = excluded.team_min, team_max = excluded.team_max, req_min = excluded.req_min, req_max = excluded.req_max,
    prof_cap = excluded.prof_cap, wait_days = excluded.wait_days, opens_on = excluded.opens_on,
    closes_on = excluded.closes_on, updated_by = excluded.updated_by, updated_at = now();
end; $$;

create or replace function public.tm_admin_round(p_dept text, p_opens date, p_closes date) returns int
language plpgsql security definer set search_path = public as $$
declare c tm_settings := tm_cfg('كلية');
begin
  if not tm_can_settings() then raise exception 'فتح الدورات من صلاحية الإدارة'; end if;
  if p_opens is null or p_closes is null or p_closes < p_opens then raise exception 'تاريخان غير صحيحين'; end if;
  insert into tm_settings (department, academic_year, team_min, team_max, req_min, req_max, prof_cap, wait_days, round, opens_on, closes_on)
  values ('كلية', tm_year(), c.team_min, c.team_max, c.req_min, c.req_max, c.prof_cap, c.wait_days, c.round + 1, p_opens, p_closes)
  on conflict (department, academic_year) do update set round = tm_settings.round + 1,
    opens_on = excluded.opens_on, closes_on = excluded.closes_on, updated_at = now();
  return c.round + 1;
end; $$;

-- لوحة الإدارة: هل يعدّل المستخدم الإعدادات؟
do $$
declare src text;
begin
  select pg_get_functiondef('public.tm_admin_get(text)'::regprocedure) into src;
  if position('can_settings' in src) > 0 then return; end if;
  if position('''enabled'', tm_on(), ''is_super'', tm_is_super(),' in src) = 0 then
    raise exception 'tm_admin_get تغيّرت، توقف دون تعديل';
  end if;
  src := replace(src, '''enabled'', tm_on(), ''is_super'', tm_is_super(),',
                      '''enabled'', tm_on(), ''is_super'', tm_is_super(), ''can_settings'', tm_can_settings(), ''dept'', p_dept,');
  execute src;
end $$;

revoke all on function public.tm_can_settings() from public, anon, authenticated;

select 'thesis_faculty_settings ok' as status,
  (select to_jsonb(c) - 'updated_by' - 'updated_at' from tm_cfg('عام') c) as settings;
