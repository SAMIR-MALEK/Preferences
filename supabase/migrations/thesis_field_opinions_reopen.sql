-- ═══════════════════════════════════════════════════════════════════════════
-- عناوين المذكرات لمسؤولي الميدان والشعبة والتخصصات: إعادة الفتح تحضيرا لمحضر دراسة العناوين
-- الأجل الجديد: الثلاثاء 15/12/2026 على 12:00 (قبل الدورة الاستثنائية للجنة العلمية يوم 16/12).
-- لا يغيّر أي بيانات: الآراء المسجلة تبقى.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.tfo_deadline() returns timestamptz language sql immutable as $$
  select '2026-12-15 12:00:00+01'::timestamptz
$$;

create or replace function public.tfo_save(p_spec text, p_role text, p_opinion text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := tc_me();
begin
  if v_me is null or not tfo_can(p_spec, p_role) then raise exception 'غير مصرح'; end if;
  if now() >= tfo_deadline() then raise exception 'انتهى أجل إبداء الرأي (الثلاثاء 15 ديسمبر على 12:00)'; end if;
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

select 'العناوين للمسؤولين: ' || case when now() < tfo_deadline() then 'مفتوحة إلى 15/12 على 12:00' else 'مغلقة' end as status;
