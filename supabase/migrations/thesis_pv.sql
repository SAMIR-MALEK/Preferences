-- ═══════════════════════════════════════════════════════════════════════════
-- محضر دراسة عناوين المذكرات (فريق التكوين) ← تأكيد ← مصادقة اللجنة العلمية ← قرار رئيس القسم
--   1) مسؤول التخصص: لكل عنوان (مقبول / مقبول بتعديل / مرفوض) + المحضر الممضى PDF، ثم الإرسال.
--   2) مسؤول الشعبة يؤكد المحضر، وإن لم يفعل يكفي مسؤول الميدان.
--   3) اللجنة العلمية للقسم: ترى فقط التخصصات المؤكَّد محضرها (العناوين المقبولة بصيغتها النهائية + المحضر)،
--      وتصادق على عناوين التخصص كاملة بزر واحد. يُعتبر التخصص مصادقا عليه بمصادقة رئيس اللجنة،
--      أو بمصادقة كل الأعضاء.
--   4) رئيس القسم: القرار. عندها فقط تصبح العناوين «مقبولة» (بالصيغة المعدلة) أو «مرفوضة».
-- لا يغيّر أي بيانات قائمة. يضيف عمودا واحدا: thesis_proposals.title_original (الصيغة الأصلية قبل التعديل).
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.thesis_proposals add column if not exists title_original text;

create table if not exists public.thesis_pv (
  spec_id        text not null,
  academic_year  text not null default '2026-2027',
  status         text not null default 'draft' check (status in ('draft', 'submitted', 'confirmed', 'decided')),
  pdf_path       text,
  submitted_by   uuid, submitted_at timestamptz,
  confirmed_by   uuid, confirmed_role text, confirmed_at timestamptz,
  decided_by     uuid, decided_at timestamptz,
  primary key (spec_id, academic_year)
);

create table if not exists public.thesis_pv_items (
  proposal_id uuid primary key,
  spec_id     text not null,
  decision    text not null default 'accepted' check (decision in ('accepted', 'modified', 'rejected')),
  new_title   text,
  reason      text,
  updated_at  timestamptz not null default now()
);

create table if not exists public.thesis_pv_approvals (
  spec_id       text not null,
  academic_year text not null default '2026-2027',
  member_id     uuid not null,
  approved_at   timestamptz not null default now(),
  primary key (spec_id, academic_year, member_id)
);

alter table public.thesis_pv enable row level security;
alter table public.thesis_pv_items enable row level security;
alter table public.thesis_pv_approvals enable row level security;
revoke all on public.thesis_pv, public.thesis_pv_items, public.thesis_pv_approvals from anon, authenticated;

-- ── أدوات ───────────────────────────────────────────────────────────────────
-- آخر أجل لصبّ المحاضر وتأكيدها (نفس أجل دراسة العناوين: 15/12/2026 على 12:00)
create or replace function public.pv_open() returns boolean language sql stable as $$
  select now() < tfo_deadline()
$$;
-- المصادقة يوم انعقاد اللجنة العلمية (16/12/2026) فما بعده
create or replace function public.pv_approve_from() returns timestamptz language sql immutable as $$
  select '2026-12-16 00:00:00+01'::timestamptz
$$;

create or replace function public.pv_spec_dept(p_spec text) returns text
language sql stable security definer set search_path = public as $$
  select department from levels where id::text = p_spec
$$;

create or replace function public.pv_name(p_prof uuid) returns text
language sql stable security definer set search_path = public as $$
  select trim(coalesce(last_name, '') || ' ' || coalesce(first_name, '')) from professors where id = p_prof
$$;

