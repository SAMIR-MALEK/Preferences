-- ═══════════════════════════════════════════════════════════════════════════
-- ربط دوال قاعدة البيانات بالسياق الأكاديمي (يتطلب academic_context.sql قبله)
-- يأخذ التعريف الحالي لكل دالة فيها الموسم مكتوبا '2026-2027' من قاعدة البيانات نفسها،
-- ويستبدل به ctx_year()، ثم يعيد إنشاءها. وكذلك القيم الافتراضية للأعمدة.
--   select * from ctx_migrate(false);   -- معاينة: ما سيتغير، دون تغيير
--   select * from ctx_migrate(true);    -- تطبيق
-- الدوال التي يظهر فيها الموسم داخل نص SQL ديناميكي (''2026-2027'') لا تُلمس وتُذكر في التقرير.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.ctx_migrate(p_apply boolean default false)
returns table(النوع text, الاسم text, الحالة text)
language plpgsql security definer set search_path = public as $$
declare r record; v_def text; v_new text;
begin
  -- 1) الدوال
  for r in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname not in ('ctx_migrate', 'ctx_set', 'ctx_year', 'ctx_sem', 'ctx_prep_sem')
       and pg_get_functiondef(p.oid) like '%''2026-2027''%'
     order by p.proname
  loop
    v_def := pg_get_functiondef(r.oid);
    if v_def like '%''''2026-2027''''%' then
      النوع := 'دالة'; الاسم := r.proname || '(' || r.args || ')'; الحالة := 'لم تُلمس: الموسم داخل نص ديناميكي — تُراجع يدويا';
      return next; continue;
    end if;
    v_new := replace(v_def, '''2026-2027''', 'ctx_year()');
    النوع := 'دالة'; الاسم := r.proname || '(' || r.args || ')';
    if p_apply then
      begin
        execute v_new;
        الحالة := 'رُبطت بـ ctx_year()';
      exception when others then
        الحالة := 'خطأ: ' || sqlerrm;
      end;
    else
      الحالة := 'ستُربط بـ ctx_year() (' || (length(v_def) - length(replace(v_def, '''2026-2027''', ''))) / 11 || ' موضع)';
    end if;
    return next;
  end loop;

  -- 2) القيم الافتراضية للأعمدة
  for r in
    select c.table_name, c.column_name
      from information_schema.columns c
     where c.table_schema = 'public' and c.column_default like '%''2026-2027''%'
     order by 1, 2
  loop
    النوع := 'عمود'; الاسم := r.table_name || '.' || r.column_name;
    if p_apply then
      begin
        execute format('alter table public.%I alter column %I set default ctx_year()', r.table_name, r.column_name);
        الحالة := 'القيمة الافتراضية صارت ctx_year()';
      exception when others then
        الحالة := 'خطأ: ' || sqlerrm;
      end;
    else
      الحالة := 'ستصير قيمته الافتراضية ctx_year()';
    end if;
    return next;
  end loop;

  -- 3) سياسات وصفحات عرض فيها الموسم مكتوبا (للعلم فقط، لا تُغيَّر آليا)
  for r in
    select 'سياسة' as k, tablename || ' / ' || policyname as nm from pg_policies
     where schemaname = 'public' and (coalesce(qual, '') || coalesce(with_check, '')) like '%2026-2027%'
    union all
    select 'عرض', viewname from pg_views where schemaname = 'public' and definition like '%2026-2027%'
  loop
    النوع := r.k; الاسم := r.nm; الحالة := 'للمراجعة اليدوية'; return next;
  end loop;
end $$;
revoke all on function public.ctx_migrate(boolean) from public, anon, authenticated;

select * from ctx_migrate(false);
