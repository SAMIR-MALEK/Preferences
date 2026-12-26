-- ═══════════════════════════════════════════════════════════════════════════
-- الطعن في الإقصاء
--   • الطالب المقصى يرى إقصاءه أول ما يدخل فضاءه (المقياس، الغيابات وتواريخها)، ويطعن كتابةً
--     مع وثيقة اختيارية، طعنا واحدا لكل مقياس، خلال المدة التي تحددها الإدارة.
--   • القرار لرئيس القسم (قبول / رفض بسبب)، نهائي. الإدارة تطّلع فقط.
--   • قبول الطعن = إلغاء الإقصاء وتسجيل «عدم إقصاء — قبول الطعن».
--   • الإدارة تُخفي تبرير الغياب الآن (يعود في السداسي الثاني) — لا يُحذف شيء.
-- لا يحذف أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.exam_appeal_settings (
  id int primary key default 1 check (id = 1),
  appeals_start timestamptz,
  appeals_end   timestamptz,
  justifications_open boolean not null default true,
  updated_by uuid, updated_at timestamptz
);
insert into public.exam_appeal_settings (id) values (1) on conflict do nothing;
alter table public.exam_appeal_settings enable row level security;   -- عبر الدوال فقط

create table if not exists public.exclusion_appeals (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null references public.students(id) on delete cascade,
  module_id     uuid not null,
  academic_year text not null default '2026-2027',
  appeal_text   text not null,
  file_url      text,
  status        text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  decision_reason text,
  decided_by    uuid,
  decided_by_name text,
  decided_at    timestamptz,
  notified_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (student_id, module_id, academic_year)
);
alter table public.exclusion_appeals enable row level security;   -- عبر الدوال فقط
create index if not exists exclusion_appeals_status on public.exclusion_appeals(status);

-- ─── الإعدادات ───
create or replace function public.exam_appeal_settings_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('start', appeals_start, 'end', appeals_end,
           'open_now', appeals_start is not null and appeals_end is not null and now() between appeals_start and appeals_end,
           'justifications_open', justifications_open,
           'can_manage', coalesce(pc_is_admin(), false))
    from exam_appeal_settings where id = 1
$$;

create or replace function public.exam_appeal_settings_set(p_start timestamptz, p_end timestamptz, p_just_open boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(pc_is_admin(), false) then raise exception 'للإدارة فقط'; end if;
  if p_start is not null and p_end is not null and p_end <= p_start then raise exception 'نهاية الطعون يجب أن تكون بعد بدايتها'; end if;
  update exam_appeal_settings set appeals_start = p_start, appeals_end = p_end,
         justifications_open = coalesce(p_just_open, true), updated_by = auth.uid(), updated_at = now()
   where id = 1;
  return exam_appeal_settings_get();
end $$;

-- ─── فضاء الطالب (عبر student_call، الهوية من الجلسة) ───
create or replace function public.student_exclusion_info(p_bac text, p_year integer) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s record; cfg exam_appeal_settings;
begin
  select * into cfg from exam_appeal_settings where id = 1;
  select st.* into s from students st where trim(st.mat_bac) = trim(p_bac) and st.annee_bac = p_year limit 1;
  if s.id is null then return jsonb_build_object('items', '[]'::jsonb); end if;
  return jsonb_build_object(
    'start', cfg.appeals_start, 'end', cfg.appeals_end,
    'open_now', cfg.appeals_start is not null and cfg.appeals_end is not null and now() between cfg.appeals_start and cfg.appeals_end,
    'justifications_open', cfg.justifications_open,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'module_id', e.module_id, 'module', m.name_ar, 'confirmed_at', e.confirmed_at,
               'absences', coalesce(a.n, e.absences_count, 0), 'dates', coalesce(a.dates, '[]'::jsonb),
               'appeal', (select jsonb_build_object('status', ap.status, 'text', ap.appeal_text, 'file_url', ap.file_url,
                                   'reason', ap.decision_reason, 'decided_at', ap.decided_at, 'created_at', ap.created_at)
                            from exclusion_appeals ap
                           where ap.student_id = s.id and ap.module_id = e.module_id and ap.academic_year = '2026-2027'))
             order by m.name_ar)
        from attendance_exclusions e
        left join modules m on m.id = e.module_id
        left join lateral (
          select count(*) as n, jsonb_agg(ses.session_date order by ses.session_date) as dates
            from attendance_records ar
            join attendance_sessions ses on ses.id = ar.session_id and ses.academic_year = '2026-2027'
           where ar.student_id = s.id and ses.module_id = e.module_id and ar.status = 'غائب'
             and not (s.groupe_since is not null and ses.group_number = s.groupe
                      and ses.session_date::date < s.groupe_since::date)) a on true
       where e.student_id = s.id and e.academic_year = '2026-2027'), '[]'::jsonb),
    -- الطعون المقبولة (أُلغي إقصاؤها) تبقى ظاهرة للطالب بقرارها
    'accepted', coalesce((
      select jsonb_agg(jsonb_build_object('module', m.name_ar, 'reason', ap.decision_reason, 'decided_at', ap.decided_at) order by m.name_ar)
        from exclusion_appeals ap left join modules m on m.id = ap.module_id
       where ap.student_id = s.id and ap.academic_year = '2026-2027' and ap.status = 'accepted'), '[]'::jsonb));
