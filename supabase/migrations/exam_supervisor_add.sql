-- إضافة مراقب في مكان فارغ «؟» (قاعة/فترة/يوم) — لا يمس أي حراسة أخرى
create or replace function public.exam_supervisor_add(p_date date, p_period int, p_room uuid, p_prof uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  if exists (select 1 from exam_room_supervisors where exam_date = p_date and period_number = p_period and professor_id = p_prof) then
    raise exception 'هذا الأستاذ مكلف في نفس الفترة';
  end if;
  insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
  values (p_date, p_period, p_room, p_prof, false);
  delete from exam_supervision_days where exam_date = p_date and professor_id = p_prof;
  insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
  select x.professor_id, p_date, array_agg(distinct x.period_number order by x.period_number),
         not exists (select 1 from professors pr where pr.id = x.professor_id and upper(coalesce(pr.username, '')) like 'V%')
    from exam_room_supervisors x where x.exam_date = p_date and not x.is_leading and x.professor_id = p_prof
   group by x.professor_id;
end $$;
revoke execute on function public.exam_supervisor_add(date, int, uuid, uuid) from public, anon;
grant execute on function public.exam_supervisor_add(date, int, uuid, uuid) to authenticated;
select 'exam_supervisor_add ok' as status;
