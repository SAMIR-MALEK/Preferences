-- ═══════════════════════════════════════════════════════════════════════════
-- رأي مسؤولي الميدان والشعبة والتخصصات في عناوين المذكرات (قبل اللجنة العلمية)
--   • مسؤول التخصص: عناوين تخصصه فقط. مسؤول الميدان ومسؤول الشعبة: كل التخصصات.
--   • رأي واحد (نص حر) لكل تخصص، قابل للتعديل إلى غاية الأجل: الثلاثاء 08/12/2026 على 12:00.
--   • العناوين تُعرض بأسماء الأساتذة، مع قائمة الأساتذة الذين لم يرسلوا عناوينهم
--     (دون المعفيين: الأساتذة في حالة استيداع).
--   • الآراء يراها فقط: رئيسا القسمين (كلٌّ قسمه)، نائب العميد والعميد (والمشرف العام).
--     لا يراها أصحاب العناوين ولا بقية الأساتذة.
-- لا يغيّر أي عنوان ولا أي جدول قائم.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.thesis_field_opinions (
  spec_id       text not null,                                   -- levels.id (ماستر 2)
  role          text not null check (role in ('field_head', 'branch_head', 'spec_head')),
  professor_id  uuid not null,
  academic_year text not null default '2026-2027',
  opinion       text not null,
  updated_at    timestamptz not null default now(),
  primary key (spec_id, role, professor_id, academic_year)
);
alter table public.thesis_field_opinions enable row level security;
revoke all on public.thesis_field_opinions from anon, authenticated;

-- الأساتذة المعفيون من اقتراح العناوين (استيداع...)
create table if not exists public.thesis_proposal_exempt (
  professor_id  uuid not null,
  academic_year text not null default '2026-2027',
  reason        text,
  primary key (professor_id, academic_year)
);
alter table public.thesis_proposal_exempt enable row level security;
revoke all on public.thesis_proposal_exempt from anon, authenticated;

insert into public.thesis_proposal_exempt (professor_id, reason)
select id, 'استيداع' from public.professors
 where (trim(last_name) = 'عياش' and trim(first_name) = 'حمزة')
    or (trim(last_name) = 'عطوي' and trim(first_name) = 'مريم')
on conflict do nothing;

-- الأجل
create or replace function public.tfo_deadline() returns timestamptz language sql immutable as $$
  select '2026-12-08 12:00:00+01'::timestamptz
$$;

-- الاسم المعتمد للتخصص (كما في صفحة الهيكل)
create or replace function public.tfo_spec_norm(t text) returns text language sql immutable as $$
  select case trim(coalesce(t, ''))
           when 'قانون التهيئة والتعمير' then 'قانون عقاري'
           when 'قانون الأعمال' then 'قانون أعمال'
           else trim(coalesce(t, '')) end
$$;

-- التخصصات التي لها عناوين مرسلة
create or replace function public.tfo_specs()
returns table (spec_id text, spec_name text, department text, speciality text, n int)
language sql stable security definer set search_path = public as $$
  select l.id::text, l.name_ar, l.department, tfo_spec_norm(l.speciality), count(*)::int
    from thesis_proposals p
    join levels l on l.id::text = coalesce(p.level_id::text, p.speciality::text)
   where (p.academic_year = tc_year() or p.academic_year is null)
     and p.status in ('مُرسَل', 'مقبول')
   group by l.id, l.name_ar, l.department, l.speciality
$$;

-- عناوين تخصص مع اسم الأستاذ
create or replace function public.tfo_titles(p_spec text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('title', p.title_ar,
           'prof', trim(coalesce(pr.last_name, '') || ' ' || coalesce(pr.first_name, '')))
           order by pr.last_name, pr.first_name, p.proposal_order, p.title_ar), '[]'::jsonb)
    from thesis_proposals p
    left join professors pr on pr.id = p.professor_id
   where coalesce(p.level_id::text, p.speciality::text) = p_spec
     and (p.academic_year = tc_year() or p.academic_year is null)
     and p.status in ('مُرسَل', 'مقبول')
$$;

-- الأساتذة الدائمون الذين لم يرسلوا أي عنوان (دون المتعاقدين والمعفيين)
create or replace function public.tfo_not_sent() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(trim(coalesce(pr.last_name, '') || ' ' || coalesce(pr.first_name, ''))
           order by pr.last_name, pr.first_name), '[]'::jsonb)
    from professors pr
   where pr.rank in ('أستاذ التعليم العالي', 'أستاذ محاضر - أ', 'أستاذ محاضر - ب', 'أستاذ مساعد - أ', 'أستاذ مساعد - ب')
     and upper(coalesce(pr.username, '')) not like 'V%'
     and not exists (select 1 from thesis_proposal_exempt e where e.professor_id = pr.id and e.academic_year = tc_year())
     and not exists (select 1 from thesis_proposals p where p.professor_id = pr.id
                       and (p.academic_year = tc_year() or p.academic_year is null)
                       and p.status in ('مُرسَل', 'مقبول', 'مرفوض'))
$$;

-- هل لي هذا الدور على هذا التخصص؟
create or replace function public.tfo_can(p_spec text, p_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from professor_roles r
     where r.professor_id = tc_me() and r.role = p_role
       and (r.role in ('field_head', 'branch_head')
            or (r.role = 'spec_head' and tfo_spec_norm(r.speciality) =
                  (select tfo_spec_norm(l.speciality) from levels l where l.id::text = p_spec))))