-- عناوين تخصص المرسلة مع قرار الفريق
create or replace function public.pv_titles(p_spec text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'title', coalesce(p.title_original, p.title_ar), 'prof', pv_name(p.professor_id),
           'decision', coalesce(i.decision, 'accepted'), 'new_title', i.new_title, 'reason', i.reason)
           order by pr.last_name, pr.first_name, p.proposal_order, p.title_ar), '[]'::jsonb)
    from thesis_proposals p
    left join professors pr on pr.id = p.professor_id
    left join thesis_pv_items i on i.proposal_id = p.id
   where coalesce(p.level_id::text, p.speciality::text) = p_spec
     and (p.academic_year = tc_year() or p.academic_year is null)
     and p.status in ('مُرسَل', 'مقبول', 'مرفوض')
$$;

-- حالة المحضر
create or replace function public.pv_info(p_spec text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object(
      'status', v.status, 'pdf_path', v.pdf_path, 'submitted_at', v.submitted_at, 'submitted_by', pv_name(v.submitted_by),
      'confirmed_at', v.confirmed_at, 'confirmed_by', pv_name(v.confirmed_by), 'confirmed_role', v.confirmed_role,
      'decided_at', v.decided_at)
    from thesis_pv v where v.spec_id = p_spec and v.academic_year = tc_year()), jsonb_build_object('status', 'draft'))
$$;

-- أعضاء اللجنة العلمية للقسم ومصادقاتهم على تخصص
create or replace function public.pv_approval_info(p_spec text) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (
    select r.professor_id, r.role from professor_roles r
     where r.role in ('sci_head', 'sci_member') and r.speciality = pv_spec_dept(p_spec)
  ), a as (
    select member_id from thesis_pv_approvals where spec_id = p_spec and academic_year = tc_year()
  )
  select jsonb_build_object(
    'members', (select count(*) from m),
    'approved', (select count(*) from m where professor_id in (select member_id from a)),
    'head_approved', exists (select 1 from m where role = 'sci_head' and professor_id in (select member_id from a)),
    'done', exists (select 1 from m where role = 'sci_head' and professor_id in (select member_id from a))
         or ((select count(*) from m) > 0 and not exists (select 1 from m where professor_id not in (select member_id from a))),
    'names', coalesce((select jsonb_agg(pv_name(member_id)) from a), '[]'::jsonb))
$$;

-- من يطّلع على المحضر (ملف PDF): مسؤولو التخصص/الشعبة/الميدان، أعضاء لجنة القسم، رئيس القسم والإدارة
create or replace function public.pv_can_read(p_spec text) returns boolean
language sql stable security definer set search_path = public as $$
  select tfo_can(p_spec, 'spec_head') or tfo_can(p_spec, 'branch_head') or tfo_can(p_spec, 'field_head')
      or coalesce(tc_member_dept() = pv_spec_dept(p_spec), false)
      or coalesce(tc_can_manage(pv_spec_dept(p_spec)), false)
      or exists (select 1 from professor_roles r where r.professor_id = tc_me() and r.role in ('dean', 'vice_dean'))
$$;

-- من يرفع ملف المحضر: مسؤول التخصص، والمحضر لم يُرسل، وقبل الأجل
create or replace function public.pv_can_upload(p_spec text) returns boolean
language sql stable security definer set search_path = public as $$
  select tfo_can(p_spec, 'spec_head') and pv_open() and pv_info(p_spec)->>'status' = 'draft'
$$;

-- ═══ مسؤول التخصص / الشعبة / الميدان ══════════════════════════════════════
create or replace function public.pv_view() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when tc_me() is null then null else jsonb_build_object(
    'open', pv_open(),
    'specs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'spec_id', s.spec_id, 'spec_name', s.spec_name, 'department', s.department,
               'is_spec_head', tfo_can(s.spec_id, 'spec_head'),
               'can_confirm', tfo_can(s.spec_id, 'branch_head') or tfo_can(s.spec_id, 'field_head'),
               'pv', pv_info(s.spec_id), 'titles', pv_titles(s.spec_id))
             order by s.department, s.spec_name)
        from tfo_specs() s
       where tfo_can(s.spec_id, 'spec_head') or tfo_can(s.spec_id, 'branch_head') or tfo_can(s.spec_id, 'field_head')), '[]'::jsonb)
  ) end
