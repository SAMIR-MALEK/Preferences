-- لقطة مرجعية من قاعدة البيانات الحقيقية (Supabase) بتاريخ 22/12/2026
-- للمرجع فقط: لا تُشغَّل كما هي. تشمل ما بُني مباشرة في Supabase دون ملفات في المستودع:
-- الامتحانات (exam_*)، محاضر دراسة العناوين (pv_*)، والأمير عبد القادر (الصلاحيات فقط).

-- ═══ columns ═══
-- amir_abdelkader_proposals: id uuid, professor_id uuid, academic_year text, title text, description text, created_at timestamp with time zone, updated_at timestamp with time zone
-- exam_daily_program: id uuid, level_id uuid, section integer, exam_date date, module_id uuid, module_name text, created_at timestamp with time zone
-- exam_exclusions: id uuid, program_id uuid, student_id uuid, confirmed_by uuid, confirmed_at timestamp with time zone
-- exam_level_period: level_id uuid, period_number integer
-- exam_level_period_exceptions: id uuid, level_id uuid, exam_date date, period_number integer
-- exam_period_settings: id boolean, start_date date, end_date date, exclude_field_branch_heads boolean, published boolean, updated_at timestamp with time zone
-- exam_program_supervisors: program_id uuid, professor_id uuid
-- exam_room_supervisors: id uuid, exam_date date, period_number integer, room_id uuid, professor_id uuid, is_leading boolean
-- exam_section_rooms: id uuid, level_id uuid, section integer, room_id uuid
-- exam_student_room: student_id uuid, level_id uuid, section integer, room_id uuid, assigned_at timestamp with time zone
-- exam_supervision_days: id uuid, professor_id uuid, exam_date date, periods ARRAY, is_permanent boolean
-- thesis_pv: spec_id text, academic_year text, status text, pdf_path text, submitted_by uuid, submitted_at timestamp with time zone, confirmed_by uuid, confirmed_role text, confirmed_at timestamp with time zone, decided_by uuid, decided_at timestamp with time zone
-- thesis_pv_approvals: spec_id text, academic_year text, member_id uuid, approved_at timestamp with time zone
-- thesis_pv_items: proposal_id uuid, spec_id text, decision text, new_title text, reason text, updated_at timestamp with time zone
-- thesis_pv_single: academic_year text, pdf_path text, uploaded_by uuid, uploaded_at timestamp with time zone, postponed boolean

-- ═══ rls ═══
-- thesis_pv: true
-- thesis_pv_items: true
-- thesis_pv_approvals: true
-- thesis_pv_single: true
-- amir_abdelkader_proposals: true
-- exam_period_settings: true
-- exam_level_period: true
-- exam_level_period_exceptions: true
-- exam_section_rooms: true
-- exam_student_room: true
-- exam_daily_program: true
-- exam_program_supervisors: true
-- exam_supervision_days: true
-- exam_room_supervisors: true
-- exam_exclusions: true

-- ═══ policy ═══
-- storage.objects : professors_upload_own_diploma: INSERT to {authenticated} using () check (((bucket_id = 'diplomas'::text) AND ((storage.foldername(name))[1] = ( SELECT (professors.id)::text AS id
   FROM professors
  WHERE (professors.user_id = auth.uid())))))
-- storage.objects : attachments_upload: INSERT to {anon,authenticated} using () check (((bucket_id = 'attachments'::text) AND ((storage.foldername(name))[1] = ANY (ARRAY['justifications'::text, 'group-requests'::text]))))
-- storage.objects : professors_view_own_diploma: SELECT to {authenticated} using (((bucket_id = 'diplomas'::text) AND (((storage.foldername(name))[1] = ( SELECT (professors.id)::text AS id
   FROM professors
  WHERE (professors.user_id = auth.uid()))) OR (EXISTS ( SELECT 1
   FROM admins
  WHERE (admins.user_id = auth.uid())))))) check ()
-- storage.objects : professors_delete_own_diploma: DELETE to {authenticated} using (((bucket_id = 'diplomas'::text) AND ((storage.foldername(name))[1] = ( SELECT (professors.id)::text AS id
   FROM professors
  WHERE (professors.user_id = auth.uid()))))) check ()
