-- ═══════════════════════════════════════════════════════════════════════════
-- إزالة القاعات المكررة من استيراد 22/12/2026 (11:35)
--   • السعة الصحيحة هي سعة الملف الجديد: تُنقل إلى القاعة الأصلية، ثم تُحذف النسخة المكررة الفارغة.
--   • حالة القاعة 02 (النسخة الجديدة هي المستعملة في التوقيت): تُنقل حصص النسخة الأصلية المعطلة
--     إلى الجديدة بعد التحقق من عدم التعارض، ثم تُحذف الأصلية.
--   • يتوقف دون أي تغيير إن وجد شيئا غير متوقع.
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  n record; o record; v_refs int;
  v_from timestamptz := '2026-12-22 11:35:00+00';
  v_to   timestamptz := '2026-12-22 11:36:00+00';
  v_cap int := 0; v_del int := 0; v_merged int := 0;
begin
  if (select count(*) from rooms where created_at >= v_from and created_at < v_to) <> 43 then
    raise exception 'توقف: عدد قاعات الاستيراد ليس 43 كما في الفحص — لم يتغير شيء';
  end if;

  for n in select * from rooms where created_at >= v_from and created_at < v_to loop
    select * into o from rooms
     where lower(trim(name)) = lower(trim(n.name)) and created_at < v_from and id <> n.id;
    if not found then raise exception 'توقف: لا توجد نسخة أصلية لـ «%» — لم يتغير شيء', n.name; end if;
    if (select count(*) from rooms where lower(trim(name)) = lower(trim(n.name))) <> 2 then
      raise exception 'توقف: «%» لها أكثر من نسختين — لم يتغير شيء', n.name;
    end if;

    v_refs := (select count(*) from schedules where room_id = n.id)
            + (select count(*) from makeup_requests where room_id = n.id)
            + (select count(*) from exam_section_rooms where room_id = n.id)
            + (select count(*) from exam_student_room where room_id = n.id)
            + (select count(*) from exam_room_supervisors where room_id = n.id);

    if v_refs = 0 then
      -- الحالة العادية: السعة الجديدة إلى الأصلية، وحذف المكررة
      update rooms set capacity = n.capacity, exam_capacity = coalesce(n.exam_capacity, o.exam_capacity), type = n.type
       where id = o.id and (capacity is distinct from n.capacity or type is distinct from n.type);
      if found then v_cap := v_cap + 1; end if;
      delete from rooms where id = n.id;
      v_del := v_del + 1;
    else
      -- القاعة 02: الجديدة مستعملة — تبقى، وتُدمج فيها الأصلية
      if exists (select 1 from schedules a join schedules b on b.time_slot_id = a.time_slot_id
                    and b.academic_year is not distinct from a.academic_year
                  where a.room_id = o.id and b.room_id = n.id) then
        raise exception 'توقف: حصص «%» في النسختين تتعارض في نفس الوقت — لم يتغير شيء', n.name;
      end if;
      update schedules set room_id = n.id where room_id = o.id;
      update makeup_requests set room_id = n.id where room_id = o.id;
      update exam_section_rooms set room_id = n.id where room_id = o.id;
      update exam_student_room set room_id = n.id where room_id = o.id;
      update exam_room_supervisors set room_id = n.id where room_id = o.id;
      update rooms set is_active = true where id = n.id;
      delete from rooms where id = o.id;
      v_merged := v_merged + 1;
    end if;
  end loop;

  raise notice 'حُذفت % قاعة مكررة، وصُحّحت سعة %، ودُمجت %', v_del, v_cap, v_merged;
end $$;

-- للتحقق: لا يبقى أي اسم مكرر
select count(*) filter (where c > 1) as أسماء_مكررة_باقية, count(*) as عدد_القاعات
  from (select lower(trim(name)) n, count(*) c from rooms group by 1) t;