$$;

-- قرار الفريق في عنوان (مسؤول التخصص، والمحضر لم يُرسل بعد)
create or replace function public.pv_item_set(p_proposal uuid, p_decision text, p_new_title text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_spec text;
begin
  select coalesce(level_id::text, speciality::text) into v_spec from thesis_proposals where id = p_proposal;
  if v_spec is null then raise exception 'العنوان غير موجود'; end if;
  if not tfo_can(v_spec, 'spec_head') then raise exception 'هذا التخصص ليس من مسؤوليتك'; end if;
  if not pv_open() then raise exception 'انتهى أجل صبّ المحاضر'; end if;
  if pv_info(v_spec)->>'status' <> 'draft' then raise exception 'أُرسل المحضر، لا يمكن تعديله'; end if;
  if p_decision not in ('accepted', 'modified', 'rejected') then raise exception 'قرار غير صحيح'; end if;
  if p_decision = 'modified' and nullif(trim(coalesce(p_new_title, '')), '') is null then raise exception 'اكتب الصيغة الجديدة للعنوان'; end if;
  if p_decision = 'rejected' and nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'اكتب سبب الرفض'; end if;
  if p_decision = 'accepted' then delete from thesis_pv_items where proposal_id = p_proposal; return; end if;
  insert into thesis_pv_items (proposal_id, spec_id, decision, new_title, reason, updated_at)
  values (p_proposal, v_spec, p_decision,
          case when p_decision = 'modified' then trim(p_new_title) end,
          nullif(trim(coalesce(p_reason, '')), ''), now())
  on conflict (proposal_id) do update set decision = excluded.decision, new_title = excluded.new_title,
                                          reason = excluded.reason, updated_at = now();
end; $$;

-- ملف المحضر (بعد رفعه إلى التخزين)
create or replace function public.pv_set_pdf(p_spec text, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tfo_can(p_spec, 'spec_head') then raise exception 'هذا التخصص ليس من مسؤوليتك'; end if;
  if not pv_open() then raise exception 'انتهى أجل صبّ المحاضر'; end if;
  if pv_info(p_spec)->>'status' <> 'draft' then raise exception 'أُرسل المحضر، لا يمكن تعديله'; end if;
  if p_path is null or p_path not like p_spec || '/%' then raise exception 'ملف غير صحيح'; end if;
  insert into thesis_pv (spec_id, academic_year, status, pdf_path) values (p_spec, tc_year(), 'draft', p_path)
  on conflict (spec_id, academic_year) do update set pdf_path = excluded.pdf_path;
end; $$;

-- إرسال المحضر للتأكيد / سحب الإرسال قبل التأكيد
create or replace function public.pv_submit(p_spec text, p_submit boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if not tfo_can(p_spec, 'spec_head') then raise exception 'هذا التخصص ليس من مسؤوليتك'; end if;
  if not pv_open() then raise exception 'انتهى أجل صبّ المحاضر'; end if;
  select * into v from thesis_pv where spec_id = p_spec and academic_year = tc_year();
  if p_submit then
    if not found or v.pdf_path is null then raise exception 'ارفع المحضر الممضى (PDF) قبل الإرسال'; end if;
    if v.status <> 'draft' then raise exception 'أُرسل المحضر من قبل'; end if;
    update thesis_pv set status = 'submitted', submitted_by = tc_me(), submitted_at = now()
     where spec_id = p_spec and academic_year = tc_year();
  else
    if not found or v.status <> 'submitted' then raise exception 'لا يمكن سحب محضر أُكّد أو لم يُرسل'; end if;
    update thesis_pv set status = 'draft', submitted_by = null, submitted_at = null
     where spec_id = p_spec and academic_year = tc_year();
  end if;
end; $$;

-- تأكيد المحضر: مسؤول الشعبة، أو مسؤول الميدان
create or replace function public.pv_confirm(p_spec text) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  v_role := case when tfo_can(p_spec, 'branch_head') then 'branch_head'
                 when tfo_can(p_spec, 'field_head') then 'field_head' end;
  if v_role is null then raise exception 'التأكيد لمسؤول الشعبة أو مسؤول الميدان'; end if;
  if not pv_open() then raise exception 'انتهى أجل تأكيد المحاضر'; end if;
  update thesis_pv set status = 'confirmed', confirmed_by = tc_me(), confirmed_role = v_role, confirmed_at = now()
   where spec_id = p_spec and academic_year = tc_year() and status = 'submitted';
  if not found then raise exception 'المحضر غير مرسل، أو أُكّد من قبل'; end if;
end; $$;

-- ═══ اللجنة العلمية ═════════════════════════════════════════════════════════
create or replace function public.pv_committee_view() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when tc_member_dept() is null then null else jsonb_build_object(
    'department', tc_member_dept(),
    'approve_open', now() >= pv_approve_from(),
    'specs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'spec_id', v.spec_id, 'spec_name', l.name_ar, 'pdf_path', v.pdf_path, 'status', v.status,
               'confirmed_by', pv_name(v.confirmed_by), 'confirmed_role', v.confirmed_role,
               'my_approved', exists (select 1 from thesis_pv_approvals a where a.spec_id = v.spec_id
                                       and a.academic_year = tc_year() and a.member_id = tc_me()),
               'approval', pv_approval_info(v.spec_id),
               'titles', (select coalesce(jsonb_agg(jsonb_build_object(
                             'title', coalesce(t->>'new_title', t->>'title'), 'prof', t->>'prof',
                             'modified', t->>'decision' = 'modified') ), '[]'::jsonb)
                            from jsonb_array_elements(pv_titles(v.spec_id)) t
                           where t->>'decision' <> 'rejected'))
             order by l.name_ar)
        from thesis_pv v join levels l on l.id::text = v.spec_id
       where v.academic_year = tc_year() and v.status in ('confirmed', 'decided')
         and l.department = tc_member_dept()), '[]'::jsonb)
  ) end
