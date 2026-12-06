-- ═══════════════════════════════════════════════════════════════════════════
-- إيقاف إتاحة العناوين لمسؤولي الميدان والشعبة والتخصصات مؤقتا (إلى غاية استشارة نائب العميد)
--   • لا تظهر لهم البطاقة ولا التبويب، ولا يمكنهم الحفظ.
--   • رئيسا القسمين ونائب العميد والعميد يبقون يرون صفحة الآراء.
--   • لا يُحذف أي شيء.
-- لإعادة الفتح لاحقا يكفي سطر واحد:
--   update public.tfo_settings set enabled = true;
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.tfo_settings (
  id      int primary key default 1 check (id = 1),
  enabled boolean not null default false
);
alter table public.tfo_settings enable row level security;
revoke all on public.tfo_settings from anon, authenticated;
insert into public.tfo_settings (id, enabled) values (1, false)
on conflict (id) do update set enabled = false;

create or replace function public.tfo_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from tfo_settings where id = 1), false)
$$;
revoke all on function public.tfo_enabled() from public, anon, authenticated;

create or replace function public.tfo_my_view() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when tc_me() is null or not tfo_enabled() then null else jsonb_build_object(
    'deadline', tfo_deadline(),
    'open', now() < tfo_deadline(),
    'not_sent', tfo_not_sent(),
    'specs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'spec_id', s.spec_id, 'spec_name', s.spec_name, 'department', s.department, 'n', s.n,
               'roles', (select jsonb_agg(x.role order by x.role) from (values ('field_head'), ('branch_head'), ('spec_head')) x(role)
                          where tfo_can(s.spec_id, x.role)),
               'opinions', coalesce((select jsonb_object_agg(o.role, o.opinion) from thesis_field_opinions o
                          where o.spec_id = s.spec_id and o.professor_id = tc_me() and o.academic_year = tc_year()), '{}'::jsonb),
               'titles', tfo_titles(s.spec_id))
             order by s.department, s.spec_name)
        from tfo_specs() s
       where tfo_can(s.spec_id, 'field_head') or tfo_can(s.spec_id, 'branch_head') or tfo_can(s.spec_id, 'spec_head')), '[]'::jsonb)
  ) end
$$;

create or replace function public.tfo_save(p_spec text, p_role text, p_opinion text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := tc_me();
begin
  if v_me is null or not tfo_can(p_spec, p_role) then raise exception 'غير مصرح'; end if;
  if not tfo_enabled() then raise exception 'إبداء الرأي غير متاح حاليا'; end if;
  if now() >= tfo_deadline() then raise exception 'انتهى أجل إبداء الرأي (الثلاثاء 08 ديسمبر على 12:00)'; end if;
  if length(coalesce(p_opinion, '')) > 4000 then raise exception 'الرأي طويل جدا (4000 حرف على الأكثر)'; end if;
  if nullif(trim(coalesce(p_opinion, '')), '') is null then
    delete from thesis_field_opinions
     where spec_id = p_spec and role = p_role and professor_id = v_me and academic_year = tc_year();
    return;
  end if;
  insert into thesis_field_opinions (spec_id, role, professor_id, academic_year, opinion, updated_at)
  values (p_spec, p_role, v_me, tc_year(), trim(p_opinion), now())
  on conflict (spec_id, role, professor_id, academic_year)
  do update set opinion = excluded.opinion, updated_at = now();
end; $$;

select 'إبداء الرأي: ' || case when tfo_enabled() then 'مفتوح' else 'موقوف' end as status;