-- storage.objects : authenticated upload photos: INSERT to {authenticated} using () check (((bucket_id = 'diplomas'::text) AND (name ~~ 'photos/%'::text)))
-- storage.objects : public upload diplomas: INSERT to {public} using () check ((bucket_id = 'diplomas'::text))
-- storage.objects : public upload documents: INSERT to {public} using () check ((bucket_id = 'documents'::text))
-- storage.objects : public read documents: SELECT to {public} using ((bucket_id = 'documents'::text)) check ()
-- storage.objects : public read diplomas: SELECT to {public} using ((bucket_id = 'diplomas'::text)) check ()
-- storage.objects : anon upload diplomas: INSERT to {anon} using () check ((bucket_id = 'diplomas'::text))
-- public.amir_abdelkader_proposals : admin_proposals: SELECT to {public} using (aak_can_view_all()) check ()
-- storage.objects : thesis_pv_upload: INSERT to {authenticated} using () check (((bucket_id = 'thesis-pv'::text) AND pv_can_upload((storage.foldername(name))[1])))
-- storage.objects : thesis_pv_read: SELECT to {authenticated} using (((bucket_id = 'thesis-pv'::text) AND pv_can_read((storage.foldername(name))[1]))) check ()
-- public.amir_abdelkader_proposals : own_select: SELECT to {public} using ((professor_id IN ( SELECT professors.id
   FROM professors
  WHERE (professors.user_id = auth.uid())))) check ()
-- public.amir_abdelkader_proposals : own_insert: INSERT to {public} using () check (((professor_id IN ( SELECT professors.id
   FROM professors
  WHERE (professors.user_id = auth.uid()))) AND aak_eligible() AND (now() < aak_deadline())))
-- public.amir_abdelkader_proposals : own_update: UPDATE to {public} using ((professor_id IN ( SELECT professors.id
   FROM professors
  WHERE (professors.user_id = auth.uid())))) check (((professor_id IN ( SELECT professors.id
   FROM professors
  WHERE (professors.user_id = auth.uid()))) AND aak_eligible() AND (now() < aak_deadline())))
-- public.amir_abdelkader_proposals : own_delete: DELETE to {public} using (((professor_id IN ( SELECT professors.id
   FROM professors
  WHERE (professors.user_id = auth.uid()))) AND (now() < aak_deadline()))) check ()
-- public.exam_period_settings : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_level_period : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_level_period_exceptions : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_section_rooms : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_student_room : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_daily_program : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_program_supervisors : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_exclusions : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_supervision_days : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())
-- public.exam_room_supervisors : admin_all: ALL to {public} using (pc_is_admin()) check (pc_is_admin())

-- ═══ function ═══
CREATE OR REPLACE FUNCTION public.exam_section_count(p_level uuid, p_section integer, p_program uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (select count(*) from students st
           where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
             and st.section = p_section and st.sit_ins = 'Validée')
       - coalesce((select count(*) from exam_exclusions e where e.program_id = p_program), 0)
$function$;

CREATE OR REPLACE FUNCTION public.exam_norm(s text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select btrim(regexp_replace(regexp_replace(coalesce(s, ''), 'ال', '', 'g'), '\s+', ' ', 'g'))
$function$;

CREATE OR REPLACE FUNCTION public.exam_save_program(p_level uuid, p_section integer, p_date date, p_module uuid, p_supervisor_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid;
begin
  if not pc_is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;
  insert into exam_daily_program (level_id, section, exam_date, module_id)
  values (p_level, p_section, p_date, p_module)
  on conflict (level_id, section, exam_date) do update set module_id = excluded.module_id
  returning id into v_id;
  delete from exam_program_supervisors where program_id = v_id;
  insert into exam_program_supervisors (program_id, professor_id)
  select v_id, unnest(coalesce(p_supervisor_ids, '{}'));
  return v_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.exam_day_program(p_date date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', dp.id, 'level_id', dp.level_id, 'level_name', l.name_ar, 'section', dp.section,
           'period_number', coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = p_date),
             (select period_number from exam_level_period lp where lp.level_id = dp.level_id)),
           'module_id', dp.module_id, 'module_name', m.name_ar,
           'supervisors', (select coalesce(jsonb_agg(jsonb_build_object(
                             'professor_id', p.id, 'last_name', p.last_name, 'first_name', p.first_name)), '[]'::jsonb)
                             from exam_program_supervisors ps join professors p on p.id = ps.professor_id
                            where ps.program_id = dp.id))
         order by l.display_order, dp.section), '[]'::jsonb)
    from exam_daily_program dp
    join levels l on l.id = dp.level_id
    left join modules m on m.id = dp.module_id
   where dp.exam_date = p_date