$$;

create or replace function public.pv_approve(p_spec text, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if tc_member_dept() is null or tc_member_dept() is distinct from pv_spec_dept(p_spec) then
    raise exception 'هذه الخدمة لأعضاء اللجنة العلمية للقسم';
  end if;
  if now() < pv_approve_from() then raise exception 'المصادقة يوم انعقاد اللجنة العلمية'; end if;
  if pv_info(p_spec)->>'status' <> 'confirmed' then raise exception 'المحضر غير مؤكد، أو اتُّخذ القرار'; end if;
  if p_ok then
    insert into thesis_pv_approvals (spec_id, academic_year, member_id) values (p_spec, tc_year(), tc_me())
    on conflict do nothing;
  else
    delete from thesis_pv_approvals where spec_id = p_spec and academic_year = tc_year() and member_id = tc_me();
  end if;
end; $$;

-- ═══ رئيس القسم والإدارة ═══════════════════════════════════════════════════
create or replace function public.pv_admin_view(p_dept text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'spec_id', s.spec_id, 'spec_name', s.spec_name, 'n', s.n,
             'pv', pv_info(s.spec_id), 'approval', pv_approval_info(s.spec_id),
             'rejected', (select count(*) from jsonb_array_elements(pv_titles(s.spec_id)) t where t->>'decision' = 'rejected'),
             'modified', (select count(*) from jsonb_array_elements(pv_titles(s.spec_id)) t where t->>'decision' = 'modified'))
           order by s.spec_name)
      from tfo_specs() s where s.department = p_dept), '[]'::jsonb);
end; $$;

