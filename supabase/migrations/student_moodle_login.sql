-- ═══════════════════════════════════════════════════════════════════════════
-- (تصحيح: السجل يستعمل القيم المعروفة 'fail' و'info' ولا يُفشل الدخول أبدا)
-- الدخول إلى فضاء الطالب باسم المستخدم وكلمة السر في Moodle (بدل رقم البكالوريا وسنتها)
--   • student_login_moodle يتحقق من الحساب ثم يعيد نفس ما تعيده student_login الحالية،
--     فتبقى كل خدمات فضاء الطالب كما هي.
--   • المحاولات الخاطئة تُسجَّل في moodle_access_log وتخضع لنفس الحد (moodle_is_limited).
--   • يُغلق إظهار كلمة السر برقم البكالوريا (reveal_moodle_password): الطالب يعرفها لأنه دخل بها.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.student_login_moodle(p_user text, p_pw text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text := moodle_client_ip(); v_sid uuid; s students%rowtype; v jsonb;
begin
  if moodle_is_limited(v_ip) then return jsonb_build_object('status', 'limited'); end if;
  if coalesce(trim(p_user), '') = '' or coalesce(p_pw, '') = '' then return jsonb_build_object('status', 'bad'); end if;

  select a.student_id into v_sid
    from student_moodle_accounts a cross join lateral jsonb_each_text(to_jsonb(a)) kv
   where kv.key ilike '%user%'                       -- اسم المستخدم فقط، كما هو بالضبط (بحروف صغيرة)
     and trim(kv.value) = trim(p_user)
     and a.moodle_password = p_pw
   limit 1;
  if v_sid is null then
    begin insert into moodle_access_log (action, ip) values ('fail', v_ip); exception when others then null; end;
    return jsonb_build_object('status', 'bad');
  end if;

  select * into s from students where id = v_sid;
  -- نفس النتيجة التي تعيدها دالة الدخول الحالية برقم البكالوريا
  select to_jsonb(x) into v from student_login(trim(s.mat_bac), s.annee_bac) x limit 1;
  if v is null then return jsonb_build_object('status', 'not_allowed'); end if;
  begin insert into moodle_access_log (student_id, action, ip) values (v_sid, 'info', v_ip); exception when others then null; end;
  return jsonb_build_object('status', 'ok', 'student', v);
end; $$;

revoke all on function public.student_login_moodle(text, text) from public;
grant execute on function public.student_login_moodle(text, text) to anon, authenticated;

-- لا إظهار لكلمة السر برقم البكالوريا بعد اليوم
revoke execute on function public.reveal_moodle_password(text, integer) from public, anon, authenticated;

select 'student_moodle_login ok' as status,
  (select count(*) from student_moodle_accounts) as moodle_accounts,
  (select count(*) from students where lower(coalesce(sit_ins, '')) like 'valid%'
     and id not in (select student_id from student_moodle_accounts)) as validated_without_moodle;