end $$;

create or replace function public.student_appeal_submit(p_bac text, p_year integer, p_module uuid, p_text text, p_file_url text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s record; cfg exam_appeal_settings; v_text text := trim(coalesce(p_text, ''));
begin
  select * into cfg from exam_appeal_settings where id = 1;
  select st.* into s from students st where trim(st.mat_bac) = trim(p_bac) and st.annee_bac = p_year limit 1;
  if s.id is null then raise exception 'SESSION_EXPIRED'; end if;
  if cfg.appeals_start is null or cfg.appeals_end is null or now() < cfg.appeals_start then raise exception 'لم تُفتح الطعون بعد'; end if;
  if now() > cfg.appeals_end then raise exception 'انتهت مدة الطعون'; end if;
  if not exists (select 1 from attendance_exclusions where student_id = s.id and module_id = p_module and academic_year = '2026-2027') then
    raise exception 'لست مقصى من هذا المقياس'; end if;
  if exists (select 1 from exclusion_appeals where student_id = s.id and module_id = p_module and academic_year = '2026-2027') then
    raise exception 'سبق أن قدمت طعنا في هذا المقياس، ولا يقبل طعن ثان'; end if;
  if length(v_text) < 20 then raise exception 'اكتب نص الطعن (20 حرفا على الأقل)'; end if;
  if length(v_text) > 3000 then raise exception 'نص الطعن طويل جدا (3000 حرف على الأكثر)'; end if;
  if p_file_url is not null and p_file_url !~ '^https://[^/]+/storage/v1/object/public/attachments/justifications/appeals/' then
    raise exception 'وثيقة غير صحيحة'; end if;
  insert into exclusion_appeals (student_id, module_id, appeal_text, file_url) values (s.id, p_module, v_text, nullif(p_file_url, ''));
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.student_exclusion_info(text, integer) from anon, public, authenticated;
revoke execute on function public.student_appeal_submit(text, integer, uuid, text, text) from anon, public, authenticated;

-- ─── لوحة الطعون لمستوى (رئيس القسم يقرر، الإدارة تطّلع) ───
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
        'created_at', ap.created_at)
        order by (ap.status <> 'pending'), ap.created_at)
      from exclusion_appeals ap
      join students s on s.id = ap.student_id
      left join modules m on m.id = ap.module_id
     where ap.academic_year = '2026-2027'
       and exam_norm(s.specialite) = exam_norm((select name_ar from levels where id = p_level))
       and exam_can_level(p_level)), '[]'::jsonb))
$$;

-- عدّاد الطعون غير المبتوت فيها لكل مستوى
create or replace function public.exam_appeals_pending() returns table (level_id uuid, pending int)
language sql stable security definer set search_path = public as $$
  select l.id, count(*)::int
    from exclusion_appeals ap join students s on s.id = ap.student_id
    join levels l on exam_norm(l.name_ar) = exam_norm(s.specialite) and coalesce(l.is_active, true)
   where ap.status = 'pending' and ap.academic_year = '2026-2027' and exam_can_level(l.id)
   group by l.id
$$;

