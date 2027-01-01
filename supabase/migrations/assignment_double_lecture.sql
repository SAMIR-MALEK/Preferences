-- ═══════════════════════════════════════════════════════════════════════════
-- المحاضرة المزدوجة: ساعاتها 2.25 × عدد حصصها الأسبوعية (مزدوجة = 4.5)
--   يعيد تعريف asg_set، ويصحح ساعات محاضرات السداسي الذي يُحضَّر.
-- ═══════════════════════════════════════════════════════════════════════════
-- asg_set: ساعات المحاضرة = 2.25 × حصصها الأسبوعية؛ سحب خانة معلنة يُسجَّل ليُعلَم الأستاذ
create or replace function public.asg_set(p_module uuid, p_type text, p_section int, p_group int, p_prof uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m record; v_id uuid; v_hours numeric; v_wish int; v_old uuid; v_status text;
begin
  select id, level_id, semester, coalesce(weekly_sessions, 1) as ws into m from modules where id = p_module;
  if m.id is null then raise exception 'مقياس غير موجود'; end if;
  if not asg_can_edit(m.level_id) then raise exception 'الإسناد لرئيس القسم المعني أو نائب العميد'; end if;
  if p_type not in ('محاضرة', 'أعمال موجهة') then raise exception 'نوع غير صالح'; end if;
  if p_type = 'محاضرة' then p_group := null; end if;
  v_hours := case when p_type = 'محاضرة' then 2.25 * m.ws else 1.5 end;   -- المحاضرة المزدوجة ×2 = 4.5

  select id, professor_id, status into v_id, v_old, v_status from assignments
   where academic_year = ctx_year() and semester = m.semester and module_id = p_module and teaching_type = p_type
     and section_number = p_section and group_number is not distinct from p_group
   order by (professor_id is null) limit 1;

  if v_old is not null and v_status = 'نهائي' and v_old is distinct from p_prof then
    insert into asg_pending_changes values (ctx_year(), m.semester, v_old) on conflict do nothing;
  end if;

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
    update assignments
       set professor_id = p_prof, weekly_hours = v_hours, wish_order_satisfied = coalesce(v_wish, 0), level_id = m.level_id,
           status = case when professor_id is distinct from p_prof then 'مؤقت' else status end
     where id = v_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;


-- تصحيح الموجود: إسنادات المحاضرات في سداسي التحضير فقط (لا يُلمس السداسي الأول)
update assignments a set weekly_hours = 2.25 * coalesce(m.weekly_sessions, 1)
  from modules m
 where m.id = a.module_id and a.teaching_type = 'محاضرة' and a.academic_year = ctx_year() and a.semester = ctx_prep_sem()
   and a.weekly_hours is distinct from 2.25 * coalesce(m.weekly_sessions, 1);

select m.name_ar as المقياس, l.name_ar as المستوى, m.semester as السداسي, m.weekly_sessions as الحصص_الأسبوعية
  from modules m join levels l on l.id = m.level_id
 where m.is_active and coalesce(m.weekly_sessions, 1) > 1 and m.has_lectures
 order by m.semester, l.name_ar, m.name_ar;
