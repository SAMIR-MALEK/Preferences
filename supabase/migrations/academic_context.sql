-- ═══════════════════════════════════════════════════════════════════════════
-- السياق الأكاديمي: مصدر واحد للموسم والسداسي في المنصة كلها
--   academic_year     الموسم الجاري، مثل '2026-2027'
--   current_semester  السداسي الذي يُدرَّس الآن (التوقيت، الغيابات، الحصص، فضاء الطالب والأستاذ…)
--   prep_semester     السداسي الذي يُحضَّر (الرغبات، الإسناد، الإعلان)
-- الدوال: ctx_year() · ctx_sem() · ctx_prep_sem()
-- التغيير: select ctx_set('2026-2027', 2, 2);   (المهندس الرئيسي فقط)
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.platform_context (
  id               int primary key default 1 check (id = 1),
  academic_year    text not null check (academic_year ~ '^\d{4}-\d{4}$'),
  current_semester int  not null check (current_semester in (1, 2)),
  prep_semester    int  not null check (prep_semester in (1, 2)),
  updated_at       timestamptz not null default now(),
  updated_by       uuid
);
insert into public.platform_context (id, academic_year, current_semester, prep_semester)
values (1, '2026-2027', 1, 2)
on conflict (id) do nothing;

alter table public.platform_context enable row level security;
drop policy if exists platform_context_read on public.platform_context;
create policy platform_context_read on public.platform_context for select using (true);
-- لا سياسة كتابة: التغيير عبر ctx_set فقط
grant select on public.platform_context to anon, authenticated;

create or replace function public.ctx_year() returns text
language sql stable security definer set search_path = public as $$
  select academic_year from platform_context where id = 1
$$;
create or replace function public.ctx_sem() returns int
language sql stable security definer set search_path = public as $$
  select current_semester from platform_context where id = 1
$$;
create or replace function public.ctx_prep_sem() returns int
language sql stable security definer set search_path = public as $$
  select prep_semester from platform_context where id = 1
$$;
grant execute on function public.ctx_year(), public.ctx_sem(), public.ctx_prep_sem() to anon, authenticated;

create or replace function public.ctx_set(p_year text, p_current int, p_prep int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid() and is_active and role = 'super_admin') then
    raise exception 'غير مصرح';
  end if;
  update platform_context
     set academic_year = p_year, current_semester = p_current, prep_semester = p_prep,
         updated_at = now(), updated_by = auth.uid()
   where id = 1;
  -- إعدادات الموسم (الآجال…) لها سطر لكل موسم
  insert into academic_settings (academic_year)
  select p_year where not exists (select 1 from academic_settings where academic_year = p_year);
  return (select to_jsonb(c) from platform_context c where id = 1);
end $$;
revoke all on function public.ctx_set(text, int, int) from public, anon;
grant execute on function public.ctx_set(text, int, int) to authenticated;

select ctx_year() as الموسم, ctx_sem() as السداسي_الجاري, ctx_prep_sem() as سداسي_التحضير;
