-- ═══════════════════════════════════════════════════════════════════════════
-- السياق الأكاديمي (2): السداسي
--   exam_semester: سداسي دورة الامتحانات الجارية (البرنامج، القاعات، المراقبة، الإقصاء والطعون)
--   ctx_exam_sem()
--   ctx_set(الموسم، السداسي الجاري، سداسي التحضير، سداسي الامتحانات)
--   ctx_migrate_sem(false) معاينة · ctx_migrate_sem(true) تطبيق:
--     في الدوال التي تُعرّف الآن «semester = 1» مكتوبا:
--       دوال الامتحانات (exam_*، student_exam_*، student_exclusion_*، student_appeal_*) ← ctx_exam_sem()
--       غيرها (التوقيت، ممثلو الأفواج، الحصص…) ← ctx_sem()
-- ═══════════════════════════════════════════════════════════════════════════
alter table public.platform_context add column if not exists exam_semester int not null default 1 check (exam_semester in (1, 2));

create or replace function public.ctx_exam_sem() returns int
language sql stable security definer set search_path = public as $$
  select exam_semester from platform_context where id = 1
$$;
grant execute on function public.ctx_exam_sem() to anon, authenticated;

drop function if exists public.ctx_set(text, int, int);
create or replace function public.ctx_set(p_year text, p_current int, p_prep int, p_exam int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from admins where user_id = auth.uid() and is_active and role = 'super_admin') then
    raise exception 'غير مصرح';
  end if;
  update platform_context
     set academic_year = p_year, current_semester = p_current, prep_semester = p_prep,
         exam_semester = coalesce(p_exam, exam_semester),
         updated_at = now(), updated_by = auth.uid()
   where id = 1;
  insert into academic_settings (academic_year)
  select p_year where not exists (select 1 from academic_settings where academic_year = p_year);
  return (select to_jsonb(c) from platform_context c where id = 1);
end $$;
revoke all on function public.ctx_set(text, int, int, int) from public, anon;
grant execute on function public.ctx_set(text, int, int, int) to authenticated;

create or replace function public.ctx_migrate_sem(p_apply boolean default false)
returns table(الدالة text, يصير text, المواضع int, الحالة text)
language plpgsql security definer set search_path = public as $$
declare r record; v_def text; v_new text; v_fn text; v_n int;
begin
  for r in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname not like 'ctx\_%'
       and p.prosrc ~* '\msemester\s*=\s*1\M'
     order by p.proname
  loop
    v_def := pg_get_functiondef(r.oid);
    v_fn := case when r.proname ~ '^(exam_|student_exam_|student_exclusion_|student_appeal_)' then 'ctx_exam_sem()' else 'ctx_sem()' end;
    v_n := (select count(*) from regexp_matches(v_def, '\msemester\s*=\s*1\M', 'gi'));
    v_new := regexp_replace(v_def, '\m(semester)\s*=\s*1\M', '\1 = ' || v_fn, 'gi');
    الدالة := r.proname || '(' || r.args || ')'; يصير := v_fn; المواضع := v_n;
    if p_apply then
      begin execute v_new; الحالة := 'رُبطت';
      exception when others then الحالة := 'خطأ: ' || sqlerrm; end;
    else
      الحالة := 'معاينة';
    end if;
    return next;
  end loop;
  -- دالة «ثابتة» (immutable) تقرأ السياق يجب أن تكون stable حتى ترى تغييره
  if p_apply then
    for r in
      select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f' and p.provolatile = 'i' and p.prosrc ~ 'ctx_(year|sem|prep_sem|exam_sem)\(\)'
    loop
      execute format('alter function %s stable', r.f);
      الدالة := r.f::text; يصير := 'stable'; المواضع := 0; الحالة := 'صُححت'; return next;
    end loop;
  end if;
end $$;
revoke all on function public.ctx_migrate_sem(boolean) from public, anon, authenticated;

select * from ctx_migrate_sem(false);
