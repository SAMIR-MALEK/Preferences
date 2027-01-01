import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { periodTime } from '../../lib/examPeriods';

// طاقة الامتحان حد أقصى مطلق — لا هامش تجاوز
// طاقة الامتحان حد أقصى مطلق (بلا هامش)
const capT = (c?: number | null) => (c || 0);
import { Loader2, AlertTriangle, Shuffle, ChevronDown, Wand2, RotateCcw, LayoutGrid } from 'lucide-react';

// الإعداد لامتحانات السداسي الأول: فترة ثابتة لكل مستوى، وقاعات ثابتة لكل (مستوى+مجموعة).
// القاعة لا تُشارك بين مجموعتين في نفس الفترة، وتُستعمل لمجموعات أخرى في الفترات الأخرى.
type Level = { id: string; name_ar: string; speciality: string | null; department: string; display_order: number };
type Room = { id: string; name: string; type: string; capacity: number; exam_capacity: number | null; floor?: number | null };

export default function AdminExamSetupPage() {
  const [levels, setLevels] = useState<Level[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [periods, setPeriods] = useState<Record<string, number>>({});
  const [sectionsByLevel, setSectionsByLevel] = useState<Record<string, { section: number; student_count: number }[]>>({});
  const [roomAssign, setRoomAssign] = useState<Record<string, string[]>>({}); // key `${level}:${section}` -> room ids
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [assignedCount, setAssignedCount] = useState<Record<string, number>>({});
  const [openRoster, setOpenRoster] = useState<string | null>(null);
  const [fLevel, setFLevel] = useState('');
  const [fSection, setFSection] = useState(0);
  const [fPeriod, setFPeriod] = useState('');   // '' | '1' | '2' | '3' | 'none'
  const [fRoom, setFRoom] = useState('');
  const [fIncomplete, setFIncomplete] = useState(false);
  const [pub, setPub] = useState<{ program: boolean; rooms: boolean; exclusions?: boolean; can_publish: boolean; program_at?: string; rooms_at?: string } | null>(null);
  useEffect(() => { supabase.rpc('exam_publication_get').then(({ data }) => setPub(data)); }, []);
  async function setPublication(program: boolean, rooms: boolean) {
    const what = program !== pub?.program ? (program ? 'نشر البرنامج للطلبة' : 'إلغاء نشر البرنامج') : (rooms ? 'نشر القاعات للطلبة' : 'إلغاء نشر القاعات');
    if (!window.confirm(`${what} للكلية كلها؟`)) return;
    const { data, error } = await supabase.rpc('exam_set_publication', { p_program: program, p_rooms: rooms });
    if (error) setMsg(error.message); else setPub(data);
  }
  const [roster, setRoster] = useState<any[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [proposal, setProposal] = useState<Record<string, number> | null>(null);
  type RoomPlan = { key: string; period: number; students: number; rooms: string[]; short: number };
  const [roomPlan, setRoomPlan] = useState<{ plans: RoomPlan[]; free: Record<number, string[]>; skipped: string[] } | null>(null);

  async function load() {
    setLoading(true);
    const [lvR, rmR, lpR, esrR] = await Promise.all([
      supabase.from('levels').select('id,name_ar,speciality,department,display_order').eq('is_active', true).order('display_order'),
      supabase.from('rooms').select('id,name,type,capacity,exam_capacity,floor').eq('is_active', true).order('name'),
      supabase.from('exam_level_period').select('level_id,period_number'),
      supabase.from('exam_section_rooms').select('level_id,section,room_id'),
    ]);
    const errs = [lvR.error, rmR.error, lpR.error, esrR.error].filter(Boolean);
    if (errs.length) setMsg('خطأ في جلب البيانات: ' + errs.map(e => e!.message).join(' | '));
    const { data: lv } = lvR, { data: rm } = rmR, { data: lp } = lpR, { data: esr } = esrR;
    setLevels(lv || []); setRooms(rm || []);
    setPeriods(Object.fromEntries((lp || []).map((r: any) => [r.level_id, r.period_number])));
    const ra: Record<string, string[]> = {};
    for (const r of esr || []) {
      const k = `${r.level_id}:${r.section}`;
      (ra[k] ||= []).push(r.room_id);
    }
    setRoomAssign(ra);
    const { data: allAssigned } = await supabase.from('exam_student_room').select('level_id,section');
    const ac: Record<string, number> = {};
    for (const r of allAssigned || []) ac[`${r.level_id}:${r.section}`] = (ac[`${r.level_id}:${r.section}`] || 0) + 1;
    setAssignedCount(ac);
    if (lv?.length) {
      // على دفعات صغيرة مع إعادة المحاولة: 14 استعلاما متزامنا قد يتجاوز بعضها المهلة فتظهر مستويات بلا طلبة
      const results: any[] = [];
      for (let i = 0; i < lv.length; i += 3) {
        const part = await Promise.all(lv.slice(i, i + 3).map(async (l: any) => {
          let r = await supabase.rpc('exam_level_sections', { p_level: l.id });
          if (r.error) r = await supabase.rpc('exam_level_sections', { p_level: l.id });
          return r;
        }));
        results.push(...part);
      }
      const rpcErr = results.find(r => r.error);
      if (rpcErr?.error) setMsg(m => (m ? m + ' | ' : '') + 'خطأ في exam_level_sections: ' + rpcErr.error!.message);
      const sbl: Record<string, any[]> = {};
      lv.forEach((l: any, i: number) => { sbl[l.id] = results[i].data || []; });
      setSectionsByLevel(sbl);
    }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const levelName = (id: string) => { const l = levels.find(x => x.id === id); return l ? l.name_ar + (l.speciality ? ` — ${l.speciality}` : '') : '؟'; };
  const keyLabel = (k: string) => { const [lid, sec] = k.split(':'); return `${levelName(lid)} م${sec}`; };
  const roomName = (id: string) => rooms.find(r => r.id === id)?.name || '؟';

  // قاعة مستعملة في نفس الفترة من مجموعة أخرى؟ (period: فترة المستوى المعني)
  function roomTakenBy(roomId: string, exceptKey: string, period: number | undefined, pr: Record<string, number> = periods): string | null {
    for (const [k, ids] of Object.entries(roomAssign)) {
      if (k === exceptKey || !ids.includes(roomId)) continue;
      const otherPeriod = pr[k.split(':')[0]];
      if (!period || !otherPeriod || otherPeriod === period) return k;
    }
    return null;
  }

  // تعارضات القاعات لو وُضع المستوى في فترة معيّنة
  function periodConflicts(levelId: string, period: number, pr: Record<string, number>): string[] {
    const out: string[] = [];
    for (const [k, ids] of Object.entries(roomAssign)) {
      if (k.split(':')[0] !== levelId) continue;
      for (const rid of ids) {
        const t = roomTakenBy(rid, k, period, pr);
        if (t && t.split(':')[0] !== levelId) out.push(`${roomName(rid)} مستعملة من ${keyLabel(t)}`);
      }
    }
    return out;
  }

  async function savePeriod(levelId: string, period: number) {
    const c = periodConflicts(levelId, period, { ...periods, [levelId]: period });
    if (c.length) { setMsg(`لا يمكن وضع ${levelName(levelId)} في الفترة ${period}: ${c.join('، ')}. غيّر القاعات أولا.`); return; }
    setSavingKey('period:' + levelId); setMsg(null);
    const { error } = await supabase.from('exam_level_period').upsert({ level_id: levelId, period_number: period }, { onConflict: 'level_id' });
    if (error) setMsg(error.message);
    else setPeriods(p => ({ ...p, [levelId]: period }));
    setSavingKey(null);
  }

  // ─── توزيع الطلبة عشوائيا على القاعات في كل المجموعات دفعة واحدة ───
  async function assignAll() {
    const groups = Object.entries(roomAssign).filter(([, ids]) => ids.length).length;
    if (!groups) { setMsg('لم تُختر قاعات لأي مجموعة بعد.'); return; }
    if (!window.confirm(`توزيع عشوائي جديد لطلبة ${groups} مجموعة على قاعاتها.\nيُعاد خلط الجميع، ويضيع كل نقل يدوي سابق. هل تؤكد؟`)) return;
    setSavingKey('assignall'); setMsg(null);
    const { data, error } = await supabase.rpc('exam_assign_all', { p_only_unplaced: false });
    if (error) setMsg(error.message);
    else {
      const short = (data.short || []).map((x: any) => `${x.level} م${x.section}: ${x.unplaced}`).join('، ');
      setMsg(`وُزّع ${data.placed} من ${data.total} طالب في ${data.groups} مجموعة` + (short ? ` — بلا مكان (الطاقة غير كافية): ${short}` : ''));
      await load();
    }
    setSavingKey(null);
  }

  // ─── إلغاء كل التوزيع: الفترات، والقاعات، وتوزيع الطلبة ───
  async function resetAll() {
    const nPeriods = levels.filter(l => periods[l.id]).length;
    const nRooms = Object.values(roomAssign).reduce((s, x) => s + x.length, 0);
    const nStudents = Object.values(assignedCount).reduce((s, x) => s + x, 0);
    if (!nPeriods && !nRooms && !nStudents && !proposal) { setMsg('لا يوجد أي توزيع لإلغائه.'); return; }
    if (!window.confirm(`سيُلغى كل التوزيع:\n• فترات ${nPeriods} مستوى\n• ${nRooms} قاعة مختارة للمجموعات\n• توزيع ${nStudents} طالب على القاعات\n\nلا يمكن التراجع. هل تؤكد؟`)) return;
    setSavingKey('reset'); setMsg(null); setProposal(null);
    const ids = levels.map(l => l.id);
    for (const t of ['exam_student_room', 'exam_section_rooms', 'exam_level_period']) {
      const { error } = await supabase.from(t).delete().in('level_id', ids);
      if (error) { setMsg('توقف الإلغاء: ' + error.message); setSavingKey(null); await load(); return; }
    }
    setSavingKey(null);
    await load();
    setMsg('أُلغي كل التوزيع.');
  }

  const sectionShort = (levelId: string, sec: number, n: number) => {
    const ids = roomAssign[`${levelId}:${sec}`] || [];
    return rooms.filter(r => ids.includes(r.id)).reduce((t, r) => t + capT(r.exam_capacity), 0) < n;
  };

  // ─── ملخص الفترات واقتراح التوزيع ───
  const totalExamCap = rooms.reduce((s, r) => s + (r.exam_capacity || 0), 0);
  const levelStudents = (id: string) => (sectionsByLevel[id] || []).reduce((s, x) => s + x.student_count, 0);
  function periodLoad(pr: Record<string, number>) {
    const load = [0, 0, 0, 0];
    for (const l of levels) if (pr[l.id]) load[pr[l.id]] += levelStudents(l.id);
    return load;
  }

  function propose() {
    // الأكبر أولا، كل مستوى إلى الفترة الأقل امتلاء
    const load = [0, 0, 0, 0];
    const out: Record<string, number> = {};
    const lv = levels.filter(l => levelStudents(l.id) > 0).sort((a, b) => levelStudents(b.id) - levelStudents(a.id));
    for (const l of lv) {
      const p = [1, 2, 3].reduce((best, x) => (load[x] < load[best] ? x : best), 1);
      out[l.id] = p; load[p] += levelStudents(l.id);
    }
    setProposal(out); setMsg(null);
  }

  // ─── اقتراح القاعات للمجموعات، فترة فترة ───
  // التوزيع بالعدل وبالتدرج: المدرجات أولا (مدرج لكل مجموعة قبل أن تأخذ أي مجموعة مدرجا ثانيا)،
  // ثم قاعات المحاضرات بنفس الطريقة، ثم القاعات. في كل دور تأخذ المجموعة الأكثر حاجة.
  // لا تُعطى قاعة كبيرة لمجموعة يكفي باقيها قاعة من الصنف الموالي. لا تجتمع مجموعتان في قاعة.
  // لا يمس المجموعات التي اختيرت قاعاتها، ولا يأخذ قاعاتها في نفس الفترة.
  const TIERS = ['مدرج', 'قاعة محاضرات', 'قاعة'];
  const SMALL_GROUP = 45, MIN_PER_ROOM = 15;
  const tierOf = (r: Room) => { const i = TIERS.indexOf(r.type); return i < 0 ? TIERS.length : i; };
  // القواعد: الطاقة حد أقصى مطلق؛ المجموعة الصغيرة (≤ 45) في محل واحد (قاعة أو قاعة محاضرات)؛ لا محل لأقل من 15 طالبا
  function proposeRooms() {
    const plans: RoomPlan[] = [];
    const free: Record<number, string[]> = {};
    const skipped: string[] = [];
    const usable = rooms.filter(r => (r.exam_capacity || 0) > 0);
    const cap = (r: Room) => r.exam_capacity || 0;
    for (const p of [1, 2, 3]) {
      const used = new Set<string>();
      for (const [k, ids] of Object.entries(roomAssign)) if (ids.length && periods[k.split(':')[0]] === p) ids.forEach(id => used.add(id));
      const todo: { key: string; n: number; left: number; rooms: string[]; perTier: number[]; order: number }[] = [];
      for (const l of levels) {
        if (periods[l.id] !== p) continue;
        for (const s of (sectionsByLevel[l.id] || []).slice().sort((a, b) => a.section - b.section)) {
          const key = `${l.id}:${s.section}`;
          if ((roomAssign[key] || []).length) continue;
          todo.push({ key, n: s.student_count, left: s.student_count, rooms: [], perTier: [0, 0, 0, 0], order: todo.length });
        }
      }
      if (!todo.length) continue;
      // 1) المجموعات الصغيرة أولا: أصغر محل واحد يسعها (بالهامش)، دون المدرجات
      for (const x of todo.filter(y => y.n > 0 && y.n <= SMALL_GROUP).sort((a, b) => b.n - a.n)) {
        const one = usable.filter(r => !used.has(r.id) && r.type !== 'مدرج' && capT(r.exam_capacity) >= x.n)
          .sort((a, b) => cap(a) - cap(b) || a.name.localeCompare(b.name, 'ar', { numeric: true }))[0];
        if (one) { x.rooms.push(one.id); x.left = 0; used.add(one.id); }
      }
      // البقايا القليلة: لا محل جديد إذا كان هامش محلات المجموعة يسعها
      const absorbed = (x: { left: number; rooms: string[] }) =>
        x.left > 0 && x.left < MIN_PER_ROOM && x.rooms.length > 0 &&
        x.rooms.reduce((t, id) => { const r = rooms.find(z => z.id === id); return t + (r ? capT(r.exam_capacity) - (r.exam_capacity || 0) : 0); }, 0) >= x.left;
      for (let t = 0; t <= TIERS.length; t++) {
        const pool = () => usable.filter(r => !used.has(r.id) && tierOf(r) === t);
        const laterFits = (need: number) => usable.some(r => !used.has(r.id) && tierOf(r) > t && cap(r) >= need);
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const pl = pool();
          if (!pl.length) break;
          const cand = todo.filter(x => x.left > 0 && !absorbed(x) && !(t < TIERS.length && laterFits(x.left)));
          if (!cand.length) break;
          // العدل: الأقل حصولا على هذا الصنف أولا، ثم الأكثر حاجة، ثم ترتيب المستوى والمجموعة
          // القاعات العادية: مجموعة بعد مجموعة، بقاعات متتالية بالترقيم (نفس الرواق)
          // المدرجات وقاعات المحاضرات: الأقل حصولا أولا ثم ترتيب المستوى والمجموعة (المجموعة 1 ← المدرج 1 …)
          if (t >= 2) cand.sort((a, b) => a.order - b.order);
          else cand.sort((a, b) => a.perTier[t] - b.perTier[t] || a.order - b.order);
          const x = cand[0];
          const fits = pl.filter(r => cap(r) >= x.left).sort((a, b) => cap(a) - cap(b) || a.name.localeCompare(b.name, 'ar', { numeric: true }));
          const byName = pl.slice().sort((a, b) => cap(b) - cap(a) || a.name.localeCompare(b.name, 'ar', { numeric: true }));
          const r = t >= 2
            ? (x.left <= cap(byName[0]) && fits.length ? fits[0] : byName[0])
            : pl.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar', { numeric: true }))[0];
          x.rooms.push(r.id); x.perTier[t]++; x.left -= cap(r); used.add(r.id);
        }
      }
      for (const x of todo) plans.push({ key: x.key, period: p, students: x.n, rooms: x.rooms, short: absorbed(x) ? 0 : Math.max(0, x.left) });
      free[p] = usable.filter(r => !used.has(r.id)).map(r => r.id);
    }
    for (const l of levels) if (!periods[l.id] && (sectionsByLevel[l.id] || []).length) skipped.push(levelName(l.id));
    if (!plans.length) { setMsg(skipped.length ? 'حدّد فترات المستويات أولا.' : 'كل المجموعات لها قاعات — لا شيء لاقتراحه.'); return; }
    setRoomPlan({ plans, free, skipped }); setMsg(null);
  }

  async function applyRoomPlan() {
    if (!roomPlan) return;
    setSavingKey('roomplan');
    const rows = roomPlan.plans.flatMap(pl => { const [level_id, sec] = pl.key.split(':'); return pl.rooms.map(room_id => ({ level_id, section: Number(sec), room_id })); });
    const { error } = await supabase.from('exam_section_rooms').insert(rows);
    if (error) { setMsg('لم يُطبَّق اقتراح القاعات: ' + error.message); setSavingKey(null); return; }
    // ترتيب القاعات وقاعات المحاضرات حسب الطوابق (متتالية، طابق واحد لكل مجموعة) — المدرجات لا تُمس
    const touched = [...new Set(roomPlan.plans.map(pl => periods[pl.key.split(':')[0]]).filter(Boolean))] as number[];
    for (const pr of touched) {
      const { error: fe } = await supabase.rpc('exam_floor_rooms', { p_period: pr });
      if (fe) { setMsg('طُبّق الاقتراح، لكن تعذّر ترتيبه حسب الطوابق: ' + fe.message); break; }
    }
    setRoomPlan(null); setSavingKey(null);
    await load();
  }

  async function applyProposal() {
    if (!proposal) return;
    const merged = { ...periods, ...proposal };
    const bad = Object.keys(proposal).flatMap(id => periodConflicts(id, proposal[id], merged));
    if (bad.length) { setMsg('لم يُطبَّق الاقتراح بسبب قاعات محجوزة مسبقا: ' + [...new Set(bad)].join('، ') + '. أفرغ القاعات أولا أو عدّل يدويا.'); return; }
    setSavingKey('proposal');
    const rows = Object.entries(proposal).map(([level_id, period_number]) => ({ level_id, period_number }));
    const { error } = await supabase.from('exam_level_period').upsert(rows, { onConflict: 'level_id' });
    if (error) setMsg(error.message);
    else { setPeriods(merged); setProposal(null); setMsg(null); }
    setSavingKey(null);
  }

  async function toggleRoom(levelId: string, section: number, roomId: string) {
    const key = `${levelId}:${section}`;
    const current = roomAssign[key] || [];
    const period = periods[levelId];
    if (!current.includes(roomId)) {
      if (!period) { setMsg('حدّد فترة المستوى أولا، ثم اختر القاعات.'); return; }
      const taken = roomTakenBy(roomId, key, period);
      if (taken) { setMsg(`${roomName(roomId)} مستعملة في الفترة ${period} من ${keyLabel(taken)}.`); return; }
    }
    setSavingKey('rooms:' + key); setMsg(null);
    if (current.includes(roomId)) {
      await supabase.from('exam_section_rooms').delete().eq('level_id', levelId).eq('section', section).eq('room_id', roomId);
      setRoomAssign(r => ({ ...r, [key]: current.filter(id => id !== roomId) }));
    } else {
      const { error } = await supabase.from('exam_section_rooms').insert({ level_id: levelId, section, room_id: roomId });
      if (error) { setMsg(error.message); setSavingKey(null); return; }
      setRoomAssign(r => ({ ...r, [key]: [...current, roomId] }));
    }
    setSavingKey(null);
  }

  async function assignStudents(levelId: string, section: number) {
    const key = `${levelId}:${section}`;
    setSavingKey('assign:' + key); setMsg(null);
    const { data, error } = await supabase.rpc('exam_assign_students', { p_level: levelId, p_section: section });
    if (error) setMsg(error.message);
    else {
      setMsg(`وُزِّع ${data.placed} من ${data.total}` + (data.unplaced > 0 ? ` — ${data.unplaced} بلا قاعة (السعة غير كافية)!` : ''));
      setAssignedCount(a => ({ ...a, [key]: data.placed }));
    }
    setSavingKey(null);
  }

  async function toggleRoster(levelId: string, section: number) {
    const key = `${levelId}:${section}`;
    if (openRoster === key) { setOpenRoster(null); return; }
    setOpenRoster(key); setRosterLoading(true);
    const { data } = await supabase.rpc('exam_section_assignment', { p_level: levelId, p_section: section });
    setRoster(data || []); setRosterLoading(false);
  }

  async function changeStudentRoom(studentId: string, levelId: string, section: number, roomId: string) {
    await supabase.from('exam_student_room').upsert({ student_id: studentId, level_id: levelId, section, room_id: roomId }, { onConflict: 'student_id' });
    setRoster(r => r.map(x => x.student_id === studentId ? { ...x, room_id: roomId, room_name: rooms.find(rm => rm.id === roomId)?.name } : x));
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  return (
    <div dir="rtl" className="space-y-6 max-w-5xl mx-auto">
      <h2 className="font-bold text-[#1a3a6b] text-lg">تسيير الامتحانات — الإعداد</h2>
      {(() => {
        const load = periodLoad(periods);
        const pload = proposal ? periodLoad({ ...periods, ...proposal }) : null;
        return (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="font-bold text-gray-800 text-sm">الفترات — مجموع طاقة الامتحان في كل القاعات: {totalExamCap}</p>
              <div className="flex gap-2">
                <button onClick={propose} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold">
                  <Wand2 className="w-3.5 h-3.5" /> اقترح توزيع المستويات على الفترات
                </button>
                <button onClick={proposeRooms} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold">
                  <LayoutGrid className="w-3.5 h-3.5" /> اقترح القاعات للمجموعات
                </button>
                <button onClick={assignAll} disabled={savingKey === 'assignall'}
                  className="flex items-center gap-1 bg-[#c9a227] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">
                  {savingKey === 'assignall' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Shuffle className="w-3.5 h-3.5" />} توزيع عشوائي لكل المستويات
                </button>
                <button onClick={resetAll} disabled={savingKey === 'reset'}
                  className="flex items-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">
                  <RotateCcw className="w-3.5 h-3.5" /> إلغاء كل التوزيع
                </button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map(p => {
                const over = load[p] > totalExamCap;
                return (
                  <div key={p} className={`rounded-xl border p-3 text-center ${over ? 'border-red-200 bg-red-50' : 'border-gray-100 bg-gray-50'}`}>
                    <p className="text-xs text-gray-500">الفترة {p} <span dir="ltr">{periodTime(p)}</span></p>
                    <p className={`text-lg font-bold ${over ? 'text-red-600' : 'text-gray-800'}`}>{load[p]} طالب</p>
                    {pload && <p className="text-xs text-[#1a3a6b] font-bold">بعد الاقتراح: {pload[p]}</p>}
                  </div>
                );
              })}
            </div>
            {proposal && (
              <div className="border-t border-gray-100 pt-3 space-y-2">
                <div className="max-h-64 overflow-y-auto text-xs divide-y divide-gray-50">
                  {Object.entries(proposal).sort((a, b) => a[1] - b[1] || levelStudents(b[0]) - levelStudents(a[0])).map(([id, p]) => (
                    <div key={id} className="flex justify-between py-1">
                      <span>{levelName(id)} <span className="text-gray-400">({levelStudents(id)})</span></span>
                      <span className={`font-bold ${periods[id] && periods[id] !== p ? 'text-amber-600' : 'text-gray-700'}`}>
                        الفترة {p}{periods[id] && periods[id] !== p ? ` (حاليا ${periods[id]})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button onClick={applyProposal} disabled={savingKey === 'proposal'}
                    className="bg-[#c9a227] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">تطبيق الاقتراح</button>
                  <button onClick={() => setProposal(null)} className="px-3 py-1.5 text-xs text-gray-500">إلغاء</button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* ─── النشر للطلبة (صفحة التوقيت وفضاء الطالب) ─── */}
      {pub && (
        <div className={`rounded-2xl border shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap ${pub.program ? 'bg-green-50 border-green-200' : 'bg-white border-gray-100'}`}>
          <span className="text-sm font-bold text-gray-800">النشر للطلبة:</span>
          {[['program', 'البرنامج', pub.program, pub.program_at], ['rooms', 'القاعات', pub.rooms, pub.rooms_at]].map(([k, label, on, at]) => (
            <div key={k as string} className="flex items-center gap-2">
              <span className={`text-xs font-bold rounded-full px-2.5 py-1 ${on ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-600'}`}>{label as string}: {on ? 'منشور' : 'غير منشور'}</span>
              {on && at ? <span className="text-[10px] text-gray-500">منذ {new Date(at as string).toLocaleString('ar-DZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span> : null}
              {pub.can_publish && (
                <button onClick={() => k === 'program' ? setPublication(!pub.program, !pub.program ? pub.rooms : false) : setPublication(pub.program || !pub.rooms, !pub.rooms)}
                  className={`text-xs font-bold px-3 py-1 rounded-lg ${on ? 'border border-red-300 text-red-600 bg-white' : 'bg-[#1a3a6b] text-white'}`}>
                  {on ? 'إلغاء النشر' : 'نشر'}
                </button>
              )}
            </div>
          ))}
          <div className="flex items-center gap-2">
            <span className={`text-xs font-bold rounded-full px-2.5 py-1 ${pub.exclusions ? 'bg-red-600 text-white' : 'bg-gray-200 text-gray-600'}`}>قوائم المقصيين: {pub.exclusions ? 'منشورة' : 'غير منشورة'}</span>
            {pub.can_publish && (
              <button onClick={async () => {
                  if (!window.confirm(pub.exclusions ? 'إلغاء نشر قوائم المقصيين؟' : 'نشر قوائم الطلبة المقصيين (اللقب والاسم ورقم التسجيل) في صفحة التوقيت العامة؟')) return;
                  const { data, error } = await supabase.rpc('exam_set_exclusions_published', { p_on: !pub.exclusions });
                  if (error) setMsg(error.message.includes('exam_set_exclusions_published') ? 'شغّل ملف exam_public_exclusions.sql أولا' : error.message); else setPub(data);
                }}
                className={`text-xs font-bold px-3 py-1 rounded-lg ${pub.exclusions ? 'border border-red-300 text-red-600 bg-white' : 'bg-red-700 text-white'}`}>
                {pub.exclusions ? 'إلغاء النشر' : 'نشر'}
              </button>
            )}
          </div>
          {!pub.can_publish && <span className="text-[11px] text-gray-500">النشر من صلاحية الإدارة.</span>}
          <a href="/timetable" target="_blank" rel="noreferrer" className="text-xs text-[#1a3a6b] underline mr-auto">صفحة التوقيت</a>
        </div>
      )}

      {/* ─── فلترة: المستوى والمجموعة ─── */}
      {(() => {
        const withStudents = levels.filter(l => (sectionsByLevel[l.id] || []).length);
        const secs = fLevel ? (sectionsByLevel[fLevel] || []) : [];
        return (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-gray-600">عرض:</span>
            <select value={fLevel} onChange={e => { setFLevel(e.target.value); setFSection(0); }} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white min-w-[220px]">
              <option value="">كل المستويات ({withStudents.length})</option>
              {withStudents.map(l => <option key={l.id} value={l.id}>{levelName(l.id)}</option>)}
            </select>
            <select value={fSection} onChange={e => setFSection(Number(e.target.value))} disabled={!fLevel} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white disabled:opacity-50">
              <option value={0}>كل المجموعات</option>
              {secs.map(x => <option key={x.section} value={x.section}>المجموعة {x.section} ({x.student_count})</option>)}
            </select>
            <select value={fPeriod} onChange={e => setFPeriod(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white">
              <option value="">كل الفترات</option>
              {[1, 2, 3].map(p => <option key={p} value={String(p)}>الفترة {p} ({levels.filter(l => periods[l.id] === p && (sectionsByLevel[l.id] || []).length).length})</option>)}
              <option value="none">بلا فترة</option>
            </select>
            <select value={fRoom} onChange={e => setFRoom(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white max-w-[200px]">
              <option value="">كل القاعات</option>
              {rooms.filter(r => (r.exam_capacity || 0) > 0).slice().sort((a, b) => a.name.localeCompare(b.name, 'ar', { numeric: true })).map(r => {
                const uses = Object.entries(roomAssign).filter(([, ids]) => ids.includes(r.id)).length;
                return <option key={r.id} value={r.id}>{r.name}{r.floor != null ? ` · ${r.floor === 0 ? 'أرضي' : `ط${r.floor}`}` : ''}{uses ? ` (${uses})` : ' — شاغرة'}</option>;
              })}
            </select>
            <label className="flex items-center gap-1.5 text-xs text-gray-600 mr-2">
              <input type="checkbox" checked={fIncomplete} onChange={e => setFIncomplete(e.target.checked)} />
              غير المكتملة فقط (بلا فترة أو قاعات غير كافية)
            </label>
            {(fLevel || fIncomplete || fPeriod || fRoom) && <button onClick={() => { setFLevel(''); setFSection(0); setFIncomplete(false); setFPeriod(''); setFRoom(''); }} className="text-xs text-[#1a3a6b] underline mr-auto">مسح الفلاتر</button>}
            {fRoom && (() => {
              const uses = Object.entries(roomAssign).filter(([, ids]) => ids.includes(fRoom))
                .map(([key]) => ({ key, p: periods[key.split(':')[0]] })).sort((a, b) => (a.p || 9) - (b.p || 9));
              return (
                <p className="basis-full text-xs text-gray-700 bg-gray-50 rounded-lg px-3 py-2">
                  <b>{roomName(fRoom)}</b>: {uses.length
                    ? [1, 2, 3].map(p => `الفترة ${p}: ${uses.filter(u => u.p === p).map(u => keyLabel(u.key)).join('، ') || 'شاغرة'}`).join(' — ')
                    : 'شاغرة في كل الفترات'}
                </p>
              );
            })()}
          </div>
        );
      })()}

      {roomPlan && (
        <div className="bg-white rounded-2xl border-2 border-[#1a3a6b]/20 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <p className="font-bold text-gray-800 text-sm">اقتراح القاعات — معاينة قبل الحفظ</p>
              <p className="text-[11px] text-gray-500 mt-0.5">عند التطبيق تُرتَّب القاعات وقاعات المحاضرات حسب الطوابق: متتالية، وطابق واحد لكل مجموعة. المدرجات كما هي.</p>
            </div>
            <div className="flex gap-2">
              <button onClick={applyRoomPlan} disabled={savingKey === 'roomplan'}
                className="bg-[#c9a227] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">تطبيق الاقتراح</button>
              <button onClick={() => setRoomPlan(null)} className="px-3 py-1.5 text-xs text-gray-500">إلغاء</button>
            </div>
          </div>
          {roomPlan.skipped.length > 0 && <p className="text-xs text-amber-700">بلا فترة، فلم يُقترح لها شيء: {roomPlan.skipped.join('، ')}</p>}
          {[1, 2, 3].map(p => {
            const pls = roomPlan.plans.filter(x => x.period === p);
            if (!pls.length) return null;
            const short = pls.filter(x => x.short > 0);
            return (
              <div key={p} className="space-y-1.5">
                <p className="text-xs font-bold text-[#1a3a6b]">الفترة {p}{short.length ? <span className="text-red-600"> — {short.length} مجموعة لم تكفها القاعات</span> : null}</p>
                <div className="divide-y divide-gray-50 text-xs">
                  {pls.map(pl => {
                    const cap = pl.rooms.reduce((s, id) => s + (rooms.find(r => r.id === id)?.exam_capacity || 0), 0);  // الطاقة (حد أقصى مطلق)
                    return (
                      <div key={pl.key} className={`flex justify-between gap-3 py-1.5 ${pl.short ? 'text-red-700' : ''}`}>
                        <span className="font-medium shrink-0">{keyLabel(pl.key)} <span className="text-gray-400">({pl.students})</span></span>
                        <span className="text-left">{pl.rooms.map(roomName).join('، ') || '—'} · {cap}/{pl.students}{pl.short ? ` · ينقص ${pl.short} مقعد` : ''}</span>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-gray-400">قاعات تبقى فارغة في الفترة {p}: {roomPlan.free[p]?.length ? roomPlan.free[p].map(roomName).join('، ') : 'لا شيء'}</p>
              </div>
            );
          })}
        </div>
      )}

      {msg && <p className="flex items-center gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4 shrink-0" />{msg}</p>}

      {levels.filter(level => {
        const secs = sectionsByLevel[level.id] || [];
        if (fLevel && level.id !== fLevel) return false;
        if (!secs.length) return false;
        if (fPeriod === 'none' && periods[level.id]) return false;
        if (fPeriod && fPeriod !== 'none' && periods[level.id] !== Number(fPeriod)) return false;
        if (fRoom && !secs.some(x => (roomAssign[`${level.id}:${x.section}`] || []).includes(fRoom))) return false;
        if (fIncomplete) return !periods[level.id] || secs.some(x => sectionShort(level.id, x.section, x.student_count));
        return true;
      }).map(level => {
        const sections = (sectionsByLevel[level.id] || []).filter(x =>
          (!fSection || x.section === fSection) &&
          (!fRoom || (roomAssign[`${level.id}:${x.section}`] || []).includes(fRoom)) &&
          (!fIncomplete || !periods[level.id] || sectionShort(level.id, x.section, x.student_count)));
        const period = periods[level.id];
        return (
          <div key={level.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <p className="font-bold text-gray-800">{level.name_ar}{level.speciality ? ` — ${level.speciality}` : ''}</p>
                <p className="text-xs text-gray-400">{level.department}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500">الفترة الثابتة:</span>
                {[1, 2, 3].map(p => (
                  <button key={p} onClick={() => savePeriod(level.id, p)} disabled={savingKey === 'period:' + level.id} title={periodTime(p)}
                    className={`px-2 h-8 rounded-lg text-xs font-bold leading-tight ${period === p ? 'bg-[#1a3a6b] text-white' : 'border border-gray-200 text-gray-500'}`}>
                    {p}<span className="block text-[9px] font-normal" dir="ltr">{periodTime(p)}</span>
                  </button>
                ))}
                {!period && <span className="text-[11px] text-amber-600">لم تُحدَّد</span>}
              </div>
            </div>

            {!sections.length ? (
              <p className="text-xs text-gray-400">لا طلبة مسجَّلون (Validée) لهذا المستوى حالياً.</p>
            ) : sections.map(s => {
              const key = `${level.id}:${s.section}`;
              const assigned = roomAssign[key] || [];
              const totalCap = rooms.filter(r => assigned.includes(r.id)).reduce((sum, r) => sum + (r.exam_capacity || 0), 0);
              const short = rooms.filter(r => assigned.includes(r.id)).reduce((sum, r) => sum + capT(r.exam_capacity), 0) < s.student_count;
              return (
                <div key={key} className="border-t border-gray-100 pt-3 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <p className="text-sm font-bold text-gray-700">المجموعة {s.section} — {s.student_count} طالب</p>
                    <div className="flex items-center gap-2">
                      <p className={`text-xs font-bold ${short ? 'text-red-600' : 'text-green-700'}`}>
                        السعة: {totalCap} {short && '— غير كافية!'}
                      </p>
                      <span className="text-xs text-gray-400">موزَّع: {assignedCount[key] || 0}</span>
                      <button onClick={() => assignStudents(level.id, s.section)} disabled={!assigned.length || savingKey === 'assign:' + key}
                        className="flex items-center gap-1 bg-[#c9a227] text-white px-2.5 py-1 rounded-lg text-xs font-bold disabled:opacity-40">
                        <Shuffle className="w-3 h-3" /> توزيع عشوائي
                      </button>
                      {!!assignedCount[key] && (
                        <button onClick={() => toggleRoster(level.id, s.section)} className="flex items-center gap-1 text-xs text-[#1a3a6b] underline">
                          <ChevronDown className="w-3 h-3" /> القائمة
                        </button>
                      )}
                    </div>
                  </div>
                  {openRoster === key && (
                    rosterLoading ? <Loader2 className="w-4 h-4 animate-spin text-[#1a3a6b]" /> :
                    <div className="bg-gray-50 rounded-xl p-2 max-h-72 overflow-y-auto space-y-1">
                      {roster.map(st => (
                        <div key={st.student_id} className="flex items-center justify-between gap-2 text-xs bg-white rounded-lg px-2 py-1">
                          <span>{st.last_name} {st.first_name} <span className="text-gray-400">({st.mat_etudiant})</span></span>
                          <select value={st.room_id || ''} onChange={e => changeStudentRoom(st.student_id, level.id, s.section, e.target.value)}
                            className="border border-gray-200 rounded px-1.5 py-0.5 text-xs">
                            <option value="" disabled>—</option>
                            {rooms.filter(r => assigned.includes(r.id)).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {rooms.map(r => {
                      const on = assigned.includes(r.id);
                      const takenElsewhere = !on && !!period && roomTakenBy(r.id, key, period);
                      return (
                        <button key={r.id} onClick={() => toggleRoom(level.id, s.section, r.id)}
                          disabled={savingKey === 'rooms:' + key || !!takenElsewhere}
                          title={takenElsewhere ? `مستعملة في الفترة ${period} من ${keyLabel(takenElsewhere)}` : ''}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                            on ? 'bg-[#c9a227] text-white border-[#c9a227]'
                               : takenElsewhere ? 'bg-gray-50 text-gray-300 border-gray-100 cursor-not-allowed'
                               : 'border-gray-200 text-gray-600'}`}>
                          {r.name} ({r.exam_capacity ?? '—'} طالبا{r.floor != null ? ` - ${r.floor === 0 ? 'الطابق الأرضي' : `ط${r.floor}`}` : ''})
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
