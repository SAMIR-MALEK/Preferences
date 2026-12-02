-- ═══════════════════════════════════════════════════════════════════════════
-- ترشح الطلبة لعضوية المجالس التأديبية (القرار 371 المؤرخ في 11 جوان 2014، المادة 6:
-- عضو دائم وعضو إضافي «يتم انتخابهما من طرف ومن بين طلبة الهيئة المعنية»).
--   • المجالس: مجلس الكلية (كل الطلبة)، ومجلس قسم الطالب.
--     أولى ليسانس ← قسم القانون العام، ثانية ليسانس ← قسم القانون الخاص، وغيرهما حسب التخصص.
--   • الترشح من فضاء الطالب، مؤكدا بكلمة سر Moodle الخاصة به، مع هاتف إلزامي.
--   • التصويت خارج المنصة. الإدارة تفتح وتغلق وتحدد الأجل وترى القائمة.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.dc_settings (
  academic_year text primary key,
  open          boolean not null default false,
  deadline      date,                                   -- آخر يوم (بتوقيت الجزائر)
  updated_at    timestamptz not null default now()
);
insert into public.dc_settings (academic_year, open, deadline) values ('2026-2027', false, '2026-12-06')
on conflict (academic_year) do nothing;

create table if not exists public.dc_student_nominations (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null,
  council       text not null check (council in ('كلية', 'عام', 'خاص')),
  phone         text not null,
  academic_year text not null default '2026-2027',
  created_at    timestamptz not null default now(),
  unique (student_id, council, academic_year)
);

alter table public.dc_settings            enable row level security;
alter table public.dc_student_nominations enable row level security;
revoke all on public.dc_settings, public.dc_student_nominations from anon, authenticated;

create or replace function public.dc_year() returns text language sql immutable as $$ select '2026-2027'::text $$;

create or replace function public.dc_norm(t text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(translate(coalesce(t, ''), 'أإآ', 'ااا'), '(^|\s)ال', '\1', 'g'), '\s+', ' ', 'g'));
$$;

-- قسم الطالب: أولى ليسانس للعام، ثانية ليسانس للخاص، وإلا قسم مستواه
create or replace function public.dc_student_dept(p_student uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when dc_norm(s.specialite) = dc_norm('أولى ليسانس')  then 'عام'
    when dc_norm(s.specialite) = dc_norm('ثانية ليسانس') then 'خاص'
    else (select l.department from levels l
           where dc_norm(l.name_ar) = dc_norm(s.specialite) and l.department in ('عام', 'خاص') limit 1)
  end
  from students s where s.id = p_student;
$$;

create or replace function public.dc_is_open() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select open and (deadline is null or (now() at time zone 'Africa/Algiers')::date <= deadline)
                     from dc_settings where academic_year = dc_year()), false);
$$;

