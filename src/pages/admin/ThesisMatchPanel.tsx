import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import Projects1275 from './Projects1275';
import { ThesisTitle } from '../../components/ThesisTitle';
import { Loader2, AlertCircle, CheckCircle2, Search, Minus, Plus, X, Settings, MoreHorizontal, AlertTriangle } from 'lucide-react';

// اختيار الطلبة — لوحة الإدارة ورئيسي القسمين:
// ملخص، تنبيهات، ثم تبويبات (الطلبة / الأساتذة / مشاريع 1275 / السجل). الإعدادات في نافذة جانبية.

const DEPT_LABEL: Record<string, string> = { 'الكل': 'القسمان معا', 'عام': 'القانون العام', 'خاص': 'القانون الخاص' };
const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const byAr = (a: any, b: any) => String(a ?? '').localeCompare(String(b ?? ''), 'ar');
const shortSpec = (l: string) => String(l || '').replace(/^ماستر 2\s*/, '');
// العدد مع المعدود: 1 طالب، 2 طالبان، 3–10 طلبة، 11+ طالبا
const count = (n: number, [one, two, few, many]: [string, string, string, string]) =>
  n === 1 ? `${one} واحد` : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;
const STU: [string, string, string, string] = ['طالب', 'طالبان', 'طلبة', 'طالبا'];
const TEAMS: [string, string, string, string] = ['فريق', 'فريقان', 'فرق', 'فريقا'];
const fmtAt = (s: string) => new Date(s).toLocaleString('ar-DZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function rpc<T = any>(fn: string, args: Record<string, any> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const FIELDS: [string, string, number, number][] = [
  ['team_min', 'أدنى عدد طلبة في المذكرة', 1, 5],
  ['team_max', 'أقصى عدد طلبة في المذكرة', 1, 5],
  ['req_min', 'أدنى عدد طلبات للفريق', 1, 10],
  ['req_max', 'أقصى عدد طلبات للفريق', 1, 10],
  ['prof_cap', 'الحد الأقصى للفرق عند كل أستاذ', 1, 30],
  ['wait_days', 'مهلة السحب دون رد (أيام)', 1, 30],
];

type St = 'none' | 'part' | 'ready' | 'sent' | 'won' | 'solo' | 'p1275';
const ST: Record<St, [string, string]> = {
  none: ['بلا فريق', 'bg-red-50 text-red-700'],
  part: ['فريق ناقص', 'bg-amber-50 text-amber-700'],
  ready: ['فريق مكتمل', 'bg-gray-100 text-gray-600'],
  sent: ['أرسل طلبات', 'bg-blue-50 text-blue-700'],
  won: ['له عنوان', 'bg-green-50 text-green-700'],
  solo: ['مذكرة فردية', 'bg-violet-50 text-violet-700'],
  p1275: ['مشروع 1275', 'bg-yellow-50 text-yellow-800'],
};