create or replace function public.exam_appeal_decide(p_appeal uuid, p_action text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ap exclusion_appeals; v_level uuid; v_name text := exam_my_name(); v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into ap from exclusion_appeals where id = p_appeal for update;
  if ap.id is null then raise exception 'الطعن غير موجود'; end if;
  select l.id into v_level from students s join levels l on exam_norm(l.name_ar) = exam_norm(s.specialite) and coalesce(l.is_active, true)
   where s.id = ap.student_id limit 1;
  if not exam_is_dept_head(v_level) then raise exception 'القرار لرئيس القسم وحده'; end if;
  if ap.status <> 'pending' then raise exception 'سبق البت في هذا الطعن، والقرار نهائي'; end if;
  if p_action not in ('accept', 'reject') then raise exception 'قرار غير صحيح'; end if;
  if p_action = 'reject' and v_reason is null then raise exception 'اكتب سبب الرفض'; end if;

  update exclusion_appeals set status = case when p_action = 'accept' then 'accepted' else 'rejected' end,
         decision_reason = v_reason, decided_by = auth.uid(), decided_by_name = v_name, decided_at = now()
   where id = ap.id;

  if p_action = 'accept' then
    delete from attendance_exclusions where student_id = ap.student_id and module_id = ap.module_id and academic_year = '2026-2027';
    delete from attendance_exclusion_decisions where student_id = ap.student_id and module_id = ap.module_id and academic_year = '2026-2027';
    insert into attendance_exclusion_decisions (student_id, module_id, decision, reason, decided_by_name)
    values (ap.student_id, ap.module_id, 'waived', 'قبول الطعن' || coalesce(' — ' || v_reason, ''), v_name);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- بيانات بريد القرار (تستدعيها دالة البريد بهوية رئيس القسم؛ تُعلَّم notified_at بعد الإرسال)
create or replace function public.exam_appeal_mail(p_appeal uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_level uuid;
begin
  select ap.*, s.last_name, s.first_name, s.email, s.specialite, m.name_ar as module
    into r from exclusion_appeals ap join students s on s.id = ap.student_id left join modules m on m.id = ap.module_id
   where ap.id = p_appeal;
  if r.id is null then raise exception 'الطعن غير موجود'; end if;
  select l.id into v_level from levels l where exam_norm(l.name_ar) = exam_norm(r.specialite) and coalesce(l.is_active, true) limit 1;
  if not exam_is_dept_head(v_level) then raise exception 'غير مصرح'; end if;
  if r.status = 'pending' or r.notified_at is not null or coalesce(trim(r.email), '') = '' then
    return jsonb_build_object('send', false);
  end if;
  return jsonb_build_object('send', true, 'email', trim(r.email), 'name', r.last_name || ' ' || r.first_name,
           'level', r.specialite, 'module', r.module, 'status', r.status, 'reason', r.decision_reason,
           'decided_by', r.decided_by_name, 'decided_at', r.decided_at);
end $$;

revoke execute on function public.exam_appeal_settings_set(timestamptz, timestamptz, boolean) from anon, public;
revoke execute on function public.exam_appeals_board(uuid) from anon, public;
revoke execute on function public.exam_appeals_pending() from anon, public;
revoke execute on function public.exam_appeal_decide(uuid, text, text) from anon, public;
revoke execute on function public.exam_appeal_mail(uuid) from anon, public;
grant execute on function public.exam_appeal_settings_get() to authenticated;
grant execute on function public.exam_appeal_settings_set(timestamptz, timestamptz, boolean) to authenticated;
grant execute on function public.exam_appeals_board(uuid) to authenticated;
grant execute on function public.exam_appeals_pending() to authenticated;
grant execute on function public.exam_appeal_decide(uuid, text, text) to authenticated;
grant execute on function public.exam_appeal_mail(uuid) to authenticated;

-- ─── student_call: إضافة العمليتين إلى القائمة المسموحة دون المساس بباقي الدالة ───
do $$
declare v_def text;
begin
  select pg_get_functiondef('public.student_call(text, text, jsonb)'::regprocedure) into v_def;
  if position('''student_exclusion_info''' in v_def) = 0 then
    if position('''student_exam_info'',' in v_def) = 0 then raise exception 'لم أجد student_exam_info في student_call — أرسل الخطأ لـ Claude'; end if;
    v_def := replace(v_def, '''student_exam_info'',', '''student_exam_info'', ''student_exclusion_info'', ''student_appeal_submit'',');
  end if;
  -- إيداع التبرير يُرفض من الخادم أيضا حين تُغلقه الإدارة
  if position('exam_appeal_settings' in v_def) = 0 then
    if position('raise exception ''عملية غير مسموحة'';' in v_def) = 0 then raise exception 'بنية student_call غير متوقعة — أرسل الخطأ لـ Claude'; end if;
    v_def := regexp_replace(v_def, '(raise exception ''عملية غير مسموحة'';\s*end if;)',
      E'\\1\n  if p_fn = ''student_justification_submit'' and not coalesce((select justifications_open from exam_appeal_settings where id = 1), true) then\n    raise exception ''إيداع تبريرات الغياب مغلق حاليا'';\n  end if;');
  end if;
  execute v_def;
end $$;

select 'exam_appeals ok' as status;