-- الطالب: حالة الترشح
create or replace function public.dc_student_view(p_bac text, p_year int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s uuid; c dc_settings;
begin
  select * into c from dc_settings where academic_year = dc_year();
  select id into v_s from students where trim(mat_bac) = trim(coalesce(p_bac, '')) and annee_bac = p_year limit 1;
  if v_s is null or lower(coalesce((select sit_ins from students where id = v_s), '')) not like 'valid%' then
    return jsonb_build_object('visible', false);
  end if;
  return jsonb_build_object(
    'visible', coalesce(c.open, false) or exists (select 1 from dc_student_nominations where student_id = v_s and academic_year = dc_year()),
    'open', dc_is_open(), 'deadline', c.deadline,
    'dept', dc_student_dept(v_s),
    'phone', (select phone from students where id = v_s),
    'nominations', coalesce((select jsonb_agg(jsonb_build_object('council', council, 'created_at', created_at, 'phone', phone) order by created_at)
                    from dc_student_nominations where student_id = v_s and academic_year = dc_year()), '[]'::jsonb));
end; $$;

-- تحقق كلمة سر Moodle للطالب نفسه (مع حد المحاولات المشترك)
create or replace function public.dc_check_pw(p_student uuid, p_pw text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_ip text := moodle_client_ip();
begin
  if moodle_is_limited(v_ip) then raise exception 'محاولات كثيرة. أعد المحاولة بعد قليل.'; end if;
  if exists (select 1 from student_moodle_accounts where student_id = p_student and moodle_password = coalesce(p_pw, '')) then
    return true;
  end if;
  insert into moodle_access_log (student_id, action, ip) values (p_student, 'fail', v_ip);
  return false;
end; $$;

-- الترشح: p_councils من {'كلية', 'عام', 'خاص'} — القسم يجب أن يكون قسم الطالب
create or replace function public.dc_student_nominate(p_bac text, p_year int, p_pw text, p_councils text[], p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_s uuid; v_dept text; v_phone text; c text;
begin
  if not dc_is_open() then return jsonb_build_object('status', 'closed'); end if;
  select id into v_s from students where trim(mat_bac) = trim(coalesce(p_bac, '')) and annee_bac = p_year limit 1;
  if v_s is null or lower(coalesce((select sit_ins from students where id = v_s), '')) not like 'valid%' then
    return jsonb_build_object('status', 'not_eligible');
  end if;
  if not dc_check_pw(v_s, p_pw) then return jsonb_build_object('status', 'bad_password'); end if;
  v_phone := gr_norm_phone(p_phone);
  v_dept := dc_student_dept(v_s);
  if coalesce(array_length(p_councils, 1), 0) = 0 then return jsonb_build_object('status', 'none'); end if;
  foreach c in array p_councils loop          -- التحقق من الكل أولا، ثم التسجيل
    if c <> 'كلية' and c is distinct from v_dept then return jsonb_build_object('status', 'wrong_dept'); end if;
  end loop;
  foreach c in array p_councils loop
    insert into dc_student_nominations (student_id, council, phone) values (v_s, c, v_phone)
    on conflict (student_id, council, academic_year) do nothing;
  end loop;
  update students set phone = v_phone where id = v_s and coalesce(phone, '') <> v_phone;
  return jsonb_build_object('status', 'ok');
end; $$;

-- سحب الترشح قبل الأجل
create or replace function public.dc_student_withdraw(p_bac text, p_year int, p_pw text, p_council text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_s uuid;
begin
  if not dc_is_open() then return jsonb_build_object('status', 'closed'); end if;
  select id into v_s from students where trim(mat_bac) = trim(coalesce(p_bac, '')) and annee_bac = p_year limit 1;
  if v_s is null then return jsonb_build_object('status', 'not_eligible'); end if;
  if not dc_check_pw(v_s, p_pw) then return jsonb_build_object('status', 'bad_password'); end if;
  delete from dc_student_nominations where student_id = v_s and council = p_council and academic_year = dc_year();
  return jsonb_build_object('status', 'ok');
end; $$;

-- الإدارة ورئيسا القسمين
create or replace function public.dc_can_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and coalesce(is_active, true)
                   and role in ('super_admin', 'admin', 'dept_head'));
$$;

create or replace function public.dc_admin_get() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not dc_can_admin() then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) from dc_settings s where academic_year = dc_year()),
    'open_now', dc_is_open(),
    'list', coalesce((select jsonb_agg(jsonb_build_object(
        'id', n.id, 'council', n.council, 'phone', n.phone, 'created_at', n.created_at,
        'name', trim(coalesce(s.last_name, '') || ' ' || coalesce(s.first_name, '')),
        'level', s.specialite, 'section', s.section, 'group', s.groupe, 'mat', s.mat_etudiant)
        order by n.council, s.last_name, s.first_name)
      from dc_student_nominations n join students s on s.id = n.student_id
     where n.academic_year = dc_year()), '[]'::jsonb));
end; $$;

create or replace function public.dc_admin_set(p_open boolean, p_deadline date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid() and coalesce(is_active, true) and role in ('super_admin', 'admin')) then
    raise exception 'فتح الترشح وغلقه من صلاحية الإدارة';
  end if;
  insert into dc_settings (academic_year, open, deadline, updated_at) values (dc_year(), p_open, p_deadline, now())
  on conflict (academic_year) do update set open = excluded.open, deadline = excluded.deadline, updated_at = now();
end; $$;

revoke all on function public.dc_year(), public.dc_norm(text), public.dc_student_dept(uuid), public.dc_is_open(),
  public.dc_check_pw(uuid, text), public.dc_can_admin(), public.dc_student_view(text, integer),
  public.dc_student_nominate(text, integer, text, text[], text), public.dc_student_withdraw(text, integer, text, text),
  public.dc_admin_get(), public.dc_admin_set(boolean, date) from public, anon, authenticated;
grant execute on function public.dc_student_view(text, integer), public.dc_student_nominate(text, integer, text, text[], text),
  public.dc_student_withdraw(text, integer, text, text) to anon, authenticated;
grant execute on function public.dc_admin_get(), public.dc_admin_set(boolean, date) to authenticated;

-- تحقق: كم طالبا لكل قسم، وكم طالبا لم يُعرف قسمه (يجب أن يكون 0 أو قريبا منه)
select 'student_disciplinary ok' as status,
  count(*) filter (where dc_student_dept(id) = 'عام')  as dept_public,
  count(*) filter (where dc_student_dept(id) = 'خاص')  as dept_private,
  count(*) filter (where dc_student_dept(id) is null) as unknown_dept,
  string_agg(distinct specialite, ' | ') filter (where dc_student_dept(id) is null) as unknown_specialities
from students where lower(coalesce(sit_ins, '')) like 'valid%';