$$;

-- ═══ جهة المسؤول (يبدي رأيه) ═════════════════════════════════════════════
create or replace function public.tfo_my_view() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when tc_me() is null then null else jsonb_build_object(
    'deadline', tfo_deadline(),
    'open', now() < tfo_deadline(),
    'not_sent', tfo_not_sent(),
    'specs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'spec_id', s.spec_id, 'spec_name', s.spec_name, 'department', s.department, 'n', s.n,
               'roles', (select jsonb_agg(x.role order by x.role) from (values ('field_head'), ('branch_head'), ('spec_head')) x(role)
                          where tfo_can(s.spec_id, x.role)),
               'opinions', coalesce((select jsonb_object_agg(o.role, o.opinion) from thesis_field_opinions o
                          where o.spec_id = s.spec_id and o.professor_id = tc_me() and o.academic_year = tc_year()), '{}'::jsonb),
               'titles', tfo_titles(s.spec_id))
             order by s.department, s.spec_name)
        from tfo_specs() s
       where tfo_can(s.spec_id, 'field_head') or tfo_can(s.spec_id, 'branch_head') or tfo_can(s.spec_id, 'spec_head')), '[]'::jsonb)
  ) end
$$;

create or replace function public.tfo_save(p_spec text, p_role text, p_opinion text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := tc_me();
begin
  if v_me is null or not tfo_can(p_spec, p_role) then raise exception 'غير مصرح'; end if;
  if now() >= tfo_deadline() then raise exception 'انتهى أجل إبداء الرأي (الثلاثاء 08 ديسمبر على 12:00)'; end if;
  if length(coalesce(p_opinion, '')) > 4000 then raise exception 'الرأي طويل جدا (4000 حرف على الأكثر)'; end if;
  if nullif(trim(coalesce(p_opinion, '')), '') is null then
    delete from thesis_field_opinions
     where spec_id = p_spec and role = p_role and professor_id = v_me and academic_year = tc_year();
    return;
  end if;
  insert into thesis_field_opinions (spec_id, role, professor_id, academic_year, opinion, updated_at)
  values (p_spec, p_role, v_me, tc_year(), trim(p_opinion), now())
  on conflict (spec_id, role, professor_id, academic_year)
  do update set opinion = excluded.opinion, updated_at = now();
end; $$;

-- ═══ جهة الاطلاع: رئيسا القسمين، نائب العميد، العميد ═══════════════════════
create or replace function public.tfo_view_all() returns boolean
language sql stable security definer set search_path = public as $$
  select pc_is_admin()
      or exists (select 1 from professor_roles r where r.professor_id = tc_me() and r.role in ('dean', 'vice_dean'))
$$;

create or replace function public.tfo_admin_view() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_all boolean := tfo_view_all(); v_depts text[];
begin
  v_depts := array(select d from unnest(array['عام', 'خاص']) d where v_all or tc_can_manage(d));
  if coalesce(array_length(v_depts, 1), 0) = 0 then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'deadline', tfo_deadline(),
    'open', now() < tfo_deadline(),
    'not_sent', tfo_not_sent(),
    'specs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'spec_id', s.spec_id, 'spec_name', s.spec_name, 'department', s.department, 'n', s.n,
               -- كل من يُنتظر رأيه في هذا التخصص، مع رأيه إن وُجد
               'holders', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'role', r.role,
                          'name', trim(coalesce(pr.last_name, '') || ' ' || coalesce(pr.first_name, '')),
                          'opinion', o.opinion, 'updated_at', o.updated_at)
                        order by case r.role when 'spec_head' then 1 when 'branch_head' then 2 else 3 end)
                   from professor_roles r
                   join professors pr on pr.id = r.professor_id
                   left join thesis_field_opinions o on o.spec_id = s.spec_id and o.role = r.role
                        and o.professor_id = r.professor_id and o.academic_year = tc_year()
                  where r.role in ('field_head', 'branch_head')
                     or (r.role = 'spec_head' and tfo_spec_norm(r.speciality) = s.speciality)), '[]'::jsonb))
             order by s.department, s.spec_name)
        from tfo_specs() s
       where s.department = any (v_depts)), '[]'::jsonb)
  );
end; $$;

-- الصلاحيات: الدوال المساعدة للاستعمال الداخلي فقط
revoke all on function public.tfo_specs(), public.tfo_titles(text), public.tfo_not_sent(), public.tfo_can(text, text), public.tfo_view_all() from public, anon, authenticated;
revoke all on function public.tfo_my_view(), public.tfo_save(text, text, text), public.tfo_admin_view() from public, anon;
grant execute on function public.tfo_my_view(), public.tfo_save(text, text, text), public.tfo_admin_view() to authenticated;

-- للتحقق: الأستاذان المعفيان كما وُجدا في قاعدة البيانات (يجب أن يظهر اسمان)
select 'معفى: ' || trim(pr.last_name || ' ' || pr.first_name) as status
  from thesis_proposal_exempt e join professors pr on pr.id = e.professor_id
union all
select 'thesis_field_opinions ok';
