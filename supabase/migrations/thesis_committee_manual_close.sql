-- اللجنة العلمية: المصادقة مفتوحة ابتداء من 09/12/2026 على 10:00 دون أجل آلي.
-- الغلق يدوي من لوحة التحكم (غلق العرض على اللجنة). لا يغيّر أي بيانات.
create or replace function public.tc_vote_window() returns boolean language sql stable as $$
  select now() >= tc_vote_from()
$$;
select 'tc_vote_window ok — ' || case when tc_vote_window() then 'مفتوح' else 'مغلق' end as status;
