-- ═══════════════════════════════════════════════════════════════════════════
-- لوحة اختيار العناوين: البحث عن الطالب برقم البكالوريا أيضا
--   • «طلبة بلا فريق»: كل طالب معه رقم بكالورياه (البحث في المتصفح)
--   • البحث في «ضمّ إلى فريق» / «إضافة طالب»: بالاسم أو رقم التسجيل أو رقم البكالوريا
-- لا يغيّر أي معطى.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1) tm_admin_get: إضافة رقم البكالوريا إلى قائمة «طلبة بلا فريق»
do $$
declare src text; a1 text; a2 text;
begin
  select pg_get_functiondef('public.tm_admin_get(text)'::regprocedure) into src;
  if position('''bac'', bac' in src) > 0 then return; end if;     -- مطبّق من قبل
  a1 := 'st as (select s.id, tm_sname(s.id) as name,';
  a2 := '''name'', name, ''level'', level, ''solo'', solo)';
  if position(a1 in src) = 0 or position(a2 in src) = 0 then
    raise exception 'tm_admin_get تغيّرت، توقف دون تعديل';
  end if;
  src := replace(src, a1, 'st as (select s.id, tm_sname(s.id) as name, trim(coalesce(s.mat_bac, '''')) as bac,');
  src := replace(src, a2, '''name'', name, ''bac'', bac, ''level'', level, ''solo'', solo)');
  execute src;
end $$;

-- 2) tm_admin_students: البحث برقم البكالوريا أيضا
create or replace function public.tm_admin_students(p_dept text, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if length(trim(coalesce(p_q, ''))) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', s.id, 'name', tm_sname(s.id), 'level', l.name_ar, 'mat', s.mat_etudiant,
             'bac', trim(coalesce(s.mat_bac, '')),
             'project', (select '1275-' || lpad(p.no::text, 3, '0') from tm_project_members m join tm_projects p on p.id = m.project_id
                          where m.student_id = s.id and m.academic_year = tm_year()),
             'team', (select t.no from tm_teams t where t.id = tm_team_of(s.id))) as x
      from students s join levels l on l.department = p_dept and l.name_ar like 'ماستر 2%' and tm_norm(l.name_ar) = tm_norm(s.specialite)
     where lower(coalesce(s.sit_ins, '')) like 'valid%'
       and (trim(coalesce(s.last_name, '') || ' ' || coalesce(s.first_name, '')) ilike '%' || trim(p_q) || '%'
            or trim(coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, '')) ilike '%' || trim(p_q) || '%'
            or s.mat_etudiant = trim(p_q)
            or trim(coalesce(s.mat_bac, '')) = trim(p_q))
     limit 30) z), '[]'::jsonb);
end; $$;

select 'thesis_search_bac ok' as status,
  position('''bac'', bac' in pg_get_functiondef('public.tm_admin_get(text)'::regprocedure)) > 0 as admin_get_patched;
