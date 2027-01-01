import { useEffect, useState } from 'react';
import { CalendarDays, Bell, Send, Clock, Gavel, CalendarCheck, ScrollText, ListChecks, Users, BookOpen, Globe } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchAll } from '../../lib/attendance';
import { ctx, semName } from '../../lib/academicContext';

// لوحة الإدارة — الموسم الجاري (نفس نسق اللوحة السابقة)
// رئيس القسم: نفس الصفحة محصورة في مستويات قسمه، عدا ما لا يُقسَّم (إشغال القاعات)

const SEM = 1;
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const isVac = (u: any) => /^v/i.test(String(u || ''));
const fmt = (iso: string | null) => iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '';

interface Props {
  setTab: (t: any) => void;
  department: string | null;            // رئيس القسم: 'عام' | 'خاص'
  allowedLevelCodes: string[] | null;   // نطاق رئيس القسم
  tutoratMode: 'admin' | 'dept' | null;
}

export default function AdminHomeNow({ setTab, department, allowedLevelCodes, tutoratMode }: Props) {
  const [d, setD] = useState<any>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const safe = async <T,>(p: PromiseLike<T>, fb: T): Promise<T> => { try { return await p; } catch { return fb; } };

      // ── المستويات والنطاق ──
      const { data: lv } = await supabase.from('levels').select('id, code, name_ar, department');
      const levels = lv || [];
      const scope = new Set(levels.filter((l: any) => !allowedLevelCodes || allowedLevelCodes.includes(l.code)).map((l: any) => String(l.id)));
      const inScope = (levelId: any) => !allowedLevelCodes || scope.has(String(levelId));

      // ── اليوم ──
      const now = new Date();
      const dayName = DAYS[now.getDay()];
      const { data: tsAll } = await supabase.from('time_slots').select('id, day');
      const todaySlots = (tsAll || []).filter((t: any) => t.day === dayName);
      const slotIds = todaySlots.map((t: any) => t.id);
      const { count: roomCount } = await supabase.from('rooms').select('id', { count: 'exact', head: true }).eq('is_active', true);
      let today = { td: 0, lec: 0, perm: 0, vac: 0, occ: 0, has: slotIds.length > 0 };
      if (slotIds.length > 0) {
        const sch = await safe(fetchAll<any>(() => supabase.from('schedules')
          .select('id, room_id, time_slot_id, assignment:assignments(teaching_type, professor_id, level_id, professor:professors(username))')
          .in('time_slot_id', slotIds).eq('academic_year', ctx.year).eq('semester', SEM).order('id')), [] as any[]);
        const mine = sch.filter((s: any) => s.assignment && inScope(s.assignment.level_id));
        const perm = new Set<string>(), vac = new Set<string>();
        mine.forEach((s: any) => {
          const pid = s.assignment.professor_id; if (!pid) return;
          (isVac(s.assignment.professor?.username) ? vac : perm).add(pid);
        });
        const used = new Set(sch.filter((s: any) => s.room_id).map((s: any) => `${s.room_id}_${s.time_slot_id}`));
        const cap = (roomCount || 0) * slotIds.length;
        today = {
          td: mine.filter((s: any) => s.assignment.teaching_type === 'أعمال موجهة').length,
          lec: mine.filter((s: any) => s.assignment.teaching_type === 'محاضرة').length,
          perm: perm.size, vac: vac.size, occ: cap > 0 ? Math.round((used.size / cap) * 100) : 0, has: true,
        };
      }

      // ── رغبات السداسي الثاني ──
      const [wp, wx, wm, wl, ws, st] = await Promise.all([
        safe(fetchAll<any>(() => supabase.from('professors').select('id, username, wishes_locked_s2').eq('is_active', true).order('id')), [] as any[]),
        safe(supabase.rpc('thesis_exempt_ids').then(r => (r.data as string[] | null) || []), [] as string[]),
        safe(fetchAll<any>(() => supabase.from('modules').select('id, level_id, has_lectures, has_td').eq('semester', 2).eq('is_active', true).order('id')), [] as any[]),
        safe(supabase.from('level_semesters').select('level_id, num_sections, num_groups').eq('semester', 2).then(r => r.data || []), [] as any[]),
        safe(fetchAll<any>(() => supabase.from('wishes').select('professor_id, module_id, teaching_type')
          .eq('academic_year', ctx.year).eq('semester', 2).order('id')), [] as any[]),
        safe(supabase.from('academic_settings').select('registration_deadline').eq('academic_year', ctx.year).maybeSingle().then(r => r.data), null as any),
      ]);
      const exempt = new Set(wx);
      const required = wp.filter((p: any) => !isVac(p.username) && !exempt.has(p.id));
      const wCount = new Map<string, number>();
      ws.forEach((w: any) => wCount.set(w.professor_id, (wCount.get(w.professor_id) || 0) + 1));
      const sent = required.filter((p: any) => p.wishes_locked_s2).length;
      const started = required.filter((p: any) => !p.wishes_locked_s2 && (wCount.get(p.id) || 0) > 0).length;
      const cov = { none: 0, short: 0, compete: 0, ok: 0 } as Record<string, number>;
      wm.filter((m: any) => inScope(m.level_id)).forEach((m: any) => {
        const ls = wl.find((x: any) => x.level_id === m.level_id);
        [...(m.has_lectures ? ['محاضرة'] : []), ...(m.has_td ? ['أعمال موجهة'] : [])].forEach(type => {
          const need = ls ? (type === 'محاضرة' ? ls.num_sections : ls.num_sections * ls.num_groups) : 1;
          const all = ws.filter((w: any) => w.module_id === m.id && w.teaching_type === type).length;
          cov[all === 0 ? 'none' : all < need ? 'short' : all > need ? 'compete' : 'ok']++;
        });
      });
      const wishes = { required: required.length, sent, started, notStarted: required.length - sent - started,
        deadline: st?.registration_deadline || null, cov };

      // ── الامتحانات والطعون والمذكرات (دالة واحدة) ──
      const { data: hs } = await supabase.rpc('admin_home_stats', { p_dept: department });

      if (alive) setD({
        dayName, dateStr: `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`, today,
        wishes, hs: hs || null,
      });
    })();
    return () => { alive = false; };
  }, [department, allowedLevelCodes?.join(','), tutoratMode]);

  if (!d) return <div className="flex justify-center p-10"><div className="animate-spin h-6 w-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full" /></div>;

  const t = d.today;
  const w = d.wishes;
  const hs = d.hs;
  const ex = hs?.exams, xl = hs?.excl, th = hs?.thesis;
  const daysTo = (iso: string | null) => {
    if (!iso) return null;
    const a = new Date(); a.setHours(0, 0, 0, 0);
    const b = new Date(String(iso).slice(0, 10) + 'T00:00:00');
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  };
  const dl = w.deadline ? new Date(String(w.deadline).replace(' ', 'T')) : null;
  const wOpen = !!dl && dl.getTime() > Date.now();
  const wLeft = dl ? Math.ceil((dl.getTime() - Date.now()) / 86400000) : null;
  const wPct = w.required ? Math.round(w.sent * 100 / w.required) : 0;
  const exTo = daysTo(ex?.first_day), exEnd = daysTo(ex?.last_day);
  const exState = exTo == null ? '' : exTo > 0 ? `تبدأ بعد ${exTo} ${exTo === 1 ? 'يوم' : 'أيام'} (${fmt(ex.first_day)})`
    : exEnd != null && exEnd >= 0 ? 'الدورة جارية' : 'انتهت الدورة';

  // يحتاج انتباهك: يظهر السطر إن كان فيه شيء
  const lines: { n: string; t: string; tab: string; c: string; show: boolean }[] = [
    { n: String(w.required - w.sent), t: `أستاذا دائما لم يُرسلوا رغبات السداسي الثاني${wOpen ? ` — يبقى ${wLeft} ${wLeft === 1 ? 'يوم' : 'أيام'}` : ' — انقضى الأجل'}`,
      tab: 'wishes', c: '#dc2626', show: !department && w.required - w.sent > 0 },
    { n: String(w.cov.none), t: 'مقياس/نوع في السداسي الثاني بلا أي رغبة', tab: 'wishes', c: '#dc2626', show: w.cov.none > 0 },
    { n: String(xl?.pending || 0), t: 'طعن في الإقصاء ينتظر القرار', tab: 'examstudents', c: '#d97706', show: (xl?.pending || 0) > 0 },
    { n: String(xl?.overdue || 0), t: 'إحالة تجاوزت 24 ساعة دون رأي أستاذ الأعمال الموجهة', tab: 'examstudents', c: '#dc2626', show: (xl?.overdue || 0) > 0 },
    { n: '!', t: `المراقبة غير منشورة${exTo != null && exTo > 0 ? ` — الامتحانات بعد ${exTo} ${exTo === 1 ? 'يوم' : 'أيام'}` : ''}`,
      tab: 'examsupervision', c: '#d97706', show: !!ex && ex.exams > 0 && !ex.pub_supervision },
    { n: String(ex?.no_lead || 0), t: 'امتحان بلا مسؤول مقياس', tab: 'examprogram', c: '#dc2626', show: (ex?.no_lead || 0) > 0 },
    { n: String(th?.draft || 0), t: 'تخصص لم يُرسل محضر دراسة العناوين', tab: 'thesis', c: '#d97706', show: (th?.draft || 0) > 0 },
    { n: String((th?.confirmed || 0) - (th?.approved || 0)), t: 'محضر مؤكَّد ينتظر مصادقة اللجنة العلمية', tab: 'thesis', c: '#0891b2',
      show: (th?.confirmed || 0) - (th?.approved || 0) > 0 },
    { n: String((th?.approved || 0) - (th?.decided || 0)), t: 'تخصص صادقت عليه اللجنة وينتظر قرار رئيس القسم', tab: 'thesis', c: '#0891b2',
      show: (th?.approved || 0) - (th?.decided || 0) > 0 },
  ];
  const shown = lines.filter(l => l.show);

  // ── عناصر البطاقات ──
  const Card = ({ icon: Icon, title, sub, chip, tab, children }: { icon: any; title: string; sub?: string; chip?: string; tab: string; children: any }) => (
    <button onClick={() => setTab(tab)} className="w-full text-right bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm hover:shadow-md transition-shadow block">
      <div className="bg-[#1a3a6b] px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="w-5 h-5 text-[#c9a227] flex-shrink-0" />
          <div className="min-w-0">
            <p className="font-display font-bold text-white text-[15px] leading-tight">{title}</p>
            {sub && <p className="text-[11px] text-blue-100/80 leading-tight mt-0.5">{sub}</p>}
          </div>
        </div>
        {chip && <span className="bg-[#c9a227] text-[#3b2a00] text-[11px] font-bold rounded-full px-2.5 py-1 whitespace-nowrap">{chip}</span>}
      </div>
      {children}
    </button>
  );
  const Sec = ({ icon: Icon, title, right, last, children }: { icon?: any; title?: string; right?: any; last?: boolean; children: any }) => (
    <div className={`px-4 py-3 ${last ? '' : 'border-b border-gray-100'}`}>
      {(title || right) && (
        <div className="flex items-baseline justify-between gap-2 mb-2">
          {title && <p className="text-xs font-bold text-gray-700 flex items-center gap-1">{Icon && <Icon className="w-3.5 h-3.5 text-[#c9a227]" />}{title}</p>}
          {right && <span className="text-xs text-gray-500">{right}</span>}
        </div>
      )}
      {children}
    </div>
  );
  // خانات أرقام بحدود (tone: لون الخانة إن كانت تستدعي الانتباه)
  const Cells = ({ items, cols }: { items: { v: any; l: string; tone?: 'green' | 'amber' | 'red' | 'blue' | 'cyan' }[]; cols: string }) => {
    const T: Record<string, [string, string, string]> = {
      green: ['#f0fdf4', '#15803d', '#166534'], amber: ['#fffbeb', '#b45309', '#92400e'], red: ['#fef2f2', '#b91c1c', '#991b1b'],
      blue: ['#eff6ff', '#1d4ed8', '#1e3a8a'], cyan: ['#ecfeff', '#0e7490', '#155e75'],
    };
    return (
      <div className={`grid ${cols} gap-px bg-gray-100 border-b border-gray-100`}>
        {items.map(x => {
          const t = x.tone ? T[x.tone] : null;
          return (
            <div key={x.l} className="py-2.5 px-1 text-center min-w-0" style={{ background: t?.[0] || '#fff' }}>
              <p className="font-display font-bold text-xl leading-tight" style={{ color: t?.[1] || '#1a3a6b' }}>{x.v ?? '—'}</p>
              <p className="text-[11px] leading-tight mt-0.5" style={{ color: t?.[2] || '#6b7280' }}>{x.l}</p>
            </div>
          );
        })}
      </div>
    );
  };
  const Bar = ({ parts }: { parts: { v: number; c: string }[] }) => {
    const tot = parts.reduce((a, p) => a + (p.v || 0), 0);
    return (
      <div className="flex h-2.5 rounded-full overflow-hidden bg-gray-100">
        {tot > 0 && parts.map((p, i) => p.v > 0 && <div key={i} style={{ width: `${(p.v * 100) / tot}%`, background: p.c }} />)}
      </div>
    );
  };
  const Legend = ({ items }: { items: { l: string; v: any; c: string }[] }) => (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 mt-2">
      {items.map(x => (
        <span key={x.l} className="text-xs flex items-center gap-1.5 text-gray-700">
          <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: x.c }} />{x.l} <b className="text-gray-900">{x.v}</b>
        </span>
      ))}
    </div>
  );
  const Pub = ({ ok, l }: { ok: boolean; l: string }) => (
    <div className={`rounded-lg border px-2 py-1.5 text-center text-xs font-bold ${ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-gray-50 border-gray-200 text-gray-500'}`}>{ok ? '✓' : '○'} {l}</div>
  );
  const thChip = !th ? '' : th.specs && th.decided === th.specs ? 'مكتمل' : th.confirmed > th.approved ? 'تنتظر اللجنة العلمية'
    : th.approved > th.decided ? 'تنتظر قرار رئيس القسم' : th.draft + th.submitted > 0 ? 'قيد الإعداد' : '';

  return (
    <div className="space-y-5 animate-fade-in">
      <div>
        <h2 className="font-display font-bold text-gray-900 text-xl">الإدارة</h2>
        <p className="text-gray-500 text-sm">الموسم الجامعي {ctx.label}{department ? ` — قسم القانون ${department}` : ''}</p>
      </div>

      {/* شريط اليوم — صغير */}
      <button onClick={() => setTab('schedule')}
        className="w-full bg-white border border-gray-100 shadow-sm rounded-xl px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-right hover:shadow-md transition-shadow">
        <span className="flex items-center gap-1 font-bold text-[#1a3a6b]"><CalendarDays className="w-3.5 h-3.5" /> اليوم {d.dayName} {d.dateStr}</span>
        {t.has ? (
          <>
            <span className="text-gray-300">|</span><span><b className="text-gray-900">{t.td}</b> <span className="text-gray-500">حصة أعمال موجهة</span></span>
            <span className="text-gray-300">|</span><span><b className="text-gray-900">{t.lec}</b> <span className="text-gray-500">محاضرة</span></span>
            <span className="text-gray-300">|</span><span><b className="text-gray-900">{t.perm}</b> <span className="text-gray-500">أستاذا دائما اليوم</span></span>
            <span className="text-gray-300">|</span><span><b className="text-gray-900">{t.vac}</b> <span className="text-gray-500">أستاذا مؤقتا اليوم</span></span>
            <span className="text-gray-300">|</span><span><span className="text-gray-500">إشغال القاعات اليوم</span> <b className="text-gray-900">{t.occ}%</b></span>
          </>
        ) : <span className="text-gray-500">لا حصص مبرمجة اليوم</span>}
      </button>

      {/* اللافتة: المرحلة الجارية */}
      {(() => {
        const totCov = w.cov.none + w.cov.short + w.cov.compete + w.cov.ok;
        const covPct = totCov ? Math.round((w.cov.ok + w.cov.compete) * 100 / totCov) : 0;
        const pct = department ? covPct : wPct;
        return (
          <button onClick={() => setTab('wishes')} className="w-full text-right bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] rounded-2xl p-5 text-white relative overflow-hidden">
            <div className="absolute inset-0 opacity-[0.04]"
              style={{ backgroundImage: 'radial-gradient(#c9a227 1px,transparent 1px)', backgroundSize: '20px 20px' }} />
            <div className="relative flex items-center justify-between flex-wrap gap-4">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Bell className="w-4 h-4 text-[#c9a227]" />
                  <span className="text-[#c9a227] text-xs font-semibold">مرحلة رغبات السداسي الثاني{dl ? (wOpen ? ` — يبقى ${wLeft} ${wLeft === 1 ? 'يوم' : 'أيام'}` : ' — انقضى الأجل') : ''}</span>
                </div>
                {department ? (
                  <>
                    <h3 className="font-display font-bold text-xl">تغطية المقاييس: {covPct}%</h3>
                    <p className="text-gray-300 text-sm mt-1">{w.cov.ok + w.cov.compete} مقياسا/نوعا مغطى من {totCov} — بلا رغبات {w.cov.none}</p>
                  </>
                ) : (
                  <>
                    <h3 className="font-display font-bold text-xl">نسبة الإرسال: {wPct}%</h3>
                    <p className="text-gray-300 text-sm mt-1">{w.sent} أستاذا أرسلوا من {w.required} — بقي {Math.max(0, w.required - w.sent)}{dl ? ` · الأجل ${String(w.deadline).slice(8, 10)}/${String(w.deadline).slice(5, 7)} على ${String(w.deadline).slice(11, 16)}` : ''}</p>
                  </>
                )}
              </div>
              <div className="w-16 h-16 relative flex-shrink-0">
                <svg width="64" height="64" viewBox="0 0 36 36" style={{ transform: 'rotate(-90deg)' }}>
                  <circle cx="18" cy="18" r="14" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="3" />
                  <circle cx="18" cy="18" r="14" fill="none" stroke="#c9a227" strokeWidth="3"
                    strokeDasharray={`${(pct / 100) * 87.96} ${87.96}`} strokeLinecap="round" />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center font-display font-bold text-white text-sm">{pct}%</div>
              </div>
            </div>
          </button>
        );
      })()}

      {/* المربعات */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          ...(!department ? [
            { l: 'أرسلوا رغباتهم', v: w.sent, i: Send, c: '#059669', bg: 'rgba(5,150,105,.08)', t: 'wishes' },
            { l: 'لم يُرسلوا', v: Math.max(0, w.required - w.sent), i: Clock, c: '#d97706', bg: 'rgba(217,119,6,.08)', t: 'wishes' },
          ] : [
            { l: 'مقاييس بلا رغبات', v: w.cov.none, i: Clock, c: '#dc2626', bg: 'rgba(220,38,38,.07)', t: 'wishes' },
            { l: 'مقاييس فيها تنافس', v: w.cov.compete, i: Send, c: '#1d4ed8', bg: 'rgba(29,78,216,.08)', t: 'wishes' },
          ]),
          { l: exTo != null && exTo > 0 ? 'يوما على الامتحانات' : 'الامتحانات', v: exTo != null && exTo > 0 ? exTo : (exState || '—'), i: CalendarCheck, c: '#1a3a6b', bg: 'rgba(26,58,107,.08)', t: 'examsupervision' },
          { l: 'طعون تنتظر القرار', v: xl ? xl.pending + xl.waiting_prof : '—', i: Gavel, c: '#c9a227', bg: 'rgba(201,162,39,.10)', t: 'examstudents' },
          { l: 'محاضر تنتظر اللجنة', v: th ? Math.max(0, th.confirmed - th.approved) : '—', i: ScrollText, c: '#0891b2', bg: 'rgba(8,145,178,.08)', t: 'thesis' },
        ].map(s => {
          const Icon = s.i;
          return (
            <button key={s.l} onClick={() => setTab(s.t)}
              className="bg-white rounded-xl p-3 border border-gray-100 shadow-sm text-right hover:shadow-md transition-all cursor-pointer"
              onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-2px)')}
              onMouseLeave={e => (e.currentTarget.style.transform = 'none')}>
              <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-2" style={{ background: s.bg }}>
                <Icon style={{ color: s.c }} size={18} />
              </div>
              <p className="font-display font-bold text-2xl text-gray-900">{s.v}</p>
              <p className="text-gray-400 text-xs mt-1">{s.l}</p>
            </button>
          );
        })}
      </div>

      {/* 1) رغبات السداسي الثاني */}
      <Card icon={ListChecks} title="رغبات السداسي الثاني" tab="wishes"
        sub={dl ? `الأجل ${String(w.deadline).slice(8, 10)}/${String(w.deadline).slice(5, 7)} على ${String(w.deadline).slice(11, 16)}` : undefined}
        chip={dl ? (wOpen ? `مفتوح · يبقى ${wLeft} ${wLeft === 1 ? 'يوم' : 'أيام'}` : 'مغلق') : undefined}>
        {!department && (
          <>
            <Sec icon={Users} title="الأساتذة الدائمون" right={<>المعنيون <b className="text-gray-900">{w.required}</b></>}>
              <Bar parts={[{ v: w.sent, c: '#15803d' }, { v: w.started, c: '#d97706' }, { v: w.notStarted, c: '#dc2626' }]} />
            </Sec>
            <Cells cols="grid-cols-3" items={[
              { v: `${w.sent} (${wPct}%)`, l: 'أرسلوا', tone: 'green' },
              { v: w.started, l: 'بدأوا ولم يرسلوا', tone: 'amber' },
              { v: w.notStarted, l: 'لم يبدأوا', tone: 'red' },
            ]} />
          </>
        )}
        <Sec icon={BookOpen} title="تغطية المقاييس" last>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { l: 'بلا رغبات', v: w.cov.none, k: 'bg-red-50 border-red-200 text-red-800' },
              { l: 'أقل من الحاجة', v: w.cov.short, k: 'bg-amber-50 border-amber-200 text-amber-800' },
              { l: 'تنافس', v: w.cov.compete, k: 'bg-blue-50 border-blue-200 text-blue-800' },
              { l: 'متوازن', v: w.cov.ok, k: 'bg-green-50 border-green-200 text-green-800' },
            ].map(x => (
              <div key={x.l} className={`rounded-lg border px-3 py-2 flex items-center justify-between text-xs ${x.k}`}><span>{x.l}</span><b className="text-sm">{x.v}</b></div>
            ))}
          </div>
        </Sec>
      </Card>

      {/* 2) امتحانات الدورة الجارية */}
      {ex && (
        <Card icon={CalendarCheck} title={`امتحانات السداسي ${semName(ctx.exam)}`} tab="examsupervision"
          sub={ex.first_day ? `من ${fmt(ex.first_day)} إلى ${fmt(ex.last_day)}` : undefined}
          chip={exTo == null ? undefined : exTo > 0 ? `بعد ${exTo} ${exTo === 1 ? 'يوم' : 'أيام'}` : exState}>
          <Cells cols="grid-cols-3 sm:grid-cols-6" items={[
            { v: ex.days, l: 'أيام' }, { v: ex.periods, l: 'فترة' }, { v: ex.exams, l: 'امتحانا' },
            { v: ex.students, l: 'طالبا' }, { v: ex.rooms, l: 'قاعة' },
            { v: ex.no_perm, l: 'محل دون دائم', tone: ex.no_perm ? 'amber' : 'green' },
          ]} />
          <Sec icon={Users} title="المراقبة" right={ex.reserve != null ? <>احتياط <b className="text-gray-900">{ex.reserve}</b> حصة</> : undefined}>
            <Bar parts={[{ v: ex.perm, c: '#1a3a6b' }, { v: ex.vac, c: '#c9a227' }]} />
            <Legend items={[{ l: 'دائما', v: ex.perm, c: '#1a3a6b' }, { l: 'مؤقتا', v: ex.vac, c: '#c9a227' }]} />
          </Sec>
          <Sec icon={Globe} title="النشر" last={!xl}>
            <div className="grid grid-cols-3 gap-2">
              <Pub ok={!!ex.pub_program} l="البرنامج" /><Pub ok={!!ex.pub_rooms} l="القاعات" /><Pub ok={!!ex.pub_supervision} l="المراقبة" />
            </div>
          </Sec>
          {xl && (
            <Sec icon={Gavel} title="الإقصاء والطعون" last
              right={<><b className="text-gray-900">{xl.students}</b> طالبا مقصى · <b className="text-gray-900">{xl.appeals}</b> طعنا</>}>
              <Bar parts={[{ v: xl.pending, c: '#d97706' }, { v: xl.waiting_prof, c: '#0891b2' }, { v: xl.accepted, c: '#15803d' }, { v: xl.rejected, c: '#dc2626' }]} />
              <Legend items={[
                { l: 'ينتظر القرار', v: xl.pending, c: '#d97706' }, { l: 'محال إلى الأستاذ', v: xl.waiting_prof, c: '#0891b2' },
                { l: 'مقبول', v: xl.accepted, c: '#15803d' }, { l: 'مرفوض', v: xl.rejected, c: '#dc2626' },
              ]} />
            </Sec>
          )}
        </Card>
      )}

      {/* 3) المذكرات */}
      {th && (
        <Card icon={ScrollText} title="المذكرات — محاضر دراسة العناوين" tab="thesis"
          sub={`${th.titles} عنوانا في ${th.specs} تخصصا`} chip={thChip || undefined}>
          <Sec last>
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { v: th.draft, l: 'لم يُرسل', t: ['#fef2f2', '#b91c1c', '#991b1b'] },
                { v: th.submitted, l: 'أرسله مسؤول التخصص', t: ['#fffbeb', '#b45309', '#92400e'] },
                { v: th.confirmed, l: 'أكّدته الشعبة/الميدان', t: ['#ecfeff', '#0e7490', '#155e75'] },
                { v: th.approved, l: 'صادقت عليه اللجنة', t: ['#eff6ff', '#1d4ed8', '#1e3a8a'] },
                { v: th.decided, l: 'قرار رئيس القسم', t: ['#f0fdf4', '#15803d', '#166534'] },
              ].map(x => (
                <div key={x.l} className="rounded-lg py-2 px-1 text-center" style={{ background: x.t[0] }}>
                  <p className="font-display font-bold text-xl leading-tight" style={{ color: x.t[1] }}>{x.v}</p>
                  <p className="text-[10px] leading-tight mt-0.5" style={{ color: x.t[2] }}>{x.l}</p>
                </div>
              ))}
            </div>
          </Sec>
        </Card>
      )}

      {/* يحتاج انتباهك */}
      <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
        <h3 className="font-display font-bold text-gray-800 text-sm mb-4">يحتاج انتباهك</h3>
        <div className="space-y-3">
          {!shown.length && (
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 text-white" style={{ background: '#15803d', border: '2px solid #15803d' }}>✓</div>
              <span className="flex-1 text-sm text-green-700">لا شيء معلق</span>
            </div>
          )}
          {shown.map((s, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="min-w-8 h-8 px-1.5 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                style={{ background: `${s.c}15`, color: s.c, border: `2px solid ${s.c}` }}>
                {s.n}
              </div>
              <span className="flex-1 text-sm text-slate-600">{s.t}</span>
              <button onClick={() => setTab(s.tab)}
                className="text-xs px-3 py-1 rounded-lg transition-colors hover:opacity-80 flex-shrink-0"
                style={{ background: `${s.c}12`, color: s.c }}>
                انتقل →
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* إجراءات سريعة */}
      <div className="bg-white rounded-xl p-4 border border-gray-100 shadow-sm">
        <h3 className="font-display font-bold text-gray-800 text-sm mb-3">إجراءات سريعة</h3>
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'رغبات السداسي الثاني', tab: 'wishes', style: { background: 'linear-gradient(135deg,#1a3a6b,#0d2040)', color: 'white' } },
            { label: 'المراقبة', tab: 'examsupervision', style: { background: 'linear-gradient(135deg,#c9a227,#a07820)', color: 'white' } },
            { label: 'الطعون', tab: 'examstudents', style: { background: 'linear-gradient(135deg,#059669,#065f46)', color: 'white' } },
            { label: 'المذكرات', tab: 'thesis', style: { background: '#f1f5f9', color: '#475569' } },
          ].map(a => (
            <button key={a.label} onClick={() => setTab(a.tab)}
              className="px-4 py-2 rounded-xl text-xs font-medium transition-all hover:opacity-90" style={a.style}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
