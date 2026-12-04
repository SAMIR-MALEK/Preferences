-- ═══════════════════════════════════════════════════════════════════════════
-- المذكرات: رئيس القسم يعدّل الفرق (حالات استثنائية)، حتى بعد إقفالها
--   • tm_admin_teams      : قائمة فرق القسم بأعضائها وحالتها
--   • tm_admin_team_join  : ضمّ طالب إلى فريق طالب آخر (يُنشأ الفريق إن لم يوجد)
--   • tm_admin_team_leave : إخراج طالب من فريقه (الفريق الفارغ يُحذف ويتحرر عنوانه)
-- كل تعديل يُسجَّل في سجل الفريق. لا يغيّر أي معطى قائم.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.tm_admin_who() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(nullif(trim(coalesce(to_jsonb(a)->>'full_name', to_jsonb(a)->>'name', '')), ''),
                                   to_jsonb(a)->>'username', 'الإدارة')
                     from admins a where a.user_id = auth.uid() limit 1),
                  tm_pname(tc_me()), 'رئيس القسم');
$$;

create or replace function public.tm_admin_teams(p_dept text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c tm_settings;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  c := tm_cfg(p_dept);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'no', t.no, 'level', l.name_ar,
      'members', (select jsonb_agg(jsonb_build_object('id', m.student_id, 'name', tm_sname(m.student_id)) order by m.joined_at)
                    from tm_members m where m.team_id = t.id),
      'n', (select count(*) from tm_members m where m.team_id = t.id),
      'ready', tm_ready(t.id),
      'sent', exists (select 1 from tm_requests r where r.team_id = t.id),
      'won', (select p.title_ar from thesis_proposals p where p.id = t.proposal_id))
      order by t.no)
    from tm_teams t join levels l on l.id = t.level_id
   where l.department = p_dept and t.academic_year = tm_year()), '[]'::jsonb);
end; $$;

-- ضمّ p_student إلى فريق p_with
create or replace function public.tm_admin_team_join(p_dept text, p_student uuid, p_with uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c tm_settings; v_lvl uuid; v_team uuid; v_n int;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if p_student is null or p_with is null or p_student = p_with then raise exception 'اختر طالبين مختلفين'; end if;
  v_lvl := tm_student_level(p_student);
  if v_lvl is null or tm_level_dept(v_lvl) is distinct from p_dept then raise exception 'الطالب ليس من قسمك'; end if;
  if tm_student_level(p_with) is distinct from v_lvl then raise exception 'الطالبان ليسا من التخصص نفسه'; end if;
  if tm_project_of(p_student) is not null or tm_project_of(p_with) is not null then raise exception 'أحد الطالبين مسجل في مشروع 1275'; end if;
  if tm_team_of(p_student) is not null then raise exception '% في فريق آخر، أخرجه منه أولا', tm_sname(p_student); end if;
  c := tm_cfg(p_dept);

  v_team := tm_team_of(p_with);
  if v_team is null then
    insert into tm_teams (level_id) values (v_lvl) returning id into v_team;
    insert into tm_members (team_id, student_id) values (v_team, p_with);
    insert into tm_log (team_id, action, detail) values (v_team, 'admin_join', tm_sname(p_with) || ' — بفعل ' || tm_admin_who());
  end if;
  perform 1 from tm_teams where id = v_team for update;
  select count(*) into v_n from tm_members where team_id = v_team;
  if v_n >= c.team_max then raise exception 'الفريق مكتمل (% طلبة)', c.team_max; end if;

  insert into tm_members (team_id, student_id) values (v_team, p_student);
  insert into tm_log (team_id, action, detail) values (v_team, 'admin_join', tm_sname(p_student) || ' — بفعل ' || tm_admin_who());
  return jsonb_build_object('status', 'ok', 'no', (select no from tm_teams where id = v_team));
exception when unique_violation then
  raise exception 'الطالب في فريق آخر';
end; $$;

-- إخراج طالب من فريقه
create or replace function public.tm_admin_team_leave(p_dept text, p_student uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_team uuid; v_no int;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if tm_level_dept(tm_student_level(p_student)) is distinct from p_dept then raise exception 'الطالب ليس من قسمك'; end if;
  v_team := tm_team_of(p_student);
  if v_team is null then raise exception 'الطالب ليس في أي فريق'; end if;
  select no into v_no from tm_teams where id = v_team for update;
  delete from tm_members where team_id = v_team and student_id = p_student;
  insert into tm_log (team_id, action, detail) values (v_team, 'admin_leave', tm_sname(p_student) || ' — بفعل ' || tm_admin_who());
  if not exists (select 1 from tm_members where team_id = v_team) then
    delete from tm_teams where id = v_team;            -- طلباته تُحذف معه، وعنوانه (إن وُجد) يتحرر
    return jsonb_build_object('status', 'ok', 'no', v_no, 'deleted', true);
  end if;
  return jsonb_build_object('status', 'ok', 'no', v_no, 'deleted', false);
end; $$;

revoke all on function public.tm_admin_who(), public.tm_admin_teams(text), public.tm_admin_team_join(text, uuid, uuid),
  public.tm_admin_team_leave(text, uuid) from public, anon, authenticated;
grant execute on function public.tm_admin_teams(text), public.tm_admin_team_join(text, uuid, uuid),
  public.tm_admin_team_leave(text, uuid) to authenticated;

select 'thesis_teams_admin ok' as status;
