import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { floorName } from '../professor/ProfSupervisionTab';
import { useAuth } from '../../hooks/useAuth';
import { escHtml, fmtDay, fetchAll } from '../../lib/attendance';
import { periodFull, periodTime } from '../../lib/examPeriods';
import { Loader2, ShieldCheck, Users, Play, Printer, AlertTriangle, CheckCircle, X, Plus, Search } from 'lucide-react';
import { ctx, semName } from '../../lib/academicContext';

// الحراسة: المعفون، أيام المؤقتين، التوزيع، النتائج والتبديل، العدالة، الطباعة، النشر.
type Prof = { id: string; last_name: string; first_name: string; username: string | null; is_active: boolean | null };
type Sup = { exam_date: string; period_number: number; room_id: string; professor_id: string; is_leading: boolean };
type Room = { id: string; name: string; type: string; exam_capacity?: number | null; floor?: number | null };
type Tab = 'results' | 'byprof' | 'byroom' | 'bygroup' | 'fairness' | 'vacataires' | 'exempt';
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const dayName = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return DAYS[new Date(y, m - 1, d).getDay()]; };
const isVac = (p?: Prof) => (p?.username || '').toUpperCase().startsWith('V');
const norm = (s: string) => String(s || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
const TYPE_ORDER: Record<string, number> = { 'مدرج': 0, 'قاعة محاضرات': 1, 'قاعة': 2 };
// الحاجة من المراقبين (دون المسؤول) حسب السعة: المدرج 4، سعة ≤ 30 مراقب واحد، أقل من 50: 2، غير ذلك 3 — ما نقص يظهر «؟»
const needOf = (room?: { type?: string; exam_capacity?: number | null }) =>
  room?.type === 'مدرج' ? 4 : (room?.exam_capacity ?? 0) <= 30 ? 1 : (room?.exam_capacity ?? 0) < 50 ? 2 : 3;
const toLocalInput = (iso: string) => { const d = new Date(iso); const z = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };

export default function AdminExamSupervisionPage() {
  const [profs, setProfs] = useState<Prof[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [sups, setSups] = useState<Sup[]>([]);
  const [days, setDays] = useState<{ date: string; periods: number[] }[]>([]);
  const [autoExempt, setAutoExempt] = useState<Set<string>>(new Set());
  const [exempt, setExempt] = useState<{ professor_id: string; reason: string | null }[]>([]);
  const [avail, setAvail] = useState<Set<string>>(new Set()); // `${prof}|${date}|${period}`
  const [pub, setPub] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('results');
  const [examAt, setExamAt] = useState<Map<string, string[]>>(new Map()); // `${date}|${period}|${room}` → «المستوى م1 — المقياس»
  const [profSel, setProfSel] = useState('');
  const [profQ, setProfQ] = useState('');
  // للعرض حسب القاعة وحسب المستوى/المجموعة
  type PRow = { date: string; period: number; level_id: string; section: number; module: string; rooms: string[] };
  const [progRows, setProgRows] = useState<PRow[]>([]);
  const [lvNames, setLvNames] = useState<Map<string, string>>(new Map());
  const [roomSel, setRoomSel] = useState('');
  const [grpLevel, setGrpLevel] = useState('');
  const [grpSection, setGrpSection] = useState(0);
  // فلترة التوزيع
  const [fPeriod, setFPeriod] = useState(0);
  const [fLevel, setFLevel] = useState('');
  const [fSection, setFSection] = useState(0);
  const [fState, setFState] = useState<'all' | 'noperm' | 'empty'>('all');
  // ما يُمتحن في كل قاعة: `${date}|${period}|${room}` → المستوى، المجموعة، المقياس، أستاذ المحاضرة
  const [roomExam, setRoomExam] = useState<Map<string, { level_id: string; section: number; module: string; lecturer: string }>>(new Map());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [result, setResult] = useState<any>(null);
  const [day, setDay] = useState('');
  const [replace, setReplace] = useState<{ sup: Sup; q: string } | null>(null);
  const [exQ, setExQ] = useState('');
  const [exReason, setExReason] = useState('');
  const [vacQ, setVacQ] = useState('');
  const [vacList, setVacList] = useState<{ open: boolean; deadline: string | null; eligible: { id: string; submitted_at: string | null; slots: number | null }[] } | null>(null);
  const [vacFilter, setVacFilter] = useState<'all' | 'sent' | 'not'>('all');
  const [deadline, setDeadline] = useState('');

  async function loadSups() {
    // أكثر من 1000 سطر: قراءة بالصفحات (Supabase يرجع 1000 سطر على الأكثر في الطلب الواحد)
    const data = await fetchAll<Sup>(() => supabase.from('exam_room_supervisors')
      .select('exam_date,period_number,room_id,professor_id,is_leading')
      .order('exam_date').order('period_number').order('room_id').order('professor_id'));
    setSups(data);
    const { data: rv } = await supabase.from('exam_vac_reserve').select('exam_date,period_number,professor_id');
    setResv(rv || []);
  }
  // الاحتياط الرسمي (5 في كل فترة) — إن لم يُعيَّن بعد: كل من اختار الفترة ولم يُسند إليه مكان
  const [resv, setResv] = useState<{ exam_date: string; period_number: number; professor_id: string }[]>([]);

  // أسماء المعفين غير الظاهرين في قائمة الأساتذة (استيداع...)
  const [extraNames, setExtraNames] = useState<Record<string, string>>({});
  // مسؤولو التخصصات والشعب والميادين: المطلوب 9 حصص (3 أيام) بدل 15
  const [heads, setHeads] = useState<Set<string>>(new Set());
  // عدد الطلبة في كل قاعة لكل فترة: `${room}|${period}`
  const [roomStu, setRoomStu] = useState<Record<string, number>>({});
  async function load() {
    const [pr, rm, dp, lp, ex, ae, av, pb] = await Promise.all([
      supabase.from('professors').select('id,last_name,first_name,username,is_active').order('last_name'),
      supabase.from('rooms').select('id,name,type,exam_capacity,floor'),
      supabase.from('exam_daily_program').select('exam_date,level_id,section,module_id'),
      supabase.from('exam_level_period').select('level_id,period_number'),
      supabase.from('exam_supervision_exempt').select('professor_id,reason'),
      supabase.rpc('exam_excluded_professors'),
      fetchAll(() => supabase.from('exam_vacataire_availability').select('professor_id,exam_date,period_number').order('professor_id').order('exam_date').order('period_number')).then(data => ({ data })),
      supabase.rpc('exam_publication_get'),
    ]);
    setProfs(pr.data || []); setRooms(rm.data || []);
    Promise.all([
      fetchAll<any>(() => supabase.from('exam_student_room').select('room_id,level_id,student_id').order('student_id')),
      supabase.from('exam_level_period').select('level_id,period_number'),
    ]).then(([st, lpp]) => {
      const per: Record<string, number> = Object.fromEntries(((lpp as any).data || []).map((x: any) => [x.level_id, x.period_number]));
      const m: Record<string, number> = {};
      for (const x of st || []) { const k = `${x.room_id}|${per[x.level_id]}`; m[k] = (m[k] || 0) + 1; }
      setRoomStu(m);
    });
    supabase.from('professor_roles').select('professor_id').in('role', ['field_head', 'branch_head', 'spec_head'])
      .then(({ data }) => setHeads(new Set((data || []).map((x: any) => x.professor_id))));
    {
      const known = new Set((pr.data || []).map((p: any) => p.id));
      const missing = ((ae.data || []) as any[]).map(x => x.professor_id).filter((id: string) => !known.has(id));
      if (missing.length) {
        const { data: nm } = await supabase.rpc('exam_professor_names', { p_ids: missing });
        if (nm) setExtraNames(Object.fromEntries((nm as any[]).map(x => [x.id, x.name])));
      }
    }
    const per = new Map((lp.data || []).map((r: any) => [r.level_id, r.period_number]));
    const dm = new Map<string, Set<number>>();
    for (const r of dp.data || []) { const p = per.get(r.level_id); if (!dm.has(r.exam_date)) dm.set(r.exam_date, new Set()); if (p) dm.get(r.exam_date)!.add(p); }
    const ds = [...dm.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, s]) => ({ date, periods: [...s].sort() }));
    setDays(ds); setDay(d => d || ds[0]?.date || '');
    setExempt(ex.data || []);
    const manual = new Set((ex.data || []).map((x: any) => x.professor_id));
    setAutoExempt(new Set((ae.data || []).map((x: any) => x.professor_id).filter((id: string) => !manual.has(id))));
    setAvail(new Set((av.data || []).map((a: any) => `${a.professor_id}|${a.exam_date}|${a.period_number}`)));
    setPub(pb.data);
    // ما يُمتحن في كل قاعة/فترة/يوم (للبرنامج التفصيلي)
    const [esr, lv, md] = await Promise.all([
      supabase.from('exam_section_rooms').select('level_id,section,room_id'),
      supabase.from('levels').select('id,name_ar,speciality'),
      supabase.from('modules').select('id,name_ar'),
    ]);
    const lvName = new Map((lv.data || []).map((l: any) => [l.id, l.speciality && !String(l.name_ar || '').includes(l.speciality) ? `${l.name_ar} ${l.speciality}` : l.name_ar]));
    const mdName = new Map((md.data || []).map((m: any) => [m.id, m.name_ar]));
    const roomsOf = new Map<string, string[]>();
    for (const r of esr.data || []) { const k = `${r.level_id}|${r.section}`; if (!roomsOf.has(k)) roomsOf.set(k, []); roomsOf.get(k)!.push(r.room_id); }
    const ea = new Map<string, string[]>();
    for (const r of dp.data || []) {
      const p = per.get(r.level_id); if (!p) continue;
      for (const rid of roomsOf.get(`${r.level_id}|${r.section}`) || []) {
        const k = `${r.exam_date}|${p}|${rid}`;
        if (!ea.has(k)) ea.set(k, []);
        ea.get(k)!.push(`${lvName.get(r.level_id) || ''} م${r.section} — ${mdName.get(r.module_id) || ''}`);
      }
    }
    setExamAt(ea);
    const { data: lec } = await supabase.rpc('exam_program_lecturers');
    const lecOf = new Map((lec || []).map((x: any) => [`${x.exam_date}|${x.level_id}|${x.section}|${x.module_id}`, x.lecturer || '']));
    const re = new Map<string, { level_id: string; section: number; module: string; lecturer: string }>();
    for (const r of dp.data || []) {
      const p = per.get(r.level_id); if (!p) continue;
      for (const rid of roomsOf.get(`${r.level_id}|${r.section}`) || [])
        re.set(`${r.exam_date}|${p}|${rid}`, { level_id: r.level_id, section: r.section, module: (mdName.get(r.module_id) as string) || '',
          lecturer: (lecOf.get(`${r.exam_date}|${r.level_id}|${r.section}|${r.module_id}`) as string) || '' });
    }
    setRoomExam(re);
    setLvNames(lvName as Map<string, string>);
    setProgRows((dp.data || []).filter((r: any) => per.get(r.level_id)).map((r: any) => ({
      date: r.exam_date, period: per.get(r.level_id) as number, level_id: r.level_id, section: r.section,
      module: (mdName.get(r.module_id) as string) || '', rooms: roomsOf.get(`${r.level_id}|${r.section}`) || [],
    })).sort((a: PRow, b: PRow) => a.date.localeCompare(b.date)));
    const vl = await supabase.rpc('exam_vac_admin_list');
    if (vl.data) { setVacList(vl.data); if (vl.data.deadline) setDeadline(toLocalInput(vl.data.deadline)); }
    await loadSups();
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const profById = useMemo(() => new Map(profs.map(p => [p.id, p])), [profs]);
  const roomById = useMemo(() => new Map(rooms.map(r => [r.id, r])), [rooms]);
  const pname = (id: string) => { const p = profById.get(id); return p ? `${p.last_name || ''} ${p.first_name || ''}`.trim() : (extraNames[id] || '؟'); };
  const isAdmin = !!pub?.can_publish;
  // رئيسا القسمين: الإضافة اليدوية لأيام كل المؤقتين فقط
  const { user } = useAuth();
  const canDays = isAdmin || user?.admin?.role === 'dept_head';
  const allExempt = useMemo(() => new Set([...autoExempt, ...exempt.map(e => e.professor_id)]), [autoExempt, exempt]);
  // المؤقتون المعنيون: النشطون الذين يدرّسون (من الخادم)، وإلا كل النشطين
  const eligibleIds = vacList ? new Set(vacList.eligible.map(e => e.id)) : null;
  const vacataires = profs.filter(p => p.is_active !== false && isVac(p) && (!eligibleIds || eligibleIds.has(p.id)));
  const subOf = (id: string) => vacList?.eligible.find(e => e.id === id);
  async function setVacChoice(open: boolean) {
    const dl = deadline ? new Date(deadline).toISOString() : null;
    const { data, error } = await supabase.rpc('exam_set_vac_choice', { p_open: open, p_deadline: dl });
    if (error) setMsg({ ok: false, text: error.message });
    else { setVacList(v => v ? { ...v, open: data.open, deadline: data.deadline } : v); setMsg({ ok: true, text: open ? 'فُتح الاختيار للمؤقتين' : 'أُغلق الاختيار' }); }
  }
  const permanents = profs.filter(p => p.is_active !== false && !isVac(p) && !allExempt.has(p.id));

  // إضافة المؤقتين في أيامهم التي لم يُكلَّفوا فيها — دون أي تغيير في التوزيع الحالي
  const [addPlan, setAddPlan] = useState<{ المؤقت: string; التاريخ: string; الفترة: number; القاعة: string | null; ملاحظة: string }[] | null>(null);
  async function addVacataires(apply: boolean) {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('exam_add_vacataires', { p_apply: apply, p_names: null });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: error.message.includes('exam_add_vacataires') ? 'شغّل ملف exam_add_vacataires.sql أولا' : error.message }); return; }
    const rows = (data || []) as any[];
    if (!apply) {
      if (!rows.length) { setMsg({ ok: true, text: 'لا مؤقت ينتظر الإضافة: كل الفترات المختارة مكلَّف فيها أصحابها.' }); setAddPlan(null); return; }
      setAddPlan(rows); return;
    }
    const n = rows.filter(r => r.القاعة).length;
    setAddPlan(null);
    setMsg({ ok: true, text: `أُضيف المؤقتون في ${n} حراسة، دون تغيير التوزيع${rows.length - n ? ` — ${rows.length - n} فترة بلا مقعد شاغر` : ''}.` });
    await loadSups();
  }

  async function run() {
    if (!window.confirm('توزيع المراقبين من جديد لكل أيام الامتحانات؟\nيُستبدل التوزيع السابق كاملا، بما فيه التبديلات اليدوية.')) return;
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('exam_build_supervision');
    if (error) setMsg({ ok: false, text: error.message });
    else { setResult(data); setMsg({ ok: !(data.warnings || []).length, text: `تم التوزيع: ${data.permanents} أستاذا دائما، ${data.days} أيام — كل دائم بين ${data.min_days} و${data.max_days} أيام${data.week2_three != null ? ` (3+2: ${data.permanents - data.week2_three}، 2+3: ${data.week2_three})` : ''}؛ المؤقتون: ${data.vacataire_slots} حراسة.` }); await loadSups(); setTab('results'); }
    setBusy(false);
  }

  async function doReplace(sup: Sup, newId: string) {
    setBusy(true);
    const { error } = await supabase.rpc('exam_supervisor_replace', { p_date: sup.exam_date, p_period: sup.period_number, p_room: sup.room_id, p_old: sup.professor_id, p_new: newId });
    if (error) setMsg({ ok: false, text: error.message });
    else { setMsg({ ok: true, text: `استُبدل ${pname(sup.professor_id)} بـ${pname(newId)}` }); setReplace(null); await loadSups(); }
    setBusy(false);
  }

  const [cpPlan, setCpPlan] = useState<any[] | null>(null);
  async function completePerms(apply: boolean) {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('exam_complete_permanents', { p_apply: apply });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: error.message.includes('exam_complete_permanents') ? 'شغّل ملف exam_complete_permanents.sql أولا' : error.message }); return; }
    const rows = (data || []) as any[];
    if (!apply) { if (!rows.length) { setMsg({ ok: true, text: 'كل الدائمين مكتملون: 15 حصة على 5 أيام.' }); setCpPlan(null); } else setCpPlan(rows); return; }
    setCpPlan(null);
    setMsg({ ok: true, text: `تم التكميل: ${rows.filter(r => r.العملية !== 'لم يكتمل').length} عملية.${rows.some(r => r.العملية === 'لم يكتمل') ? ` ${rows.filter(r => r.العملية === 'لم يكتمل').length} أستاذ لم يكتمل (لا مكان).` : ''}` });
    await loadSups();
  }

  async function doAdd(sup: Sup, newId: string) {
    setBusy(true);
    const { error } = await supabase.rpc('exam_supervisor_add', { p_date: sup.exam_date, p_period: sup.period_number, p_room: sup.room_id, p_prof: newId });
    if (error) setMsg({ ok: false, text: error.message.includes('exam_supervisor_add') ? 'شغّل ملف exam_supervisor_add.sql أولا' : error.message });
    else { setMsg({ ok: true, text: `أُضيف ${pname(newId)} في ${roomById.get(sup.room_id)?.name || 'القاعة'}` }); setReplace(null); await loadSups(); }
    setBusy(false);
  }

  async function doRemove(sup: Sup) {
    if (!window.confirm(`حذف ${pname(sup.professor_id)} من ${roomById.get(sup.room_id)?.name || 'القاعة'} (الفترة ${sup.period_number}، ${fmtDay(sup.exam_date)}) وترك المكان فارغا «؟»؟`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('exam_supervisor_remove', { p_date: sup.exam_date, p_period: sup.period_number, p_room: sup.room_id, p_prof: sup.professor_id });
    if (error) setMsg({ ok: false, text: error.message.includes('exam_supervisor_remove') ? 'شغّل ملف exam_supervisor_remove.sql أولا' : error.message });
    else { setMsg({ ok: true, text: `حُذفت حراسة ${pname(sup.professor_id)} — المكان فارغ «؟»` }); setReplace(null); await loadSups(); }
    setBusy(false);
  }

  async function toggleAvail(pid: string, date: string, period: number) {
    const k = `${pid}|${date}|${period}`;
    const on = !avail.has(k);
    setAvail(prev => { const n = new Set(prev); on ? n.add(k) : n.delete(k); return n; });
    const { error } = on
      ? await supabase.from('exam_vacataire_availability').insert({ professor_id: pid, exam_date: date, period_number: period })
      : await supabase.from('exam_vacataire_availability').delete().match({ professor_id: pid, exam_date: date, period_number: period });
    if (error) { setMsg({ ok: false, text: error.message }); setAvail(prev => { const n = new Set(prev); on ? n.delete(k) : n.add(k); return n; }); }
  }
  async function setDayAll(pid: string, date: string, periods: number[], on: boolean) {
    for (const p of periods) if (avail.has(`${pid}|${date}|${p}`) !== on) await toggleAvail(pid, date, p);
  }

  async function addExempt(pid: string) {
    const { error } = await supabase.from('exam_supervision_exempt').insert({ professor_id: pid, reason: exReason.trim() || null });
    if (error) setMsg({ ok: false, text: error.message }); else { setExQ(''); setExReason(''); await load(); }
  }
  async function removeExempt(pid: string) {
    const { error } = await supabase.from('exam_supervision_exempt').delete().eq('professor_id', pid);
    if (error) setMsg({ ok: false, text: error.message }); else await load();
  }

  async function togglePublish() {
    const on = !pub?.supervision;
    if (!window.confirm(on ? 'نشر الحراسة للأساتذة («حراساتي» في فضاء كل أستاذ)؟' : 'إلغاء نشر الحراسة؟')) return;
    const { data, error } = await supabase.rpc('exam_set_supervision_publication', { p_on: on });
    if (error) setMsg({ ok: false, text: error.message }); else setPub(data);
  }

  // ─── العدالة ───
  const fairness = useMemo(() => {
    const m = new Map<string, { days: Set<string>; t: Record<string, number>; leadSlots: Set<string>; supSlots: Set<string> }>();
    for (const s of sups) {
      if (!m.has(s.professor_id)) m.set(s.professor_id, { days: new Set(), t: { 'مدرج': 0, 'قاعة محاضرات': 0, 'قاعة': 0 }, leadSlots: new Set(), supSlots: new Set() });
      const x = m.get(s.professor_id)!;
      x.days.add(s.exam_date);   // يوم المسؤولية يوم عمل كامل
      // المسؤولية تُحسب مرة لكل امتحان (يوم + فترة)، لا لكل محل يُمتحن فيه المقياس
      if (s.is_leading) { x.leadSlots.add(`${s.exam_date}|${s.period_number}`); continue; }
      x.supSlots.add(`${s.exam_date}|${s.period_number}`);
      const ty = roomById.get(s.room_id)?.type || 'قاعة';
      x.t[ty in x.t ? ty : 'قاعة']++;
    }
    const firstDay = days[0]?.date;
    const sunday = firstDay ? (() => { const [y, mo, d] = firstDay.split('-').map(Number); const t = new Date(y, mo - 1, d); t.setDate(t.getDate() - t.getDay()); return t; })() : null;
    const weekOf = (iso: string) => { if (!sunday) return 1; const [y, mo, d] = iso.split('-').map(Number); return Math.floor((new Date(y, mo - 1, d).getTime() - sunday.getTime()) / (7 * 864e5)) + 1; };
    return [...m.entries()].map(([id, v]) => ({ id, name: pname(id), vac: isVac(profById.get(id)), days: v.days.size,
      split: `${[...v.days].filter(d => weekOf(d) === 1).length}+${[...v.days].filter(d => weekOf(d) !== 1).length}`, madraj: v.t['مدرج'], mohadarat: v.t['قاعة محاضرات'], qaaa: v.t['قاعة'], lead: v.leadSlots.size, sup: v.supSlots.size }))
      .sort((a, b) => Number(a.vac) - Number(b.vac) || b.days - a.days || a.name.localeCompare(b.name, 'ar'));
  }, [sups, profById, roomById, days]);
  const idlePerms = permanents.filter(p => !fairness.some(f => f.id === p.id && f.days > 0));
  // الاحتياط في يوم وفترة: مؤقتون اختاروا الفترة ولم يُكلَّفوا فيها
  const reservesIn = (d: string, p: number) => {
    if (resv.length) return resv.filter(r => r.exam_date === d && r.period_number === p).map(r => r.professor_id).sort((a, b) => pname(a).localeCompare(pname(b), 'ar'));
    const taken = new Set(sups.filter(s => s.exam_date === d && s.period_number === p).map(s => s.professor_id));
    return vacataires.filter(v => avail.has(`${v.id}|${d}|${p}`) && !taken.has(v.id)).map(v => v.id);
  };

  // ─── الطباعة ───
  function openPrint(title: string, body: string, landscape = false) {
    const w = window.open('', '_blank');
    if (!w) { setMsg({ ok: false, text: 'المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة' }); return; }
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>${escHtml(title)}</title><style>
      @page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:12mm}body{font-family:Arial,sans-serif;direction:rtl;font-size:12px;margin:0}
      .sheet{page-break-after:always}.sheet:last-child{page-break-after:auto}
      .h{text-align:center;font-weight:bold;line-height:1.5;border-bottom:2px solid #000;padding-bottom:6px}
      h1{text-align:center;font-size:17px;margin:10px 0}h2{font-size:14px;margin:12px 0 4px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:5px 6px;text-align:right;vertical-align:top}th{background:#e5e5e5}.c{text-align:center}
    </style></head><body>${body}<script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }
  const HEAD = '<div class="h">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية<br>امتحانات السداسي ' + semName(ctx.exam) + ' — السنة الجامعية <span dir="ltr">' + ctx.label + '</span></div>';

  // في كل قاعة: الدائمون أولا (المكان الأول على اليمين)، ثم المؤقتون
  const permFirst = (a: Sup, b: Sup) => Number(isVac(profById.get(a.professor_id))) - Number(isVac(profById.get(b.professor_id))) || pname(a.professor_id).localeCompare(pname(b.professor_id), 'ar');

  function printDaily(dates: string[]) {
    const sheets = dates.map(d => {
      const ds = sups.filter(s => s.exam_date === d);
      const periods = [...new Set(ds.map(s => s.period_number))].sort().filter(p => [...new Set(ds.filter(s => s.period_number === p).map(s => s.room_id))].some(rid => roomPass(d, p, rid)));
      if (!periods.length) return '';
      return `<div class="sheet">${HEAD}<h1>جدول الحراسة — ${escHtml(dayName(d))} ${escHtml(fmtDay(d))}</h1>${fLevel ? `<p style="text-align:center;margin:0 0 6px"><b>${escHtml(lvNames.get(fLevel) || '')}${fSection ? ` — المجموعة ${fSection}` : ''}</b></p>` : ''}${periods.map(p => {
        const rs = [...new Set(ds.filter(s => s.period_number === p).map(s => s.room_id))].filter(rid => roomPass(d, p, rid))
          .sort((a, b) => (TYPE_ORDER[roomById.get(a)?.type || ''] ?? 9) - (TYPE_ORDER[roomById.get(b)?.type || ''] ?? 9) || (roomById.get(a)?.name || '').localeCompare(roomById.get(b)?.name || '', 'ar', { numeric: true }));
        return `<h2>${escHtml(periodFull(p))}</h2><table><thead><tr><th style="width:34%">القاعة</th><th>المراقبون</th><th style="width:22%">مسؤول المقياس</th></tr></thead><tbody>${rs.map(rid => {
          const list = ds.filter(s => s.period_number === p && s.room_id === rid);
          const reg = list.filter(s => !s.is_leading).sort(permFirst);
          const miss = Math.max(0, needOf(roomById.get(rid)) - reg.length);
          const el = examLine(d, p, rid);
          const fl = roomById.get(rid)?.floor;
          return `<tr><td><b>${escHtml(roomById.get(rid)?.name)}</b>${fl != null ? ` <span style="font-size:10px">(${floorName(fl)})</span>` : ''}${el ? `<br><span style="font-size:10px">${escHtml(el)}</span>` : ''}</td><td>${[...reg.map(s => escHtml(pname(s.professor_id))), ...Array(miss).fill('<b>؟</b>')].join('، ')}</td><td>${list.filter(s => s.is_leading).map(s => escHtml(pname(s.professor_id))).join('، ')}</td></tr>`;
        }).join('')}</tbody></table><p style="margin:4px 0 0"><b>الاحتياط:</b> ${reservesIn(d, p).map(id => escHtml(pname(id))).join('، ') || '—'}</p>`;
      }).join('')}</div>`;
    }).join('');
    openPrint('جدول الحراسة', sheets);
  }

  // البرنامج التفصيلي لأستاذ (أو لعدة أساتذة)
  const profItems = (id: string) => sups.filter(s => s.professor_id === id)
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date) || a.period_number - b.period_number || Number(b.is_leading) - Number(a.is_leading));
  const examLabel = (s: Sup) => [...new Set(examAt.get(`${s.exam_date}|${s.period_number}|${s.room_id}`) || [])].join(' / ');
  function profDetailHtml(id: string) {
    const its = profItems(id);
    // المسؤولية: سطر واحد لكل فترة (مع قاعاتها)
    const rows: string[] = [];
    const seenLead = new Set<string>();
    for (const s of its) {
      if (s.is_leading) {
        const k = `${s.exam_date}|${s.period_number}`; if (seenLead.has(k)) continue; seenLead.add(k);
        const rs = its.filter(x => x.is_leading && x.exam_date === s.exam_date && x.period_number === s.period_number);
        rows.push(`<tr><td>${escHtml(dayName(s.exam_date))} ${escHtml(fmtDay(s.exam_date))}</td><td class="c">${s.period_number}<br><small>${periodTime(s.period_number)}</small></td><td><b>مسؤول المقياس</b></td><td>${escHtml(rs.map(x => roomById.get(x.room_id)?.name).join('، '))}</td><td>${escHtml(examLabel(s))}</td></tr>`);
      } else {
        rows.push(`<tr><td>${escHtml(dayName(s.exam_date))} ${escHtml(fmtDay(s.exam_date))}</td><td class="c">${s.period_number}<br><small>${periodTime(s.period_number)}</small></td><td>حراسة</td><td><b>${escHtml(roomById.get(s.room_id)?.name)}</b></td><td>${escHtml(examLabel(s))}</td></tr>`);
      }
    }
    const nd = new Set(its.map(s => s.exam_date)).size;
    return `<div class="blk"><h2>${escHtml(pname(id))}${isVac(profById.get(id)) ? ' (مؤقت)' : ''} — ${nd} أيام</h2>
      <table><thead><tr><th style="width:20%">اليوم</th><th class="c" style="width:12%">الفترة</th><th style="width:14%">المهمة</th><th style="width:20%">القاعة</th><th>الامتحان</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="5" class="c">لا حراسة</td></tr>'}</tbody></table></div>`;
  }
  function printProfDetails(ids: string[]) {
    openPrint('البرنامج التفصيلي للحراسة', `<div class="sheet">${HEAD}<h1>البرنامج التفصيلي للحراسة</h1>${ids.map(profDetailHtml).join('')}</div>
      <style>.blk{page-break-inside:avoid;margin-bottom:14px}h2{background:#f0f0f0;padding:4px 6px}</style>`);
  }

  // ─── حسب القاعة ───
  const supNames = (d: string, p: number, rid: string, leading: boolean) =>
    sups.filter(x => x.exam_date === d && x.period_number === p && x.room_id === rid && x.is_leading === leading).sort(permFirst).map(x => pname(x.professor_id));
  const missingIn = (d: string, p: number, rid: string) => Math.max(0, needOf(roomById.get(rid)) - supNames(d, p, rid, false).length);
  function roomSlots(rid: string) {
    const keys = [...new Set(sups.filter(x => x.room_id === rid).map(x => `${x.exam_date}|${x.period_number}`))];
    for (const r of progRows) if (r.rooms.includes(rid)) keys.push(`${r.date}|${r.period}`);
    return [...new Set(keys)].map(k => { const [d, p] = k.split('|'); return { d, p: Number(p) }; })
      .sort((a, b) => a.d.localeCompare(b.d) || a.p - b.p);
  }
  function roomHtml(rid: string) {
    const rows = roomSlots(rid).map(({ d, p }) => `<tr><td>${escHtml(dayName(d))} ${escHtml(fmtDay(d))}</td><td class="c">${p}<br><small>${periodTime(p)}</small></td>
      <td>${escHtml((examAt.get(`${d}|${p}|${rid}`) || []).join(' / '))}</td>
      <td>${[...supNames(d, p, rid, false).map(escHtml), ...Array(missingIn(d, p, rid)).fill('<b>؟</b>')].join('، ')}</td>
      <td>${escHtml(supNames(d, p, rid, true).join('، '))}</td></tr>`).join('');
    return `<div class="blk"><h2>${escHtml(roomById.get(rid)?.name)} <small>(${escHtml(roomById.get(rid)?.type)})</small></h2>
      <table><thead><tr><th style="width:17%">اليوم</th><th class="c" style="width:10%">الفترة</th><th style="width:28%">المستوى والمجموعة — المقياس</th><th>المراقبون</th><th style="width:16%">مسؤول المقياس</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="c">لا امتحانات</td></tr>'}</tbody></table></div>`;
  }
  function printRooms(ids: string[]) {
    openPrint('الحراسة حسب القاعة', `<div class="sheet">${HEAD}<h1>الحراسة حسب القاعة</h1>${ids.map(roomHtml).join('')}</div>
      <style>.blk{page-break-inside:avoid;margin-bottom:14px}h2{background:#f0f0f0;padding:4px 6px}</style>`, true);
  }
  // ─── حسب المستوى والمجموعة ───
  function groupRows(levelId: string, section: number) { return progRows.filter(r => r.level_id === levelId && (!section || r.section === section)); }
  function groupHtml(levelId: string, section: number) {
    const rows = groupRows(levelId, section).map(r => r.rooms
      .slice().sort((a, b) => (TYPE_ORDER[roomById.get(a)?.type || ''] ?? 9) - (TYPE_ORDER[roomById.get(b)?.type || ''] ?? 9) || (roomById.get(a)?.name || '').localeCompare(roomById.get(b)?.name || '', 'ar', { numeric: true }))
      .map((rid, i, arr) => `<tr>${i === 0 ? `<td rowspan="${arr.length}">${escHtml(dayName(r.date))} ${escHtml(fmtDay(r.date))}<br><small>${periodTime(r.period)}</small></td><td rowspan="${arr.length}">م${r.section}<br><b>${escHtml(r.module)}</b></td>` : ''}
        <td><b>${escHtml(roomById.get(rid)?.name)}</b></td>
        <td>${[...supNames(r.date, r.period, rid, false).map(escHtml), ...Array(missingIn(r.date, r.period, rid)).fill('<b>؟</b>')].join('، ')}</td>
        ${i === 0 ? `<td rowspan="${arr.length}">${escHtml(supNames(r.date, r.period, rid, true).join('، '))}</td>` : ''}</tr>`).join('')).join('');
    return `<div class="blk"><h2>${escHtml(lvNames.get(levelId) || '')}${section ? ` — المجموعة ${section}` : ''}</h2>
      <table><thead><tr><th style="width:15%">اليوم</th><th style="width:20%">المجموعة — المقياس</th><th style="width:14%">القاعة</th><th>المراقبون</th><th style="width:16%">مسؤول المقياس</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="c">لا امتحانات</td></tr>'}</tbody></table></div>`;
  }

  function printByProfessor() {
    const ids = [...new Set(sups.map(s => s.professor_id))].sort((a, b) => Number(isVac(profById.get(a))) - Number(isVac(profById.get(b))) || pname(a).localeCompare(pname(b), 'ar'));
    const rows = ids.map((id, i) => {
      const mine = sups.filter(s => s.professor_id === id);
      const byDate = [...new Set(mine.map(s => s.exam_date))].sort();
      const cell = byDate.map(d => {
        const it = mine.filter(s => s.exam_date === d).sort((a, b) => a.period_number - b.period_number);
        return `${escHtml(fmtDay(d))}: ${it.map(s => `ف${s.period_number} ${escHtml(roomById.get(s.room_id)?.name)}${s.is_leading ? ' (مسؤول)' : ''}`).join(' · ')}`;
      }).join('<br>');
      return `<tr><td class="c">${i + 1}</td><td>${escHtml(pname(id))}${isVac(profById.get(id)) ? ' <small>(مؤقت)</small>' : ''}</td><td class="c">${byDate.length}</td><td>${cell}</td></tr>`;
    }).join('');
    openPrint('حراسة الأساتذة', `<div class="sheet">${HEAD}<h1>جدول حراسة الأساتذة</h1><table><thead><tr><th class="c" style="width:30px">الرقم</th><th style="width:24%">الأستاذ</th><th class="c" style="width:40px">الأيام</th><th>الأيام والفترات والقاعات</th></tr></thead><tbody>${rows}</tbody></table></div>`, true);
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  // فلترة التوزيع (العرض والطباعة)
  const fActive = !!(fPeriod || fLevel || fSection || fState !== 'all');
  const roomPass = (d: string, p: number, rid: string) => {
    if (fPeriod && p !== fPeriod) return false;
    const ex = roomExam.get(`${d}|${p}|${rid}`);
    if (fLevel && ex?.level_id !== fLevel) return false;
    if (fSection && ex?.section !== fSection) return false;
    if (fState !== 'all') {
      const reg = sups.filter(s => s.exam_date === d && s.period_number === p && s.room_id === rid && !s.is_leading);
      if (fState === 'noperm' && reg.some(s => !isVac(profById.get(s.professor_id)))) return false;
      if (fState === 'empty' && reg.length >= needOf(roomById.get(rid))) return false;
    }
    return true;
  };
  const examLine = (d: string, p: number, rid: string) => {
    const ex = roomExam.get(`${d}|${p}|${rid}`);
    if (!ex) return '';
    const multi = new Set([...roomExam.values()].filter(x => x.level_id === ex.level_id).map(x => x.section)).size > 1;
    return `${lvNames.get(ex.level_id) || ''}${multi ? ` — المجموعة ${ex.section}` : ''} · ${ex.module}${ex.lecturer ? ` (${ex.lecturer})` : ''}`;
  };
  const daySups = sups.filter(s => s.exam_date === day);
  const dayPeriods = [...new Set(daySups.map(s => s.period_number))].sort();
  const busyIn = (d: string, p: number) => new Set(sups.filter(s => s.exam_date === d && s.period_number === p).map(s => s.professor_id));
  const exMatches = exQ.trim().length >= 2 ? profs.filter(p => p.is_active !== false && !allExempt.has(p.id) && norm(`${p.last_name} ${p.first_name}`).includes(norm(exQ))).slice(0, 8) : [];
  const slotsOf = (id: string) => [...avail].filter(k => k.startsWith(id + '|')).length;
  const daysOf = (id: string) => new Set([...avail].filter(k => k.startsWith(id + '|')).map(k => k.split('|')[1])).size;
  const vacShown = vacataires
    .filter(v => !vacQ.trim() || norm(`${v.last_name} ${v.first_name}`).includes(norm(vacQ)))
    .filter(v => vacFilter === 'all' || (vacFilter === 'sent' ? !!subOf(v.id)?.submitted_at : !subOf(v.id)?.submitted_at))
    .sort((a, b) => Number(!!subOf(a.id)?.submitted_at) - Number(!!subOf(b.id)?.submitted_at) || `${a.last_name}`.localeCompare(`${b.last_name}`, 'ar'));
  const nSent = vacataires.filter(v => subOf(v.id)?.submitted_at).length;

  return (
    <div dir="rtl" className="space-y-5 max-w-6xl mx-auto">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-bold text-[#1a3a6b] text-lg">الحراسة</h2>
          <p className="text-xs text-gray-500">كل دائم 5 أيام بالضبط (3 في أسبوع و2 في الآخر، يوم المسؤولية يُحسب؛ مسؤولو التخصصات والشعب والميادين 3 أيام)، ودائم واحد على الأقل في كل محل؛ العدد حسب السعة: المدرج 4 (والدائمون الفائضون فيه)، ≤ 30 مراقب دائم واحد، قاعات المحاضرات (أقل من 50): مراقبان، دائم على الأقل، وما لم يُغطَّ يظهر «؟».</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {isAdmin && (
            <button onClick={run} disabled={busy || !days.length} className="flex items-center gap-1.5 bg-[#c9a227] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} توزيع المراقبين
            </button>
          )}
          {pub && (
            <button onClick={isAdmin ? togglePublish : undefined} disabled={!isAdmin}
              className={`px-4 py-2 rounded-xl text-sm font-bold border ${pub.supervision ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-700 border-gray-200'}`}>
              {pub.supervision ? 'الحراسة منشورة للأساتذة' : 'نشر الحراسة للأساتذة'}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[['أيام الامتحانات', days.length], ['دائمون متاحون', permanents.length], ['معفون', allExempt.size], ['مؤقتون لهم أيام', new Set([...avail].map(k => k.split('|')[0])).size]].map(([l, n]) => (
          <div key={l as string} className="bg-white rounded-xl border border-gray-100 px-3 py-2 text-center"><p className="text-[11px] text-gray-500">{l}</p><p className="text-xl font-bold text-gray-800">{n}</p></div>
        ))}
      </div>

      {msg && (
        <p className={`flex items-center gap-1.5 text-xs rounded-xl px-3 py-2 border ${msg.ok ? 'text-green-700 bg-green-50 border-green-200' : 'text-red-700 bg-red-50 border-red-200'}`}>
          {msg.ok ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}{msg.text}
          <button onClick={() => setMsg(null)} className="mr-auto"><X className="w-3.5 h-3.5" /></button>
        </p>
      )}
      {result?.warnings?.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 space-y-0.5">
          <p className="font-bold">محلات ناقصة ({result.warnings.length}) — أضف أياما لمؤقتين أو قلّل المعفين ثم أعد التوزيع، أو بدّل يدويا:</p>
          {result.warnings.map((w: any, i: number) => <p key={i}>{fmtDay(w.date)} — الفترة {w.period} — {w.room}: {w.note}</p>)}
        </div>
      )}

      <div className="flex gap-1 border-b border-gray-200 overflow-x-auto">
        {([['results', 'التوزيع'], ['byprof', 'حسب الأستاذ'], ['byroom', 'حسب القاعة'], ['bygroup', 'حسب المجموعة'], ['fairness', 'العدالة'], ['vacataires', `المؤقتون (${vacataires.length})`], ['exempt', `المعفون (${allExempt.size})`]] as [Tab, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px whitespace-nowrap ${tab === k ? 'border-[#1a3a6b] text-[#1a3a6b]' : 'border-transparent text-gray-500'}`}>{l}</button>
        ))}
      </div>

      {tab === 'results' && (
        !sups.length ? <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">لم يُوزَّع المراقبون بعد. أكمل المعفين وأيام المؤقتين، ثم اضغط «توزيع المراقبين».</p> : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex gap-1.5 flex-wrap">
                {days.map(d => (
                  <button key={d.date} onClick={() => setDay(d.date)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${day === d.date ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white border-gray-200 text-gray-600'}`}>{dayName(d.date)} {fmtDay(d.date).slice(0, 5)}</button>
                ))}
              </div>
              <div className="flex gap-2 mr-auto">
                <button onClick={() => printDaily([day])} className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />هذا اليوم</button>
                <button onClick={() => printDaily(days.map(d => d.date))} className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />كل الأيام</button>
                <button onClick={printByProfessor} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />حسب الأستاذ</button>
              </div>
            </div>
            {(() => {
              const lvIds = [...new Set([...roomExam.values()].map(x => x.level_id))].sort((a, b) => (lvNames.get(a) || '').localeCompare(lvNames.get(b) || '', 'ar'));
              const secs = [...new Set([...roomExam.values()].filter(x => !fLevel || x.level_id === fLevel).map(x => x.section))].sort((a, b) => a - b);
              const sel = 'border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white';
              return (
                <div className="flex items-center gap-2 flex-wrap bg-white rounded-xl border border-gray-100 px-3 py-2">
                  <span className="text-xs font-bold text-gray-500">فلترة:</span>
                  <select value={fPeriod} onChange={e => setFPeriod(Number(e.target.value))} className={sel}>
                    <option value={0}>كل الفترات</option>{[1, 2, 3].map(p => <option key={p} value={p}>الفترة {p}</option>)}
                  </select>
                  <select value={fLevel} onChange={e => { setFLevel(e.target.value); setFSection(0); }} className={sel}>
                    <option value="">كل التخصصات</option>{lvIds.map(id => <option key={id} value={id}>{lvNames.get(id)}</option>)}
                  </select>
                  <select value={fSection} onChange={e => setFSection(Number(e.target.value))} className={sel}>
                    <option value={0}>كل المجموعات</option>{secs.map(x => <option key={x} value={x}>المجموعة {x}</option>)}
                  </select>
                  <select value={fState} onChange={e => setFState(e.target.value as any)} className={sel}>
                    <option value="all">كل المحلات</option><option value="noperm">دون دائم</option><option value="empty">فيها «؟»</option>
                  </select>
                  {fActive && <button onClick={() => { setFPeriod(0); setFLevel(''); setFSection(0); setFState('all'); }} className="text-xs font-bold text-red-600 border border-red-200 rounded-lg px-2 py-1.5">إلغاء الفلترة</button>}
                </div>
              );
            })()}
            {dayPeriods.filter(p => !fPeriod || p === fPeriod).map(p => {
              const rs = [...new Set(daySups.filter(s => s.period_number === p).map(s => s.room_id))].filter(rid => roomPass(day, p, rid))
                .sort((a, b) => (TYPE_ORDER[roomById.get(a)?.type || ''] ?? 9) - (TYPE_ORDER[roomById.get(b)?.type || ''] ?? 9) || (roomById.get(a)?.name || '').localeCompare(roomById.get(b)?.name || '', 'ar', { numeric: true }));
              if (fActive && !rs.length) return null;
              return (
                <div key={p} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  {(() => {
                    const reg = daySups.filter(s => s.period_number === p && !s.is_leading && rs.includes(s.room_id));
                    const perm = new Set(reg.filter(s => !isVac(profById.get(s.professor_id))).map(s => s.professor_id)).size;
                    const vac = new Set(reg.filter(s => isVac(profById.get(s.professor_id))).map(s => s.professor_id)).size;
                    const empty = rs.reduce((t, rid) => t + Math.max(0, needOf(roomById.get(rid)) - reg.filter(s => s.room_id === rid).length), 0);
                    const stu = rs.reduce((t, rid) => t + (roomStu[`${rid}|${p}`] || 0), 0);
                    return (
                      <div className="px-4 py-2 bg-gray-50 border-b border-gray-100 flex items-center gap-x-3 gap-y-1 flex-wrap">
                        <span className="text-sm font-bold text-[#1a3a6b] ml-2">{periodFull(p)}</span>
                        <span className="text-xs rounded-full px-2 py-0.5 bg-blue-100 text-[#1a3a6b] font-bold">{perm} دائم</span>
                        <span className="text-xs rounded-full px-2 py-0.5 bg-amber-100 text-amber-800 font-bold">{vac} مؤقت</span>
                        <span className="text-xs rounded-full px-2 py-0.5 bg-gray-200 text-gray-700 font-bold">{reservesIn(day, p).length} احتياط</span>
                        <span className={`text-xs rounded-full px-2 py-0.5 font-bold ${empty ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-800'}`}>فراغ {empty}</span>
                        <span className="text-xs text-gray-500">{rs.length} قاعة · {stu} طالب</span>
                      </div>
                    );
                  })()}
                  <div className="divide-y divide-gray-50">
                    {rs.map(rid => {
                      const list = daySups.filter(s => s.period_number === p && s.room_id === rid);
                      const regular = list.filter(s => !s.is_leading).sort(permFirst);
                      return (
                        <div key={rid} className="px-4 py-2 flex items-start gap-3 flex-wrap">
                          <span className="w-56 shrink-0 text-sm font-bold text-gray-800">{roomById.get(rid)?.name}<span className="block text-[10px] font-normal text-gray-400">{roomById.get(rid)?.type}{roomById.get(rid)?.floor != null ? ` · ${floorName(roomById.get(rid)?.floor)}` : ''}{roomStu[`${rid}|${p}`] ? ` · ${roomStu[`${rid}|${p}`]} طالب` : ''}</span>
                            {examLine(day, p, rid) && <span className="block text-[11px] font-normal text-gray-600 leading-snug">{examLine(day, p, rid)}</span>}</span>
                          <div className="flex-1 flex flex-wrap gap-1.5">
                            {regular.map(s => (
                              <button key={s.professor_id} onClick={() => isAdmin && setReplace({ sup: s, q: '' })} title={isAdmin ? 'تبديل أو حذف' : ''}
                                className={`text-xs rounded-lg px-2 py-1 border ${isVac(profById.get(s.professor_id)) ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-blue-50 border-blue-100 text-[#1a3a6b]'}`}>{pname(s.professor_id)}</button>
                            ))}
                            {Array.from({ length: Math.max(0, needOf(roomById.get(rid)) - regular.length) }).map((_, k) => (
                              <button key={'q' + k} title={isAdmin ? 'إضافة مراقب' : 'مكان فارغ'}
                                onClick={() => isAdmin && setReplace({ sup: { exam_date: day, period_number: p, room_id: rid, professor_id: '', is_leading: false }, q: '' })}
                                className="text-xs rounded-lg px-2.5 py-1 border border-dashed border-amber-400 text-amber-600 font-bold hover:bg-amber-50">؟</button>
                            ))}
                            {list.filter(s => s.is_leading).map(s => <span key={'l' + s.professor_id} className="text-xs rounded-lg px-2 py-1 bg-gray-800 text-white">مسؤول: {pname(s.professor_id)}</span>)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {(() => { const r = reservesIn(day, p); return (
                    <p className="px-4 py-2 border-t border-gray-100 bg-gray-50 text-xs text-gray-700"><b>الاحتياط ({r.length}):</b> {r.length ? r.map(pname).join('، ') : '—'}</p>
                  ); })()}
                </div>
              );
            })}
            <p className="text-[11px] text-gray-400">أزرق: دائم — أصفر: مؤقت — «؟»: ينقص مؤقت — أسود: مسؤول المقياس. {isAdmin ? 'اضغط على اسم مراقب لتبديله.' : ''}</p>
          </div>
        )
      )}

      {tab === 'byprof' && (() => {
        const ids = [...new Set(sups.map(x => x.professor_id))]
          .filter(id => !profQ.trim() || norm(pname(id)).includes(norm(profQ)))
          .sort((a, b) => Number(isVac(profById.get(a))) - Number(isVac(profById.get(b))) || pname(a).localeCompare(pname(b), 'ar'));
        const sel = profSel || ids[0] || '';
        const its = sel ? profItems(sel) : [];
        const byDay = new Map<string, Sup[]>();
        for (const x of its) { if (!byDay.has(x.exam_date)) byDay.set(x.exam_date, []); byDay.get(x.exam_date)!.push(x); }
        return !sups.length ? <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">لم يُوزَّع المراقبون بعد.</p> : (
          <div className="grid md:grid-cols-[260px_1fr] gap-3">
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col max-h-[70vh]">
              <div className="p-2 border-b border-gray-100 relative"><Search className="w-3.5 h-3.5 text-gray-400 absolute right-4 top-4" />
                <input value={profQ} onChange={e => setProfQ(e.target.value)} placeholder="بحث عن أستاذ" className="w-full border border-gray-200 rounded-lg pr-7 pl-2 py-1.5 text-sm" /></div>
              <div className="overflow-y-auto divide-y divide-gray-50">
                {ids.map(id => {
                  const nd = new Set(sups.filter(x => x.professor_id === id).map(x => x.exam_date)).size;
                  return (
                    <button key={id} onClick={() => setProfSel(id)} className={`w-full flex justify-between items-center px-3 py-2 text-right text-sm ${sel === id ? 'bg-blue-50 text-[#1a3a6b] font-bold' : 'hover:bg-gray-50'}`}>
                      <span className="truncate">{pname(id)}{isVac(profById.get(id)) && <span className="text-[10px] text-amber-700 mr-1">مؤقت</span>}</span>
                      <span className="text-xs text-gray-400 shrink-0">{nd} أيام</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-3">
              {sel && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center justify-between flex-wrap gap-2">
                  <div><p className="font-bold text-[#1a3a6b]">{pname(sel)}</p>
                    <p className="text-xs text-gray-500">{new Set([...byDay.keys(), ...resv.filter(r => r.professor_id === sel).map(r => r.exam_date)]).size} أيام · {its.filter(x => !x.is_leading).length} حراسة{resv.some(r => r.professor_id === sel) ? ` · ${resv.filter(r => r.professor_id === sel).length} احتياط` : ''} · مسؤول مقياس في {new Set(its.filter(x => x.is_leading).map(x => x.exam_date + x.period_number)).size} فترة</p></div>
                  <div className="flex gap-2">
                    <button onClick={() => printProfDetails([sel])} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />طباعة برنامجه</button>
                    <button onClick={() => printProfDetails(ids)} className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />طباعة الكل ({ids.length})</button>
                  </div>
                </div>
              )}
              {[...new Set([...byDay.keys(), ...resv.filter(r => r.professor_id === sel).map(r => r.exam_date)])].sort().map(d => {
                const list = byDay.get(d) || [];
                const resP = resv.filter(r => r.professor_id === sel && r.exam_date === d).map(r => r.period_number);
                const leadPeriods = [...new Set(list.filter(x => x.is_leading).map(x => x.period_number))];
                return (
                  <div key={d} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                    <p className="px-4 py-2 bg-gray-50 border-b border-gray-100 font-bold text-sm text-[#1a3a6b]">{dayName(d)} {fmtDay(d)}</p>
                    <div className="divide-y divide-gray-50">
                      {[...new Set([...list.map(x => x.period_number), ...resP])].sort().map(p => {
                        if (resP.includes(p) && !list.some(x => x.period_number === p)) return (
                          <div key={p} className="px-4 py-2.5 flex gap-3">
                            <span className="w-28 shrink-0 text-xs font-bold text-gray-500">الفترة {p}<span className="block font-normal">{periodTime(p)}</span></span>
                            <p className="text-sm font-bold text-amber-700">احتياط</p>
                          </div>
                        );
                        const lead = leadPeriods.includes(p);
                        const xs = list.filter(x => x.period_number === p && x.is_leading === lead);
                        return (
                          <div key={p} className="px-4 py-2.5 flex gap-3">
                            <span className="w-28 shrink-0 text-xs font-bold text-gray-500">الفترة {p}<span className="block font-normal">{periodTime(p)}</span></span>
                            <div className="min-w-0">
                              <p className={`text-sm font-bold ${lead ? 'text-gray-900' : 'text-[#1a3a6b]'}`}>{lead ? 'مسؤول المقياس' : 'حراسة'} — {xs.map(x => roomById.get(x.room_id)?.name).join('، ')}</p>
                              <p className="text-xs text-gray-500">{xs[0] ? examLabel(xs[0]) : ''}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {tab === 'byroom' && (() => {
        const usedRooms = [...new Set([...sups.map(x => x.room_id), ...progRows.flatMap(r => r.rooms)])]
          .sort((a, b) => (TYPE_ORDER[roomById.get(a)?.type || ''] ?? 9) - (TYPE_ORDER[roomById.get(b)?.type || ''] ?? 9) || (roomById.get(a)?.name || '').localeCompare(roomById.get(b)?.name || '', 'ar', { numeric: true }));
        const sel = roomSel || usedRooms[0] || '';
        const slots = sel ? roomSlots(sel) : [];
        const uniqSup = new Set(sups.filter(x => x.room_id === sel && !x.is_leading).map(x => x.professor_id));
        return (
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-gray-600">القاعة:</span>
              <select value={sel} onChange={e => setRoomSel(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white min-w-[200px]">
                {usedRooms.map(rid => <option key={rid} value={rid}>{roomById.get(rid)?.name} ({roomById.get(rid)?.type})</option>)}
              </select>
              {sel && <span className="text-xs text-gray-500">{slots.length} فترة امتحان · {uniqSup.size} مراقبا مختلفا</span>}
              <div className="flex gap-2 mr-auto">
                <button onClick={() => printRooms([sel])} disabled={!sel} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />هذه القاعة</button>
                <button onClick={() => printRooms(usedRooms)} className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />كل القاعات</button>
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="px-3 py-2 text-right">اليوم والفترة</th><th className="px-3 py-2 text-right">المستوى والمجموعة — المقياس</th><th className="px-3 py-2 text-right">المراقبون</th><th className="px-3 py-2 text-right">مسؤول المقياس</th></tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {slots.map(({ d, p }) => (
                    <tr key={d + p}>
                      <td className="px-3 py-2 whitespace-nowrap"><b>{dayName(d)} {fmtDay(d).slice(0, 5)}</b><span className="block text-[11px] text-gray-500">الفترة {p} <span>{periodTime(p)}</span></span></td>
                      <td className="px-3 py-2 text-xs">{examLine(d, p, sel) || (examAt.get(`${d}|${p}|${sel}`) || []).join(' / ') || '—'}</td>
                      <td className="px-3 py-2"><div className="flex flex-wrap gap-1">
                        {sups.filter(x => x.exam_date === d && x.period_number === p && x.room_id === sel && !x.is_leading).map(x => (
                          <span key={x.professor_id} className={`text-xs rounded px-1.5 py-0.5 ${isVac(profById.get(x.professor_id)) ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-[#1a3a6b]'}`}>{pname(x.professor_id)}</span>
                        ))}
                        {Array.from({ length: missingIn(d, p, sel) }).map((_, k) => <span key={'q' + k} className="text-xs rounded px-2 py-0.5 border border-dashed border-amber-400 text-amber-600 font-bold">؟</span>)}
                      </div></td>
                      <td className="px-3 py-2 text-xs">{supNames(d, p, sel, true).join('، ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!slots.length && <p className="text-center text-xs text-gray-400 py-6">لا امتحانات في هذه القاعة.</p>}
            </div>
          </div>
        );
      })()}

      {tab === 'bygroup' && (() => {
        const lvIds = [...new Set(progRows.map(r => r.level_id))].sort((a, b) => (lvNames.get(a) || '').localeCompare(lvNames.get(b) || '', 'ar'));
        const lv = grpLevel || lvIds[0] || '';
        const secs = [...new Set(progRows.filter(r => r.level_id === lv).map(r => r.section))].sort((a, b) => a - b);
        const rows = lv ? groupRows(lv, grpSection) : [];
        return (
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 flex items-center gap-2 flex-wrap">
              <select value={lv} onChange={e => { setGrpLevel(e.target.value); setGrpSection(0); }} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white min-w-[220px]">
                {lvIds.map(id => <option key={id} value={id}>{lvNames.get(id)}</option>)}
              </select>
              <select value={grpSection} onChange={e => setGrpSection(Number(e.target.value))} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white">
                <option value={0}>كل المجموعات</option>
                {secs.map(x => <option key={x} value={x}>المجموعة {x}</option>)}
              </select>
              <div className="flex gap-2 mr-auto">
                <button onClick={() => openPrint('الحراسة حسب المجموعة', `<div class="sheet">${HEAD}<h1>الحراسة حسب المستوى والمجموعة</h1>${(grpSection ? [grpSection] : secs).map(x => groupHtml(lv, x)).join('')}</div><style>.blk{page-break-inside:avoid;margin-bottom:14px}h2{background:#f0f0f0;padding:4px 6px}</style>`, true)}
                  className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />طباعة</button>
                <button onClick={() => openPrint('الحراسة حسب المجموعة', `<div class="sheet">${HEAD}<h1>الحراسة حسب المستوى والمجموعة</h1>${lvIds.flatMap(id => [...new Set(progRows.filter(r => r.level_id === id).map(r => r.section))].sort((a, b) => a - b).map(x => groupHtml(id, x))).join('')}</div><style>.blk{page-break-inside:avoid;margin-bottom:14px}h2{background:#f0f0f0;padding:4px 6px}</style>`, true)}
                  className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />كل المستويات</button>
              </div>
            </div>
            {rows.map(r => (
              <div key={r.date + r.section} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-4 py-2 bg-gray-50 border-b border-gray-100 flex justify-between flex-wrap gap-2">
                  <p className="text-sm font-bold text-[#1a3a6b]">{dayName(r.date)} {fmtDay(r.date)} — {periodFull(r.period)}</p>
                  <p className="text-sm text-gray-700">المجموعة {r.section} — <b>{r.module}</b>{supNames(r.date, r.period, r.rooms[0] || '', true).length ? <span className="text-xs text-gray-500"> · مسؤول: {supNames(r.date, r.period, r.rooms[0] || '', true).join('، ')}</span> : null}</p>
                </div>
                <div className="divide-y divide-gray-50">
                  {r.rooms.slice().sort((a, b) => (TYPE_ORDER[roomById.get(a)?.type || ''] ?? 9) - (TYPE_ORDER[roomById.get(b)?.type || ''] ?? 9) || (roomById.get(a)?.name || '').localeCompare(roomById.get(b)?.name || '', 'ar', { numeric: true })).map(rid => (
                    <div key={rid} className="px-4 py-2 flex items-start gap-3 flex-wrap">
                      <span className="w-36 shrink-0 text-sm font-bold text-gray-800">{roomById.get(rid)?.name}</span>
                      <div className="flex-1 flex flex-wrap gap-1">
                        {sups.filter(x => x.exam_date === r.date && x.period_number === r.period && x.room_id === rid && !x.is_leading).map(x => (
                          <span key={x.professor_id} className={`text-xs rounded px-1.5 py-0.5 ${isVac(profById.get(x.professor_id)) ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-[#1a3a6b]'}`}>{pname(x.professor_id)}</span>
                        ))}
                        {Array.from({ length: missingIn(r.date, r.period, rid) }).map((_, k) => <span key={'q' + k} className="text-xs rounded px-2 py-0.5 border border-dashed border-amber-400 text-amber-600 font-bold">؟</span>)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {!rows.length && <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">لا امتحانات مبرمجة لهذا الاختيار.</p>}
          </div>
        );
      })()}

      {tab === 'fairness' && isAdmin && (
        <div className="bg-blue-50/60 border border-blue-100 rounded-2xl px-4 py-3 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-xs text-gray-700 flex-1">كل دائم: 5 أيام كاملة، 3+2، والمجموع <b>15</b> (حراسة + مسؤولية). «تكميل الدائمين» يكمل الناقصين فقط — قاعة بلا مراقب، ثم مكان مؤقت (يصير احتياطا)، ثم دائم ثان في مدرج أو قاعة محاضرات — وينقل اليوم الذي استُعمل فيه الدائم مرة واحدة. <b>لا يمس من بلغ 15 ولا المسؤولين.</b></p>
            <button onClick={() => completePerms(false)} disabled={busy} className="bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">تكميل الدائمين</button>
          </div>
          {cpPlan && (
            <div className="bg-white border border-blue-200 rounded-xl p-3 space-y-2">
              <p className="text-xs font-bold text-gray-800">معاينة: {cpPlan.filter(r => r.العملية !== 'لم يكتمل').length} عملية — {new Set(cpPlan.filter(r => r.العملية !== 'لم يكتمل').map(r => r.الأستاذ)).size} أستاذا{cpPlan.some(r => r.العملية === 'لم يكتمل') ? ` — ${cpPlan.filter(r => r.العملية === 'لم يكتمل').length} لم يكتمل` : ''}</p>
              <div className="max-h-72 overflow-y-auto text-xs divide-y divide-gray-50">
                {cpPlan.map((r, i) => (
                  <div key={i} className={`flex gap-2 py-1 flex-wrap ${r.العملية === 'لم يكتمل' ? 'text-red-700' : ''}`}>
                    <span className="w-32 shrink-0 font-bold">{r.الأستاذ}</span>
                    <span className="w-40 shrink-0 text-gray-500" dir="ltr">{r.قبل} → {r.بعد}</span>
                    <span className="w-24 shrink-0">{r.العملية}</span>
                    <span className="w-28 shrink-0" dir="ltr">{r.التاريخ || ''} {r.الفترة ? `ف${r.الفترة}` : ''}</span>
                    <span className="flex-1">{r.القاعة || ''} <span className="text-gray-400">{r.ملاحظة}</span></span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <button onClick={() => completePerms(true)} disabled={busy || !cpPlan.some(r => r.العملية !== 'لم يكتمل')} className="bg-green-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">تأكيد التكميل</button>
                <button onClick={() => setCpPlan(null)} className="border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs text-gray-600">إلغاء</button>
              </div>
            </div>
          )}
        </div>
      )}
      {tab === 'fairness' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
          {idlePerms.length > 0 && sups.length > 0 && <p className="text-xs text-amber-700 bg-amber-50 px-4 py-2">دائمون بلا حراسة: {idlePerms.map(p => `${p.last_name} ${p.first_name}`).join('، ')}</p>}
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="px-3 py-2 text-right">الأستاذ</th><th className="px-3 py-2">الأيام</th><th className="px-3 py-2">أسبوع 1+2</th><th className="px-3 py-2">مدرج</th><th className="px-3 py-2">ق. محاضرات</th><th className="px-3 py-2">قاعة</th><th className="px-3 py-2">مسؤول مقياس</th><th className="px-3 py-2">الحصص (حراسة + مسؤولية)</th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {fairness.map(f => (
                <tr key={f.id} className={f.vac ? 'bg-amber-50/40' : ''}>
                  <td className="px-3 py-1.5">{f.name}{f.vac && <span className="text-[10px] text-amber-700 mr-1">مؤقت</span>}</td>
                  <td className={`px-3 py-1.5 text-center font-bold ${!f.vac && f.days !== 5 ? 'text-red-600' : ''}`}>{f.days}</td>
                  <td className={`px-3 py-1.5 text-center ${!f.vac && f.split !== '3+2' && f.split !== '2+3' ? 'text-red-600 font-bold' : 'text-gray-600'}`}>{f.split}</td>
                  <td className="px-3 py-1.5 text-center">{f.madraj}</td><td className="px-3 py-1.5 text-center">{f.mohadarat}</td><td className="px-3 py-1.5 text-center">{f.qaaa}</td>
                  <td className="px-3 py-1.5 text-center text-gray-500">{f.lead || ''}</td>
                  <td className={`px-3 py-1.5 text-center font-bold ${!f.vac && f.sup + f.lead !== (heads.has(f.id) ? 9 : 15) ? 'text-red-600' : 'text-gray-700'}`} dir="ltr">{f.sup} + {f.lead} = {f.sup + f.lead}{heads.has(f.id) ? ' / 9' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'vacataires' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 flex-wrap px-4 py-3 border-b border-gray-100">
            <Users className="w-4 h-4 text-gray-400" />
            <p className="text-xs text-gray-600 flex-1">المؤقتون الذين يدرّسون يختارون من فضائهم 4 أيام على الأقل (التزام، اليوم كاملا). يُكلَّف كل واحد في كل يوم اختاره. لمن لم يختر: اضغط على أيامه يدويا.</p>
            <div className="relative"><Search className="w-3.5 h-3.5 text-gray-400 absolute right-2 top-2" />
              <input value={vacQ} onChange={e => setVacQ(e.target.value)} placeholder="بحث" className="border border-gray-200 rounded-lg pr-7 pl-2 py-1 text-xs w-40" /></div>
          </div>
          {isAdmin && (
            <div className="px-4 py-3 border-b border-gray-100 bg-blue-50/60 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs text-gray-700 flex-1">أضفت مؤقتا أو أياما لمؤقت بعد التوزيع؟ هذا الزر يضيفه في أيامه فقط (أماكن «؟» أولا)، <b>دون أي تغيير في التوزيع أو في التعديلات اليدوية</b>.</p>
                <button onClick={() => addVacataires(false)} disabled={busy}
                  className="bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">إضافة المؤقتين في أيامهم</button>
              </div>
              {addPlan && (
                <div className="bg-white border border-blue-200 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-bold text-gray-800">معاينة: {addPlan.filter(r => r.القاعة).length} حراسة ستضاف{addPlan.some(r => !r.القاعة) ? ` — ${addPlan.filter(r => !r.القاعة).length} فترة بلا مقعد` : ''}</p>
                  <div className="max-h-60 overflow-y-auto text-xs divide-y divide-gray-50">
                    {addPlan.map((r, i) => (
                      <div key={i} className={`flex gap-2 py-1 ${r.القاعة ? '' : 'text-gray-400'}`}>
                        <span className="w-32 shrink-0 font-bold">{r.المؤقت}</span>
                        <span className="w-24 shrink-0" dir="ltr">{r.التاريخ}</span>
                        <span className="w-14 shrink-0">ف{r.الفترة}</span>
                        <span className="flex-1">{r.القاعة || '—'} <span className="text-gray-400">({r.ملاحظة})</span></span>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => addVacataires(true)} disabled={busy || !addPlan.some(r => r.القاعة)}
                      className="bg-green-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">تأكيد الإضافة</button>
                    <button onClick={() => setAddPlan(null)} className="border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs text-gray-600">إلغاء</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {canDays && vacList && (
            <div className="flex items-center gap-2 flex-wrap px-4 py-2.5 border-b border-gray-100 bg-gray-50">
              <span className={`text-xs font-bold rounded-full px-2.5 py-1 ${vacList.open ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-600'}`}>الاختيار: {vacList.open ? 'مفتوح' : 'مغلق'}</span>
              {isAdmin && <>
              <label className="text-xs text-gray-600">آخر أجل: <input type="datetime-local" value={deadline} onChange={e => setDeadline(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1 text-xs" /></label>
              <button onClick={() => setVacChoice(true)} className="bg-[#1a3a6b] text-white px-3 py-1 rounded-lg text-xs font-bold">{vacList.open ? 'تحديث الأجل' : 'فتح الاختيار'}</button>
              {vacList.open && <button onClick={() => setVacChoice(false)} className="border border-red-300 text-red-600 bg-white px-3 py-1 rounded-lg text-xs font-bold">إغلاق</button>}
              </>}
              {!isAdmin && <span className="text-xs text-gray-600">يمكنك تحديد أيام المؤقتين يدويا (خاصة من لم يرسل). إضافتهم إلى الحراسة تتم من الإدارة.</span>}
              <div className="flex gap-1 mr-auto">
                {([['all', `الكل (${vacataires.length})`], ['sent', `أرسلوا (${nSent})`], ['not', `لم يرسلوا (${vacataires.length - nSent})`]] as const).map(([k, l]) => (
                  <button key={k} onClick={() => setVacFilter(k)} className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${vacFilter === k ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white border-gray-200 text-gray-600'}`}>{l}</button>
                ))}
              </div>
            </div>
          )}
          {!days.length ? <p className="text-sm text-gray-400 p-6 text-center">لا أيام امتحانات في البرنامج اليومي بعد.</p> : (
            <div className="overflow-x-auto">
              <table className="text-xs">
                <thead className="bg-gray-50 text-gray-500"><tr>
                  <th className="px-3 py-2 text-right sticky right-0 bg-gray-50 min-w-[170px]">المؤقت</th>
                  {days.map(d => <th key={d.date} className="px-2 py-2 text-center whitespace-nowrap">{dayName(d.date)}<br />{fmtDay(d.date).slice(0, 5)}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {vacShown.map(v => (
                    <tr key={v.id}>
                      <td className="px-3 py-1.5 sticky right-0 bg-white font-medium">
                        {v.last_name} {v.first_name}{allExempt.has(v.id) && <span className="text-[10px] text-red-600 mr-1">معفى</span>}
                        <span className={`block text-[10px] font-normal ${daysOf(v.id) >= 4 ? 'text-green-700' : 'text-amber-700'}`}>
                          {daysOf(v.id)} أيام ({slotsOf(v.id)} حصة){subOf(v.id)?.submitted_at ? ` · أرسل ${fmtDay(subOf(v.id)!.submitted_at!)}` : ' · لم يرسل'}
                        </span>
                      </td>
                      {days.map(d => {
                        const all = d.periods.length > 0 && d.periods.every(p => avail.has(`${v.id}|${d.date}|${p}`));
                        return (
                          <td key={d.date} className="px-1.5 py-1 text-center">
                            <div className="flex gap-0.5 justify-center">
                              <button disabled={!canDays} onClick={() => setDayAll(v.id, d.date, d.periods, !all)} title="اليوم كاملا"
                                className={`w-10 h-7 rounded text-[11px] font-bold ${all ? 'bg-[#c9a227] text-white' : 'bg-gray-100 text-gray-400'}`}>{all ? '✓' : '—'}</button>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[11px] text-gray-400 px-4 py-2">الاختيار باليوم كاملا (كل فترات ذلك اليوم).</p>
        </div>
      )}

      {tab === 'exempt' && (
        <div className="space-y-3">
          {isAdmin && (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-2">
              <p className="text-sm font-bold text-gray-800 flex items-center gap-1.5"><Plus className="w-4 h-4" />إعفاء أستاذ من الحراسة</p>
              <div className="grid sm:grid-cols-2 gap-2">
                <div className="relative">
                  <input value={exQ} onChange={e => setExQ(e.target.value)} placeholder="اسم الأستاذ" className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm" />
                  {exMatches.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
                      {exMatches.map(p => <button key={p.id} onClick={() => addExempt(p.id)} className="block w-full text-right px-2 py-1.5 text-sm hover:bg-gray-50">{p.last_name} {p.first_name}{isVac(p) ? ' (مؤقت)' : ''}</button>)}
                    </div>
                  )}
                </div>
                <input value={exReason} onChange={e => setExReason(e.target.value)} placeholder="السبب (اختياري، للإدارة فقط)" className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm" />
              </div>
            </div>
          )}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-50">
            {[...exempt.map(e => ({ id: e.professor_id, reason: e.reason, auto: false })), ...[...autoExempt].map(id => ({ id, reason: null, auto: true }))]
              .sort((a, b) => Number(a.auto) - Number(b.auto) || pname(a.id).localeCompare(pname(b.id), 'ar'))
              .map(x => (
                <div key={x.id} className="flex items-center gap-2 px-4 py-2">
                  <ShieldCheck className={`w-4 h-4 ${x.auto ? 'text-gray-400' : 'text-[#1a3a6b]'}`} />
                  <span className="text-sm flex-1">{pname(x.id)}<span className="text-[11px] text-gray-500 mr-2">{x.auto ? 'تلقائي (منصب: العميد، نوابه، رئيسا القسمين — أو استيداع)' : x.reason || ''}</span></span>
                  {!x.auto && isAdmin && <button onClick={() => removeExempt(x.id)} className="text-xs text-red-600">إزالة</button>}
                </div>
              ))}
          </div>
        </div>
      )}

      {replace && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setReplace(null)}>
          <div className="bg-white rounded-2xl p-4 w-full max-w-md space-y-3" onClick={e => e.stopPropagation()} dir="rtl">
            <p className="text-sm font-bold">{replace.sup.professor_id ? `تبديل ${pname(replace.sup.professor_id)}` : 'إضافة مراقب في مكان «؟»'} — {roomById.get(replace.sup.room_id)?.name}، الفترة {replace.sup.period_number}، {fmtDay(replace.sup.exam_date)}</p>
            {replace.sup.professor_id && <button disabled={busy} onClick={() => doRemove(replace.sup)}
              className="w-full flex justify-between items-center px-3 py-2 text-sm rounded-lg border border-red-200 bg-red-50 text-red-700 font-bold hover:bg-red-100 disabled:opacity-50">
              <span>بدون حراسة — ترك المكان فارغا</span><span className="text-base">؟</span>
            </button>}
            <input autoFocus value={replace.q} onChange={e => setReplace({ ...replace, q: e.target.value })} placeholder="ابحث عن البديل" className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm" />
            <div className="max-h-72 overflow-y-auto divide-y divide-gray-50">
              {(() => {
                const taken = busyIn(replace.sup.exam_date, replace.sup.period_number);
                const cnt = new Map(fairness.map(f => [f.id, f.days]));
                // المؤقت يظهر فقط إن اختار هذا اليوم وهذه الفترة (وليس مكلفا فيها)؛ الدائمون بعدهم من الأقل حراسة
                const chose = (p: any) => avail.has(`${p.id}|${replace.sup.exam_date}|${replace.sup.period_number}`);
                const list = profs.filter(p => p.is_active !== false && !taken.has(p.id) && !allExempt.has(p.id)
                    && (!isVac(p) || chose(p))
                    && (!replace.q.trim() || norm(`${p.last_name} ${p.first_name}`).includes(norm(replace.q))))
                  .sort((a, b) => Number(!isVac(a)) - Number(!isVac(b)) || (cnt.get(a.id) || 0) - (cnt.get(b.id) || 0));
                const vac = list.filter(p => isVac(p));
                // الدائمون: من يكمل يومه أولا، ثم من حصصه أقل من المطلوب؛ المكتملون لا يظهرون إلا بالبحث (مع تنبيه)
                const fr = new Map(fairness.map(f => [f.id, f]));
                const total = (id: string) => { const f = fr.get(id); return f ? f.sup + f.lead : 0; };
                const target = (id: string) => heads.has(id) ? 9 : 15;
                const onDay = (id: string) => sups.some(s => s.professor_id === id && s.exam_date === replace.sup.exam_date);
                const perms = list.filter(p => !isVac(p));
                const completeDay = perms.filter(p => onDay(p.id));
                const under = perms.filter(p => !onDay(p.id) && total(p.id) < target(p.id)).sort((a, b) => total(a.id) - total(b.id));
                const full = replace.q.trim() ? perms.filter(p => !onDay(p.id) && total(p.id) >= target(p.id)) : [];
                const row = (p: any, warn = false) => (
                  <button key={p.id} disabled={busy} onClick={() => { if (warn && !window.confirm(`${p.last_name} ${p.first_name} مكتمل (${total(p.id)} حصة) — إضافته تتجاوز المطلوب. متابعة؟`)) return; replace.sup.professor_id ? doReplace(replace.sup, p.id) : doAdd(replace.sup, p.id); }} className="w-full flex justify-between px-2 py-1.5 text-sm hover:bg-gray-50">
                    <span>{p.last_name} {p.first_name}</span>
                    <span className={`text-xs ${warn ? 'text-red-600 font-bold' : 'text-gray-400'}`} dir="ltr">{isVac(p) ? `${cnt.get(p.id) || 0} يوم` : `${total(p.id)}/${target(p.id)}`}</span>
                  </button>
                );
                return (<>
                  <p className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-1">مؤقتون اختاروا هذه الفترة ولم يُكلَّفوا فيها ({vac.length})</p>
                  {vac.length ? vac.map(p => row(p)) : <p className="text-xs text-gray-400 px-2 py-2">لا مؤقت متاح في هذه الفترة.</p>}
                  <p className="text-[11px] font-bold text-green-800 bg-green-50 px-2 py-1">دائمون حاضرون هذا اليوم في فترة أخرى — يكتمل يومهم ({completeDay.length})</p>
                  {completeDay.length ? completeDay.map(p => row(p)) : <p className="text-xs text-gray-400 px-2 py-2">لا أحد.</p>}
                  <p className="text-[11px] font-bold text-[#1a3a6b] bg-blue-50 px-2 py-1">دائمون حصصهم أقل من المطلوب ({under.length})</p>
                  {under.length ? under.map(p => row(p)) : <p className="text-xs text-gray-400 px-2 py-2">لا أحد — كل الدائمين مكتملون.</p>}
                  {full.length > 0 && <>
                    <p className="text-[11px] font-bold text-red-700 bg-red-50 px-2 py-1">دائمون مكتملون — إضافتهم تتجاوز المطلوب</p>
                    {full.map(p => row(p, true))}
                  </>}
                </>);
              })()}
            </div>
            <p className="text-[11px] text-gray-400">لا يظهر المكلفون في نفس الفترة ولا المعفون، ولا المؤقت الذي لم يختر هذه الفترة. الدائم المكتمل لا يظهر إلا بالبحث باسمه.{replace.sup.professor_id && !isVac(profById.get(replace.sup.professor_id)) ? ' تنبيه: نزع هذا الدائم يُنقص يومه فترة.' : ''}</p>
          </div>
        </div>
      )}
    </div>
  );
}