$function$;

CREATE OR REPLACE FUNCTION public.exam_level_sections(p_level uuid)
 RETURNS TABLE(section integer, student_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select st.section, count(*)::int
    from students st
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.sit_ins = 'Validée' and st.section is not null
   group by st.section
   order by st.section
$function$;

CREATE OR REPLACE FUNCTION public.pv_titles(p_spec text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.pv_info(p_spec text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select jsonb_build_object(
      'status', v.status,
      'pdf_path', case when v.status in ('confirmed', 'decided') then pv_single_path() end,
      'submitted_at', v.submitted_at, 'submitted_by', pv_name(v.submitted_by),
      'confirmed_at', v.confirmed_at, 'confirmed_by', pv_name(v.confirmed_by), 'confirmed_role', v.confirmed_role,
      'decided_at', v.decided_at)
    from thesis_pv v where v.spec_id = p_spec and v.academic_year = tc_year()), jsonb_build_object('status', 'draft'))
$function$;

CREATE OR REPLACE FUNCTION public.pv_approval_info(p_spec text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    'closed', now() >= pv_approve_until(),
    'done', exists (select 1 from m where role = 'sci_head' and professor_id in (select member_id from a))
         or ((select count(*) from m) > 0 and not exists (select 1 from m where professor_id not in (select member_id from a))),
    'names', coalesce((select jsonb_agg(pv_name(member_id)) from a), '[]'::jsonb))
$function$;

CREATE OR REPLACE FUNCTION public.pv_view()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.exam_module_supervisors_suggest(p_level uuid, p_section integer, p_module uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'professor_id', p.id, 'last_name', p.last_name, 'first_name', p.first_name)), '[]'::jsonb)
    from assignments a join professors p on p.id = a.professor_id
   where a.level_id = p_level and a.module_id = p_module and a.section_number = p_section
     and a.teaching_type = 'محاضرة' and a.academic_year = '2026-2027' and a.semester = 1
$function$;

CREATE OR REPLACE FUNCTION public.pv_field_open()
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
  select now() < pv_approve_from()
$function$;

CREATE OR REPLACE FUNCTION public.pv_is_field_head()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from professor_roles r where r.professor_id = tc_me() and r.role = 'field_head')
$function$;

CREATE OR REPLACE FUNCTION public.pv_single_path()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select pdf_path from thesis_pv_single where academic_year = tc_year()
$function$;

