-- حذف حراسة شخص من قاعة في فترة وترك مكانه فارغا («؟») — لا يمس أي حراسة أخرى
create or replace function public.exam_supervisor_remove(p_date date, p_period int, p_room uuid, p_prof uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  delete from exam_room_supervisors
   where exam_date = p_date and period_number = p_period and room_id = p_room and professor_id = p_prof and not is_leading;
  if not found then raise exception 'لم يُعثر على هذا المراقب في هذه القاعة'; end if;
  delete from exam_supervision_days where exam_date = p_date and professor_id = p_prof;
  insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
  select x.professor_id, p_date, array_agg(distinct x.period_number order by x.period_number),
         not exists (select 1 from professors pr where pr.id = x.professor_id and upper(coalesce(pr.username, '')) like 'V%')
    from exam_room_supervisors x where x.exam_date = p_date and not x.is_leading and x.professor_id = p_prof
   group by x.professor_id;
end $$;
revoke execute on function public.exam_supervisor_remove(date, int, uuid, uuid) from public, anon;
grant execute on function public.exam_supervisor_remove(date, int, uuid, uuid) to authenticated;
select 'exam_supervisor_remove ok' as status;
