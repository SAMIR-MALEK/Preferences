-- منع الأساتذة المؤقتين (اسم المستخدم يبدأ بـ V) من رغبات السداسي الثاني، وحذف ما أرسلوه.
-- نسخة احتياطية قبل الحذف في wishes_backup_vac_s2.

-- 1) النسخة الاحتياطية
create table if not exists public.wishes_backup_vac_s2 as
select w.*, now() as backed_up_at from public.wishes w where false;
insert into public.wishes_backup_vac_s2
select w.*, now() from public.wishes w join public.professors p on p.id = w.professor_id
 where w.semester = 2 and upper(coalesce(p.username, '')) like 'V%';
alter table public.wishes_backup_vac_s2 enable row level security;   -- لا قراءة إلا من SQL Editor

-- 2) الحذف، وإلغاء «تأكيد السداسي الثاني» عندهم
with d as (
  delete from public.wishes w using public.professors p
   where p.id = w.professor_id and w.semester = 2 and upper(coalesce(p.username, '')) like 'V%'
  returning w.professor_id
)
select count(*) as رغبات_محذوفة, count(distinct professor_id) as أساتذة_مؤقتون from d;

update public.professors set wishes_locked_s2 = false
 where upper(coalesce(username, '')) like 'V%' and wishes_locked_s2;

-- 3) المنع في قاعدة البيانات
create or replace function public.wishes_block_vacataire_s2() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.semester = 2 and exists (select 1 from professors p where p.id = new.professor_id and upper(coalesce(p.username, '')) like 'V%') then
    raise exception 'الأساتذة المؤقتون لا يرسلون رغبات السداسي الثاني';
  end if;
  return new;
end $$;
drop trigger if exists wishes_block_vacataire_s2 on public.wishes;
create trigger wishes_block_vacataire_s2 before insert or update on public.wishes
  for each row execute function public.wishes_block_vacataire_s2();

create or replace function public.prof_block_vacataire_s2_lock() returns trigger
language plpgsql as $$
begin
  if upper(coalesce(new.username, '')) like 'V%' then new.wishes_locked_s2 := false; end if;
  return new;
end $$;
drop trigger if exists prof_block_vacataire_s2_lock on public.professors;
create trigger prof_block_vacataire_s2_lock before update of wishes_locked_s2 on public.professors
  for each row execute function public.prof_block_vacataire_s2_lock();

select (select count(*) from public.wishes_backup_vac_s2) as في_النسخة_الاحتياطية,
       (select count(*) from public.wishes w join public.professors p on p.id = w.professor_id
         where w.semester = 2 and upper(coalesce(p.username, '')) like 'V%') as باقية_يجب_أن_تكون_0;