CREATE OR REPLACE FUNCTION public.pv_can_read(p_spec text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when p_spec = 'field' then
           exists (select 1 from professor_roles r where r.professor_id = tc_me()
                    and r.role in ('field_head', 'branch_head', 'spec_head', 'dean', 'vice_dean'))
           or tc_member_dept() is not null
           or coalesce(tc_can_manage('عام'), false) or coalesce(tc_can_manage('خاص'), false)
         else
           coalesce(tc_can_manage(pv_spec_dept(p_spec)), false)
         end
$function$;

CREATE OR REPLACE FUNCTION public.pv_open()
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
  select now() < tfo_deadline()
$function$;

CREATE OR REPLACE FUNCTION public.pv_approve_from()
 RETURNS timestamp with time zone
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select '2026-12-16 10:00:00+01'::timestamptz
$function$;

CREATE OR REPLACE FUNCTION public.pv_spec_dept(p_spec text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select department from levels where id::text = p_spec
$function$;

CREATE OR REPLACE FUNCTION public.pv_name(p_prof uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select trim(coalesce(last_name, '') || ' ' || coalesce(first_name, '')) from professors where id = p_prof
$function$;

CREATE OR REPLACE FUNCTION public.pv_approve_until()
 RETURNS timestamp with time zone
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select '2026-12-16 17:00:00+01'::timestamptz
$function$;

CREATE OR REPLACE FUNCTION public.exam_remove_program(p_level uuid, p_section integer, p_date date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not pc_is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;
  delete from exam_daily_program where level_id = p_level and section = p_section and exam_date = p_date;
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_approve(p_spec text, p_ok boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tc_member_dept() is null or tc_member_dept() is distinct from pv_spec_dept(p_spec) then
    raise exception 'هذه الخدمة لأعضاء اللجنة العلمية للقسم';
  end if;
  if pv_session_postponed() then raise exception 'تأجلت الجلسة، سيُعلن عن موعد جديد'; end if;
  if now() < pv_approve_from() then raise exception 'المصادقة تفتح الأربعاء 16 ديسمبر على 10:00 صباحا'; end if;
  if now() >= pv_approve_until() then raise exception 'انتهت جلسة المصادقة (17:00)'; end if;
  if pv_info(p_spec)->>'status' <> 'confirmed' then raise exception 'المحضر غير مؤكد، أو اتُّخذ القرار'; end if;
  if p_ok then
    insert into thesis_pv_approvals (spec_id, academic_year, member_id) values (p_spec, tc_year(), tc_me())
    on conflict do nothing;
  else
    delete from thesis_pv_approvals where spec_id = p_spec and academic_year = tc_year() and member_id = tc_me();
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_session_postponed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select postponed from thesis_pv_single where academic_year = tc_year()), false)
$function$;

CREATE OR REPLACE FUNCTION public.pv_committee_view()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when tc_member_dept() is null then null else jsonb_build_object(
    'department', tc_member_dept(),
    'postponed', pv_session_postponed(),
    'approve_open', not pv_session_postponed() and now() >= pv_approve_from() and now() < pv_approve_until(),
    'approve_closed', now() >= pv_approve_until(),
    'specs', case when pv_session_postponed() then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
               'spec_id', v.spec_id, 'spec_name', l.name_ar, 'pdf_path', pv_single_path(),
               'status', v.status,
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
         and l.department = tc_member_dept()), '[]'::jsonb) end
  ) end
$function$;

CREATE OR REPLACE FUNCTION public.pv_set_postponed(p_val boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not pv_is_field_head() then raise exception 'هذا الإجراء لمسؤول الميدان فقط'; end if;
  update thesis_pv_single set postponed = p_val where academic_year = tc_year();
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_item_set(p_proposal uuid, p_decision text, p_new_title text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_submit(p_spec text, p_submit boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_status text;
begin
  if not tfo_can(p_spec, 'spec_head') then raise exception 'هذا التخصص ليس من مسؤوليتك'; end if;
  if not pv_open() then raise exception 'انتهى أجل إرسال القرارات'; end if;
  v_status := pv_info(p_spec)->>'status';
  if p_submit then
    if v_status <> 'draft' then raise exception 'أُرسلت القرارات من قبل'; end if;
    insert into thesis_pv (spec_id, academic_year, status, submitted_by, submitted_at)
    values (p_spec, tc_year(), 'submitted', tc_me(), now())
    on conflict (spec_id, academic_year)
    do update set status = 'submitted', submitted_by = excluded.submitted_by, submitted_at = excluded.submitted_at;
  else
    if v_status <> 'submitted' then raise exception 'لا يمكن السحب بعد رفع المحضر'; end if;
    update thesis_pv set status = 'draft', submitted_by = null, submitted_at = null
     where spec_id = p_spec and academic_year = tc_year();
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_confirm(p_spec text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_role text;
begin
  v_role := case when tfo_can(p_spec, 'branch_head') then 'branch_head'
                 when tfo_can(p_spec, 'field_head') then 'field_head' end;
  if v_role is null then raise exception 'التأكيد لمسؤول الشعبة أو مسؤول الميدان'; end if;
  if not pv_open() then raise exception 'انتهى أجل تأكيد المحاضر'; end if;
  update thesis_pv set status = 'confirmed', confirmed_by = tc_me(), confirmed_role = v_role, confirmed_at = now()
   where spec_id = p_spec and academic_year = tc_year() and status = 'submitted';
  if not found then raise exception 'المحضر غير مرسل، أو أُكّد من قبل'; end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_admin_view(p_dept text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_decide(p_dept text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_can_upload(p_spec text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p_spec = 'field' and pv_is_field_head() and pv_field_open()
$function$;

CREATE OR REPLACE FUNCTION public.pv_set_pdf(p_spec text, p_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not tfo_can(p_spec, 'spec_head') then raise exception 'هذا التخصص ليس من مسؤوليتك'; end if;
  if not pv_open() then raise exception 'انتهى أجل صبّ المحاضر'; end if;
  if pv_info(p_spec)->>'status' <> 'draft' then raise exception 'أُرسل المحضر، لا يمكن تعديله'; end if;
  if p_path is null or p_path not like p_spec || '/%' then raise exception 'ملف غير صحيح'; end if;
  insert into thesis_pv (spec_id, academic_year, status, pdf_path) values (p_spec, tc_year(), 'draft', p_path)
  on conflict (spec_id, academic_year) do update set pdf_path = excluded.pdf_path;
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_field_sign(p_path text, p_specs text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n int;
begin
  if not pv_is_field_head() then raise exception 'رفع المحضر لمسؤول الميدان وحده'; end if;
  if not pv_field_open() then raise exception 'انتهى أجل رفع المحضر'; end if;
  if p_path is null or p_path not like 'field/%' then raise exception 'ملف غير صحيح'; end if;
  insert into thesis_pv_single (academic_year, pdf_path, uploaded_by) values (tc_year(), p_path, tc_me())
  on conflict (academic_year) do update set pdf_path = excluded.pdf_path, uploaded_by = excluded.uploaded_by, uploaded_at = now();
  update thesis_pv set status = 'confirmed', confirmed_by = tc_me(), confirmed_role = 'field_head', confirmed_at = now()
   where academic_year = tc_year() and status = 'submitted' and spec_id = any (coalesce(p_specs, '{}'));
  get diagnostics n = row_count;
  return n;
end; $function$;

CREATE OR REPLACE FUNCTION public.pv_print_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'is_field_head', pv_is_field_head(),
    'field_open', pv_field_open(),
    'pdf_path', pv_single_path(),
    'postponed', pv_session_postponed(),
    'uploaded_at', (select uploaded_at from thesis_pv_single where academic_year = tc_year()),
    'specs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'spec_id', s.spec_id, 'spec_name', s.spec_name, 'department', s.department,
               'status', pv_info(s.spec_id)->>'status', 'titles', pv_titles(s.spec_id))
             order by s.department, s.spec_name)
        from tfo_specs() s
       where pv_is_field_head() or tc_can_manage(s.department)
          or exists (select 1 from professor_roles r where r.professor_id = tc_me() and r.role in ('dean', 'vice_dean'))
      ), '[]'::jsonb))
$function$;

CREATE OR REPLACE FUNCTION public.exam_section_assignment(p_level uuid, p_section integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'student_id', st.id, 'last_name', st.last_name, 'first_name', st.first_name,
           'mat_etudiant', st.mat_etudiant, 'room_id', sr.room_id, 'room_name', r.name)
         order by st.last_name, st.first_name), '[]'::jsonb)
    from students st
    left join exam_student_room sr on sr.student_id = st.id
    left join rooms r on r.id = sr.room_id
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.section = p_section and st.sit_ins = 'Validée'
$function$;

CREATE OR REPLACE FUNCTION public.exam_excluded_professors()
 RETURNS TABLE(professor_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.id from professors p
   where exists (select 1 from admins a
                  where a.user_id = p.user_id and coalesce(a.is_active, true)
                    and a.role in ('dean', 'vice_dean', 'vice_dean_research', 'dept_head'))
      or exists (select 1 from professor_roles r
                  where r.professor_id = p.id
                    and r.role in ('dean', 'vice_dean', 'vice_dean_research', 'dept_head'))
      or ((select exclude_field_branch_heads from exam_period_settings) and exists (
            select 1 from professor_roles r
             where r.professor_id = p.id and r.role in ('field_head', 'branch_head')))
$function$;

CREATE OR REPLACE FUNCTION public.exam_build_supervision()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_day date;
  v_excluded uuid[];
  v_counters jsonb := '{}'::jsonb;
  v_warnings jsonb[] := '{}';
  v_active int[]; v_min_p int; v_max_p int;
  v_prof record; v_period int; v_type_key text;
  v_used_today uuid[];
begin
  if not pc_is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;

  delete from exam_room_supervisors;
  delete from exam_supervision_days;
  drop table if exists t_need; drop table if exists t_lead;
  create temp table t_need (room_id uuid, period int, type text, type_key text, need int, filled int default 0) on commit drop;
  create temp table t_lead (professor_id uuid, period int, handled boolean default false) on commit drop;

  select array_agg(professor_id) into v_excluded from exam_excluded_professors();
  v_excluded := coalesce(v_excluded, '{}');

  for v_day in select distinct exam_date from exam_daily_program order by exam_date
  loop
    delete from t_need; delete from t_lead;
    v_used_today := '{}';

    select array_agg(distinct p) into v_active from (
      select coalesce(
               (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = v_day),
               (select period_number from exam_level_period lp where lp.level_id = dp.level_id)) as p
        from exam_daily_program dp where dp.exam_date = v_day
    ) q;
    if v_active is null or array_length(v_active, 1) = 0 then continue; end if;
    select min(x), max(x) into v_min_p, v_max_p from unnest(v_active) x;

    insert into t_need (room_id, period, type, type_key, need)
    select r.id, coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = esr.level_id and x.exam_date = v_day),
             (select period_number from exam_level_period lp where lp.level_id = esr.level_id)),
           r.type, case r.type when 'مدرج' then 'madraj' when 'قاعة محاضرات' then 'mohadarat' else 'qaaa' end,
           case r.type when 'مدرج' then 3 when 'قاعة محاضرات' then 2 else 1 end
      from exam_daily_program dp
      join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
      join rooms r on r.id = esr.room_id
     where dp.exam_date = v_day;

    insert into t_lead (professor_id, period)
    select distinct ps.professor_id, coalesce(
             (select period_number from exam_level_period_exceptions x where x.level_id = dp.level_id and x.exam_date = v_day),
             (select period_number from exam_level_period lp where lp.level_id = dp.level_id))
      from exam_daily_program dp join exam_program_supervisors ps on ps.program_id = dp.id
     where dp.exam_date = v_day;

    -- مسؤولو المقاييس: تسجيل فترة تسييرهم كحضور، ثم محاولة إكمال يومهم (إن كان ممكنا بلا فجوة)
    for v_prof in select * from t_lead loop
      insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
      select v_day, v_prof.period, esr.room_id, v_prof.professor_id, true
        from exam_daily_program dp join exam_section_rooms esr on esr.level_id = dp.level_id and esr.section = dp.section
        join exam_program_supervisors ps on ps.program_id = dp.id and ps.professor_id = v_prof.professor_id
       where dp.exam_date = v_day
      on conflict do nothing;
      v_used_today := v_used_today || v_prof.professor_id;

      if v_prof.period = v_min_p or v_prof.period = v_max_p or array_length(v_active, 1) <= 1 then
        -- فترة التسيير على طرف اليوم (أو يوم بفترة واحدة): يمكن إكمال الباقي بلا فجوة
        for v_period in select unnest(v_active) p where p <> v_prof.period loop
          update t_need n set filled = n.filled + 1
           where n.ctid = (select ctid from t_need where period = v_period and filled < need
                             and not exists (select 1 from exam_room_supervisors x
                                              where x.exam_date = v_day and x.period_number = v_period and x.professor_id = v_prof.professor_id)
                           order by need desc limit 1);
          insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
          select v_day, v_period, n.room_id, v_prof.professor_id, false
            from t_need n where n.period = v_period and n.filled > 0
              and not exists (select 1 from exam_room_supervisors x where x.exam_date = v_day and x.period_number = v_period
                                and x.room_id = n.room_id and x.professor_id = v_prof.professor_id)
            order by n.filled desc limit 1
          on conflict do nothing;
        end loop;
      else
        v_warnings := v_warnings || jsonb_build_object('date', v_day, 'professor_id', v_prof.professor_id,
          'note', 'فترة تسيير هذا الأستاذ في وسط اليوم — يستحيل إكمال يومه بلا فجوة، رجاء المراجعة اليدوية');
      end if;
    end loop;

    -- الدائمون العاديون: يوم كامل دفعة واحدة، بالعدالة (الأقل إجمالي أياما ثم الأقل في نوع القاعات الناقصة)
    loop
      exit when not exists (select 1 from t_need where filled < need);
      select pr.id into v_prof from professors pr
       where pr.is_active and pr.username not like 'V%'
         and pr.id <> all(v_excluded) and pr.id <> all(v_used_today)
       order by coalesce((v_counters->pr.id::text->>'total')::int, 0),
                coalesce((v_counters->pr.id::text->>(select type_key from t_need where filled < need order by need desc limit 1))::int, 0)
       limit 1;
      exit when v_prof is null;
      v_used_today := v_used_today || v_prof;
      for v_period in select unnest(v_active) loop
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
        select v_day, v_period, n.room_id, v_prof, false from t_need n
         where n.period = v_period and n.filled < n.need
         order by n.need desc limit 1
        on conflict do nothing;
        update t_need n set filled = filled + 1
         where n.ctid = (select ctid from t_need where period = v_period and filled < need order by need desc limit 1);
        v_type_key := (select type_key from t_need where period = v_period order by filled desc limit 1);
        v_counters := jsonb_set(v_counters, array[v_prof::text, v_type_key],
                       to_jsonb(coalesce((v_counters->v_prof::text->>v_type_key)::int, 0) + 1));
      end loop;
      v_counters := jsonb_set(v_counters, array[v_prof::text, 'total'],
                     to_jsonb(coalesce((v_counters->v_prof::text->>'total')::int, 0) + 1));
    end loop;

    -- مؤقَّتون يسدّون أي عجز متبقٍ، فترة بفترة، بلا قيد عدالة
    for v_period in select unnest(v_active) loop
      loop
        exit when not exists (select 1 from t_need where period = v_period and filled < need);
        select pr.id into v_prof from professors pr
         where pr.is_active and pr.username like 'V%' and pr.id <> all(v_excluded)
           and not exists (select 1 from exam_room_supervisors x where x.exam_date = v_day and x.period_number = v_period and x.professor_id = pr.id)
         order by random() limit 1;
        exit when v_prof is null;
        insert into exam_room_supervisors (exam_date, period_number, room_id, professor_id, is_leading)
        select v_day, v_period, n.room_id, v_prof, false from t_need n
         where n.period = v_period and n.filled < n.need order by n.need desc limit 1
        on conflict do nothing;
        update t_need n set filled = filled + 1
         where n.ctid = (select ctid from t_need where period = v_period and filled < need order by need desc limit 1);
      end loop;
    end loop;

    if exists (select 1 from t_need where filled < need) then
      v_warnings := v_warnings || jsonb_build_object('date', v_day,
        'note', 'نقص في عدد المراقبين رغم الدائمين والمؤقَّتين — راجع القاعات غير المكتملة يدويا');
    end if;

    insert into exam_supervision_days (professor_id, exam_date, periods, is_permanent)
    select x.professor_id, v_day, array_agg(distinct x.period_number order by x.period_number),
           not exists (select 1 from professors pr where pr.id = x.professor_id and pr.username like 'V%')
      from exam_room_supervisors x where x.exam_date = v_day
     group by x.professor_id
    on conflict (professor_id, exam_date) do update set periods = excluded.periods;
  end loop;

  return jsonb_build_object('warnings', to_jsonb(v_warnings), 'counters', v_counters);
end;
$function$;

CREATE OR REPLACE FUNCTION public.exam_assign_students(p_level uuid, p_section integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_room record; v_student record; v_remaining int; v_total int := 0; v_placed int := 0;
begin
  if not pc_is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;
  delete from exam_student_room where level_id = p_level and section = p_section;
  for v_room in
    select r.id, coalesce(r.exam_capacity, 0) as cap
      from exam_section_rooms esr join rooms r on r.id = esr.room_id
     where esr.level_id = p_level and esr.section = p_section
     order by r.exam_capacity desc nulls last
  loop
    v_remaining := v_room.cap;
    for v_student in
      select st.id from students st
       where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
         and st.section = p_section and st.sit_ins = 'Validée'
         and not exists (select 1 from exam_student_room sr where sr.student_id = st.id)
       order by random()
       limit v_remaining
    loop
      insert into exam_student_room (student_id, level_id, section, room_id)
      values (v_student.id, p_level, p_section, v_room.id);
      v_placed := v_placed + 1;
    end loop;
  end loop;
  select count(*) into v_total from students st
   where exam_norm(st.specialite) = exam_norm((select name_ar from levels where id = p_level))
     and st.section = p_section and st.sit_ins = 'Validée';
  return jsonb_build_object('placed', v_placed, 'total', v_total, 'unplaced', v_total - v_placed);
end;
$function$;

