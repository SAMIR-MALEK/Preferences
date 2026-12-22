-- القاعة لا تُشارك بين مجموعتين في نفس الفترة، وتُستعمل لمجموعات أخرى في الفترات الأخرى.
-- 1) إزالة أي قيد يمنع تكرار القاعة مطلقا (قيد فريد على room_id وحده)، إن وُجد
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.exam_section_rooms'::regclass and contype = 'u'
       and conkey = array[(select attnum from pg_attribute where attrelid = 'public.exam_section_rooms'::regclass and attname = 'room_id')]
  loop
    execute format('alter table public.exam_section_rooms drop constraint %I', c.conname);
    raise notice 'أزيل القيد %', c.conname;
  end loop;
  for c in
    select i.relname from pg_index x join pg_class i on i.oid = x.indexrelid
     where x.indrelid = 'public.exam_section_rooms'::regclass and x.indisunique and not x.indisprimary
       and x.indkey::int2[] = array[(select attnum from pg_attribute where attrelid = 'public.exam_section_rooms'::regclass and attname = 'room_id')]::int2[]
  loop
    execute format('drop index public.%I', c.relname);
    raise notice 'أزيل الفهرس %', c.relname;
  end loop;
end $$;

-- 2) الحماية في قاعدة البيانات: نفس القاعة في نفس الفترة لمجموعتين = مرفوض
create or replace function public.exam_room_period_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_p int; v_other text;
begin
  if tg_table_name = 'exam_section_rooms' then
    select period_number into v_p from exam_level_period where level_id = new.level_id;
    if v_p is null then raise exception 'حدّد فترة المستوى أولا، ثم اختر القاعات'; end if;
    select l.name_ar || ' م' || e.section into v_other
      from exam_section_rooms e join exam_level_period lp on lp.level_id = e.level_id join levels l on l.id = e.level_id
     where e.room_id = new.room_id and lp.period_number = v_p
       and not (e.level_id = new.level_id and e.section = new.section)
       and e.id is distinct from new.id
     limit 1;
    if v_other is not null then raise exception 'القاعة مستعملة في الفترة % من %', v_p, v_other; end if;
  else -- exam_level_period: تغيير فترة مستوى له قاعات
    select l.name_ar || ' م' || o.section into v_other
      from exam_section_rooms mine
      join exam_section_rooms o on o.room_id = mine.room_id and o.level_id <> mine.level_id
      join exam_level_period lp on lp.level_id = o.level_id and lp.period_number = new.period_number
      join levels l on l.id = o.level_id
     where mine.level_id = new.level_id
     limit 1;
    if v_other is not null then raise exception 'لا يمكن: قاعات هذا المستوى مستعملة في الفترة % من %', new.period_number, v_other; end if;
  end if;
  return new;
end $$;

drop trigger if exists exam_room_period_guard on public.exam_section_rooms;
create trigger exam_room_period_guard before insert or update on public.exam_section_rooms
  for each row execute function public.exam_room_period_guard();
drop trigger if exists exam_room_period_guard on public.exam_level_period;
create trigger exam_room_period_guard before insert or update of period_number on public.exam_level_period
  for each row execute function public.exam_room_period_guard();

select 'exam_rooms_per_period ok' as status;
