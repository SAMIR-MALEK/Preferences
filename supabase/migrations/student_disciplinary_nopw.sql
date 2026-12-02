-- ترشح الطلبة للمجالس التأديبية: لا تُطلب كلمة سر Moodle مرة ثانية،
-- لأن الطالب يدخل إلى فضائه بها أصلا. يُنفَّذ بعد student_disciplinary.sql.

drop function if exists public.dc_student_nominate(text, integer, text, text[], text);
drop function if exists public.dc_student_withdraw(text, integer, text, text);

create or replace function public.dc_student_nominate(p_bac text, p_year int, p_councils text[], p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_s uuid; v_dept text; v_phone text; c text;
begin
  if not dc_is_open() then return jsonb_build_object('status', 'closed'); end if;
  select id into v_s from students where trim(mat_bac) = trim(coalesce(p_bac, '')) and annee_bac = p_year limit 1;
  if v_s is null or lower(coalesce((select sit_ins from students where id = v_s), '')) not like 'valid%' then
    return jsonb_build_object('status', 'not_eligible');
  end if;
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

create or replace function public.dc_student_withdraw(p_bac text, p_year int, p_council text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_s uuid;
begin
  if not dc_is_open() then return jsonb_build_object('status', 'closed'); end if;
  select id into v_s from students where trim(mat_bac) = trim(coalesce(p_bac, '')) and annee_bac = p_year limit 1;
  if v_s is null then return jsonb_build_object('status', 'not_eligible'); end if;
  delete from dc_student_nominations where student_id = v_s and council = p_council and academic_year = dc_year();
  return jsonb_build_object('status', 'ok');
end; $$;

revoke all on function public.dc_student_nominate(text, integer, text[], text), public.dc_student_withdraw(text, integer, text) from public;
grant execute on function public.dc_student_nominate(text, integer, text[], text), public.dc_student_withdraw(text, integer, text) to anon, authenticated;

select 'student_disciplinary_nopw ok' as status;
