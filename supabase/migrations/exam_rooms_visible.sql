-- رئيس القسم يرى كل قاعات الامتحانات المخصصة (للقسمين)، حتى لا يخصص قاعة محجوزة لمجموعة من القسم الآخر.
-- الكتابة تبقى لمستويات قسمه فقط. لا يغيّر أي بيانات.
drop policy if exists managers_read on public.exam_section_rooms;
create policy managers_read on public.exam_section_rooms for select to authenticated using (public.exam_is_manager());
select 'exam_rooms_visible ok' as status;
