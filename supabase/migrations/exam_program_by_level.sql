-- البرنامج اليومي: الامتحان يُضاف للمستوى كله — نفس المقياس، نفس اليوم، لكل مجموعات المستوى (والفترة فترة المستوى).
-- يبقى التخزين سطرا لكل مجموعة (لأن مسؤول المقياس قد يختلف من مجموعة لأخرى)، لكن الحفظ والحذف للمستوى دفعة واحدة.
create or replace function public.exam_save_program_level(p_level uuid, p_date date, p_module uuid, p_supervisors jsonb default '{}'::jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_sec int; v_id uuid; v_n int := 0; v_other date;
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  if not exists (select 1 from modules where id = p_module and level_id = p_level) then raise exception 'المقياس ليس من هذا المستوى'; end if;
  select exam_date into v_other from exam_daily_program
   where level_id = p_level and module_id = p_module and exam_date <> p_date limit 1;
  if v_other is not null then raise exception 'هذا المقياس مبرمج لهذا المستوى يوم %', to_char(v_other, 'DD/MM/YYYY'); end if;

  for v_sec in select section from exam_level_sections(p_level) loop
    insert into exam_daily_program (level_id, section, exam_date, module_id)
    values (p_level, v_sec, p_date, p_module)
    on conflict (level_id, section, exam_date) do update set module_id = excluded.module_id
    returning id into v_id;
    delete from exam_program_supervisors where program_id = v_id;
    insert into exam_program_supervisors (program_id, professor_id)
    select v_id, x::uuid from jsonb_array_elements_text(coalesce(p_supervisors -> v_sec::text, '[]'::jsonb)) x;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'لا مجموعات (طلبة مسجلون) في هذا المستوى'; end if;
  return v_n;
end $$;

create or replace function public.exam_remove_program_level(p_level uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exam_can_level(p_level) then raise exception 'هذا المستوى ليس من صلاحيتك'; end if;
  delete from exam_daily_program where level_id = p_level and exam_date = p_date;
end $$;

revoke execute on function public.exam_save_program_level(uuid, date, uuid, jsonb) from anon, public;
revoke execute on function public.exam_remove_program_level(uuid, date) from anon, public;
grant execute on function public.exam_save_program_level(uuid, date, uuid, jsonb) to authenticated;
grant execute on function public.exam_remove_program_level(uuid, date) to authenticated;

-- للمراجعة: مستويات برمجت فيها بعض المجموعات دون الأخرى، أو مقاييس مختلفة في نفس اليوم (من البرمجة القديمة بالمجموعة)
with secs as (
  select l.id, count(distinct s.section) as n
    from levels l join students s on exam_norm(s.specialite) = exam_norm(l.name_ar) and s.sit_ins = 'Validée' and s.section is not null
   group by l.id
)
select l.name_ar as المستوى, dp.exam_date as اليوم, count(distinct dp.section) as مجموعات_مبرمجة,
       coalesce(secs.n, 0) as مجموعات_المستوى, count(distinct dp.module_id) as مقاييس_مختلفة
  from exam_daily_program dp join levels l on l.id = dp.level_id left join secs on secs.id = l.id
 group by l.name_ar, dp.exam_date, secs.n
having count(distinct dp.module_id) > 1 or count(distinct dp.section) <> coalesce(secs.n, 0)
 order by 2, 1;
