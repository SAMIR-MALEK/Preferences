-- ═══════════════════════════════════════════════════════════════════════════
-- إحالة الطعن في الإقصاء إلى أستاذ الأعمال الموجهة (رأي استشاري)
--   • رئيس القسم يحيل الطعن إلى أستاذ الأعمال الموجهة للطالب في ذلك المقياس (مع ملاحظة اختيارية)
--   • الأستاذ يجيب خلال 24 ساعة: «أقترح إلغاء الإقصاء» أو «أرفض الطعن»، مع التعليل،
--     ويمكنه ذكر العدد الصحيح للغيابات (خطأ مادي)
--   • القرار يبقى لرئيس القسم. الطالب يرى «قيد الدراسة» فقط.
-- لا يحذف أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════
alter table public.exclusion_appeals
  add column if not exists referred_to uuid references public.professors(id),
  add column if not exists referred_by_name text,
  add column if not exists referred_at timestamptz,
  add column if not exists referral_note text,
  add column if not exists referral_deadline timestamptz,
  add column if not exists referral_notified_at timestamptz,
  add column if not exists prof_answer text check (prof_answer in ('waive', 'keep')),
  add column if not exists prof_reason text,
  add column if not exists prof_absences int,
  add column if not exists prof_answered_at timestamptz;

-- أستاذ الأعمال الموجهة للطالب في المقياس (مجموعته وفوجه)
create or replace function public.exam_appeal_td_prof(p_appeal uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select a.professor_id
    from exclusion_appeals ap
    join students s on s.id = ap.student_id
    join assignments a on a.module_id = ap.module_id and a.teaching_type = 'أعمال موجهة'
                      and a.semester = 1 and a.academic_year = '2026-2027'
   where ap.id = p_appeal and a.professor_id is not null
   order by (a.section_number is distinct from s.section), (a.group_number is distinct from s.groupe)
   limit 1
$$;
revoke all on function public.exam_appeal_td_prof(uuid) from public, anon, authenticated;

create or replace function public.exam_appeal_level(p_appeal uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from exclusion_appeals ap join students s on s.id = ap.student_id
    join levels l on exam_norm(l.name_ar) = exam_norm(s.specialite) and coalesce(l.is_active, true)
   where ap.id = p_appeal limit 1
$$;
revoke all on function public.exam_appeal_level(uuid) from public, anon, authenticated;

-- الإحالة (رئيس القسم)
create or replace function public.exam_appeal_refer(p_appeal uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ap exclusion_appeals; v_prof uuid; v_name text;
begin
  select * into ap from exclusion_appeals where id = p_appeal for update;
  if ap.id is null then raise exception 'الطعن غير موجود'; end if;
  if not exam_is_dept_head(exam_appeal_level(ap.id)) then raise exception 'الإحالة لرئيس القسم وحده'; end if;
  if ap.status <> 'pending' then raise exception 'سبق البت في هذا الطعن'; end if;
  if ap.referred_to is not null then raise exception 'سبقت إحالة هذا الطعن'; end if;
  v_prof := exam_appeal_td_prof(ap.id);
  if v_prof is null then raise exception 'لم يُعثر على أستاذ الأعمال الموجهة لهذا الطالب في هذا المقياس'; end if;
  update exclusion_appeals set referred_to = v_prof, referred_by_name = exam_my_name(), referred_at = now(),
         referral_note = nullif(trim(coalesce(p_note, '')), ''), referral_deadline = now() + interval '24 hours'
   where id = ap.id;
  select trim(coalesce(last_name, '') || ' ' || coalesce(first_name, '')) into v_name from professors where id = v_prof;
  return jsonb_build_object('ok', true, 'professor', v_name);
end $$;

-- الطعون المحالة إليّ (فضاء الأستاذ)
create or replace function public.exam_my_referred_appeals() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', ap.id, 'last_name', s.last_name, 'first_name', s.first_name, 'mat', s.mat_etudiant,
           'level', s.specialite, 'section', s.section, 'groupe', s.groupe, 'module', m.name_ar,
           'absences', (select absences_count from attendance_exclusions e where e.student_id = s.id and e.module_id = ap.module_id and e.academic_year = '2026-2027'),
           'dates', (select coalesce(jsonb_agg(ses.session_date order by ses.session_date), '[]'::jsonb)
                       from attendance_records ar join attendance_sessions ses on ses.id = ar.session_id and ses.academic_year = '2026-2027'
                      where ar.student_id = s.id and ses.module_id = ap.module_id and ar.status = 'غائب'),
           'text', ap.appeal_text, 'file_url', ap.file_url, 'note', ap.referral_note, 'referred_by', ap.referred_by_name,
           'referred_at', ap.referred_at, 'deadline', ap.referral_deadline, 'status', ap.status,
           'answer', ap.prof_answer, 'reason', ap.prof_reason, 'prof_absences', ap.prof_absences, 'answered_at', ap.prof_answered_at)
           order by (ap.prof_answer is not null), ap.referred_at), '[]'::jsonb)
    from exclusion_appeals ap join students s on s.id = ap.student_id left join modules m on m.id = ap.module_id
   where ap.referred_to = tc_me() and ap.academic_year = '2026-2027'
