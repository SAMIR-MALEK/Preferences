-- طاقة الامتحان = نصف الطاقة العادية (مدوّرة إلى الأسفل)، للقاعات التي لم تُملأ بعد فقط
update public.rooms
   set exam_capacity = floor(capacity / 2.0)::int
 where exam_capacity is null and capacity is not null;

select name, capacity as الطاقة, exam_capacity as طاقة_الامتحان
  from public.rooms where is_active order by type, name;
