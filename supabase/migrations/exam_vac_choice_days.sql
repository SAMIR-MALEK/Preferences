-- اختيار المؤقت باليوم (3 أيام على الأقل؛ اليوم المختار = كل فتراته)
create or replace function public.exam_vac_choice_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when tc_me() is null or not exam_vac_eligible(tc_me()) then jsonb_build_object('eligible', false)
  else jsonb_build_object(
    'eligible', true,
    'open', pub.vac_choice_open and (pub.vac_choice_deadline is null or now() < pub.vac_choice_deadline),
    'deadline', pub.vac_choice_deadline, 'min_days', 3,
    'days', exam_days_periods(),
    'chosen', coalesce((select jsonb_agg(jsonb_build_object('date', a.exam_date, 'period', a.period_number))
                          from exam_vacataire_availability a where a.professor_id = tc_me()), '[]'::jsonb),
    'submitted_at', (select submitted_at from exam_vacataire_submissions where professor_id = tc_me()))
  end
  from exam_publication pub where pub.id = 1
$$;

create or replace function public.exam_vac_choice_submit(p_slots jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := tc_me(); v_pub exam_publication; v_n int; v_bad int;
begin
  if v_me is null or not exam_vac_eligible(v_me) then raise exception 'هذا الاختيار للأساتذة المؤقتين المدرّسين فقط'; end if;
  select * into v_pub from exam_publication where id = 1;
  if not v_pub.vac_choice_open or (v_pub.vac_choice_deadline is not null and now() >= v_pub.vac_choice_deadline) then
    raise exception 'الاختيار مغلق — تقرّب من الإدارة';
  end if;
  create temp table t_slots on commit drop as
    select distinct (x->>'date')::date as d, (x->>'period')::int as p from jsonb_array_elements(coalesce(p_slots, '[]'::jsonb)) x;
  -- الاختيار باليوم: 3 أيام على الأقل، واليوم المختار يشمل كل فتراته
  insert into t_slots (d, p)
  select (dd.v->>'date')::date, (pp.v)::text::int
    from jsonb_array_elements(exam_days_periods()) dd(v), jsonb_array_elements(dd.v->'periods') pp(v)
   where (dd.v->>'date')::date in (select d from t_slots)
     and not exists (select 1 from t_slots s where s.d = (dd.v->>'date')::date and s.p = (pp.v)::text::int);
  select count(distinct d) into v_n from t_slots;
  if v_n < 3 then raise exception 'اختر 3 أيام على الأقل (اخترت %)', v_n; end if;
  select count(*) into v_bad from t_slots s
   where not exists (select 1 from jsonb_array_elements(exam_days_periods()) dd(v), jsonb_array_elements(dd.v->'periods') pp(v)
                      where (dd.v->>'date')::date = s.d and (pp.v)::text::int = s.p);
  if v_bad > 0 then raise exception 'حصص غير موجودة في برنامج الامتحانات'; end if;
  delete from exam_vacataire_availability where professor_id = v_me;
  insert into exam_vacataire_availability (professor_id, exam_date, period_number) select v_me, d, p from t_slots;
  insert into exam_vacataire_submissions (professor_id, slots, submitted_at) values (v_me, (select count(*) from t_slots), now())
  on conflict (professor_id) do update set slots = excluded.slots, submitted_at = now();
  return exam_vac_choice_get();
end $$;

select 'exam_vac_choice_days ok' as status;