$$;

-- جواب الأستاذ (استشاري)
create or replace function public.exam_appeal_prof_answer(p_appeal uuid, p_answer text, p_reason text, p_absences int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ap exclusion_appeals; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into ap from exclusion_appeals where id = p_appeal for update;
  if ap.id is null or ap.referred_to is distinct from tc_me() then raise exception 'هذا الطعن غير محال إليك'; end if;
  if ap.status <> 'pending' then raise exception 'بتّ رئيس القسم في هذا الطعن'; end if;
  if ap.prof_answer is not null then raise exception 'سبق أن أجبت'; end if;
  if p_answer not in ('waive', 'keep') then raise exception 'جواب غير صحيح'; end if;
  if v_reason is null then raise exception 'اكتب التعليل'; end if;
  if p_absences is not null and (p_absences < 0 or p_absences > 50) then raise exception 'عدد غيابات غير صحيح'; end if;
  update exclusion_appeals set prof_answer = p_answer, prof_reason = v_reason, prof_absences = p_absences, prof_answered_at = now()
   where id = ap.id;
  return jsonb_build_object('ok', true);
end $$;

-- بيانات بريد الإحالة إلى الأستاذ (رئيس القسم)
create or replace function public.exam_appeal_referral_mail(p_appeal uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select ap.*, s.last_name, s.first_name, s.specialite, m.name_ar as module, p.email as pemail,
         trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) as pname
    into r from exclusion_appeals ap join students s on s.id = ap.student_id left join modules m on m.id = ap.module_id
    left join professors p on p.id = ap.referred_to
   where ap.id = p_appeal;
  if r.id is null then raise exception 'الطعن غير موجود'; end if;
  if not exam_is_dept_head(exam_appeal_level(r.id)) then raise exception 'غير مصرح'; end if;
  if r.referred_to is null or r.referral_notified_at is not null or coalesce(trim(r.pemail), '') = '' then
    return jsonb_build_object('send', false);
  end if;
  return jsonb_build_object('send', true, 'email', trim(r.pemail), 'professor', r.pname,
           'student', r.last_name || ' ' || r.first_name, 'level', r.specialite, 'module', r.module,
           'note', r.referral_note, 'by', r.referred_by_name, 'deadline', r.referral_deadline);
end $$;

-- لوحة الطعون: إضافة الإحالة ورأي الأستاذ
create or replace function public.exam_appeals_board(p_level uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'can_decide', exam_is_dept_head(p_level),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', ap.id, 'student_id', s.id, 'last_name', s.last_name, 'first_name', s.first_name, 'mat', s.mat_etudiant,
        'section', s.section, 'groupe', s.groupe, 'email', s.email,
        'module_id', ap.module_id, 'module', m.name_ar,
        'absences', (select absences_count from attendance_exclusions e where e.student_id = s.id and e.module_id = ap.module_id and e.academic_year = '2026-2027'),
        'text', ap.appeal_text, 'file_url', ap.file_url, 'status', ap.status, 'reason', ap.decision_reason,
        'decided_by_name', ap.decided_by_name, 'decided_at', ap.decided_at, 'notified_at', ap.notified_at,
        'created_at', ap.created_at,
        'td_prof', (select trim(coalesce(p.last_name, '') || ' ' || coalesce(p.first_name, '')) from professors p
                     where p.id = coalesce(ap.referred_to, exam_appeal_td_prof(ap.id))),
        'referred', ap.referred_to is not null, 'referred_at', ap.referred_at, 'referral_note', ap.referral_note,
        'referral_deadline', ap.referral_deadline, 'referral_notified_at', ap.referral_notified_at,
        'prof_answer', ap.prof_answer, 'prof_reason', ap.prof_reason, 'prof_absences', ap.prof_absences,
        'prof_answered_at', ap.prof_answered_at)
        order by (ap.status <> 'pending'), ap.created_at)
      from exclusion_appeals ap
      join students s on s.id = ap.student_id
      left join modules m on m.id = ap.module_id
     where ap.academic_year = '2026-2027'
       and exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))
       and exam_can_level(p_level)), '[]'::jsonb))
$$;

revoke execute on function public.exam_appeal_refer(uuid, text) from anon, public;
revoke execute on function public.exam_my_referred_appeals() from anon, public;
revoke execute on function public.exam_appeal_prof_answer(uuid, text, text, int) from anon, public;
revoke execute on function public.exam_appeal_referral_mail(uuid) from anon, public;
revoke execute on function public.exam_appeals_board(uuid) from anon, public;
grant execute on function public.exam_appeal_refer(uuid, text) to authenticated;
grant execute on function public.exam_my_referred_appeals() to authenticated;
grant execute on function public.exam_appeal_prof_answer(uuid, text, text, int) to authenticated;
grant execute on function public.exam_appeal_referral_mail(uuid) to authenticated;
grant execute on function public.exam_appeals_board(uuid) to authenticated;

select 'exam_appeal_referral ok' as status;
