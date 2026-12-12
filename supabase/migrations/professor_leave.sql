-- ═══════════════════════════════════════════════════════════════════════════
-- الأساتذة في حالة استيداع أو عطلة طويلة المدى
--   • حالة في ملف الأستاذ: «استيداع» أو «عطلة طويلة المدى» (فارغة = أستاذ عادي).
--   • الأستاذ في هذه الحالة يختفي من كل المنصة كأنه غير موجود (قوائم، إحصائيات،
--     عناوين المذكرات، الرغبات، التوقيت، البريد...)، ولا يستطيع تسجيل الدخول.
--   • يراه فقط المسؤولون (الحسابات الإدارية ورئيسا القسمين) في قائمة خاصة داخل
--     صفحة الأساتذة، ومنها تُرفع الحالة فيعود كما كان. حسابات المصالح لا تراه.
--   • لا يُحذف أي شيء ولا تتغير أي بيانات قديمة.
--   • إن كانت RLS غير مفعلة على جدول الأساتذة تُفعَّل مع سياسة مفتوحة تُبقي الوصول كما كان.
-- يُنفَّذ مرة واحدة. إن ظهر خطأ فلم يتغير أي شيء: أرسل نص الخطأ.
-- يحذف قبل ذلك نهائيا رغبات عطوي مريم (5) ويرفع مقعد عياش حمزة في مجلس الكلية (قرار 06/12/2026).
-- ═══════════════════════════════════════════════════════════════════════════

-- 0) شروط الأمان قبل أي تغيير
do $$
declare
  v_ids  uuid[];
  v_rep  text := '';
  v_n    bigint;
  r      record;
begin
  if to_regclass('public.thesis_proposal_exempt') is null then
    raise exception 'توقف: نفّذ أولا thesis_field_opinions.sql — لم يتغير شيء';
  end if;

  select array_agg(id) into v_ids from public.professors
   where (trim(last_name) = 'عياش' and trim(first_name) = 'حمزة')
      or (trim(last_name) = 'عطوي' and trim(first_name) = 'مريم');
  if coalesce(array_length(v_ids, 1), 0) <> 2 then
    raise exception 'توقف: لم يُعثر على الأستاذين (عياش حمزة، عطوي مريم) بالضبط — وُجد %', coalesce(array_length(v_ids, 1), 0);
  end if;

  -- قرار الإدارة (06/12/2026): حذف رغبات عطوي مريم نهائيا، ورفع عياش حمزة من مقعد مجلس الكلية (يصبح شاغرا).
  -- يتم داخل هذه الكتلة: إن توقف الفحص بعده يُلغى الحذف أيضا ولا يتغير شيء.
  delete from public.wishes w using public.professors p
   where p.id = w.professor_id and trim(p.last_name) = 'عطوي' and trim(p.first_name) = 'مريم';
  get diagnostics v_n = row_count;
  raise notice 'حُذفت % رغبة لعطوي مريم', v_n;
  delete from public.professor_roles pr using public.professors p
   where p.id = pr.professor_id and pr.role = 'council_member'
     and trim(p.last_name) = 'عياش' and trim(p.first_name) = 'حمزة';
  get diagnostics v_n = row_count;
  raise notice 'رُفع عياش حمزة من % مقعد في المجلس', v_n;

  -- هل لهما بيانات أخرى في جداول أخرى؟ (إن وُجدت قد تظهر أسطر بلا اسم في بعض الصفحات)
  for r in
    select c.table_name from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public' and c.column_name = 'professor_id' and t.table_type = 'BASE TABLE'
       and c.table_name not in ('thesis_proposal_exempt')
  loop
    execute format('select count(*) from public.%I where professor_id::text = any ($1)', r.table_name)
       into v_n using (select array_agg(x::text) from unnest(v_ids) x);
    if v_n > 0 then v_rep := v_rep || r.table_name || '=' || v_n || '  '; end if;
  end loop;
  if v_rep <> '' then
    raise exception 'توقف: للأستاذين بيانات في: % — لم يتغير شيء', v_rep;
  end if;
end $$;

-- 1) الحالة في ملف الأستاذ
alter table public.professors add column if not exists leave_status text;
alter table public.professors add column if not exists leave_since timestamptz;
alter table public.professors drop constraint if exists professors_leave_status_chk;
alter table public.professors add constraint professors_leave_status_chk
  check (leave_status is null or leave_status in ('استيداع', 'عطلة طويلة المدى'));