export default function ThesisMatchPanel({ department }: { department: string | null }) {
  const [dept, setDept] = useState<string>(department || 'الكل');
  const depts = dept === 'الكل' ? ['عام', 'خاص'] : [dept];
  const [D, setD] = useState<any>(null);              // { ds: tm_admin_get[], teams, projects, log }
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<'students' | 'profs' | 'p1275' | 'log'>('students');
  const [drawer, setDrawer] = useState(false);
  const [q, setQ] = useState('');
  const [fSpec, setFSpec] = useState('');
  const [fSt, setFSt] = useState<string>('all');
  const [limit, setLimit] = useState(40);
  const [menu, setMenu] = useState<string | null>(null);
  const [joinFor, setJoinFor] = useState<any>(null);
  const [pend, setPend] = useState<{ id: string; text: string; go: () => Promise<any> } | null>(null);

  async function load() {
    try {
      const [ds, tls, prs, logs] = await Promise.all([
        Promise.all(depts.map(x => rpc('tm_admin_get', { p_dept: x }))),
        Promise.all(depts.map(x => rpc<any[]>('tm_admin_teams', { p_dept: x }))),
        Promise.all(depts.map(x => rpc<any[]>('tm_projects_list', { p_dept: x }).catch(() => []))),
        Promise.all(depts.map(x => rpc<any[]>('tm_admin_log', { p_dept: x, p_limit: 150 }).catch(() => []))),
      ]);
      setD({ ds, tls, prs, logs });
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setLoading(false);
  }
  useEffect(() => { setLoading(true); setMsg(null); load(); /* eslint-disable-next-line */ }, [dept]);

  async function act(key: string, fn: () => Promise<any>, okText: string) {
    setBusy(key); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: okText }); await load(); }
    catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy('');
  }
  const ask = (id: string, text: string, go: () => Promise<any>) => { setMsg(null); setMenu(null); setPend({ id, text, go }); };

  // ── دمج القسمين في قائمة طلبة واحدة ──
  const M = useMemo(() => {
    if (!D) return null;
    const students: any[] = [];
    D.tls.forEach((tl: any[], i: number) => (tl || []).forEach(t => (t.members || []).forEach((m: any) => students.push({
      id: m.id, name: m.name, bac: m.bac, level: t.level, dept: depts[i], team: t, mates: t.members.filter((x: any) => x.id !== m.id).map((x: any) => x.name),
      st: (t.won ? 'won' : t.sent ? 'sent' : t.ready ? 'ready' : 'part') as St, stuck: t.stuck }))));
    D.ds.forEach((d: any, i: number) => (d.alone || []).forEach((a: any) => students.push({
      id: a.id, name: a.name, bac: a.bac, level: a.level, dept: depts[i], team: null, mates: [], st: (a.solo ? 'solo' : 'none') as St })));
    D.prs.forEach((pl: any[], i: number) => (pl || []).forEach(p => (p.members || []).forEach((m: any) => students.push({
      id: m.id, name: m.name, bac: '', level: m.level, dept: depts[i], team: null, mates: [], st: 'p1275' as St, proj: p.code }))));
    students.sort((a, b) => byAr(a.level, b.level) || byAr(a.name, b.name));
    const profs = new Map<string, any>();
    D.ds.forEach((d: any, i: number) => (d.profs || []).forEach((p: any) => {
      const e = profs.get(p.id); if (e) e.titles += p.titles; else profs.set(p.id, { ...p, dept: depts[i], late: 0 });
    }));
    const lateByName = new Map<string, number>();
    D.ds.forEach((d: any) => (d.late || []).forEach((l: any) => lateByName.set(l.name, (lateByName.get(l.name) || 0) + l.n)));
    profs.forEach(p => { p.late = lateByName.get(p.name) || 0; });
    const log = D.logs.flat().sort((a: any, b: any) => String(b.at).localeCompare(String(a.at)));
    const s0 = D.ds[0];
    return { students, profs: [...profs.values()].sort((a, b) => byAr(a.name, b.name)), log, settings: s0.settings, enabled: s0.enabled,
      isSuper: s0.is_super, canSettings: !!s0.can_settings, lateProfs: lateByName.size,
      teams: D.tls.reduce((a: number, t: any[]) => a + (t || []).length, 0) };
  }, [D]);  // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;
  if (!M) return msg ? <Msg m={msg} /> : null;

  const L = M.students;
  const cnt = (k: string) => L.filter(s => s.st === k).length;
  const stuckTeams = new Set(L.filter(s => s.stuck).map(s => s.team.no)).size;
  const specs = [...new Set(L.map(s => s.level))];
  const R = L.filter(s => (fSt === 'all' || s.st === fSt || (fSt === 'stuck' && s.stuck))
    && (!fSpec || s.level === fSpec)
    && (!q.trim() || s.name.includes(q.trim()) || (s.bac && s.bac.includes(q.trim())) || (s.team && String(s.team.no) === q.trim())));
  const max = M.settings.team_max;
  const showFilter = (k: string) => { setFSt(k); setTab('students'); setLimit(40); };

  const confirmRow = (id: string) => pend?.id === id && (
    <div className="flex items-center gap-2 flex-wrap bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mt-2">
      <span className="flex-1 min-w-[160px] text-sm text-amber-900">{pend.text}</span>
      <button onClick={async () => { const p = pend; setPend(null); await p.go(); }} disabled={!!busy}
        className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-1.5 rounded-lg text-sm font-bold">{busy && <Loader2 className="w-4 h-4 animate-spin" />}تأكيد</button>
      <button onClick={() => setPend(null)} className="text-sm text-gray-500 px-2">تراجع</button>
    </div>
  );

  function actions(s: any): [string, () => void, boolean?][] {
    const a: [string, () => void, boolean?][] = [];
    if (s.st === 'none' || s.st === 'solo') a.push(['ضمّ إلى فريق…', () => { setMenu(null); setJoinFor({ key: s.id, student: s, mode: 'join' }); }]);
    if (s.st === 'none') a.push(['السماح بمذكرة فردية', () => ask(s.id, `السماح لـ${s.name} بمذكرة فردية؟`, () => act('solo', () => rpc('tm_admin_solo', { p_dept: s.dept, p_student: s.id, p_on: true }), `سُمح لـ${s.name} بمذكرة فردية.`))]);
    if (s.st === 'solo') a.push(['إلغاء المذكرة الفردية', () => ask(s.id, `إلغاء إذن المذكرة الفردية لـ${s.name}؟`, () => act('solo', () => rpc('tm_admin_solo', { p_dept: s.dept, p_student: s.id, p_on: false }), `أُلغي إذن ${s.name}.`)), true]);
    if (s.team) {
      if (s.team.n < max) a.push(['إضافة زميل إلى فريقه…', () => { setMenu(null); setJoinFor({ key: s.id, student: s, mode: 'add' }); }]);
      a.push(['إخراجه من الفريق', () => ask(s.id, s.team.n === 1 ? `إخراج ${s.name}؟ ستُحذف المذكرة ${s.team.no}${s.team.won ? ' ويتحرر عنوانها' : ''}.` : `إخراج ${s.name} من المذكرة ${s.team.no}؟`,
        () => act('rm', () => rpc('tm_admin_team_leave', { p_dept: s.dept, p_student: s.id }), `أُخرج ${s.name} من المذكرة ${s.team.no}.`)), true]);
    }
    if (s.st === 'p1275') a.push(['فتح مشاريع 1275', () => { setMenu(null); setTab('p1275'); }]);
    return a;
  }

  return (
    <div className="space-y-4" onClick={() => menu && setMenu(null)}>
      {/* الرأس: القسم، حالة الخدمة، الإعدادات */}
      <div className="flex items-center gap-2 flex-wrap">
        {!department ? (
          <div className="flex bg-white border border-gray-200 rounded-xl p-1">
            {(['الكل', 'عام', 'خاص'] as const).map(d => (
              <button key={d} onClick={() => setDept(d)} className={`px-3 py-1.5 rounded-lg text-sm ${dept === d ? 'bg-[#1a3a6b] text-white font-bold' : 'text-gray-500'}`}>{DEPT_LABEL[d]}</button>
            ))}
          </div>
        ) : <b className="text-sm text-gray-700">قسم {DEPT_LABEL[department]}</b>}
        <span className={`text-xs rounded-full px-2.5 py-1 ${M.enabled ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{M.enabled ? 'الخدمة مفعّلة للطلبة' : 'الخدمة غير مفعّلة'}</span>
        <span className="text-xs text-gray-500">الدورة {M.settings.round}: {fmtDate(M.settings.opens_on)} ← {fmtDate(M.settings.closes_on)}</span>
        <button onClick={() => setDrawer(true)} className="mr-auto flex items-center gap-1.5 border border-gray-200 bg-white rounded-xl px-3 py-2 text-sm"><Settings className="w-4 h-4" />الإعدادات</button>
      </div>

      {msg && <Msg m={msg} />}

      {/* الملخص */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Kpi n={L.length} l="طالبا في الماستر 2" />
        <Kpi n={M.teams} l="فريقا تكوّن" />
        <Kpi n={cnt('won')} l="طالبا له عنوان" />
        <Kpi n={M.lateProfs} l={`أساتذة لم يردوا منذ ${M.settings.wait_days} أيام`} />
      </div>

      {/* التنبيهات */}
      {([[cnt('none'), `${count(cnt('none'), STU)} بلا فريق`, 'none'], [cnt('part'), `${count(cnt('part'), STU)} في فرق ناقصة`, 'part'],
         [stuckTeams, `${count(stuckTeams, TEAMS)} رُفضت طلباتها ولا مذكرة لها`, 'stuck']] as [number, string, string][])
        .filter(([n]) => n > 0).map(([, l, k]) => (
          <div key={k} className="flex items-center gap-2 bg-amber-50 text-amber-800 rounded-xl px-4 py-2.5 text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" /><span className="flex-1">{l}</span>
            <button onClick={() => showFilter(k)} className="font-bold underline">عرضهم</button>
          </div>
        ))}

      {/* التبويبات */}
      <div className="flex gap-1 border-b border-gray-200 overflow-x-auto">
        {([['students', 'الطلبة'], ['profs', 'الأساتذة'], ['p1275', 'مشاريع 1275'], ['log', 'السجل']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px ${tab === k ? 'border-[#1a3a6b] text-[#1a3a6b] font-bold' : 'border-transparent text-gray-500'}`}>{l}</button>
        ))}
      </div>

      {tab === 'students' && (
        <div className="space-y-3">
          <div className="flex gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input value={q} onChange={e => { setQ(e.target.value); setLimit(40); }} placeholder="بحث: الاسم، رقم البكالوريا، رقم المذكرة" className="w-full border border-gray-200 rounded-xl pr-9 pl-3 py-2 text-sm bg-white" />
            </div>
            <select value={fSpec} onChange={e => { setFSpec(e.target.value); setLimit(40); }} className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white">
              <option value="">كل التخصصات</option>
              {specs.map(s => <option key={s} value={s}>{shortSpec(s)}</option>)}
            </select>
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {(['all', 'none', 'part', 'ready', 'sent', 'won', 'solo', 'p1275'] as const).map(k => (
              <button key={k} onClick={() => showFilter(k)} className={`text-xs rounded-full px-3 py-1.5 border ${fSt === k ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white border-gray-200 text-gray-600'}`}>
                {k === 'all' ? 'الكل' : ST[k][0]} <span className="opacity-70 tabular-nums">{k === 'all' ? L.length : cnt(k)}</span>
              </button>
            ))}
            {fSt === 'stuck' && <span className="text-xs rounded-full px-3 py-1.5 bg-[#1a3a6b] text-white">رُفضت طلباتهم</span>}
          </div>

          <div className="bg-white border border-gray-100 rounded-2xl shadow-sm divide-y divide-gray-100">
            {R.slice(0, limit).map(s => (
              <div key={s.id} className="px-4 py-3">
                <div className="flex items-start gap-3 flex-wrap">
                  <div className="flex-1 min-w-[170px]">
                    <p className="text-sm font-bold text-gray-800">{s.name}</p>
                    <p className="text-xs text-gray-500">{shortSpec(s.level)}{dept === 'الكل' ? ` — ${DEPT_LABEL[s.dept]}` : ''}{s.bac ? <> — <span dir="ltr">{s.bac}</span></> : null}</p>
                  </div>
                  <div className="w-full sm:w-auto sm:min-w-[170px] text-sm text-gray-700 order-3 sm:order-none">
                    {s.team ? <>المذكرة {s.team.no}{s.mates.length > 0 && <span className="block text-xs text-gray-500">مع {s.mates.join('، ')}</span>}</>
                      : s.proj ? <span dir="ltr">{s.proj}</span> : <span className="text-gray-300">—</span>}
                  </div>
                  <div className="sm:w-[220px] order-4 sm:order-none">
                    <span className={`text-xs rounded-full px-2.5 py-1 whitespace-nowrap ${ST[s.st as St][1]}`}>{ST[s.st as St][0]}</span>
                    {s.stuck && <span className="text-xs rounded-full px-2.5 py-1 bg-red-50 text-red-700 mr-1">رُفضت طلباته</span>}
                    {s.team?.won && <div className="text-xs text-gray-600 mt-1"><ThesisTitle as="span" t={s.team.won} className="block" />{s.team.prof}</div>}
                  </div>
                  {actions(s).length > 0 && (
                    <div className="relative order-2 sm:order-none" onClick={e => e.stopPropagation()}>
                      <button onClick={() => setMenu(menu === s.id ? null : s.id)} aria-label="إجراءات" className="w-9 h-8 border border-gray-200 rounded-lg flex items-center justify-center text-gray-600"><MoreHorizontal className="w-4 h-4" /></button>
                      {menu === s.id && (
                        <div className="absolute left-0 top-9 z-20 bg-white border border-gray-200 rounded-xl shadow-lg p-1 min-w-[200px]">
                          {actions(s).map(([l, f, danger]) => <button key={l} onClick={f} className={`block w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 ${danger ? 'text-red-600' : ''}`}>{l}</button>)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {joinFor?.key === s.id && (
                  <StudentPicker dept={s.dept} level={s.level} exclude={s.id}
                    label={joinFor.mode === 'join' ? `ضمّ ${s.name} إلى فريق الطالب:` : `إضافة طالب إلى المذكرة ${s.team?.no}:`}
                    onCancel={() => setJoinFor(null)}
                    onPick={w => { setJoinFor(null); joinFor.mode === 'join'
                      ? ask(s.id, `ضمّ ${s.name} إلى فريق ${w.name}${w.team ? ` (المذكرة ${w.team})` : ' (فريق جديد)'}؟`, () => act('join', () => rpc('tm_admin_team_join', { p_dept: s.dept, p_student: s.id, p_with: w.id }), `ضُمّ ${s.name} إلى فريق ${w.name}.`))
                      : ask(s.id, `إضافة ${w.name}${w.team ? ` (في المذكرة ${w.team})` : ''} إلى المذكرة ${s.team.no}؟`, () => act('join', () => rpc('tm_admin_team_join', { p_dept: s.dept, p_student: w.id, p_with: s.id }), `أُضيف ${w.name} إلى المذكرة ${s.team.no}.`)); }} />
                )}
                {confirmRow(s.id)}
              </div>
            ))}
            {R.length === 0 && <p className="text-sm text-gray-400 text-center py-8">لا أحد.</p>}
          </div>
          {R.length > limit && <button onClick={() => setLimit(l => l + 40)} className="w-full text-sm text-[#1a3a6b] font-bold py-2">عرض المزيد ({R.length - limit})</button>}
        </div>
      )}

      {tab === 'profs' && (
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm divide-y divide-gray-100">
          {M.profs.map(p => (
            <div key={p.id} className="px-4 py-3 flex items-center gap-3 flex-wrap">
              <span className="flex-1 min-w-[150px] text-sm font-bold text-gray-800">{p.name}<span className="block text-xs font-normal text-gray-500">{p.titles} عناوين مقبولة</span></span>
              {p.late > 0 && <span className="text-xs rounded-full px-2.5 py-1 bg-amber-50 text-amber-700">{p.late} {p.late === 1 ? 'طلب ينتظر' : 'طلبات تنتظر'} الرد</span>}
              <span className="text-xs text-gray-500">الفرق</span>
              <span className="flex items-center bg-gray-50 border border-gray-200 rounded-lg">
                <button onClick={() => act('cap', () => rpc('tm_admin_cap', { p_dept: p.dept, p_prof: p.id, p_cap: Math.max(p.count, p.cap - 1) }), `حد ${p.name}: ${Math.max(p.count, p.cap - 1)}`)} disabled={p.cap <= p.count || !!busy} aria-label="إنقاص" className="w-7 h-7 flex items-center justify-center text-[#1a3a6b] disabled:opacity-30"><Minus className="w-3.5 h-3.5" /></button>
                <span className="text-sm tabular-nums px-1" dir="ltr">{p.count}/{p.cap}</span>
                <button onClick={() => act('cap', () => rpc('tm_admin_cap', { p_dept: p.dept, p_prof: p.id, p_cap: p.cap + 1 }), `حد ${p.name}: ${p.cap + 1}`)} disabled={!!busy} aria-label="زيادة" className="w-7 h-7 flex items-center justify-center text-[#1a3a6b]"><Plus className="w-3.5 h-3.5" /></button>
              </span>
              {p.custom && <button onClick={() => act('cap', () => rpc('tm_admin_cap', { p_dept: p.dept, p_prof: p.id, p_cap: null }), `أُلغي استثناء ${p.name}.`)} className="text-xs text-gray-500 underline">إلغاء الاستثناء</button>}
            </div>
          ))}
          {M.profs.length === 0 && <p className="text-sm text-gray-400 text-center py-8">لا توجد عناوين مقبولة بعد.</p>}
        </div>
      )}

      {tab === 'p1275' && depts.map(d => (
        <div key={d} className="space-y-1">
          {dept === 'الكل' && <p className="text-xs font-bold text-gray-500 px-1">قسم {DEPT_LABEL[d]}</p>}
          <Projects1275 dept={d} onChanged={load} setMsg={setMsg} />
        </div>
      ))}

      {tab === 'log' && (
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm divide-y divide-gray-100">
          {M.log.slice(0, 200).map((g: any, i: number) => (
            <div key={i} className="px-4 py-2.5 flex gap-3 text-sm flex-wrap">
              <span className="text-xs text-gray-400 tabular-nums w-28 shrink-0" dir="ltr">{fmtAt(g.at)}</span>
              <span className="text-xs text-gray-500 w-20 shrink-0">المذكرة {g.no}</span>
              <span className="flex-1 min-w-[180px] text-gray-700">{g.text}</span>
            </div>
          ))}
          {M.log.length === 0 && <p className="text-sm text-gray-400 text-center py-8">لا عمليات بعد.</p>}
        </div>
      )}

      {drawer && <SettingsDrawer M={M} busy={busy} onClose={() => setDrawer(false)} act={act} />}
    </div>
  );
}

// ═══ الإعدادات والدورات (للكلية كلها) — نافذة جانبية ═══
function SettingsDrawer({ M, busy, onClose, act }: { M: any; busy: string; onClose: () => void; act: (k: string, f: () => Promise<any>, t: string) => Promise<void> }) {
  const s = M.settings, can = M.canSettings;
  const [form, setForm] = useState<any>({ ...s, opens_on: s.opens_on || '', closes_on: s.closes_on || '' });
  const [round, setRound] = useState({ opens: '', closes: '' });
  const [pend, setPend] = useState<{ text: string; go: () => Promise<any> } | null>(null);
  const changes = [
    ...FIELDS.filter(([k]) => Number(form[k]) !== Number(s[k])).map(([k, l]) => `${l}: ${s[k]} ← ${form[k]}`),
    ...((form.opens_on || null) !== (s.opens_on || null) ? [`بداية الدورة: ${fmtDate(s.opens_on)} ← ${fmtDate(form.opens_on || null)}`] : []),
    ...((form.closes_on || null) !== (s.closes_on || null) ? [`آخر يوم: ${fmtDate(s.closes_on)} ← ${fmtDate(form.closes_on || null)}`] : []),
  ];
  const formOk = form.team_min <= form.team_max && form.req_min <= form.req_max && (!form.opens_on || !form.closes_on || form.opens_on <= form.closes_on);
  const bar = pend && (
    <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 space-y-2">
      <p className="text-sm text-amber-900">{pend.text}</p>
      <div className="flex gap-2"><button onClick={async () => { const p = pend; setPend(null); await p.go(); }} disabled={!!busy} className="bg-[#1a3a6b] text-white px-4 py-1.5 rounded-lg text-sm font-bold">تأكيد</button>
        <button onClick={() => setPend(null)} className="text-sm text-gray-500 px-2">تراجع</button></div>
    </div>
  );
  return (
    <div className="fixed inset-0 z-40 flex" onClick={onClose}>
      <div className="absolute inset-0 bg-black/30" />
      <aside className="relative mr-auto h-full w-full max-w-md bg-white shadow-xl overflow-y-auto p-5 space-y-4" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center"><h3 className="flex-1 font-bold text-lg text-gray-800">الإعدادات — للكلية كلها</h3>
          <button onClick={onClose} aria-label="إغلاق" className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100"><X className="w-4 h-4" /></button></div>
        <p className="text-xs text-gray-500">{can ? 'تسري على القسمين معا. كل حفظ يطلب تأكيدا.' : 'تضبطها إدارة الكلية، وتسري على القسمين.'}</p>

        {M.isSuper && <SwitchRow M={M} busy={busy} act={act} />}

        <div>
          {FIELDS.map(([k, l, min, mx]) => (
            <div key={k} className="flex items-center justify-between gap-3 py-2 border-b border-gray-50">
              <span className="text-sm">{l}</span>
              <span className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-xl p-0.5">
                {can && <button onClick={() => setForm((f: any) => ({ ...f, [k]: Math.max(min, Number(f[k]) - 1) }))} aria-label="إنقاص" className="w-8 h-8 rounded-lg text-[#1a3a6b] flex items-center justify-center"><Minus className="w-4 h-4" /></button>}
                <span className="w-9 text-center font-bold tabular-nums">{form[k]}</span>
                {can && <button onClick={() => setForm((f: any) => ({ ...f, [k]: Math.min(mx, Number(f[k]) + 1) }))} aria-label="زيادة" className="w-8 h-8 rounded-lg text-[#1a3a6b] flex items-center justify-center"><Plus className="w-4 h-4" /></button>}
              </span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-gray-600">بداية الدورة {s.round}
            <input type="date" disabled={!can} value={form.opens_on} onChange={e => setForm((f: any) => ({ ...f, opens_on: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
          <label className="text-xs font-semibold text-gray-600">آخر يوم فيها
            <input type="date" disabled={!can} value={form.closes_on} onChange={e => setForm((f: any) => ({ ...f, closes_on: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
        </div>
        {!formOk && <p className="text-xs text-red-600">الأدنى لا يتجاوز الأقصى، والبداية قبل النهاية.</p>}
        {can && changes.length > 0 && formOk && !pend && (
          <button onClick={() => setPend({ text: 'حفظ للكلية كلها: ' + changes.join('، ') + '؟',
            go: () => act('set', () => rpc('tm_admin_set', { p_dept: 'عام', p: { ...Object.fromEntries(FIELDS.map(([k]) => [k, Number(form[k])])), opens_on: form.opens_on || '', closes_on: form.closes_on || '' } }), 'حُفظت الإعدادات.') })}
            className="w-full bg-[#1a3a6b] text-white rounded-xl py-2.5 text-sm font-bold">حفظ التغييرات ({changes.length})</button>
        )}

        {can && (
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <p className="font-bold text-sm text-gray-800">دورة جديدة</p>
            <p className="text-xs text-gray-500">لا يطلب فيها إلا من بقي بلا مذكرة، ولا تظهر إلا العناوين المتبقية.</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-gray-600">بداية الدورة {s.round + 1}
                <input type="date" value={round.opens} onChange={e => setRound(r => ({ ...r, opens: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
              <label className="text-xs font-semibold text-gray-600">آخر يوم فيها
                <input type="date" value={round.closes} onChange={e => setRound(r => ({ ...r, closes: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
            </div>
            {!pend && <button onClick={() => setPend({ text: `فتح الدورة ${s.round + 1} للقسمين من ${fmtDate(round.opens)} إلى ${fmtDate(round.closes)}؟ لا تراجع عن فتح دورة.`,
              go: () => act('round', () => rpc('tm_admin_round', { p_dept: 'عام', p_opens: round.opens, p_closes: round.closes }), `فُتحت الدورة ${s.round + 1}.`).then(() => setRound({ opens: '', closes: '' })) })}
              disabled={!round.opens || !round.closes || round.closes < round.opens}
              className="w-full border border-gray-200 rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">فتح الدورة {s.round + 1}</button>}
          </div>
        )}
        {bar}
      </aside>
    </div>
  );
}

function SwitchRow({ M, busy, act }: { M: any; busy: string; act: (k: string, f: () => Promise<any>, t: string) => Promise<void> }) {
  const [sure, setSure] = useState(false);
  return (
    <div className={`rounded-xl border p-3 flex items-center gap-2 flex-wrap ${M.enabled ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}>
      <p className="flex-1 text-sm"><b>{M.enabled ? 'الخدمة مفعّلة' : 'الخدمة غير مفعّلة'}</b><span className="block text-xs text-gray-600">{M.enabled ? 'يراها الطلبة والأساتذة.' : 'لا يراها الطلبة ولا الأساتذة.'}</span></p>
      {!sure ? <button onClick={() => setSure(true)} className={`px-3 py-1.5 rounded-lg text-sm font-bold ${M.enabled ? 'bg-white border border-red-200 text-red-600' : 'bg-green-700 text-white'}`}>{M.enabled ? 'إيقاف' : 'تشغيل للجميع'}</button>
        : <span className="flex items-center gap-2"><button onClick={() => act('sw', () => rpc('tm_switch_set', { p_on: !M.enabled }), M.enabled ? 'أُوقفت الخدمة.' : 'شُغّلت الخدمة.').then(() => setSure(false))} disabled={!!busy} className="bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-sm font-bold">تأكيد</button>
          <button onClick={() => setSure(false)} className="text-sm text-gray-500">تراجع</button></span>}
    </div>
  );
}

// بحث عن طالب من التخصص نفسه
function StudentPicker({ dept, exclude, level, label, onPick, onCancel }: {
  dept: string; exclude: string | null; level: string; label: string; onPick: (s: any) => void; onCancel: () => void;
}) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setRes([]); return; }
    const t = setTimeout(async () => {
      setLoading(true);
      try { setRes(((await rpc<any[]>('tm_admin_students', { p_dept: dept, p_q: q.trim() })) || []).filter(x => x.id !== exclude && x.level === level)); }
      catch { setRes([]); }
      setLoading(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q, dept, exclude, level]);
  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2 mt-2">
      <div className="flex items-center gap-2"><b className="flex-1 text-xs">{label}<span className="block font-normal text-gray-500">طلبة {shortSpec(level)} فقط</span></b>
        <button onClick={onCancel} aria-label="إغلاق" className="text-gray-400"><X className="w-4 h-4" /></button></div>
      <input value={q} onChange={e => setQ(e.target.value)} autoFocus placeholder="الاسم أو رقم التسجيل أو رقم البكالوريا" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" />
      {loading && <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
      <div className="divide-y divide-gray-100 max-h-56 overflow-y-auto">
        {res.map(r => (
          <button key={r.id} onClick={() => onPick(r)} disabled={!!r.project} className="w-full text-right py-2 text-sm flex items-center gap-2 disabled:opacity-40">
            <span className="flex-1">{r.name}<span className="block text-[11px] text-gray-400">{r.bac ? <span dir="ltr">{r.bac}</span> : null}</span></span>
            <span className="text-[11px] text-gray-500">{r.project ? `مشروع ${r.project}` : r.team ? `المذكرة ${r.team}` : 'بلا فريق'}</span>
          </button>
        ))}
        {q.trim().length >= 2 && !loading && res.length === 0 && <p className="text-xs text-gray-400 py-2">لا نتائج.</p>}
      </div>
    </div>
  );
}

function Msg({ m }: { m: { ok: boolean; text: string } }) {
  return (
    <p className={`flex items-start gap-2 text-sm rounded-xl px-4 py-3 border ${m.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
      {m.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}{m.text}
    </p>
  );
}
function Kpi({ n, l }: { n: any; l: string }) {
  return <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3"><b className="block text-2xl tabular-nums text-[#1a3a6b]">{n}</b><span className="text-xs text-gray-500">{l}</span></div>;
}
