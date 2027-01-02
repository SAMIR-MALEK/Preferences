// ═══════════════════════════════════════════════════════════════════════════
// لوحة الإسناد — اجتماع رئيسي القسمين ونائب العميد (إسناد أولي ثم إعلان)
//   المقياس هو الأساس: كل إسناد يتم داخل بطاقة المقياس (محاضرة أو أعمال موجهة).
//   الضغط على أستاذ من طالبيه يفتح تحته الخانات الشاغرة لهذا المقياس فقط.
//   ترتيب الطالبين: (في محاضرات الجذع المشترك: أستاذ التعليم العالي الذي لم يستوفها أولا)، رقم الرغبة، التخصص، سنوات تدريس المقياس، الأقدمية، الرتبة، الأقل حملا.
//   الصلاحيات: نائب العميد والمهندس الرئيسي في القسمين، رئيس القسم في قسمه؛ الإعلان لنائب العميد.
//   تحديث لحظي بين الأجهزة (realtime) مع تحديث دوري احتياطي.
//   المراسلة الوزارية 850/أ.ع/2024: أستاذ التعليم العالي يُشرك في محاضرات الجذع المشترك
//   (أولى وثانية ليسانس). من لم تُسند له محاضرة فيهما خلال السنة يُنبَّه إليه ويتقدم في ترتيبها.
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { fetchAll } from '../../lib/attendance';
import { ctx, semName } from '../../lib/academicContext';
import { BookOpen, Users, Search, X, Loader2, Megaphone, AlertCircle, CheckCircle2, Printer, Maximize2, Wand2, Gavel } from 'lucide-react';

const LEC = 'محاضرة', TD = 'أعمال موجهة';
// ساعات خانة: المحاضرة 2.25 × عدد حصصها الأسبوعية (مزدوجة = 4.5)، الفوج 1.5
const hoursOf = (type: string, mod: any) => type === LEC ? 2.25 * (Number(mod?.weekly_sessions) || 1) : 1.5;
const RANK: Record<string, number> = { 'أستاذ التعليم العالي': 5, 'أستاذ محاضر - أ': 4, 'أستاذ محاضر - ب': 3, 'أستاذ مساعد - أ': 2, 'أستاذ مساعد - ب': 1 };
const isVac = (u: any) => /^v/i.test(String(u || ''));
// الجذع المشترك وأستاذ التعليم العالي (المراسلة 850/أ.ع/2024)
const CORE = ['L1', 'L2'];
const CIRC = 'المراسلة الوزارية رقم 850/أ.ع/2024';
const isPr = (p: any) => !!p && !isVac(p.username) && /التعليم العالي|بروفيسور/.test(String(p.rank || ''));
const isCoreLec = (type: string, mod: any) => type === LEC && CORE.includes(String(mod?.level?.code || ''));
const esc = (x: unknown) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

type Slot = { key: string; section: number; group: number | null; lab: string; asg: any | null };
type Unit = { key: string; module: any; type: string; slots: Slot[] };
type Cand = { p: any; w: any; match: boolean; exp: number; load: number; max: number };

