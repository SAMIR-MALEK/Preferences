-- ═══════════════════════════════════════════════════════════════════════════
-- جلسة حقيقية لفضاء الطالب (الخطوة 2 من 2) — تُشغَّل بعد دمج تحديث الواجهة
-- يغلق الطريق القديم: لا يمكن بعد اليوم استدعاء أي عملية تأخذ رقم البكالوريا مباشرة،
-- ولا الدخول برقم البكالوريا وسنتها. الطريق الوحيد: الدخول بحساب Moodle ثم student_call.
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare f record; n int := 0;
begin
  for f in select p.oid::regprocedure as sig
             from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname = 'public'
              and ('p_bac' = any(p.proargnames) or p.proname = 'student_login')
              and p.proname not in ('student_call', 'student_login_moodle') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    n := n + 1;
  end loop;
  raise notice 'أُغلقت % دالة', n;
end $$;

-- تحقق: يجب ألا يبقى أي سطر
select p.oid::regprocedure as still_open
from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
where ns.nspname = 'public'
  and ('p_bac' = any(p.proargnames) or p.proname = 'student_login')
  and p.proname not in ('student_call', 'student_login_moodle')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