-- قرار رئيس القسم: لكل تخصص مصادق عليه، تُطبَّق نتيجة المحضر
create or replace function public.pv_decide(p_dept text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; v_specs int := 0; v_acc int := 0; v_rej int := 0; n int;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  for s in select v.spec_id from thesis_pv v join levels l on l.id::text = v.spec_id
            where v.academic_year = tc_year() and v.status = 'confirmed' and l.department = p_dept
              and (pv_approval_info(v.spec_id)->>'done')::boolean
  loop
    -- المرفوض
    update thesis_proposals p set status = 'مرفوض', official_no = null, decided_at = now(), decided_by = auth.uid()
      from thesis_pv_items i
     where i.proposal_id = p.id and i.decision = 'rejected'
       and coalesce(p.level_id::text, p.speciality::text) = s.spec_id;
    get diagnostics n = row_count; v_rej := v_rej + n;
    -- المقبول بتعديل: تُحفظ الصيغة الأصلية
    update thesis_proposals p set title_original = coalesce(p.title_original, p.title_ar), title_ar = i.new_title,
           status = 'مقبول', decided_at = now(), decided_by = auth.uid()
      from thesis_pv_items i
     where i.proposal_id = p.id and i.decision = 'modified'
       and coalesce(p.level_id::text, p.speciality::text) = s.spec_id;
    get diagnostics n = row_count; v_acc := v_acc + n;
    -- الباقي مقبول
    update thesis_proposals p set status = 'مقبول', decided_at = now(), decided_by = auth.uid()
     where coalesce(p.level_id::text, p.speciality::text) = s.spec_id
       and (p.academic_year = tc_year() or p.academic_year is null)
       and p.status in ('مُرسَل', 'مقبول', 'مرفوض')
       and not exists (select 1 from thesis_pv_items i where i.proposal_id = p.id);
    get diagnostics n = row_count; v_acc := v_acc + n;
    update thesis_pv set status = 'decided', decided_by = auth.uid(), decided_at = now()
     where spec_id = s.spec_id and academic_year = tc_year();
    v_specs := v_specs + 1;
  end loop;
  if v_specs = 0 then raise exception 'لا يوجد تخصص مصادق عليه من اللجنة العلمية بعد'; end if;
  return jsonb_build_object('specs', v_specs, 'accepted', v_acc, 'rejected', v_rej);
end; $$;

-- ═══ تخزين ملفات المحاضر (خاص، روابط مؤقتة فقط) ══════════════════════════
insert into storage.buckets (id, name, public) values ('thesis-pv', 'thesis-pv', false)
on conflict (id) do nothing;

drop policy if exists "thesis_pv_upload" on storage.objects;
create policy "thesis_pv_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'thesis-pv' and public.pv_can_upload((storage.foldername(name))[1]));
drop policy if exists "thesis_pv_read" on storage.objects;
create policy "thesis_pv_read" on storage.objects for select to authenticated
  using (bucket_id = 'thesis-pv' and public.pv_can_read((storage.foldername(name))[1]));

-- ═══ الصلاحيات ═════════════════════════════════════════════════════════════
revoke all on function public.pv_spec_dept(text), public.pv_name(uuid), public.pv_titles(text), public.pv_info(text),
  public.pv_approval_info(text) from public, anon, authenticated;
revoke all on function public.pv_view(), public.pv_item_set(uuid, text, text, text), public.pv_set_pdf(text, text),
  public.pv_submit(text, boolean), public.pv_confirm(text), public.pv_committee_view(), public.pv_approve(text, boolean),
  public.pv_admin_view(text), public.pv_decide(text), public.pv_can_read(text), public.pv_can_upload(text) from public, anon;
grant execute on function public.pv_view(), public.pv_item_set(uuid, text, text, text), public.pv_set_pdf(text, text),
  public.pv_submit(text, boolean), public.pv_confirm(text), public.pv_committee_view(), public.pv_approve(text, boolean),
  public.pv_admin_view(text), public.pv_decide(text), public.pv_can_read(text), public.pv_can_upload(text) to authenticated;

select 'thesis_pv ok — صبّ المحاضر ' || case when pv_open() then 'مفتوح إلى 15/12 على 12:00' else 'مغلق' end as status;
