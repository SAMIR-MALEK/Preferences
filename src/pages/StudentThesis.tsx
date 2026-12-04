import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { studentRpc } from '../lib/studentRpc';
import { ThesisTitle, isEnglishThesis } from '../components/ThesisTitle';
import { Loader2, AlertCircle, CheckCircle2, Search, Plus, X, User } from 'lucide-react';

// فضاء الطالب: «المذكرة» — تكوين الفريق، طلب العناوين، متابعة الطلبات

interface Stu { mat_bac: string; annee_bac: number | null }

export function useThesis(student: Stu | null) {
  const [data, setData] = useState<any>(null);
  async function load() {
    if (!student) return;
    const { data: d, error } = await studentRpc('tm_student_view', { });
    setData(error ? null : d);
  }
  useEffect(() => { setData(null); load(); /* eslint-disable-next-line */ }, [student?.mat_bac]);
  const visible = !!data?.enabled && !!data?.eligible;
  return { data, visible, reload: load };
}

const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];
const pad3 = (n: any) => (n == null ? '' : String(n).padStart(3, '0'));
const days = (n: number) => (n <= 0 ? 'اليوم' : n === 1 ? 'منذ يوم' : n === 2 ? 'منذ يومين' : n <= 10 ? `منذ ${n} أيام` : `منذ ${n} يوما`);
const ADD_MSG: Record<string, string> = {
  bad_credentials: 'اسم المستخدم أو كلمة السر غير صحيحة.',
  limited: 'محاولات كثيرة. أعد المحاولة بعد قليل.',
  self: 'هذا حسابك أنت.',
  other_level: 'هذا الطالب ليس من تخصصك.',
  not_validated: 'تسجيل هذا الطالب غير مؤكد.',
  has_team: 'هذا الطالب في فريق آخر.',
  in_project: 'هذا الطالب مسجل في مشروع 1275.',
  full: 'اكتمل الفريق.',
  locked: 'لا يمكن تغيير الفريق بعد إرسال الطلبات.',
  closed: 'انتهت فترة التسجيل.',
  not_eligible: 'غير مسموح.',
  off: 'الخدمة غير مفعّلة.',
};
const ST: Record<string, [string, string]> = {
  pending: ['bg-amber-50 text-amber-700', 'قيد الانتظار'],
  refused: ['bg-red-50 text-red-700', 'رفض الأستاذ الطلب'],
  gone: ['bg-gray-100 text-gray-500', 'لم يعد متاحا'],
  withdrawn: ['bg-gray-100 text-gray-500', 'سحبتموه'],
  accepted: ['bg-green-50 text-green-700', 'مقبول'],
};
const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : '');
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Algiers' });
function windowText(st: any) {
  if (st.open) return st.closes_on ? `الطلبات مفتوحة حتى ${fmtDate(st.closes_on)}.` : 'الطلبات مفتوحة.';
  if (st.opens_on && todayIso() < st.opens_on) return `تُفتح الطلبات يوم ${fmtDate(st.opens_on)}. يمكنك تكوين فريقك الآن.`;
  if (st.closes_on && todayIso() > st.closes_on) return 'انتهت فترة الطلبات.';
  return 'لم تُفتح الطلبات بعد. يمكنك تكوين فريقك الآن.';
}