-- 2) تفعيل RLS على جدول الأساتذة إن كان غير مفعل، مع سياسة تُبقي كل شيء كما كان
--    (قراءة وكتابة مفتوحتان كما هو الحال الآن) — الهدف فقط أن تعمل سياسة الإخفاء أدناه
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.professors'::regclass) then
    alter table public.professors enable row level security;
    drop policy if exists "professors_open_as_before" on public.professors;
    create policy "professors_open_as_before" on public.professors
      for all using (true) with check (true);
  end if;
end $$;

-- 3) الإخفاء الشامل: لا يُقرأ أي أستاذ في هذه الحالة من أي حساب كان
--    (سياسة مقيِّدة تُضاف فوق السياسات الموجودة دون المساس بها)
drop policy if exists "hide_professors_on_leave" on public.professors;
create policy "hide_professors_on_leave" on public.professors
  as restrictive for select using (leave_status is null);

-- 4) هل المستخدم الحالي مسؤول؟ (الحسابات الإدارية ورئيسا القسمين، لا حسابات المصالح)
create or replace function public.pl_is_official() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and coalesce(is_active, true))
$$;

-- 5) وضع الحالة أو رفعها (مع منع/إعادة تسجيل الدخول)
create or replace function public.pl_set_leave(p_prof uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not pl_is_official() then raise exception 'غير مصرح'; end if;
  if p_status is not null and p_status not in ('استيداع', 'عطلة طويلة المدى') then
    raise exception 'حالة غير معروفة';
  end if;

  update professors
     set leave_status = p_status,
         leave_since  = case when p_status is null then null else coalesce(leave_since, now()) end
   where id = p_prof
  returning user_id into v_user;
  if not found then raise exception 'الأستاذ غير موجود'; end if;

  -- الإعفاء من اقتراح عناوين المذكرات (قائمة «لم يرسلوا» عند مسؤولي الميدان والتخصصات)
  if p_status is null then
    delete from thesis_proposal_exempt
     where professor_id = p_prof and reason in ('استيداع', 'عطلة طويلة المدى');
  else
    insert into thesis_proposal_exempt (professor_id, reason) values (p_prof, p_status)
    on conflict (professor_id, academic_year) do update set reason = excluded.reason;
  end if;

  -- منع تسجيل الدخول أو إعادته
  if v_user is not null then
    update auth.users
       set banned_until = case when p_status is null then null else '2100-01-01 00:00:00+00'::timestamptz end
     where id = v_user;
  end if;
end; $$;

-- 6) قائمة الأساتذة في هذه الحالة (للمسؤولين فقط)
create or replace function public.pl_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not pl_is_official() then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
            'id', id, 'last_name', last_name, 'first_name', first_name, 'rank', rank,
            'username', username, 'leave_status', leave_status, 'leave_since', leave_since)
          order by last_name, first_name)
     from professors where leave_status is not null), '[]'::jsonb);
end; $$;

-- 7) هل صاحب الجلسة أستاذ في هذه الحالة؟ (لإخراجه فورا إن كانت جلسته مفتوحة)
create or replace function public.pl_am_i_on_leave() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from professors where user_id = auth.uid() and leave_status is not null)
$$;

revoke all on function public.pl_is_official(), public.pl_set_leave(uuid, text), public.pl_list(), public.pl_am_i_on_leave() from public, anon;
grant execute on function public.pl_set_leave(uuid, text), public.pl_list(), public.pl_am_i_on_leave() to authenticated;

-- 8) الأستاذان: عياش حمزة، عطوي مريم → استيداع
update public.professors
   set leave_status = 'استيداع', leave_since = now()
 where ((trim(last_name) = 'عياش' and trim(first_name) = 'حمزة')
     or (trim(last_name) = 'عطوي' and trim(first_name) = 'مريم'))
   and leave_status is null;

insert into public.thesis_proposal_exempt (professor_id, reason)
select id, 'استيداع' from public.professors where leave_status = 'استيداع'
on conflict (professor_id, academic_year) do update set reason = excluded.reason;

update auth.users u set banned_until = '2100-01-01 00:00:00+00'::timestamptz
  from public.professors p
 where p.user_id = u.id and p.leave_status is not null;

-- للتحقق: يجب أن يظهر اسمان
select 'في حالة استيداع: ' || trim(last_name || ' ' || first_name)
       || case when u.banned_until is not null then ' — الدخول ممنوع' else ' — ⚠ الدخول غير ممنوع' end as status
  from public.professors p left join auth.users u on u.id = p.user_id
 where p.leave_status is not null;
