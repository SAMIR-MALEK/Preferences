-- ═══════════════════════════════════════════════════════════════════════════
-- جلسة حقيقية لفضاء الطالب (الخطوة 1 من 2)
--   • عند نجاح الدخول بحساب Moodle تُنشأ جلسة: رمز عشوائي صالح 12 ساعة.
--   • كل عمليات فضاء الطالب تمر عبر student_call(الرمز، اسم العملية، المعطيات):
--     تتحقق من الرمز، ثم تنادي العملية بهوية صاحب الجلسة نفسه (رقم بكالورياه وسنتها).
--     فلا يكفي بعد اليوم معرفة رقم بكالوريا طالب للتصرف باسمه.
--   • هذه الخطوة لا تغلق شيئا: الواجهة الحالية تبقى تعمل حتى دمج التحديث.
--     الخطوة 2 (student_sessions_lock.sql) تُشغَّل بعد الدمج وتغلق الطريق القديم.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.student_sessions (
  token      text primary key,
  student_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists student_sessions_exp on public.student_sessions(expires_at);
alter table public.student_sessions enable row level security;
revoke all on public.student_sessions from anon, authenticated;

create or replace function public.st_new_session(p_student uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  delete from student_sessions where expires_at < now();
  insert into student_sessions (token, student_id, expires_at) values (v, p_student, now() + interval '12 hours');
  return v;
end; $$;

-- الدخول بحساب Moodle: نفس السابق + رمز الجلسة
create or replace function public.student_login_moodle(p_user text, p_pw text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text := moodle_client_ip(); v_sid uuid; s students%rowtype; v jsonb;
begin
  if moodle_is_limited(v_ip) then return jsonb_build_object('status', 'limited'); end if;
  if coalesce(trim(p_user), '') = '' or coalesce(p_pw, '') = '' then return jsonb_build_object('status', 'bad'); end if;

  select a.student_id into v_sid
    from student_moodle_accounts a cross join lateral jsonb_each_text(to_jsonb(a)) kv
   where kv.key ilike '%user%'
     and trim(kv.value) = trim(p_user)
     and a.moodle_password = p_pw
   limit 1;
  if v_sid is null then
    begin insert into moodle_access_log (action, ip) values ('fail', v_ip); exception when others then null; end;
    return jsonb_build_object('status', 'bad');
  end if;

  select * into s from students where id = v_sid;
  select to_jsonb(x) into v from student_login(trim(s.mat_bac), s.annee_bac) x limit 1;
  if v is null then return jsonb_build_object('status', 'not_allowed'); end if;
  begin insert into moodle_access_log (student_id, action, ip) values (v_sid, 'info', v_ip); exception when others then null; end;
  return jsonb_build_object('status', 'ok', 'student', v, 'token', st_new_session(v_sid));
end; $$;

-- البوابة الوحيدة لعمليات الطالب
create or replace function public.student_call(p_token text, p_fn text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_sid uuid; v_args jsonb; pr record; v_names text[]; v_types oid[]; v_req int;
  v_parts text[]; v_call text; v_typ text; v_res jsonb; k text; ok boolean;
begin
  select student_id into v_sid from student_sessions where token = coalesce(p_token, '') and expires_at > now();
  if v_sid is null then raise exception 'SESSION_EXPIRED'; end if;

  if p_fn is null or p_fn not in (
      'dc_student_view', 'dc_student_nominate', 'dc_student_withdraw', 'get_moodle_info',
      'gr_confirm', 'gr_my', 'gr_set_phone', 'log_student_login', 'student_absences',
      'student_group_list', 'student_justification_submit', 'student_me', 'student_remote_sessions',
      'student_request_submit', 'student_requests_list', 'tm_send', 'tm_student_view',
      'tm_team_add', 'tm_team_remove', 'tm_withdraw') then
    raise exception 'عملية غير مسموحة';
  end if;

  -- الهوية من الجلسة فقط، وما يرسله المتصفح بهذين الاسمين يُتجاهل
  select coalesce(p_args, '{}'::jsonb) - 'p_bac' - 'p_year'
         || jsonb_build_object('p_bac', trim(s.mat_bac), 'p_year', s.annee_bac)
    into v_args from students s where s.id = v_sid;
  if v_args is null then raise exception 'SESSION_EXPIRED'; end if;

  -- اختيار صيغة الدالة الموافقة لأسماء المعطيات
  for pr in select p.* from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = p_fn loop
    v_names := case when pr.proargmodes is null then pr.proargnames[1:pr.pronargs]
               else array(select pr.proargnames[i] from generate_subscripts(pr.proargmodes, 1) i
                           where pr.proargmodes[i] in ('i', 'b', 'v') order by i) end;
    v_types := array(select unnest(pr.proargtypes::oid[]));
    v_req := pr.pronargs - pr.pronargdefaults;
    ok := coalesce(array_length(v_names, 1), 0) = pr.pronargs and 'p_bac' = any(v_names);
    if ok then
      for k in select jsonb_object_keys(v_args) loop
        if not (k = any(v_names)) then ok := false; end if;
      end loop;
    end if;
    if ok then
      for i in 1 .. v_req loop
        if not (v_args ? v_names[i]) then ok := false; end if;
      end loop;
    end if;
    exit when ok;
  end loop;
  if not coalesce(ok, false) then raise exception 'معطيات غير صحيحة لـ %', p_fn; end if;

  v_parts := '{}';
  for i in 1 .. pr.pronargs loop
    continue when not (v_args ? v_names[i]);
    v_typ := format_type(v_types[i], null);
    v_parts := v_parts || format('%I => %s', v_names[i],
      case when v_typ in ('jsonb', 'json') then format('($1->%L)::%s', v_names[i], v_typ)
           when v_typ like '%[]' then format('(case when jsonb_typeof($1->%L) = ''array'' then array(select jsonb_array_elements_text($1->%L)) end)::%s',
                                             v_names[i], v_names[i], v_typ)
           else format('($1->>%L)::%s', v_names[i], v_typ) end);
  end loop;
  v_call := format('public.%I(%s)', p_fn, array_to_string(v_parts, ', '));

  if pr.proretset then
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from %s x', v_call) into v_res using v_args;
  elsif pr.prorettype = 'void'::regtype then
    execute format('select %s', v_call) using v_args;
    v_res := null;
  else
    execute format('select to_jsonb(%s)', v_call) into v_res using v_args;
  end if;
  return v_res;
end; $$;

revoke all on function public.st_new_session(uuid) from public, anon, authenticated;
revoke all on function public.student_login_moodle(text, text) from public;
grant execute on function public.student_login_moodle(text, text) to anon, authenticated;
revoke all on function public.student_call(text, text, jsonb) from public;
grant execute on function public.student_call(text, text, jsonb) to anon, authenticated;

-- تحقق: كل العمليات المسموحة موجودة وتأخذ p_bac
select 'student_sessions ok' as status,
  (select string_agg(f, ', ') from unnest(array['dc_student_view', 'dc_student_nominate', 'dc_student_withdraw', 'get_moodle_info',
      'gr_confirm', 'gr_my', 'gr_set_phone', 'log_student_login', 'student_absences',
      'student_group_list', 'student_justification_submit', 'student_me', 'student_remote_sessions',
      'student_request_submit', 'student_requests_list', 'tm_send', 'tm_student_view',
      'tm_team_add', 'tm_team_remove', 'tm_withdraw']) f
    where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname = f and 'p_bac' = any(p.proargnames))) as missing_should_be_empty;
