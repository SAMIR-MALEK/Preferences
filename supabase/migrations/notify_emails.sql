-- ═══════════════════════════════════════════════════════════════════════════
-- إشعار بالبريد عند كل طلب حصة من أستاذ: رئيس قسم المقياس + نيابة العمادة
-- العناوين في جدول (تُعدَّل بسطر واحد دون كود). عمود notified_at يمنع تكرار الإرسال.
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.notify_emails (
  key   text primary key,         -- 'عام' | 'خاص' | 'vdp'
  label text not null,
  email text not null
);
insert into public.notify_emails (key, label, email) values
  ('عام', 'قسم القانون العام', 'droit.public@univ-bba.dz'),
  ('خاص', 'قسم القانون الخاص', 'droit.prive@univ-bba.dz'),
  ('vdp', 'نيابة العمادة للبيداغوجيا - كلية الحقوق', 'vdp.dsp@univ-bba.dz')
on conflict (key) do update set label = excluded.label, email = excluded.email;
alter table public.notify_emails enable row level security;
revoke all on public.notify_emails from anon, authenticated;

alter table public.makeup_requests add column if not exists notified_at timestamptz;
alter table public.remote_sessions add column if not exists notified_at timestamptz;

select key, email from public.notify_emails order by key;
