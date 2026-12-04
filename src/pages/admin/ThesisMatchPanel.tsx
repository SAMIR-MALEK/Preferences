import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import Projects1275 from './Projects1275';
import { Loader2, AlertCircle, CheckCircle2, Power, Search, Minus, Plus, X, UserPlus } from 'lucide-react';

// لوحة رئيس القسم: اختيار الطلبة للعناوين — الإعدادات، الدورات، الاستثناءات، المتابعة

const DEPT_LABEL: Record<string, string> = { 'الكل': 'القسمان معا', 'عام': 'قسم القانون العام', 'خاص': 'قسم القانون الخاص' };
const byAr = (a: any, b: any) => String(a ?? '').localeCompare(String(b ?? ''), 'ar');

// عرض القسمين معا (الإدارة): دمج لوحتي القسمين، مع وسم كل عنصر بقسمه
function mergeDepts(ds: any[], tls: any[][], depts: string[]) {
  const tag = (arr: any[] | null | undefined, d: string) => (arr || []).map(x => ({ ...x, dept: d }));
  if (ds.length === 1) return { data: { ...ds[0], alone: tag(ds[0].alone, depts[0]), profs: tag(ds[0].profs, depts[0]), stuck: tag(ds[0].stuck, depts[0]) }, teams: tag(tls[0], depts[0]) };
  const stats = Object.fromEntries(Object.keys(ds[0].stats || {}).map(k => [k, ds.reduce((a, d) => a + Number(d.stats?.[k] || 0), 0)]));
  const profs = new Map<string, any>();
  ds.forEach((d, i) => (d.profs || []).forEach((p: any) => {
    const e = profs.get(p.id);
    if (e) e.titles += p.titles; else profs.set(p.id, { ...p, dept: depts[i] });
  }));
  const late = new Map<string, number>();
  ds.forEach(d => (d.late || []).forEach((l: any) => late.set(l.name, (late.get(l.name) || 0) + l.n)));
  return {
    data: {
      ...ds[0], stats,
      alone: ds.flatMap((d, i) => tag(d.alone, depts[i])).sort((a, b) => byAr(a.level, b.level) || byAr(a.name, b.name)),
      profs: [...profs.values()].sort((a, b) => byAr(a.name, b.name)),
      late: [...late.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n),
      stuck: ds.flatMap((d, i) => tag(d.stuck, depts[i])).sort((a, b) => a.no - b.no),
    },
    teams: tls.flatMap((t, i) => tag(t, depts[i])).sort((a, b) => a.no - b.no),
  };
}
const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');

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

