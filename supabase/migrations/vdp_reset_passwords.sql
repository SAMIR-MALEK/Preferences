-- صلاحية تغيير كلمات سر الأساتذة (الدائمين والمؤقتين) لنائب العميد للبيداغوجيا
alter table public.admins add column if not exists can_reset_passwords boolean not null default false;

-- قبل: حسابات الإدارة (لتتأكد أي حساب هو نائب العميد)
select username, full_name, role, is_active from public.admins order by role, username;

update public.admins set can_reset_passwords = true where lower(username) like 'vdp%';

-- بعد: يجب أن يظهر حساب نائب العميد هنا
select username, full_name, role, can_reset_passwords from public.admins where can_reset_passwords;
