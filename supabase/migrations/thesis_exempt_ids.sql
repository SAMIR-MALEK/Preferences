-- المعفيون من اقتراح العناوين (استيداع): لإخفائهم من «لم يرسلوا» في صفحة المذكرات
create or replace function public.thesis_exempt_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(professor_id), '{}') from thesis_proposal_exempt where academic_year = '2026-2027'
$$;
revoke all on function public.thesis_exempt_ids() from public, anon;
grant execute on function public.thesis_exempt_ids() to authenticated;

select 'thesis_exempt_ids ok: ' || cardinality(thesis_exempt_ids()) || ' معفيان' as status;