export default function ThesisMatchPanel({ department }: { department: string | null }) {
  const [dept, setDept] = useState<string>(department || 'الكل');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [round, setRound] = useState({ opens: '', closes: '' });
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [q, setQ] = useState('');
  const [teams, setTeams] = useState<any[]>([]);
  const [tq, setTq] = useState('');
  const [tAll, setTAll] = useState(false);
  const [tSpec, setTSpec] = useState('');
  const [aSpec, setASpec] = useState('');
  const [aSt, setASt] = useState<'all' | 'none' | 'solo'>('all');
  const [joinFor, setJoinFor] = useState<string | null>(null);     // معرّف الطالب أو «team:رقم»
  const [rmFor, setRmFor] = useState<string | null>(null);
  // تأكيد قبل كل قرار: يظهر شريط «تأكيد / تراجع» في مكان الزر
  const [pend, setPend] = useState<{ id: string; text: string; go: () => Promise<any> } | null>(null);
  const ask = (id: string, text: string, go: () => Promise<any>) => { setMsg(null); setPend({ id, text, go }); };
  const confirmBar = (id: string) => pend?.id === id && (
    <div className="basis-full w-full flex items-center gap-2 flex-wrap bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
      <span className="flex-1 min-w-[160px] text-sm text-amber-900">{pend.text}</span>
      <button onClick={async () => { const p = pend; setPend(null); await p.go(); }} disabled={!!busy}
        className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-1.5 rounded-lg text-sm font-bold">{busy && <Loader2 className="w-4 h-4 animate-spin" />}تأكيد</button>
      <button onClick={() => setPend(null)} className="text-sm text-gray-500 px-2">تراجع</button>
    </div>
  );

  async function load() {
    try {
      const depts = dept === 'الكل' ? ['عام', 'خاص'] : [dept];
      const ds = await Promise.all(depts.map(x => rpc('tm_admin_get', { p_dept: x })));
      const tls = await Promise.all(depts.map(x => rpc<any[]>('tm_admin_teams', { p_dept: x })));
      const m = mergeDepts(ds, tls, depts);
      const d = m.data;
      setData(d);
      setTeams(m.teams);
      setForm({ ...d.settings, opens_on: d.settings.opens_on || '', closes_on: d.settings.closes_on || '' });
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

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;
  if (!data) return msg ? <Msg m={msg} /> : null;

  const s = data.settings, st = data.stats;
  const changed = FIELDS.some(([k]) => Number(form[k]) !== Number(s[k])) || (form.opens_on || null) !== (s.opens_on || null) || (form.closes_on || null) !== (s.closes_on || null);
  const formOk = form.team_min <= form.team_max && form.req_min <= form.req_max && (!form.opens_on || !form.closes_on || form.opens_on <= form.closes_on);
  const aloneAll: any[] = data.alone || [];
  const alone: any[] = aloneAll.filter((a: any) => (!aSpec || a.level === aSpec)
    && (aSt === 'all' || (aSt === 'solo' ? a.solo : !a.solo))
    && (!q.trim() || a.name.includes(q.trim()) || (a.bac && String(a.bac).includes(q.trim()))));
  const specCount = (list: any[]) => [...list.reduce((m, x) => m.set(x.level, (m.get(x.level) || 0) + 1), new Map<string, number>()).entries()]
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'ar'));
  const shortSpec = (l: string) => String(l || '').replace(/^ماستر 2\s*/, '');
  const teamsShown = teams.filter(t => (tAll || !t.ready) && (!tSpec || t.level === tSpec)
    && (!tq.trim() || String(t.no) === tq.trim() || (t.members || []).some((m: any) => m.name.includes(tq.trim()))));

  return (
    <div className="space-y-4">
      {!department && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-1.5 flex gap-1">
          {(['الكل', 'عام', 'خاص'] as const).map(d => (
            <button key={d} onClick={() => setDept(d)}
              className={`flex-1 py-2 rounded-xl text-sm font-bold ${dept === d ? 'bg-[#1a3a6b] text-white' : 'text-gray-500'}`}>{DEPT_LABEL[d]}</button>
          ))}
        </div>
      )}

      {/* المفتاح الرئيسي */}
      <div className={`rounded-2xl border p-4 flex items-center gap-3 flex-wrap ${data.enabled ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}>
        <Power className={`w-5 h-5 ${data.enabled ? 'text-green-700' : 'text-gray-400'}`} />
        <p className="flex-1 text-sm min-w-[200px]">
          <b>{data.enabled ? 'الخدمة مفعّلة' : 'الخدمة غير مفعّلة'}</b>
          <span className="block text-xs text-gray-600">{data.enabled ? 'يراها الطلبة والأساتذة الآن.' : 'لا يراها الطلبة ولا الأساتذة. اضبط الإعدادات مسبقا.'}{!data.is_super && ' التشغيل من صلاحية المشرف العام.'}</span>
        </p>
        {data.is_super && (!confirmSwitch
          ? <button onClick={() => setConfirmSwitch(true)} className={`px-4 py-2 rounded-xl text-sm font-bold ${data.enabled ? 'bg-white border border-red-200 text-red-600' : 'bg-green-700 text-white'}`}>{data.enabled ? 'إيقاف' : 'تشغيل للجميع'}</button>
          : <span className="flex items-center gap-2">
              <button onClick={() => act('sw', () => rpc('tm_switch_set', { p_on: !data.enabled }), data.enabled ? 'أُوقفت الخدمة.' : 'شُغّلت الخدمة للطلبة والأساتذة.').then(() => setConfirmSwitch(false))}
                className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold">{busy === 'sw' && <Loader2 className="w-4 h-4 animate-spin" />}تأكيد</button>
              <button onClick={() => setConfirmSwitch(false)} className="text-sm text-gray-500">تراجع</button>
            </span>)}
      </div>

      {msg && <Msg m={msg} />}

      {/* المؤشرات */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Kpi n={st.teams} l="مذكرة تكوّنت" />
        <Kpi n={st.no_team} l="طالبا بلا فريق" alert={st.no_team > 0} />
        <Kpi n={`${st.taken}/${st.titles}`} l="عنوانا أُخذ" />
        <Kpi n={st.pending} l="طلبا ينتظر الرد" />
      </div>

      {/* الإعدادات */}
      <Card title="إعدادات التسجيل — للكلية كلها">
        <p className="text-xs text-gray-500">{data.can_settings ? 'تسري على القسمين معا.' : 'تسري على القسمين معا، وتضبطها إدارة الكلية.'}</p>
        {FIELDS.map(([k, l, min, max]) => (
          <div key={k} className="flex items-center justify-between gap-3 py-1.5 border-b border-gray-50 last:border-0">
            <span className="text-sm">{l}</span>
            <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-xl p-0.5">
              {data.can_settings && <button onClick={() => setForm((f: any) => ({ ...f, [k]: Math.max(min, Number(f[k]) - 1) }))} aria-label="إنقاص" className="w-8 h-8 rounded-lg text-[#1a3a6b] flex items-center justify-center"><Minus className="w-4 h-4" /></button>}
              <span className="w-10 text-center font-bold tabular-nums">{form[k]}</span>
              {data.can_settings && <button onClick={() => setForm((f: any) => ({ ...f, [k]: Math.min(max, Number(f[k]) + 1) }))} aria-label="زيادة" className="w-8 h-8 rounded-lg text-[#1a3a6b] flex items-center justify-center"><Plus className="w-4 h-4" /></button>}
            </div>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-gray-600">بداية الدورة {s.round}
            <input type="date" disabled={!data.can_settings} value={form.opens_on} onChange={e => setForm((f: any) => ({ ...f, opens_on: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
          <label className="text-xs font-semibold text-gray-600">آخر يوم فيها
            <input type="date" disabled={!data.can_settings} value={form.closes_on} onChange={e => setForm((f: any) => ({ ...f, closes_on: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
        </div>
        {!formOk && <p className="text-xs text-red-600">تحقق من القيم: الأدنى لا يتجاوز الأقصى، والبداية قبل النهاية.</p>}
        {data.can_settings && <>
        {confirmBar('set')}
        <button onClick={() => ask('set', 'حفظ التغييرات للكلية كلها: ' + [
            ...FIELDS.filter(([k]) => Number(form[k]) !== Number(s[k])).map(([k, l]) => `${l}: ${s[k]} ← ${form[k]}`),
            ...((form.opens_on || null) !== (s.opens_on || null) ? [`بداية الدورة: ${fmtDate(s.opens_on)} ← ${fmtDate(form.opens_on || null)}`] : []),
            ...((form.closes_on || null) !== (s.closes_on || null) ? [`آخر يوم: ${fmtDate(s.closes_on)} ← ${fmtDate(form.closes_on || null)}`] : []),
          ].join('، ') + '؟',
          () => act('set', () => rpc('tm_admin_set', { p_dept: dept, p: { ...Object.fromEntries(FIELDS.map(([k]) => [k, Number(form[k])])), opens_on: form.opens_on || '', closes_on: form.closes_on || '' } }), 'حُفظت الإعدادات.'))}
          disabled={!changed || !formOk || busy === 'set'}
          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          {busy === 'set' && <Loader2 className="w-4 h-4 animate-spin" />} حفظ
        </button>
        </>}
      </Card>

      {/* الدورات */}
      <Card title={`الدورات — الدورة ${s.round} ${s.open ? '(مفتوحة)' : '(مغلقة)'}`}>
        <p className="text-sm text-gray-600">الدورة الحالية: من {fmtDate(s.opens_on)} إلى {fmtDate(s.closes_on)}.</p>
        <div className="grid grid-cols-2 gap-3">
          <div className={`rounded-xl p-3 border ${st.teams - st.teams_won > st.available ? 'bg-red-50 border-red-200' : 'bg-gray-50 border-gray-100'}`}>
            <b className="text-2xl tabular-nums text-[#1a3a6b]">{st.teams - st.teams_won}</b><span className="block text-xs text-gray-500">فريقا بلا مذكرة</span></div>
          <div className="rounded-xl p-3 border bg-gray-50 border-gray-100">
            <b className="text-2xl tabular-nums text-[#1a3a6b]">{st.available}</b><span className="block text-xs text-gray-500">عنوانا متاحا</span></div>
        </div>
        {st.teams - st.teams_won > st.available && <p className="text-xs text-red-600">العناوين المتاحة أقل من الفرق. ارفع حدود بعض الأساتذة أو اطلب عناوين إضافية.</p>}
        <p className="text-xs text-gray-500">في الدورة الجديدة لا يطلب إلا من بقي بلا مذكرة، ولا تظهر إلا العناوين المتبقية. الدورات واحدة للقسمين{data.can_settings ? '' : '، وتفتحها إدارة الكلية'}.</p>
        {data.can_settings && <>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-gray-600">بداية الدورة {s.round + 1}
            <input type="date" value={round.opens} onChange={e => setRound(r => ({ ...r, opens: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
          <label className="text-xs font-semibold text-gray-600">آخر يوم فيها
            <input type="date" value={round.closes} onChange={e => setRound(r => ({ ...r, closes: e.target.value }))} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
        </div>
        {confirmBar('round')}
        <button onClick={() => ask('round', `فتح الدورة ${s.round + 1} للقسمين من ${fmtDate(round.opens)} إلى ${fmtDate(round.closes)}؟ لا تراجع عن فتح دورة.`,
          () => act('round', () => rpc('tm_admin_round', { p_dept: dept, p_opens: round.opens, p_closes: round.closes }), `فُتحت الدورة ${s.round + 1}.`).then(() => setRound({ opens: '', closes: '' })))}
          disabled={!round.opens || !round.closes || round.closes < round.opens || busy === 'round'}
          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          {busy === 'round' && <Loader2 className="w-4 h-4 animate-spin" />} فتح الدورة {s.round + 1}
        </button>
        </>}
      </Card>

      {/* الأساتذة والاستثناءات */}
      <Card title="عبء الأساتذة والاستثناءات">
        {(data.profs || []).map((p: any) => (
          <div key={p.id} className="flex items-center gap-3 py-1.5 border-b border-gray-50 last:border-0 flex-wrap">
            <span className="flex-1 min-w-[140px] text-sm">{p.name}{p.custom && <span className="mr-1.5 text-[10px] bg-amber-50 text-amber-700 rounded-full px-2 py-0.5">استثناء</span>}
              <span className="block text-[11px] text-gray-400">{p.titles} عناوين مقبولة</span></span>
            <div className="w-24 h-2 bg-gray-100 rounded-full overflow-hidden"><div className={`h-full ${p.count >= p.cap ? 'bg-green-600' : 'bg-[#c9a227]'}`} style={{ width: `${Math.min(100, (p.count / Math.max(1, p.cap)) * 100)}%` }} /></div>
            <span className="text-xs tabular-nums text-gray-600 w-10">{p.count}/{p.cap}</span>
            <span className="flex items-center gap-0.5 bg-gray-50 border border-gray-200 rounded-lg">
              <button onClick={() => act('cap' + p.id, () => rpc('tm_admin_cap', { p_dept: p.dept, p_prof: p.id, p_cap: Math.max(p.count, p.cap - 1) }), `حد ${p.name}: ${Math.max(p.count, p.cap - 1)}`)} disabled={p.cap <= p.count || !!busy} aria-label="إنقاص" className="w-7 h-7 flex items-center justify-center text-[#1a3a6b] disabled:opacity-30"><Minus className="w-3.5 h-3.5" /></button>
              <button onClick={() => act('cap' + p.id, () => rpc('tm_admin_cap', { p_dept: p.dept, p_prof: p.id, p_cap: p.cap + 1 }), `حد ${p.name}: ${p.cap + 1}`)} disabled={!!busy} aria-label="زيادة" className="w-7 h-7 flex items-center justify-center text-[#1a3a6b]"><Plus className="w-3.5 h-3.5" /></button>
            </span>
            {p.custom && <button onClick={() => act('cap' + p.id, () => rpc('tm_admin_cap', { p_dept: p.dept, p_prof: p.id, p_cap: null }), `أُلغي استثناء ${p.name}.`)} className="text-[11px] text-gray-500 underline">إلغاء</button>}
          </div>
        ))}
        {(data.profs || []).length === 0 && <p className="text-sm text-gray-400">لا توجد عناوين مقبولة بعد.</p>}
      </Card>

      {(dept === 'الكل' ? ['عام', 'خاص'] : [dept]).map(d => (
        <div key={d} className="space-y-1">
          {dept === 'الكل' && <p className="text-xs font-bold text-gray-500 px-1">{DEPT_LABEL[d]}</p>}
          <Projects1275 dept={d} onChanged={load} setMsg={setMsg} />
        </div>
      ))}

      {/* أساتذة لم يردوا */}
      <Card title={`أساتذة لم يردوا على طلبات منذ ${s.wait_days} أيام أو أكثر`}>
        {(data.late || []).map((l: any, i: number) => (
          <div key={i} className="flex items-center justify-between text-sm py-1"><span>{l.name}</span><span className="text-xs bg-amber-50 text-amber-700 rounded-full px-2.5 py-0.5">{l.n} {l.n === 1 ? 'طلب' : 'طلبات'}</span></div>
        ))}
        {(data.late || []).length === 0 && <p className="text-sm text-gray-400">لا أحد.</p>}
      </Card>

      {/* الفرق: تعديل استثنائي من رئيس القسم، حتى بعد الإقفال */}
      <Card title={`الفرق (${teams.length})`}>
        <p className="text-xs text-gray-500">تعديل استثنائي: إضافة طالب أو إخراجه، حتى بعد إرسال الطلبات أو قبول العنوان. كل تعديل يُسجَّل.</p>
        <div className="flex gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input value={tq} onChange={e => setTq(e.target.value)} placeholder="بحث بالاسم أو رقم المذكرة" className="w-full border border-gray-200 rounded-xl pr-9 pl-3 py-2 text-sm" />
          </div>
          <select value={tSpec} onChange={e => setTSpec(e.target.value)} className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white max-w-full">
            <option value="">كل التخصصات</option>
            {specCount(teams.filter(t => tAll || !t.ready)).map(([l, n]) => <option key={l} value={l}>{shortSpec(l)} ({n})</option>)}
          </select>
          <div className="flex bg-gray-50 border border-gray-200 rounded-xl p-0.5">
            {[[false, 'الناقصة'], [true, 'الكل']].map(([v, l]) => (
              <button key={String(v)} onClick={() => setTAll(v as boolean)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${tAll === v ? 'bg-white shadow-sm text-[#1a3a6b]' : 'text-gray-500'}`}>{l as string}</button>
            ))}
          </div>
        </div>
        <div className="max-h-[420px] overflow-y-auto divide-y divide-gray-50">
          {teamsShown.slice(0, 150).map(t => (
            <div key={t.id} className="py-2.5 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <b className="text-sm">المذكرة {t.no}</b>
                <span className="text-[11px] text-gray-400">{t.level}</span>
                <span className={`text-[11px] rounded-full px-2 py-0.5 ${t.won ? 'bg-green-50 text-green-700' : t.sent ? 'bg-blue-50 text-blue-700' : t.ready ? 'bg-gray-100 text-gray-600' : 'bg-amber-50 text-amber-700'}`}>
                  {t.won ? 'لها عنوان' : t.sent ? 'أرسلت طلبات' : t.ready ? 'مكتملة' : 'ناقصة'}</span>
              </div>
              {t.won && <p className="text-xs text-green-800">{t.won}</p>}
              <div className="flex flex-wrap gap-1.5">
                {(t.members || []).map((m: any) => (
                  <span key={m.id} className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-full pr-3 pl-1 py-0.5 text-xs">
                    {m.name}
                    {rmFor === m.id
                      ? <span className="flex items-center gap-1 mr-1">
                          <button onClick={() => act('rm', () => rpc('tm_admin_team_leave', { p_dept: t.dept, p_student: m.id }),
                            t.n === 1 ? `أُخرج ${m.name} وحُذفت المذكرة ${t.no}${t.won ? ' وتحرر عنوانها' : ''}.` : `أُخرج ${m.name} من المذكرة ${t.no}.`).then(() => setRmFor(null))}
                            className="text-red-600 font-bold">{t.n === 1 ? 'إخراج وحذف المذكرة؟' : 'إخراج؟'}</button>
                          <button onClick={() => setRmFor(null)} className="text-gray-400">لا</button>
                        </span>
                      : <button onClick={() => setRmFor(m.id)} disabled={!!busy} aria-label="إخراج" className="text-gray-400 px-0.5"><X className="w-3.5 h-3.5" /></button>}
                  </span>
                ))}
                {t.n < s.team_max && (
                  <button onClick={() => setJoinFor(joinFor === 'team:' + t.id ? null : 'team:' + t.id)} disabled={!!busy}
                    className="flex items-center gap-1 border border-dashed border-gray-300 rounded-full px-2.5 py-0.5 text-xs text-gray-500"><UserPlus className="w-3.5 h-3.5" />إضافة طالب</button>
                )}
              </div>
              {joinFor === 'team:' + t.id && (
                <StudentPicker dept={t.dept} exclude={null} level={t.level} label={`إضافة طالب إلى المذكرة ${t.no}:`} onCancel={() => setJoinFor(null)}
                  onPick={w => ask('join:' + t.id, `إضافة ${w.name}${w.team ? ` (في المذكرة ${w.team})` : ''} إلى المذكرة ${t.no}؟`,
                    () => act('join', () => rpc('tm_admin_team_join', { p_dept: t.dept, p_student: w.id, p_with: t.members[0].id }), `أُضيف ${w.name} إلى المذكرة ${t.no}.`).then(() => setJoinFor(null)))} />
              )}
              {confirmBar('join:' + t.id)}
            </div>
          ))}
          {teamsShown.length === 0 && <p className="text-sm text-gray-400 py-2">{tq.trim() || tSpec ? 'لا نتائج.' : tAll ? 'لا فرق بعد.' : 'لا فرق ناقصة.'}</p>}
        </div>
      </Card>

      {/* طلبة بلا فريق */}
      <Card title={`طلبة بلا فريق (${st.no_team})`}>
        <p className="text-xs text-gray-500">لا يطلب الطالب إلا بفريق، أو بإذن مذكرة فردية.</p>
        <div className="flex gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث بالاسم أو رقم البكالوريا" className="w-full border border-gray-200 rounded-xl pr-9 pl-3 py-2 text-sm" />
          </div>
          <select value={aSpec} onChange={e => setASpec(e.target.value)} className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white max-w-full">
            <option value="">كل التخصصات</option>
            {specCount(aloneAll).map(([l, n]) => <option key={l} value={l}>{shortSpec(l)} ({n})</option>)}
          </select>
          <div className="flex bg-gray-50 border border-gray-200 rounded-xl p-0.5">
            {([['all', 'الكل'], ['none', 'بلا إذن'], ['solo', 'مذكرة فردية']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setASt(v)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${aSt === v ? 'bg-white shadow-sm text-[#1a3a6b]' : 'text-gray-500'}`}>{l}</button>
            ))}
          </div>
        </div>
        {(aSpec || aSt !== 'all' || q.trim()) && (
          <p className="text-xs text-gray-600">{alone.length === 1 ? 'طالب واحد' : alone.length === 2 ? 'طالبان' : alone.length >= 3 && alone.length <= 10 ? `${alone.length} طلبة` : `${alone.length} طالبا`}{aSpec ? ` في ${shortSpec(aSpec)}` : ''}{aSt === 'solo' ? ' بمذكرة فردية' : aSt === 'none' ? ' بلا إذن' : ''}</p>
        )}
        <div className="max-h-[360px] overflow-y-auto divide-y divide-gray-50">
          {alone.slice(0, 200).map((a: any) => (
            <div key={a.id} className="flex items-center gap-2 py-2 flex-wrap">
              <span className="flex-1 text-sm">{a.name}<span className="block text-[11px] text-gray-400">{a.level}{a.bac ? <> — <span dir="ltr">{a.bac}</span></> : null}</span></span>
              <button onClick={() => setJoinFor(joinFor === a.id ? null : a.id)} disabled={!!busy}
                className="flex items-center gap-1 text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 font-semibold"><UserPlus className="w-3.5 h-3.5" />ضمّ إلى فريق</button>
              {a.solo
                ? <button onClick={() => ask('solo' + a.id, `إلغاء إذن المذكرة الفردية لـ${a.name}؟`, () => act('solo' + a.id, () => rpc('tm_admin_solo', { p_dept: a.dept, p_student: a.id, p_on: false }), `أُلغي إذن ${a.name}.`))} disabled={!!busy} className="text-xs bg-green-50 text-green-700 rounded-full px-2.5 py-1">مذكرة فردية ✓ (إلغاء)</button>
                : <button onClick={() => ask('solo' + a.id, `السماح لـ${a.name} بمذكرة فردية؟`, () => act('solo' + a.id, () => rpc('tm_admin_solo', { p_dept: a.dept, p_student: a.id, p_on: true }), `سُمح لـ${a.name} بمذكرة فردية.`))} disabled={!!busy} className="text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 font-semibold">السماح بمذكرة فردية</button>}
              {confirmBar('solo' + a.id)}
              {joinFor === a.id && (
                <div className="basis-full w-full">
                  <StudentPicker dept={a.dept} exclude={a.id} level={a.level} label={`ضمّ ${a.name} إلى فريق الطالب:`}
                    onCancel={() => setJoinFor(null)}
                    onPick={w => ask('join:' + a.id, `ضمّ ${a.name} إلى فريق ${w.name}${w.team ? ` (المذكرة ${w.team})` : ' (فريق جديد)'}؟`,
                      () => act('join', () => rpc('tm_admin_team_join', { p_dept: a.dept, p_student: a.id, p_with: w.id }), `ضُمّ ${a.name} إلى فريق ${w.name}.`).then(() => setJoinFor(null)))} />
                </div>
              )}
              {confirmBar('join:' + a.id)}
            </div>
          ))}
          {alone.length > 200 && <p className="text-xs text-gray-400 py-2">ابحث بالاسم أو رقم البكالوريا لعرض البقية ({alone.length}).</p>}
          {alone.length === 0 && <p className="text-sm text-gray-400 py-2">لا أحد.</p>}
        </div>
      </Card>

      {/* الفرق العالقة */}
      <Card title="فرق رُفضت طلباتها ولا مذكرة لها">
        <p className="text-xs text-gray-500">يتصل رئيس القسم بالأستاذ خارج المنصة، ثم يطلب الفريق عنوانه في الدورة الموالية.</p>
        {(data.stuck || []).map((t: any) => (
          <div key={t.no} className="py-2 border-b border-gray-50 last:border-0">
            <p className="text-sm font-bold">المذكرة {t.no} <span className="font-normal text-xs text-gray-500">— {t.pending} طلبات قائمة</span></p>
            <p className="text-xs text-gray-600">{(t.members || []).join('، ')}</p>
            <p className="text-xs text-red-700">رفضها: {(t.refused || []).join('، ')}</p>
          </div>
        ))}
        {(data.stuck || []).length === 0 && <p className="text-sm text-gray-400">لا شيء.</p>}
      </Card>
    </div>
  );
}

// بحث عن طالب من القسم (ماستر 2) لاختياره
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
    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2">
      <div className="flex items-center gap-2"><b className="flex-1 text-xs">{label}<span className="block font-normal text-gray-500">طلبة {level} فقط</span></b>
        <button onClick={onCancel} aria-label="إغلاق" className="text-gray-400"><X className="w-4 h-4" /></button></div>
      <input value={q} onChange={e => setQ(e.target.value)} autoFocus placeholder="الاسم أو رقم التسجيل أو رقم البكالوريا" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white" />
      {loading && <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
      <div className="divide-y divide-gray-100 max-h-56 overflow-y-auto">
        {res.map(r => (
          <button key={r.id} onClick={() => onPick(r)} disabled={!!r.project}
            className="w-full text-right py-2 text-sm flex items-center gap-2 disabled:opacity-40">
            <span className="flex-1">{r.name}<span className="block text-[11px] text-gray-400">{r.level}{r.bac ? <> — بكالوريا <span dir="ltr">{r.bac}</span></> : null}</span></span>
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
function Kpi({ n, l, alert }: { n: any; l: string; alert?: boolean }) {
  return <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3"><b className={`block text-2xl tabular-nums ${alert ? 'text-red-600' : 'text-[#1a3a6b]'}`}>{n}</b><span className="text-xs text-gray-500">{l}</span></div>;
}
function Card({ title, children }: { title: string; children: any }) {
  return <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3"><p className="font-bold text-gray-800 text-sm">{title}</p>{children}</div>;
}