export default function StudentThesis({ student, data, onChanged }: { student: Stu; data: any; onChanged: () => Promise<void> | void }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [adding, setAdding] = useState(false);
  const [u, setU] = useState('');
  const [pw, setPw] = useState('');
  const [pick, setPick] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [fprof, setFprof] = useState('');
  const [confirmRm, setConfirmRm] = useState<string | null>(null);
  const [tabSel, setTabSel] = useState<'team' | 'titles' | 'reqs' | null>(null);

  // مشروع 1275: يرى مشروعه بدل اختيار العناوين
  if (data.project) {
    const p = data.project;
    return (
      <div className="rounded-2xl p-5 text-white space-y-3" style={{ background: 'linear-gradient(135deg,#1a3a6b,#2c4f86)' }}>
        <p className="text-xs opacity-80">مشروع القرار 1275 — {p.kind}</p>
        <div className="flex items-center gap-2"><span className="bg-[#c9a227] text-[#16213a] rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums" dir="ltr">{p.code}</span></div>
        <h2 className="text-lg font-bold leading-relaxed">{p.title}</h2>
        {p.supervisor && <p className="text-sm opacity-90">المشرف: {p.supervisor}</p>}
        <div className="flex flex-wrap gap-2">
          {p.members.map((m: any) => <span key={m.id} className="flex items-center gap-1.5 bg-white/10 rounded-full pl-3 pr-1 py-1 text-sm"><span className="w-6 h-6 rounded-full bg-[#c9a227] text-[#16213a] flex items-center justify-center"><User className="w-3.5 h-3.5" /></span>{m.name}</span>)}
        </div>
        <p className="text-xs opacity-80">مشروعك تسيّره حاضنة الأعمال، ولا يخصك اختيار عناوين المذكرات.</p>
      </div>
    );
  }

  const st = data.settings;
  const team = data.team;
  const n = team?.members?.length || 1;
  const ready = team ? team.ready : data.solo;
  const sent = !!team?.sent;
  const reqs: any[] = team?.requests || [];
  const pending = reqs.filter(r => r.status === 'pending');
  const pendingProfs = new Set(pending.map(r => r.prof_id));
  const pickedProfs = new Set(pick.map(id => data.titles.find((t: any) => t.id === id)?.prof_id));
  const tab = tabSel ?? (sent ? 'reqs' : ready ? 'titles' : 'team');

  const profs = [...new Map((data.titles as any[]).map(t => [t.prof_id, t.prof_name])).entries()]
    .sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'ar'));
  const list = (data.titles as any[]).filter(t => (!fprof || t.prof_id === fprof) &&
    (!q.trim() || `${t.title_ar} ${t.prof_name} ${pad3(t.official_no)}`.includes(q.trim())));

  async function run(key: string, fn: () => Promise<any>, okText = '') {
    setBusy(key); setErr(''); setOk('');
    let done = false;
    try { await fn(); if (okText) setOk(okText); done = true; await onChanged(); }
    catch (e: any) { setErr(e.message); }
    setBusy('');
    return done;
  }
  const rpc = async (fn: string, args: any) => {
    const { data: d, error } = await studentRpc(fn, { ...args });
    if (error) throw new Error(error.message);
    return d;
  };

  async function addMate(e: React.FormEvent) {
    e.preventDefault();
    await run('add', async () => {
      const r = await rpc('tm_team_add', { p_user: u.trim(), p_pw: pw });
      if (r?.status !== 'ok') throw new Error(ADD_MSG[r?.status] || 'تعذرت الإضافة.');
      setU(''); setPw(''); setAdding(false);
      setOk(`انضم ${r.name} إلى المذكرة.`);
    });
  }

  // ═══ مذكرتي ═══
  if (team?.won) {
    const w = team.won;
    return (
      <div className="space-y-4">
        <Steps stage={4} />
        <div className="rounded-2xl p-5 text-white space-y-3" style={{ background: 'linear-gradient(135deg,#1a3a6b,#2c4f86)' }}>
          <p className="text-xs opacity-80">المذكرة {team.no} — تم التسجيل</p>
          <ThesisTitle as="h2" t={w.title_ar} className="text-lg font-bold leading-relaxed" />
          {w.title_fr && !isEnglishThesis(w.title_ar) && <p className="text-sm opacity-80" dir="ltr">{w.title_fr}</p>}
          <div className="flex flex-wrap gap-2 text-xs">
            {w.official_no != null && <span className="bg-white/15 rounded-full px-3 py-1">رقم العنوان {pad3(w.official_no)}</span>}
            <span className="bg-white/15 rounded-full px-3 py-1">المشرف: {w.prof_name}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {team.members.map((m: any) => <span key={m.id} className="flex items-center gap-1.5 bg-white/10 rounded-full pl-3 pr-1 py-1 text-sm"><span className="w-6 h-6 rounded-full bg-[#c9a227] text-[#16213a] flex items-center justify-center"><User className="w-3.5 h-3.5" /></span>{m.name}</span>)}
          </div>
          <p className="text-xs opacity-80">أي تغيير في الفريق أو العنوان يمرّ عبر المشرف.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {st.round > 1 && <p className="text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-2.5">الدورة {st.round} — تظهر العناوين المتبقية فقط.</p>}
      <p className={`text-xs rounded-xl px-4 py-2.5 border ${st.open ? 'bg-green-50 border-green-200 text-green-800' : 'bg-gray-50 border-gray-200 text-gray-600'}`}>
        {windowText(st)}
      </p>
      <div className="grid grid-cols-3 gap-1 bg-white border border-gray-100 rounded-2xl shadow-sm p-1">
        {([['team', 'فريقي', ready ? '✓' : ''], ['titles', 'العناوين', !sent && pick.length ? String(pick.length) : ''],
           ['reqs', 'طلباتي', sent ? String(pending.length) : '']] as const).map(([k, l, b]) => (
          <button key={k} onClick={() => { setTabSel(k); setErr(''); setOk(''); }}
            className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-bold ${tab === k ? 'bg-[#1a3a6b] text-white' : 'text-gray-500'}`}>
            {l}{b && <span className={`text-[11px] rounded-full px-1.5 min-w-[20px] ${tab === k ? 'bg-white/20' : k === 'team' ? 'bg-green-50 text-green-700' : 'bg-gray-100'}`}>{b}</span>}
          </button>
        ))}
      </div>

      {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}
      {ok && <p className="flex items-start gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl px-4 py-3"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />{ok}</p>}

      {/* الفريق */}
      {tab === 'team' && <>
      <Card>
        <div className="flex items-center gap-2">
          <h3 className="flex-1 font-bold text-[#1a3a6b]">{team ? `المذكرة ${team.no}` : 'مذكرتي'}</h3>
          <span className={`text-xs rounded-full px-2.5 py-1 ${ready ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
            {data.solo && n === 1 ? 'مذكرة فردية بإذن رئيس القسم' : `${n} من ${st.team_max}${ready ? ' — جاهز' : ` — الأدنى ${st.team_min}`}`}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {(team?.members || [{ id: 'me', name: 'أنا', me: true }]).map((m: any) => (
            <span key={m.id} className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-full pr-1 pl-3 py-1 text-sm">
              <span className="w-7 h-7 rounded-full bg-[#1a3a6b] text-white flex items-center justify-center"><User className="w-4 h-4" /></span>
              {m.me && !team ? 'أنت' : m.name}
              {team && !sent && (confirmRm === m.id ? (
                <span className="flex items-center gap-1 text-xs">
                  <button onClick={() => run('rm', () => rpc('tm_team_remove', { p_student: m.id }), m.me ? 'انسحبت من الفريق.' : 'أُزيل من الفريق.').then(() => setConfirmRm(null))}
                    className="text-red-600 font-bold">{m.me ? 'انسحاب؟' : 'إزالة؟'}</button>
                  <button onClick={() => setConfirmRm(null)} className="text-gray-400">لا</button>
                </span>
              ) : <button onClick={() => setConfirmRm(m.id)} aria-label="إزالة" className="text-gray-400 px-1"><X className="w-3.5 h-3.5" /></button>)}
            </span>
          ))}
          {!sent && Array.from({ length: Math.max(0, st.team_max - n) }, (_, i) => (
            <button key={i} onClick={() => { setAdding(true); setErr(''); }}
              className="flex items-center gap-2 border border-dashed border-gray-300 rounded-full pr-1 pl-3 py-1 text-sm text-gray-500 hover:border-[#1a3a6b] hover:text-[#1a3a6b]">
              <span className="w-7 h-7 rounded-full border border-dashed border-current flex items-center justify-center"><Plus className="w-4 h-4" /></span>
              الطالب {ORD[n + i]}
            </button>
          ))}
        </div>
        {adding && !sent && n < st.team_max && (
          <form onSubmit={addMate} className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2" autoComplete="off">
            <div className="flex items-center"><b className="flex-1 text-sm">إضافة الطالب {ORD[n]}</b>
              <button type="button" onClick={() => setAdding(false)} aria-label="إغلاق" className="text-gray-400"><X className="w-4 h-4" /></button></div>
            <label className="block text-xs font-semibold text-gray-700">اسم المستخدم في Moodle
              <input value={u} onChange={e => setU(e.target.value)} dir="ltr" className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white" /></label>
            <label className="block text-xs font-semibold text-gray-700">كلمة السر في Moodle
              <input value={pw} onChange={e => setPw(e.target.value)} type="password" dir="ltr" className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white" /></label>
            <button disabled={busy === 'add' || !u.trim() || !pw} className="w-full flex items-center justify-center gap-2 bg-[#1a3a6b] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
              {busy === 'add' && <Loader2 className="w-4 h-4 animate-spin" />} إضافة
            </button>
          </form>
        )}
        {sent && <p className="text-xs text-gray-500">الفريق مقفل بعد إرسال الطلبات.</p>}
      </Card>
      {!ready && <p className="text-xs text-gray-500 text-center">اختيار العناوين يكون بعد اكتمال الفريق ({st.team_min} طلبة على الأقل).</p>}
      {ready && !sent && (
        <button onClick={() => setTabSel('titles')} className="w-full bg-green-700 text-white rounded-xl py-3 text-sm font-bold">
          الفريق جاهز — انتقل إلى اختيار العناوين
        </button>
      )}
      </>}

      {/* العناوين */}
      {tab === 'titles' && !ready && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex items-center gap-3 flex-wrap">
          <p className="flex-1 text-sm text-amber-800 min-w-[180px]">أكمل فريقك أولا ({st.team_min} طلبة على الأقل)، ثم اختر العناوين. يمكنك الاطلاع عليها الآن.</p>
          <button onClick={() => setTabSel('team')} className="text-sm font-bold bg-white border border-amber-300 text-amber-800 rounded-xl px-4 py-2">فريقي</button>
        </div>
      )}

      {/* الاختيار قبل الإرسال الأول */}
      {tab === 'titles' && ready && !sent && (
        <Card>
          <div className="flex items-center gap-2"><h3 className="flex-1 font-bold text-[#1a3a6b]">اختياراتي</h3>
            <span className={`text-xs rounded-full px-2.5 py-1 ${pick.length >= st.req_min ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{pick.length} من {st.req_max}</span></div>
          <p className="text-xs text-gray-500">اختر من {st.req_min} إلى {st.req_max} عناوين، بلا ترتيب، وعنوانا واحدا لكل أستاذ. لا يُسحب طلب بعد إرساله إلا إذا مرت {st.wait_days} أيام دون رد.</p>
          {pick.map(id => { const t = data.titles.find((x: any) => x.id === id); return t && (
            <div key={id} className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2">
              <span className="text-xs font-bold text-[#c9a227] tabular-nums">{pad3(t.official_no)}</span>
              <span className="flex-1 text-sm"><ThesisTitle as="span" t={t.title_ar} className="block" /><span className="block text-xs text-[#1a3a6b]">{t.prof_name}</span></span>
              <button onClick={() => setPick(p => p.filter(x => x !== id))} aria-label="إزالة" className="text-gray-400"><X className="w-4 h-4" /></button>
            </div>); })}
          <button onClick={() => run('send', () => rpc('tm_send', { p_ids: pick }), 'أُرسلت الطلبات إلى الأساتذة.').then(d => { if (d) { setPick([]); setTabSel('reqs'); } })}
            disabled={!ready || !st.open || pick.length < st.req_min || busy === 'send'}
            className="w-full flex items-center justify-center gap-2 bg-[#1a3a6b] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
            {busy === 'send' && <Loader2 className="w-4 h-4 animate-spin" />} إرسال {pick.length || ''} {pick.length === 1 ? 'طلب' : 'طلبات'}
          </button>
          {!ready && <p className="text-xs text-gray-500">أكمل الفريق أولا ({st.team_min} على الأقل).</p>}
        </Card>
      )}

      {/* الطلبات بعد الإرسال */}
      {tab === 'reqs' && !sent && (
        <Card>
          <p className="text-sm text-gray-600 text-center py-4">لم ترسلوا أي طلب بعد.</p>
          <button onClick={() => setTabSel(ready ? 'titles' : 'team')} className="w-full border border-gray-200 rounded-xl py-2.5 text-sm font-bold text-[#1a3a6b]">
            {ready ? 'اختيار العناوين' : 'أكمل فريقك أولا'}
          </button>
        </Card>
      )}
      {tab === 'reqs' && sent && (
        <Card>
          <div className="flex items-center gap-2"><h3 className="flex-1 font-bold text-[#1a3a6b]">طلباتنا</h3>
            <span className="text-xs rounded-full px-2.5 py-1 bg-gray-100 text-gray-600">{pending.length} قائمة من {st.req_max}</span></div>
          {reqs.map(r => (
            <div key={r.id} className={`border border-gray-200 rounded-xl px-3 py-2.5 space-y-1.5 ${r.status !== 'pending' ? 'bg-gray-50 opacity-70' : ''}`}>
              <ThesisTitle t={r.title_ar} className="text-sm font-semibold" />
              <div className="flex items-center gap-2 flex-wrap">
                <span className="flex-1 text-xs text-[#1a3a6b]">{r.prof_name}</span>
                <span className={`text-xs rounded-full px-2.5 py-0.5 ${ST[r.status][0]}`}>{ST[r.status][1]}{r.status === 'pending' ? ` — ${days(r.days)}` : ''}</span>
                {r.can_withdraw && (
                  <button onClick={() => run(r.id, () => rpc('tm_withdraw', { p_req: r.id }), 'سُحب الطلب وتحررت الخانة.')} disabled={busy === r.id}
                    className="text-xs font-bold text-red-600 border border-red-200 rounded-lg px-2.5 py-1">سحب الطلب</button>
                )}
              </div>
            </div>
          ))}
          {Array.from({ length: Math.max(0, st.req_max - pending.length) }, (_, i) => (
            <p key={i} className="border border-dashed border-gray-300 rounded-xl px-3 py-2.5 text-xs text-gray-400 text-center">خانة فارغة — اضغط «طلب» على أي عنوان في القائمة</p>
          ))}
          {pending.some(r => !r.can_withdraw) && <p className="text-xs text-gray-500">زر «سحب الطلب» يظهر بعد {st.wait_days} أيام دون رد.</p>}
        </Card>
      )}

      {tab === 'titles' && (
      <Card>
        <div className="flex items-center gap-2"><h3 className="flex-1 font-bold text-[#1a3a6b]">عناوين {data.level}</h3>
          <span className="text-xs text-gray-500">{data.titles.length} متاحا</span></div>
        <div className="flex gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث بالعنوان أو الأستاذ"
              className="w-full border border-gray-200 rounded-xl pr-9 pl-3 py-2 text-sm" />
          </div>
          <select value={fprof} onChange={e => setFprof(e.target.value)} className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white max-w-full">
            <option value="">كل الأساتذة</option>
            {profs.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          {list.map(t => {
            const r = reqs.find(x => x.proposal_id === t.id && x.status === 'pending');
            const picked = pick.includes(t.id);
            let right: any;
            if (!sent) {
              right = picked ? <button onClick={() => setPick(p => p.filter(x => x !== t.id))} className="text-xs font-bold border border-[#1a3a6b] text-[#1a3a6b] rounded-lg px-3 py-1.5">✓ مختار</button>
                : pickedProfs.has(t.prof_id) ? <span className="text-xs text-gray-500 bg-gray-100 rounded-full px-2.5 py-1">اخترتم عنوانا لهذا الأستاذ</span>
                : !ready ? null
                : <button onClick={() => setPick(p => [...p, t.id])} disabled={pick.length >= st.req_max} className="text-xs font-bold bg-[#1a3a6b] text-white rounded-lg px-3 py-1.5 disabled:opacity-40">اختيار</button>;
            } else if (r) {
              right = <span className="text-xs bg-amber-50 text-amber-700 rounded-full px-2.5 py-1">طلبتموه</span>;
            } else if (pendingProfs.has(t.prof_id)) {
              right = <span className="text-xs text-gray-500 bg-gray-100 rounded-full px-2.5 py-1">لكم طلب عند هذا الأستاذ</span>;
            } else {
              right = <button onClick={() => run(t.id, () => rpc('tm_send', { p_ids: [t.id] }), 'أُرسل الطلب.')}
                disabled={pending.length >= st.req_max || !st.open || busy === t.id}
                className="flex items-center gap-1 text-xs font-bold bg-[#1a3a6b] text-white rounded-lg px-3 py-1.5 disabled:opacity-40">
                {busy === t.id && <Loader2 className="w-3 h-3 animate-spin" />} طلب</button>;
            }
            return (
              <article key={t.id} className={`border rounded-xl px-3 py-2.5 space-y-1.5 ${picked ? 'border-[#1a3a6b] ring-1 ring-[#1a3a6b]' : 'border-gray-200'}`}>
                {t.official_no != null && <span className="text-xs font-bold text-[#c9a227] tabular-nums">{pad3(t.official_no)}</span>}
                <ThesisTitle t={t.title_ar} className="text-sm font-semibold leading-relaxed" />
                <div className="flex items-center gap-2"><span className="flex-1 text-xs font-semibold text-[#1a3a6b]">{t.prof_name}</span>{right}</div>
              </article>
            );
          })}
          {list.length === 0 && <p className="text-sm text-gray-400 text-center py-6">لا توجد عناوين</p>}
        </div>
      </Card>
      )}
    </div>
  );
}

function Steps({ stage }: { stage: number }) {
  const labels = ['الفريق', 'اختيار العناوين', 'الطلبات', 'مذكرتي'];
  return (
    <div className="grid grid-cols-4 gap-1">
      {labels.map((l, i) => (
        <div key={l} className={`flex flex-col items-center gap-1 text-[11px] text-center ${i === stage ? 'text-gray-800 font-bold' : 'text-gray-400'}`}>
          <span className={`w-8 h-8 rounded-full flex items-center justify-center font-bold border-2 ${i < stage ? 'bg-green-700 border-green-700 text-white' : i === stage ? 'bg-[#1a3a6b] border-[#1a3a6b] text-white' : 'bg-gray-50 border-gray-200'}`}>
            {i < stage ? '✓' : i + 1}
          </span>{l}
        </div>
      ))}
    </div>
  );
}

function Card({ children }: { children: any }) {
  return <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-4 space-y-3">{children}</div>;
}