export default function AssignmentBoard({ department, isDeptHead, isSuper, isVdp }: { department: string | null; isDeptHead: boolean; isSuper: boolean; isVdp: boolean }) {
  const [sem, setSem] = useState<1 | 2>(ctx.prep);
  const [view, setView] = useState<'module' | 'prof' | 'appeals'>('module');
  const [ap, setAp] = useState<any>(null);          // الطعون والطلبات
  const [apState, setApState] = useState<any>(null);
  const [reply, setReply] = useState<Record<string, string>>({});
  const [dl, setDl] = useState('');
  const [pf, setPf] = useState('');   // فلتر الأساتذة
  const [f, setF] = useState({ dept: '', level: '', type: '', state: '', q: '' });
  const [d, setD] = useState<any>(null);
  const [open, setOpen] = useState<string | null>(null);      // unitKey|profId
  const [addFor, setAddFor] = useState<Unit | null>(null);
  const [addProf, setAddProf] = useState<any>(null);
  const [pq, setPq] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [announce, setAnnounce] = useState(false);
  const [big, setBig] = useState(false);
  const loadingRef = useRef(false);

  async function load() {
    if (loadingRef.current) return; loadingRef.current = true;
    try {
      const [mods, ls, asg, profs, ex, wishes, other] = await Promise.all([
        fetchAll<any>(() => supabase.from('modules').select('id, name_ar, level_id, has_lectures, has_td, display_order, specialty_match, weekly_sessions, level:levels(id, name_ar, code, department)')
          .eq('semester', sem).eq('is_active', true).order('id')),
        supabase.from('level_semesters').select('level_id, num_sections, num_groups').eq('semester', sem).then(r => r.data || []),
        fetchAll<any>(() => supabase.from('assignments').select('id, module_id, teaching_type, section_number, group_number, professor_id, status')
          .eq('academic_year', ctx.year).eq('semester', sem).order('id')),
        fetchAll<any>(() => supabase.from('professors').select('id, last_name, first_name, rank, username, max_weekly_hours, degree_speciality, professional_experience')
          .eq('is_active', true).order('id')),
        supabase.rpc('thesis_exempt_ids').then(r => (r.data as string[] | null) || []),
        fetchAll<any>(() => supabase.from('wishes').select('professor_id, module_id, teaching_type, wish_order, previous_years')
          .eq('academic_year', ctx.year).eq('semester', sem).order('id')),
        // محاضرات الجذع المشترك في السداسي الآخر من السنة نفسها: تكفي لاستيفاء المراسلة
        supabase.from('assignments').select('professor_id, module:modules(level:levels(code))')
          .eq('academic_year', ctx.year).eq('teaching_type', LEC).neq('semester', sem).not('professor_id', 'is', null)
          .then(r => (r.data as any[] | null) || []),
      ]);
      const exempt = new Set(ex);
      const coreOther = new Set<string>(other.filter((a: any) => CORE.includes(String(a.module?.level?.code || ''))).map((a: any) => a.professor_id));
      setD({ mods, ls, asg, profs: profs.filter((p: any) => !exempt.has(p.id)), wishes, coreOther });
      const [{ data: apl }, { data: st }] = await Promise.all([supabase.rpc('asg_appeals_list', { p_semester: sem }), supabase.rpc('asg_appeals_state', { p_semester: sem })]);
      setAp(apl || { appeals: [], requests: [] }); setApState(st || null);
    } finally { loadingRef.current = false; }
  }
  useEffect(() => {
    setD(null); load();
    // تحديث لحظي: أي إسناد من جهاز آخر يظهر هنا
    const ch = supabase.channel(`asg-${sem}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'assignments' }, () => load())
      .subscribe();
    const t = setInterval(load, 20000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
    // eslint-disable-next-line
  }, [sem]);

  const canEdit = (lv: any) => isSuper || isVdp || (isDeptHead && !!department && lv?.department === department);
  const canAnnounce = isSuper || isVdp;
  const canDecide = isSuper || isVdp || isDeptHead;

  const M = useMemo(() => {
    if (!d) return null;
    const prof = new Map<string, any>(d.profs.map((p: any) => [p.id, p]));
    const name = (id: string | null) => { const p = id ? prof.get(id) : null; return p ? `${p.last_name} ${p.first_name}` : ''; };
    const maxOf = (p: any) => Number(p?.max_weekly_hours) || 9;
    const K = (m: string, t: string, s: number, g: number | null) => `${m}|${t}|${s}|${g ?? ''}`;
    const asgMap = new Map<string, any>();
    d.asg.forEach((a: any) => { const k = K(a.module_id, a.teaching_type, a.section_number, a.group_number); if (!asgMap.has(k) || a.professor_id) asgMap.set(k, a); });
    const load = new Map<string, number>();
    const modIdx = new Map<string, any>(d.mods.map((m: any) => [m.id, m]));
    d.asg.forEach((a: any) => { if (a.professor_id) load.set(a.professor_id, (load.get(a.professor_id) || 0) + hoursOf(a.teaching_type, modIdx.get(a.module_id))); });
    const wishesOf = new Map<string, any[]>();
    d.wishes.forEach((w: any) => { const k = `${w.module_id}|${w.teaching_type}`; (wishesOf.get(k) || wishesOf.set(k, []).get(k)!).push(w); });
    const wishesBy = new Map<string, any[]>();
    d.wishes.forEach((w: any) => { (wishesBy.get(w.professor_id) || wishesBy.set(w.professor_id, []).get(w.professor_id)!).push(w); });
    const modById = new Map<string, any>(d.mods.map((m: any) => [m.id, m]));
    const mods = d.mods.filter((m: any) => !isDeptHead || m.level?.department === department).sort((a: any, b: any) =>
      String(a.level?.code).localeCompare(String(b.level?.code)) || (a.display_order ?? 0) - (b.display_order ?? 0));
    const units: Unit[] = [];
    mods.forEach((m: any) => {
      const ls = d.ls.find((x: any) => x.level_id === m.level_id); if (!ls) return;
      if (m.has_lectures) units.push({ key: `${m.id}|${LEC}`, module: m, type: LEC,
        slots: Array.from({ length: ls.num_sections }, (_, i) => ({ key: K(m.id, LEC, i + 1, null), section: i + 1, group: null, lab: `المجموعة ${i + 1}`, asg: asgMap.get(K(m.id, LEC, i + 1, null)) || null })) });
      if (m.has_td) {
        const slots: Slot[] = [];
        for (let s = 1; s <= ls.num_sections; s++) for (let g = 1; g <= ls.num_groups; g++) {
          const rg = (s - 1) * ls.num_groups + g;
          slots.push({ key: K(m.id, TD, s, rg), section: s, group: rg, lab: `الفوج ${rg}`, asg: asgMap.get(K(m.id, TD, s, rg)) || null });
        }
        units.push({ key: `${m.id}|${TD}`, module: m, type: TD, slots });
      }
    });
    // أساتذة التعليم العالي ومحاضرات الجذع المشترك
    const coreOk = new Set<string>(d.coreOther);
    d.asg.forEach((a: any) => { if (a.professor_id && isCoreLec(a.teaching_type, modIdx.get(a.module_id))) coreOk.add(a.professor_id); });
    const needCore = (p: any) => isPr(p) && !coreOk.has(p.id);
    const prNeed = d.profs.filter(needCore).sort((a: any, b: any) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`, 'ar'));
    const ranked = (u: Unit): Cand[] => {
      const spec: string[] = u.module.specialty_match || [];
      const core = isCoreLec(u.type, u.module);
      return (wishesOf.get(u.key) || []).map((w: any) => {
        const p = prof.get(w.professor_id); if (!p) return null;
        const match = !!p.degree_speciality && spec.some(x => p.degree_speciality.includes(x) || x.includes(p.degree_speciality));
        return { p, w, match, exp: (w.previous_years || []).length, load: load.get(p.id) || 0, max: maxOf(p) };
      }).filter(Boolean).sort((a: any, b: any) => (core ? Number(needCore(b.p)) - Number(needCore(a.p)) : 0) || a.w.wish_order - b.w.wish_order || Number(b.match) - Number(a.match) || b.exp - a.exp
        || (b.p.professional_experience || 0) - (a.p.professional_experience || 0) || (RANK[b.p.rank] || 0) - (RANK[a.p.rank] || 0) || a.load - b.load) as Cand[];
    };
    const state = (u: Unit): [string, string] => {
      const filled = u.slots.filter(s => s.asg?.professor_id);
      if (filled.length === u.slots.length) return ['ok', 'مكتمل'];
      const ws = wishesOf.get(u.key) || [];
      if (!ws.length) return ['none', 'لم يطلبه أحد'];
      const waiting = ws.filter((w: any) => !filled.some(s => s.asg.professor_id === w.professor_id)).length;
      const empty = u.slots.length - filled.length;
      if (waiting > empty) return ['cmp', 'تنافس'];
      return waiting ? ['set', 'محسوم'] : ['vac', 'فيه شواغر'];
    };
    const allSlots = units.flatMap(u => u.slots);
    const filled = allSlots.filter(s => s.asg?.professor_id).length;
    const draft = allSlots.filter(s => s.asg?.professor_id && s.asg.status !== 'نهائي').length;
    const perm = d.profs.filter((p: any) => !isVac(p.username));
    const under = perm.filter((p: any) => (load.get(p.id) || 0) < maxOf(p));
    const levels = [...new Map(mods.map((m: any) => [m.level?.id, m.level])).values()].filter(Boolean).sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)));
    return { prof, name, maxOf, load, wishesOf, wishesBy, modById, units, ranked, state, allSlots, filled, draft, under, levels, needCore, prNeed };
  }, [d, department, isDeptHead]);

  async function setSlot(u: Unit, s: Slot, profId: string | null) {
    const { error } = await supabase.rpc('asg_set', { p_module: u.module.id, p_type: u.type, p_section: s.section, p_group: s.group, p_prof: profId });
    if (error) throw new Error(error.message);
  }
  // من لوحة الأستاذ المفتوحة: تبقى مفتوحة لإسناد خانة أخرى مباشرة
  async function toggleSlot(u: Unit, s: Slot, profId: string) {
    setBusy(true); setMsg(null);
    try { await setSlot(u, s, s.asg?.professor_id === profId ? null : profId); }
    catch (e: any) { setMsg({ ok: false, t: e.message }); }
    setBusy(false); load();
  }
  async function assign(u: Unit, s: Slot, profId: string | null) {
    setBusy(true); setMsg(null);
    try { await setSlot(u, s, profId); setOpen(null); setAddFor(null); setAddProf(null); setPq(''); }
    catch (e: any) { setMsg({ ok: false, t: e.message }); }
    setBusy(false); load();
  }
  // إسناد المحسوم / تطبيق الترتيب المقترح: كل طالب في ترتيبه يأخذ خانة شاغرة ما دام حجمه يسمح
  async function autoFill(u: Unit) {
    if (!M) return;
    setBusy(true); setMsg(null);
    const loads = new Map(M.load);
    const cands = M.ranked(u).filter(c => !u.slots.some(s => s.asg?.professor_id === c.p.id));
    const empty = u.slots.filter(s => !s.asg?.professor_id);
    let i = 0, n = 0;
    try {
      for (const s of empty) {
        let tries = 0;
        while (tries < cands.length) {
          const c = cands[i % cands.length]; i++; tries++;
          const h = hoursOf(u.type, u.module);
          if ((loads.get(c.p.id) || 0) + h <= c.max) { await setSlot(u, s, c.p.id); loads.set(c.p.id, (loads.get(c.p.id) || 0) + h); n++; break; }
        }
      }
      setMsg({ ok: true, t: n ? `أُسندت ${n} ${n === 1 ? 'خانة' : 'خانات'} حسب الترتيب المقترح.` : 'لا أحد من الطالبين يسمح حجمه الساعي بخانة أخرى.' });
    } catch (e: any) { setMsg({ ok: false, t: e.message }); }
    setBusy(false); load();
  }
  async function doAnnounce() {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('asg_announce', { p_semester: sem, p_profs: null });
    setBusy(false); setAnnounce(false);
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: `أُعلن ${data} إسنادا. يراها الأساتذة الآن في فضائهم.` });
    load();
  }
  function printSummary() {
    if (!M) return;
    const w = window.open('', '_blank'); if (!w) return;
    const vac = M.units.flatMap(u => u.slots.filter(s => !s.asg?.professor_id).map(s => `${u.module.name_ar} (${u.module.level?.name_ar}) — ${u.type} — ${s.lab}`));
    const under = M.under.map((p: any) => `${p.last_name} ${p.first_name} (${M.load.get(p.id) || 0} من ${M.maxOf(p)} سا)`);
    const prn = M.prNeed.map((p: any) => `${p.last_name} ${p.first_name}`);
    const rows = M.units.flatMap(u => u.slots.filter(s => s.asg?.professor_id).map(s =>
      `<tr><td>${esc(u.module.level?.name_ar)}</td><td>${esc(u.module.name_ar)}</td><td>${esc(u.type)}</td><td>${esc(s.lab)}</td><td>${esc(M.name(s.asg.professor_id))}</td></tr>`)).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"><title>محضر اجتماع الإسناد</title><style>
      body{font-family:Arial,sans-serif;font-size:12px;margin:14mm}h1{font-size:16px;text-align:center}h2{font-size:13px;margin:14px 0 6px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:3px 5px;text-align:right}th{background:#eee}ul{margin:0;padding-right:18px}</style></head><body>
      <p style="text-align:center;font-weight:bold">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية</p>
      <h1>محضر اجتماع الإسناد — السداسي ${semName(sem)} ${ctx.label}${isDeptHead ? ` — قسم القانون ${esc(department)}` : ''}</h1>
      <p>الخانات المُسندة: ${M.filled} من ${M.allSlots.length} — الشاغرة: ${M.allSlots.length - M.filled}</p>
      <h2>الخانات الشاغرة (${vac.length})</h2><ul>${vac.map(x => `<li>${esc(x)}</li>`).join('') || '<li>لا شيء</li>'}</ul>
      <h2>أساتذة دائمون لم يكتمل حجمهم الساعي (${under.length})</h2><ul>${under.map((x: string) => `<li>${esc(x)}</li>`).join('') || '<li>لا أحد</li>'}</ul>
      <h2>أساتذة التعليم العالي دون محاضرة في الجذع المشترك — ${CIRC} (${prn.length})</h2><ul>${prn.map((x: string) => `<li>${esc(x)}</li>`).join('') || '<li>لا أحد: كل أساتذة التعليم العالي لهم محاضرة في الأولى أو الثانية ليسانس</li>'}</ul>
      <h2>الإسناد الأولي</h2><table><thead><tr><th>المستوى</th><th>المقياس</th><th>النوع</th><th>الخانة</th><th>الأستاذ</th></tr></thead><tbody>${rows}</tbody></table>
      <p style="margin-top:24px">رئيس قسم القانون العام &nbsp;&nbsp;&nbsp;&nbsp;&nbsp; رئيس قسم القانون الخاص &nbsp;&nbsp;&nbsp;&nbsp;&nbsp; نائب العميد المكلف بالبيداغوجيا</p>
      <script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  }

  if (!d || !M) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  const shown = M.units.filter(u => {
    const lv = u.module.level;
    if (f.dept && lv?.department !== f.dept) return false;
    if (f.level && u.module.level_id !== f.level) return false;
    if (f.type && u.type !== f.type) return false;
    if (f.state && M.state(u)[0] !== f.state) return false;
    if (f.q) {
      const inProf = (M.wishesOf.get(u.key) || []).some((w: any) => M.name(w.professor_id).includes(f.q)) || u.slots.some(s => M.name(s.asg?.professor_id).includes(f.q));
      if (!u.module.name_ar.includes(f.q) && !inProf) return false;
    }
    return true;
  });
  const counts: Record<string, number> = {};
  const pendingAp = ap ? [...ap.appeals, ...ap.requests].filter((x: any) => x.status === 'معلّق').length : 0;
  M.units.forEach(u => { const k = M.state(u)[0]; counts[k] = (counts[k] || 0) + 1; });
  const ST: Record<string, string> = { ok: 'bg-green-100 text-green-800', set: 'bg-sky-100 text-sky-800', cmp: 'bg-amber-100 text-amber-800', none: 'bg-red-100 text-red-800', vac: 'bg-gray-100 text-gray-600' };

  const alsoOf = (pid: string, u: Unit) => (M.wishesBy.get(pid) || [])
    .filter((w: any) => `${w.module_id}|${w.teaching_type}` !== u.key)
    .sort((a: any, b: any) => a.wish_order - b.wish_order)
    .map((w: any) => `${M.modById.get(w.module_id)?.name_ar || '—'} — ${M.modById.get(w.module_id)?.level?.name_ar || ''} (${w.teaching_type === LEC ? 'محاضرة' : 'أ.م'}، الرغبة ${w.wish_order})`);

  return (
    <div className="space-y-3" style={big ? { zoom: 1.2 } as any : undefined}>
      {/* الرأس */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="bg-[#1a3a6b] px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="font-display font-bold text-white">اجتماع الإسناد — السداسي {semName(sem)} {ctx.label}</p>
            <p className="text-[11px] text-blue-100/80">إسناد أولي لا يراه الأساتذة حتى يعلنه نائب العميد · {isDeptHead ? `قسم القانون ${department}` : 'القسمان'}{!(isSuper || isVdp || isDeptHead) ? ' · للاطلاع' : ''}</p>
          </div>
          <div className="flex gap-1 flex-wrap">
            {([1, 2] as const).map(s => (
              <button key={s} onClick={() => setSem(s)} className={`text-xs font-bold rounded-lg px-3 py-1.5 ${sem === s ? 'bg-[#c9a227] text-[#3b2a00]' : 'bg-white/10 text-white'}`}>السداسي {semName(s)}</button>
            ))}
            <button onClick={() => setBig(b => !b)} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-white/10 text-white flex items-center gap-1"><Maximize2 className="w-3.5 h-3.5" />وضع العرض</button>
            <button onClick={printSummary} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-white/10 text-white flex items-center gap-1"><Printer className="w-3.5 h-3.5" />محضر الاجتماع</button>
            {canAnnounce && M.draft > 0 && (
              <button onClick={() => setAnnounce(true)} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-[#c9a227] text-[#3b2a00] flex items-center gap-1"><Megaphone className="w-3.5 h-3.5" />إعلان {M.draft}</button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-px bg-gray-100">
          {[
            { v: `${M.filled} من ${M.allSlots.length}`, l: 'خانة مُسندة', c: '#1a3a6b' },
            { v: M.allSlots.length - M.filled, l: 'خانة شاغرة', c: M.allSlots.length - M.filled ? '#b45309' : '#15803d' },
            { v: counts.cmp || 0, l: 'حالة تنافس', c: '#b45309' },
            { v: counts.set || 0, l: 'محسوم ينتظر', c: '#0369a1' },
            { v: counts.none || 0, l: 'لم يطلبه أحد', c: '#b91c1c' },
            { v: M.under.length, l: 'دائم لم يكتمل حجمه', c: '#b45309' },
          ].map(x => (
            <div key={x.l} className="bg-white py-2 text-center"><p className="font-display font-bold text-lg" style={{ color: x.c }}>{x.v}</p><p className="text-[11px] text-gray-500">{x.l}</p></div>
          ))}
        </div>
        {M.prNeed.length > 0 && (
          <button onClick={() => { setView('prof'); setPf('core'); }} className="w-full text-right px-4 py-2 bg-red-50 border-t border-red-100 text-xs text-red-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
            <span><b>{M.prNeed.length} {M.prNeed.length === 1 ? 'أستاذ تعليم عالٍ' : 'أساتذة تعليم عالٍ'} دون محاضرة في الجذع المشترك</b> (أولى أو ثانية ليسانس، {CIRC}): {M.prNeed.map((p: any) => `${p.last_name} ${p.first_name}`).join('، ')} <span className="font-bold underline">عرض</span></span>
          </button>
        )}
        <div className="px-4 py-3 flex flex-wrap items-center gap-2 border-t border-gray-100">
          <div className="flex rounded-lg border border-gray-200 overflow-hidden text-xs font-bold">
            <button onClick={() => setView('module')} className={`px-3 py-1.5 flex items-center gap-1 ${view === 'module' ? 'bg-[#1a3a6b] text-white' : 'bg-white text-gray-600'}`}><BookOpen className="w-3.5 h-3.5" />المقاييس</button>
            <button onClick={() => setView('prof')} className={`px-3 py-1.5 flex items-center gap-1 ${view === 'prof' ? 'bg-[#1a3a6b] text-white' : 'bg-white text-gray-600'}`}><Users className="w-3.5 h-3.5" />الأساتذة</button>
            <button onClick={() => setView('appeals')} className={`px-3 py-1.5 flex items-center gap-1 ${view === 'appeals' ? 'bg-[#1a3a6b] text-white' : 'bg-white text-gray-600'}`}><Gavel className="w-3.5 h-3.5" />الطعون والطلبات{pendingAp ? <span className="rounded-full bg-[#c9a227] text-[#3b2a00] px-1.5 text-[10px]">{pendingAp}</span> : null}</button>
          </div>
          {!isDeptHead && (
            <select value={f.dept} onChange={e => setF({ ...f, dept: e.target.value, level: '' })} className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
              <option value="">القسمان</option><option value="عام">القانون العام</option><option value="خاص">القانون الخاص</option>
            </select>
          )}
          <select value={f.level} onChange={e => setF({ ...f, level: e.target.value })} className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
            <option value="">كل المستويات</option>
            {M.levels.filter((l: any) => !f.dept || l.department === f.dept).map((l: any) => <option key={l.id} value={l.id}>{l.name_ar}</option>)}
          </select>
          {view === 'module' && (
            <>
              <select value={f.type} onChange={e => setF({ ...f, type: e.target.value })} className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
                <option value="">المحاضرات والأعمال الموجهة</option><option value={LEC}>المحاضرات</option><option value={TD}>الأعمال الموجهة</option>
              </select>
              <select value={f.state} onChange={e => setF({ ...f, state: e.target.value })} className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
                <option value="">كل الحالات</option><option value="cmp">تنافس</option><option value="set">محسوم</option><option value="vac">فيه شواغر</option><option value="none">لم يطلبه أحد</option><option value="ok">مكتمل</option>
              </select>
            </>
          )}
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-4 h-4 text-gray-400 absolute right-2 top-2" />
            <input value={f.q} onChange={e => setF({ ...f, q: e.target.value })} placeholder="بحث عن مقياس أو أستاذ" className="w-full text-sm border border-gray-200 rounded-lg pr-8 pl-2 py-1.5" />
          </div>
        </div>
        {announce && (
          <div className="mx-4 mb-3 rounded-xl bg-amber-50 border border-amber-200 p-3 flex flex-wrap items-center gap-2">
            <span className="flex-1 text-sm text-amber-900">إعلان الإسناد كله ({M.draft} إسنادا في القسمين): يراه كل أستاذ في فضائه. تأكيد؟
              {M.prNeed.length > 0 && <span className="block mt-1 text-red-700 font-bold">تنبيه: {M.prNeed.length} من أساتذة التعليم العالي دون محاضرة في الجذع المشترك ({M.prNeed.map((p: any) => `${p.last_name} ${p.first_name}`).join('، ')}). يمكنك الإعلان رغم ذلك.</span>}
            </span>
            <button disabled={busy} onClick={doAnnounce} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-[#1a3a6b] text-white">تأكيد الإعلان</button>
            <button onClick={() => setAnnounce(false)} className="text-xs text-gray-600 px-2">تراجع</button>
          </div>
        )}
        {msg && <p className={`mx-4 mb-3 text-sm rounded-xl px-3 py-2 flex items-center gap-2 ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}{msg.t}</p>}
      </div>

      {/* المقاييس */}
      {view === 'module' && shown.map(u => {
        const [sk, sl] = M.state(u); const ed = canEdit(u.module.level);
        const cands = M.ranked(u);
        return (
          <div key={u.key} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-gray-100 flex items-center gap-2 flex-wrap">
              <p className="font-bold text-[#1a3a6b] basis-full sm:basis-auto sm:flex-1">{u.module.name_ar}</p>
              <span className="text-[11px] text-gray-500">{u.module.level?.name_ar} · {u.type}{u.type === LEC && (Number(u.module.weekly_sessions) || 1) > 1 ? ` ×${u.module.weekly_sessions} أسبوعيا (${hoursOf(LEC, u.module)} سا)` : ''} · الحاجة {u.slots.length} {u.type === LEC ? (u.slots.length === 1 ? 'مجموعة' : 'مجموعات') : 'أفواج'}</span>
              <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${ST[sk]}`}>{sl}</span>
              {ed && (sk === 'set' || sk === 'cmp') && (
                <button disabled={busy} onClick={() => autoFill(u)}
                  className={`text-[11px] font-bold rounded-lg px-2 py-1 border flex items-center gap-1 ${sk === 'set' ? 'bg-sky-50 border-sky-200 text-sky-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                  <Wand2 className="w-3 h-3" />{sk === 'set' ? 'إسناد المحسوم' : 'تطبيق الترتيب المقترح'}
                </button>
              )}
            </div>
            <div className="px-4 py-3 space-y-2">
              <p className="text-[11px] text-gray-500">طلبوه ({cands.length}){sk === 'cmp' ? ` — مرتبون حسب الأولوية المقترحة: ${isCoreLec(u.type, u.module) ? 'أستاذ التعليم العالي بلا جذع مشترك، ' : ''}رقم الرغبة، التخصص، سنوات تدريس المقياس، الأقدمية، الرتبة` : ''}{ed && cands.length ? ' — اضغط على الأستاذ لتختار له الخانة' : ''}</p>
              {cands.map((c, i) => {
                const got = u.slots.filter(s => s.asg?.professor_id === c.p.id);
                const okey = `${u.key}|${c.p.id}`; const isOpen = open === okey;
                const also = alsoOf(c.p.id, u);
                const full = c.load >= c.max && !got.length;
                return (
                  <div key={c.p.id}>
                    <button disabled={!ed} onClick={() => setOpen(isOpen ? null : okey)}
                      className={`text-right flex items-start gap-2 rounded-xl border px-2.5 py-1.5 ${isOpen ? 'border-[#c9a227] bg-amber-50' : 'border-gray-200 bg-white'} ${full ? 'opacity-45' : ''} ${ed ? 'hover:shadow-sm' : 'cursor-default'}`}>
                      {sk === 'cmp' && <span className="self-stretch flex items-center rounded-md bg-[#c9a227] text-[#3b2a00] text-[11px] font-bold px-1.5" title="الأولوية المقترحة">{i + 1}</span>}
                      <span className={`w-6 h-6 shrink-0 rounded-full text-white text-[11px] font-bold flex items-center justify-center ${got.length ? 'bg-green-700' : 'bg-[#1a3a6b]'}`} title="رقم الرغبة">{c.w.wish_order}</span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-gray-800">
                          {c.p.last_name} {c.p.first_name} <span className="text-[11px] font-normal text-gray-500">{c.load} من {c.max} سا</span>
                          {got.length > 0 && <span className="text-[11px] font-bold text-green-700"> ← {got.map(s => s.lab).join('، ')}</span>}
                          {M.needCore(c.p) && <span className="inline-block whitespace-nowrap text-[10px] font-bold rounded-full bg-red-100 text-red-700 px-1.5 py-0.5 mr-1">بلا جذع مشترك</span>}
                        </span>
                        <span className="block text-[11px] text-gray-500">
                          {[c.p.rank, c.match ? 'يطابق التخصص' : '', c.exp ? `درّسه ${c.exp} ${c.exp === 1 ? 'سنة' : 'سنوات'}` : '', c.p.professional_experience ? `أقدمية ${c.p.professional_experience}` : ''].filter(Boolean).join(' · ')}
                        </span>
                        {also.length > 0 && <span className="block text-[11px] text-gray-400">طلب أيضا: {also.join('؛ ')}</span>}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="mt-1 mr-6 rounded-xl bg-amber-50 border border-amber-100 p-2 flex flex-wrap gap-1.5 items-center">
                        <span className="text-[11px] text-amber-900 ml-1">اضغط لإسناد أو إلغاء:</span>
                        {u.slots.map(s => {
                          const mine = s.asg?.professor_id === c.p.id;
                          const other = s.asg?.professor_id && !mine;
                          return (
                            <button key={s.key} disabled={busy || !!other} onClick={() => toggleSlot(u, s, c.p.id)}
                              title={other ? M.name(s.asg.professor_id) : undefined}
                              className={`text-xs font-bold rounded-lg px-3 py-1.5 border disabled:cursor-not-allowed ${mine ? 'bg-green-700 border-green-700 text-white' : other ? 'bg-gray-100 border-gray-200 text-gray-400' : 'bg-white border-[#c9a227] text-[#1a3a6b]'}`}>
                              {mine ? '✓ ' : ''}{s.lab}{other ? ` — ${M.name(s.asg.professor_id)}` : ''}
                            </button>
                          );
                        })}
                        <button onClick={() => setOpen(null)} className="text-[11px] text-gray-500 px-2">تم</button>
                      </div>
                    )}
                  </div>
                );
              })}
              {!cands.length && <p className="text-sm text-gray-400">لم يطلبه أحد</p>}
              {isCoreLec(u.type, u.module) && (() => {
                const extra = M.prNeed.filter((p: any) => !cands.some(c => c.p.id === p.id));
                if (!extra.length || !u.slots.some(s => !s.asg?.professor_id)) return null;
                return (
                  <div className="rounded-xl bg-red-50 border border-red-100 p-2">
                    <p className="text-[11px] text-red-800 mb-1.5">أساتذة تعليم عالٍ لم يطلبوه وليس لهم بعد محاضرة في الجذع المشترك ({CIRC}){ed ? ' — اضغط لإسناد خانة' : ''}:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {extra.map((p: any) => (
                        <button key={p.id} disabled={!ed} onClick={() => { setAddFor(u); setAddProf(p); setPq(''); }}
                          className={`text-xs rounded-lg border border-red-200 bg-white px-2.5 py-1 ${ed ? 'hover:shadow-sm' : 'cursor-default'}`}>
                          <b className="text-gray-800">{p.last_name} {p.first_name}</b> <span className="text-[11px] text-gray-500">{M.load.get(p.id) || 0} من {M.maxOf(p)} سا</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {ed && <button onClick={() => { setAddFor(u); setAddProf(null); setPq(''); }} className="text-xs font-bold text-[#1a3a6b]">+ أستاذ آخر لهذا المقياس</button>}
            </div>
            <div className="px-4 pb-3">
              <p className="text-[11px] text-gray-500 mb-1.5">الخانات</p>
              <div className="flex flex-wrap gap-1.5">
                {u.slots.map(s => {
                  const pid = s.asg?.professor_id;
                  return (
                    <span key={s.key} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${pid ? (s.asg.status === 'نهائي' ? 'border-green-200 bg-green-50' : 'border-blue-200 bg-blue-50') : 'border-dashed border-gray-300 text-gray-400'}`}>
                      <span className="text-gray-500">{s.lab}:</span>
                      <b className={pid ? 'text-gray-900' : 'font-normal'}>{pid ? M.name(pid) : 'شاغرة'}</b>
                      {pid && ed && <button disabled={busy} onClick={() => assign(u, s, null)} className="text-red-500 font-bold" aria-label="تفريغ">×</button>}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
      {view === 'module' && !shown.length && <p className="text-center text-gray-400 py-8 text-sm">لا مقاييس بهذه الفلاتر</p>}


      {/* الطعون والطلبات */}
      {view === 'appeals' && ap && (() => {
        const wishName = (pid: string, o: number) => {
          const w = (M.wishesBy.get(pid) || []).find((x: any) => x.wish_order === o);
          return w ? `${M.modById.get(w.module_id)?.name_ar || '—'} (${w.teaching_type === LEC ? 'محاضرة' : 'أ.م'})` : `الرغبة ${o}`;
        };
        const asgName = (id: string) => { const a = d.asg.find((x: any) => x.id === id); return a ? `${M.modById.get(a.module_id)?.name_ar || '—'} — ${a.teaching_type === LEC ? `المجموعة ${a.section_number}` : `الفوج ${a.group_number}`}` : '—'; };
        const openProf = (name: string) => { setView('module'); setF({ ...f, q: name, state: '', type: '', level: '' }); };
        async function saveState(open: boolean) {
          setBusy(true);
          const { data, error } = await supabase.rpc('asg_appeals_set', { p_semester: sem, p_open: open, p_deadline: dl ? new Date(dl).toISOString() : (apState?.deadline || null) });
          setBusy(false);
          if (error) setMsg({ ok: false, t: error.message }); else { setApState(data); setMsg({ ok: true, t: open ? 'فُتحت الطعون.' : 'أُغلقت الطعون.' }); }
        }
        async function answer(id: string, status: string) {
          setBusy(true);
          const { error } = await supabase.rpc('asg_appeal_reply', { p_id: id, p_status: status, p_reply: reply[id] || '' });
          setBusy(false); if (error) setMsg({ ok: false, t: error.message }); load();
        }
        async function decide(id: string, accept: boolean, s?: Slot) {
          setBusy(true);
          const { error } = await supabase.rpc('asg_request_decide', { p_id: id, p_accept: accept, p_section: s?.section ?? null, p_group: s?.group ?? null });
          setBusy(false); if (error) setMsg({ ok: false, t: error.message }); load();
        }
        const stCls = (st: string) => st === 'مقبول' ? 'bg-green-100 text-green-800' : st === 'مرفوض' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800';
        return (
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 flex flex-wrap items-center gap-2">
              <p className="basis-full sm:basis-auto sm:flex-1 text-sm"><b className="text-[#1a3a6b]">الطعون:</b> {apState?.open ? 'مفتوحة' : 'مغلقة'}
                {apState?.deadline ? (() => { const x = new Date(apState.deadline); const p = (n: number) => String(n).padStart(2, '0'); return ` — الأجل ${p(x.getDate())}/${p(x.getMonth() + 1)} على ${p(x.getHours())}:${p(x.getMinutes())}`; })() : ''}</p>
              {canAnnounce && (
                <>
                  <input type="datetime-local" value={dl} onChange={e => setDl(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-2 py-1.5" aria-label="أجل الطعون" />
                  <button disabled={busy} onClick={() => saveState(true)} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-[#1a3a6b] text-white">{apState?.open ? 'تحديث الأجل' : 'فتح الطعون'}</button>
                  {apState?.open && <button disabled={busy} onClick={() => saveState(false)} className="text-xs font-bold rounded-lg px-3 py-1.5 border border-red-200 text-red-600">غلق</button>}
                </>
              )}
            </div>

            <p className="text-xs font-bold text-gray-600 px-1">الطعون ({ap.appeals.length})</p>
            {ap.appeals.map((a: any) => (
              <div key={a.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="flex-1 font-bold text-sm text-gray-800">{a.prof}</p>
                  <span className="text-[11px] rounded-full px-2 py-0.5 bg-gray-100 text-gray-700">{a.type === 'رغبة_غير_ملبّاة' ? 'رغبة غير ملبّاة' : 'خطأ في الإسناد'}</span>
                  <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${stCls(a.status)}`}>{a.status || 'معلّق'}</span>
                  <button onClick={() => openProf(a.prof)} className="text-[11px] font-bold text-[#1a3a6b]">مقاييسه في اللوحة ←</button>
                </div>
                {a.type === 'رغبة_غير_ملبّاة' && a.wish_orders && <p className="text-xs text-gray-600">الرغبات: {a.wish_orders.map((o: number) => wishName(a.professor_id, o)).join('، ')}</p>}
                {a.type !== 'رغبة_غير_ملبّاة' && a.assignment_ids && <p className="text-xs text-gray-600">المقاييس: {a.assignment_ids.map(asgName).join('، ')}</p>}
                <p className="text-sm text-gray-800 bg-gray-50 rounded-lg p-2 whitespace-pre-wrap">{a.reason}</p>
                <p className="text-[11px] text-gray-500">حجمه الحالي: {M.load.get(a.professor_id) || 0} من {M.maxOf(M.prof.get(a.professor_id))} سا</p>
                {a.status === 'معلّق' || !a.status ? (canDecide && (
                  <div className="space-y-2">
                    <textarea value={reply[a.id] || ''} onChange={e => setReply({ ...reply, [a.id]: e.target.value })} rows={2} placeholder="الرد (يراه الأستاذ)" className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2" />
                    <div className="flex gap-2 flex-wrap">
                      <button disabled={busy} onClick={() => answer(a.id, 'مقبول')} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-green-700 text-white">قبول (عدّل الإسناد من اللوحة)</button>
                      <button disabled={busy} onClick={() => answer(a.id, 'مرفوض')} className="text-xs font-bold rounded-lg px-3 py-1.5 border border-red-200 text-red-600">رفض</button>
                    </div>
                  </div>
                )) : a.reply && <p className="text-xs text-gray-600">الرد: {a.reply}</p>}
              </div>
            ))}
            {!ap.appeals.length && <p className="text-sm text-gray-400 px-1">لا طعون</p>}

            <p className="text-xs font-bold text-gray-600 px-1 pt-2">طلبات خانات شاغرة ({ap.requests.length})</p>
            {ap.requests.map((r: any) => {
              const u = M.units.find(x => x.key === `${r.module_id}|${r.type}`);
              const empty = u ? u.slots.filter(s => !s.asg?.professor_id) : [];
              return (
                <div key={r.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="flex-1 text-sm"><b>{r.prof}</b> يطلب: {M.modById.get(r.module_id)?.name_ar || '—'} ({r.type === LEC ? 'محاضرة' : 'أعمال موجهة'})</p>
                    <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${stCls(r.status)}`}>{r.status || 'معلّق'}</span>
                  </div>
                  <p className="text-[11px] text-gray-500">حجمه الحالي: {M.load.get(r.professor_id) || 0} من {M.maxOf(M.prof.get(r.professor_id))} سا</p>
                  {(r.status === 'معلّق' || !r.status) && canDecide && u && canEdit(u.module.level) && (
                    <div className="flex flex-wrap gap-1.5 items-center">
                      {empty.length ? <><span className="text-[11px] text-gray-600">قبول وإسناد:</span>{empty.map(s => (
                        <button key={s.key} disabled={busy} onClick={() => decide(r.id, true, s)} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-white border border-[#c9a227] text-[#1a3a6b]">{s.lab}</button>
                      ))}</> : <span className="text-[11px] text-gray-500">لا خانات شاغرة الآن</span>}
                      <button disabled={busy} onClick={() => decide(r.id, false)} className="text-xs font-bold rounded-lg px-3 py-1.5 border border-red-200 text-red-600">رفض</button>
                    </div>
                  )}
                </div>
              );
            })}
            {!ap.requests.length && <p className="text-sm text-gray-400 px-1">لا طلبات</p>}
          </div>
        );
      })()}

      {/* الأساتذة */}
      {view === 'prof' && (() => {
        const rows = d.profs.map((p: any) => ({ p, l: M.load.get(p.id) || 0, mx: M.maxOf(p), vac: isVac(p.username) }));
        const FILT: [string, string, (x: any) => boolean][] = [
          ['', 'الكل', (x: any) => !x.vac || x.l > 0],
          ['none', 'لم يُسند له شيء', (x: any) => !x.vac && x.l === 0],
          ['under', 'لم يكتمل حجمه', (x: any) => !x.vac && x.l > 0 && x.l < x.mx],
          ['full', 'اكتمل', (x: any) => !x.vac && x.l >= x.mx && x.l <= x.mx],
          ['over', 'تجاوز حجمه', (x: any) => x.l > x.mx],
          ['vac', 'المؤقتون', (x: any) => x.vac],
          ['core', 'تعليم عالٍ بلا جذع مشترك', (x: any) => M.needCore(x.p)],
        ];
        const test = (FILT.find(x => x[0] === pf) || FILT[0])[2];
        const list = rows.filter((x: any) => test(x) && (!f.q || `${x.p.last_name} ${x.p.first_name}`.includes(f.q)))
          .sort((a: any, b: any) => `${a.p.last_name} ${a.p.first_name}`.localeCompare(`${b.p.last_name} ${b.p.first_name}`, 'ar'));
        return (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {FILT.map(([k, lab, fn]) => (
              <button key={k || 'all'} onClick={() => setPf(k)}
                className={`text-xs font-bold rounded-full px-3 py-1 border ${pf === k ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200'}`}>
                {lab} <span className="opacity-70">{rows.filter(fn).length}</span>
              </button>
            ))}
          </div>
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm divide-y divide-gray-100">
          {list
            .map(({ p, l, mx, vac }: any) => {
              const mine = M.units.flatMap(u => u.slots.filter(s => s.asg?.professor_id === p.id).map(s => ({ u, s })));
              const wl = (M.wishesBy.get(p.id) || []).slice().sort((a: any, b: any) => a.wish_order - b.wish_order);
              return (
                <div key={p.id} className="px-4 py-3">
                  <div className="flex items-center gap-2 mb-1.5">
                    <p className="flex-1 font-bold text-sm text-gray-800">{p.last_name} {p.first_name} <span className="font-normal text-[11px] text-gray-500">{vac ? 'مؤقت' : p.rank}</span>
                      {M.needCore(p) && <span className="inline-block whitespace-nowrap text-[10px] font-bold rounded-full bg-red-100 text-red-700 px-1.5 py-0.5 mr-1">بلا جذع مشترك</span>}</p>
                    <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${l > mx ? 'bg-red-50 text-red-700' : l >= mx ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>{l} من {mx} سا</span>
                  </div>
                  {wl.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-1">
                      {wl.map((w: any) => {
                        const got = mine.some(x => x.u.module.id === w.module_id && x.u.type === w.teaching_type);
                        return <span key={`${w.wish_order}${w.module_id}${w.teaching_type}`} className={`text-[11px] rounded-full px-2 py-0.5 ${got ? 'bg-green-50 text-green-800' : 'bg-gray-100 text-gray-500'}`}>{w.wish_order}. {M.modById.get(w.module_id)?.name_ar || '—'} — {M.modById.get(w.module_id)?.level?.name_ar || ''} ({w.teaching_type === LEC ? 'م' : 'أ.م'}){got ? ' ✓' : ''}</span>;
                      })}
                    </div>
                  )}
                  {mine.length > 0 && <p className="text-xs text-gray-600">{mine.map(x => `${x.u.module.name_ar} (${x.u.module.level?.name_ar || ''}، ${x.u.type === LEC ? 'محاضرة' : 'أ.م'}) — ${x.s.lab}`).join(' · ')}</p>}
                </div>
              );
            })}
          {!list.length && <p className="text-sm text-gray-400 p-4">لا أحد</p>}
        </div>
        </div>
        );
      })()}

      {/* أستاذ آخر لمقياس */}
      {addFor && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-2" onClick={() => setAddFor(null)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-gray-100 flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-[#1a3a6b] text-sm">{addFor.module.name_ar}</p>
                <p className="text-xs text-gray-500">{addFor.module.level?.name_ar} — {addFor.type} — أستاذ لم يطلبه</p>
              </div>
              <button onClick={() => setAddFor(null)} aria-label="إغلاق"><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            {!addProf ? (
              <>
                <div className="px-4 pt-3"><input value={pq} onChange={e => setPq(e.target.value)} placeholder="بحث عن أستاذ (دائم أو مؤقت)" className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2" autoFocus /></div>
                <div className="overflow-y-auto p-2">
                  {d.profs.filter((p: any) => (!pq || `${p.last_name} ${p.first_name}`.includes(pq)) && (addFor.type === TD || !isVac(p.username)))
                    .map((p: any) => ({ p, l: M.load.get(p.id) || 0, mx: M.maxOf(p) }))
                    .sort((a: any, b: any) => Number(isVac(a.p.username)) - Number(isVac(b.p.username)) || (a.l - a.mx) - (b.l - b.mx))
                    .slice(0, pq ? 50 : 20)
                    .map(({ p, l, mx }: any) => (
                      <button key={p.id} onClick={() => setAddProf(p)} className="w-full flex items-center justify-between px-3 py-2 text-right hover:bg-blue-50 rounded-lg">
                        <span><span className="block text-sm font-semibold">{p.last_name} {p.first_name}</span><span className="block text-[11px] text-gray-500">{isVac(p.username) ? 'مؤقت' : p.rank}</span></span>
                        <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${l >= mx ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>{l} من {mx} سا</span>
                      </button>
                    ))}
                </div>
              </>
            ) : (
              <div className="p-4 space-y-2">
                <p className="text-sm"><b>{addProf.last_name} {addProf.first_name}</b> — اختر الخانة:</p>
                <div className="flex flex-wrap gap-1.5">
                  {addFor.slots.filter(s => !s.asg?.professor_id).map(s => (
                    <button key={s.key} disabled={busy} onClick={() => assign(addFor, s, addProf.id)} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-white border border-[#c9a227] text-[#1a3a6b]">{s.lab}</button>
                  ))}
                  {!addFor.slots.some(s => !s.asg?.professor_id) && <span className="text-xs text-gray-500">لا خانات شاغرة</span>}
                </div>
                <button onClick={() => setAddProf(null)} className="text-xs text-gray-500">← أستاذ آخر</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
