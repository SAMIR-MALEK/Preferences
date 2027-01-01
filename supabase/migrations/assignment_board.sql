-- ═══════════════════════════════════════════════════════════════════════════
-- لوحة الإسناد (لأي موسم وأي سداسي، حسب السياق الأكاديمي)
--   يُسند رئيس القسم مقاييس قسمه فقط؛ الإدارة ترى ولا تعدّل (المهندس الرئيسي للدعم).
--   الساعات: المحاضرة 2.25 سا، الفوج 1.5 سا.
--   asg_set(المقياس، النوع، المجموعة، الفوج، الأستاذ أو null للتفريغ)
--   asg_announce(السداسي، الأساتذة أو null للكل) — الإعلان: «مؤقت» ← «نهائي» فيراه الأستاذ
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.asg_can_edit(p_level uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and is_active and role = 'super_admin')
      or exists (select 1 from levels l where l.id = p_level and l.department = pc_my_dept())
$$;
grant execute on function public.asg_can_edit(uuid) to authenticated;

create or replace function public.asg_set(p_module uuid, p_type text, p_section int, p_group int, p_prof uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m record; v_id uuid; v_hours numeric; v_wish int;
begin
  select id, level_id, semester into m from modules where id = p_module;
  if m.id is null then raise exception 'مقياس غير موجود'; end if;
  if not asg_can_edit(m.level_id) then raise exception 'الإسناد لرئيس القسم المعني فقط'; end if;
  if p_type not in ('محاضرة', 'أعمال موجهة') then raise exception 'نوع غير صالح'; end if;
  if p_type = 'محاضرة' then p_group := null; end if;
  v_hours := case when p_type = 'محاضرة' then 2.25 else 1.5 end;

  select id into v_id from assignments
   where academic_year = ctx_year() and semester = m.semester and module_id = p_module and teaching_type = p_type
     and section_number = p_section and group_number is not distinct from p_group
   order by (professor_id is null) limit 1;

  if p_prof is null then
    if v_id is not null then
      update assignments set professor_id = null, wish_order_satisfied = 0, status = 'مؤقت' where id = v_id;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  select wish_order into v_wish from wishes
   where professor_id = p_prof and module_id = p_module and teaching_type = p_type
     and academic_year = ctx_year() and semester = m.semester
   order by wish_order limit 1;

  if v_id is null then
    insert into assignments (academic_year, semester, module_id, level_id, teaching_type, section_number, group_number,
                             professor_id, weekly_hours, wish_order_satisfied, status)
    values (ctx_year(), m.semester, p_module, m.level_id, p_type, p_section, p_group,
            p_prof, v_hours, coalesce(v_wish, 0), 'مؤقت');
  else
    -- تغيير أستاذ خانة معلنة يعيدها «مؤقت» حتى يُعلن التغيير
    update assignments
       set professor_id = p_prof, weekly_hours = v_hours, wish_order_satisfied = coalesce(v_wish, 0), level_id = m.level_id,
           status = case when professor_id is distinct from p_prof then 'مؤقت' else status end
     where id = v_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.asg_set(uuid, text, int, int, uuid) from public, anon;
grant execute on function public.asg_set(uuid, text, int, int, uuid) to authenticated;

create or replace function public.asg_announce(p_semester int, p_profs uuid[] default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_dept text := pc_my_dept(); v_super boolean; n int;
begin
  v_super := exists (select 1 from admins where user_id = auth.uid() and is_active and role = 'super_admin');
  if not v_super and v_dept is null then raise exception 'الإعلان لرئيس القسم'; end if;
  update assignments a set status = 'نهائي'
   where a.academic_year = ctx_year() and a.semester = p_semester and a.status = 'مؤقت' and a.professor_id is not null
     and (p_profs is null or a.professor_id = any(p_profs))
     and (v_super or exists (select 1 from levels l where l.id = a.level_id and l.department = v_dept));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.asg_announce(int, uuid[]) from public, anon;
grant execute on function public.asg_announce(int, uuid[]) to authenticated;

select 'assignment_board ok' as status;
