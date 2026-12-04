-- ═══════════════════════════════════════════════════════════════════════════
-- لوحة «اختيار الطلبة» الجديدة: معطيات إضافية للقراءة فقط
--   • tm_admin_teams : لكل عضو رقم البكالوريا-السنة، ولكل فريق المشرف، وهل رُفضت كل طلباته
--   • tm_admin_log   : سجل العمليات على فرق القسم، بنص مقروء
-- لا يغيّر أي معطى.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.tm_admin_teams(p_dept text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'no', t.no, 'level', l.name_ar,
      'members', (select jsonb_agg(jsonb_build_object('id', m.student_id, 'name', tm_sname(m.student_id),
                          'bac', (select trim(coalesce(s.mat_bac, '')) || coalesce('-' || s.annee_bac, '') from students s where s.id = m.student_id))
                        order by m.joined_at)
                    from tm_members m where m.team_id = t.id),
      'n', (select count(*) from tm_members m where m.team_id = t.id),
      'ready', tm_ready(t.id),
      'sent', exists (select 1 from tm_requests r where r.team_id = t.id),
      'pending', (select count(*) from tm_requests r where r.team_id = t.id and r.status = 'pending'),
      'stuck', t.proposal_id is null and exists (select 1 from tm_requests r where r.team_id = t.id and r.status = 'refused'),
      'won', (select p.title_ar from thesis_proposals p where p.id = t.proposal_id),
      'prof', (select tm_pname(p.professor_id) from thesis_proposals p where p.id = t.proposal_id))
      order by t.no)
    from tm_teams t join levels l on l.id = t.level_id
   where l.department = p_dept and t.academic_year = tm_year()), '[]'::jsonb);
end; $$;

create or replace function public.tm_admin_log(p_dept text, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'at') desc) from (
    select jsonb_build_object('at', g.at, 'no', t.no,
      'text', case g.action
        when 'join'        then 'انضمام: ' || g.detail
        when 'leave'       then 'انسحاب: ' || g.detail
        when 'admin_join'  then 'ضمّ: ' || g.detail
        when 'admin_leave' then 'إخراج: ' || g.detail
        when 'send'        then 'إرسال ' || g.detail
        when 'withdraw'    then 'سحب طلب'
        when 'refused'     then 'رفض ' || coalesce((select tm_pname(p.professor_id) || ' طلب «' || p.title_ar || '»'
                                                     from thesis_proposals p where p.id::text = g.detail), 'طلب')
        when 'accepted'    then 'قبول ' || coalesce((select tm_pname(p.professor_id) || ': «' || p.title_ar || '»'
                                                     from thesis_proposals p where p.id::text = g.detail), 'طلب')
        when 'to_1275'     then 'انتقال إلى مشروع 1275: ' || g.detail
        else g.action || ' ' || coalesce(g.detail, '') end) as x
      from tm_log g join tm_teams t on t.id = g.team_id join levels l on l.id = t.level_id
     where l.department = p_dept
     order by g.at desc
     limit greatest(1, least(coalesce(p_limit, 100), 500))) z), '[]'::jsonb);
end; $$;

revoke all on function public.tm_admin_teams(text), public.tm_admin_log(text, integer) from public, anon, authenticated;
grant execute on function public.tm_admin_teams(text), public.tm_admin_log(text, integer) to authenticated;

select 'thesis_admin_v2 ok' as status;
