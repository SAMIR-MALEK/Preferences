import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { escHtml, fmtDay, fetchAll } from '../../lib/attendance';
import ExamExclusionsTab from './ExamExclusionsTab';
import ExamAppealsTab from './ExamAppealsTab';
import { periodFull } from '../../lib/examPeriods';
import { printAttendance, excelAttendance, printConduct, printHandover, PCtx } from '../../lib/examPrint';
import { Loader2, AlertTriangle, CheckCircle, Search, Printer, Shuffle, UserX, Undo2, X, ArrowLeftRight, FileSpreadsheet } from 'lucide-react';
import { ctx } from '../../lib/academicContext';

// قوائم الطلبة للامتحانات: توزيعهم على القاعات ونقلهم، الانقطاع عن الدراسة، الإقصاء من المقاييس، والطباعة.
type Level = { id: string; name_ar: string; speciality: string | null; department: string; display_order: number };
type Room = { id: string; name: string; exam_capacity: number | null };
type Excl = { module_id: string; module: string | null };
type Student = {
  id: string; last_name: string; first_name: string; mat: string; section: number; groupe: number | null;
  room_id: string | null; moved: boolean; sessions: number; present: number;
  td_expected?: number; td_missing?: string[];
  withdrawn: boolean; withdrawn_note: string | null; exclusions: Excl[];
};
type Prog = { id: string; section: number; exam_date: string; module_id: string | null; module_name: string | null };
type Tab = 'rooms' | 'exclusion' | 'appeals' | 'withdrawal' | 'print';

const norm = (s: string) => String(s || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase();

// الانقطاع: غائب في كل الحصص، وكل أساتذة الأعمال الموجهة لفوجه سجّلوا الحضور
const neverPresent = (s: Student) => !s.withdrawn && s.sessions > 0 && s.present === 0;
const coverageComplete = (s: Student) => (s.td_expected ?? 0) > 0 && (s.td_missing ?? []).length === 0;
const isCandidate = (s: Student) => neverPresent(s) && coverageComplete(s);

export default function AdminExamStudentsPage() {
  const [levels, setLevels] = useState<Level[]>([]);
  const [levelId, setLevelId] = useState('');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [sectionRooms, setSectionRooms] = useState<Record<number, string[]>>({});
  const [program, setProgram] = useState<Prog[]>([]);
  const [period, setPeriod] = useState<number | null>(null);
  const [section, setSection] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('rooms');
  const [appealsPending, setAppealsPending] = useState<Record<string, number>>({});
  const loadAppealsPending = () => supabase.rpc('exam_appeals_pending').then(({ data }) => {
    const m: Record<string, number> = {}; for (const r of (data || []) as any[]) m[r.level_id] = r.pending; setAppealsPending(m);
  });
  useEffect(() => { loadAppealsPending(); }, []);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadingLevel, setLoadingLevel] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [printSection, setPrintSection] = useState<number | 0>(0);
  const [printDate, setPrintDate] = useState('');

  useEffect(() => {
    (async () => {
      const [mine, lv, rm] = await Promise.all([
        supabase.rpc('exam_my_levels'),
        supabase.from('levels').select('id,name_ar,speciality,department,display_order').eq('is_active', true).order('display_order'),
        supabase.from('rooms').select('id,name,exam_capacity').eq('is_active', true).order('name'),
      ]);
      if (mine.error || lv.error) setMsg({ ok: false, text: 'خطأ في جلب البيانات: ' + (mine.error?.message || lv.error?.message) });
      const ids = new Set<string>((mine.data || []).map((x: any) => (typeof x === 'string' ? x : x.exam_my_levels)));
      setLevels((lv.data || []).filter((l: Level) => ids.has(l.id)));
      setRooms(rm.data || []);
      setLoading(false);
    })();
  }, []);

  async function loadLevel(id: string, keepSection = false) {
    if (!id) { setStudents([]); return; }
    setLoadingLevel(true);
    const [st, esr, dp, lp] = await Promise.all([
      supabase.rpc('exam_level_students', { p_level: id }),
      supabase.from('exam_section_rooms').select('section,room_id').eq('level_id', id),
      supabase.from('exam_daily_program').select('id,section,exam_date,module_id').eq('level_id', id).order('exam_date'),
      supabase.from('exam_level_period').select('period_number').eq('level_id', id).maybeSingle(),
    ]);
    if (st.error) setMsg({ ok: false, text: st.error.message });
    const list: Student[] = st.data || [];
    setStudents(list);
    const sr: Record<number, string[]> = {};
    for (const r of esr.data || []) (sr[r.section] ||= []).push(r.room_id);
    setSectionRooms(sr);
    const modIds = [...new Set((dp.data || []).map((p: any) => p.module_id).filter(Boolean))];
    const { data: mods } = modIds.length ? await supabase.from('modules').select('id,name_ar').in('id', modIds) : { data: [] as any[] };
    const modName = new Map((mods || []).map((m: any) => [m.id, m.name_ar]));
    setProgram((dp.data || []).map((p: any) => ({ id: p.id, section: p.section, exam_date: p.exam_date, module_id: p.module_id, module_name: modName.get(p.module_id) ?? null })));
    setPeriod(lp.data?.period_number ?? null);
    const secs = [...new Set(list.map(s => s.section))].sort((a, b) => a - b);
    if (!keepSection || !secs.includes(section ?? -1)) setSection(secs[0] ?? null);
    setSelected(new Set());
    setLoadingLevel(false);
  }

  const level = levels.find(l => l.id === levelId);
  const levelLabel = level ? level.name_ar + (level.speciality ? ` — ${level.speciality}` : '') : '';
  const roomById = useMemo(() => new Map(rooms.map(r => [r.id, r])), [rooms]);
  const sections = useMemo(() => [...new Set(students.map(s => s.section))].sort((a, b) => a - b), [students]);
  const active = students.filter(s => !s.withdrawn);
  const stats = {
    total: active.length,
    placed: active.filter(s => s.room_id).length,
    withdrawn: students.filter(s => s.withdrawn).length,
    excluded: active.filter(s => s.exclusions.length).length,
    candidates: students.filter(s => isCandidate(s)).length,
    noRecords: active.filter(s => s.sessions === 0).length,
  };
  const occupancy = (roomId: string, sec: number) => active.filter(s => s.section === sec && s.room_id === roomId).length;

  function toggle(id: string) {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  async function move(ids: string[], roomId: string) {
    if (!ids.length || !roomId) return;
    const room = roomById.get(roomId);
    const movers = students.filter(s => ids.includes(s.id));
    const secs = [...new Set(movers.map(s => s.section))];
    const bad = movers.filter(s => !(sectionRooms[s.section] || []).includes(roomId));
    if (bad.length) { setMsg({ ok: false, text: `${room?.name} ليست من قاعات مجموعة ${bad.length} طالب محدَّد.` }); return; }
    for (const sec of secs) {
      const incoming = movers.filter(s => s.section === sec && s.room_id !== roomId).length;
      const after = occupancy(roomId, sec) + incoming;
      const cap = room?.exam_capacity || 0;
      if (after > cap && !window.confirm(`${room?.name} طاقتها ${cap}، وستصبح بعد النقل ${after}. هل تؤكد؟`)) return;
    }
    setBusy('move'); setMsg(null);
    const { data, error } = await supabase.rpc('exam_move_students', { p_level: levelId, p_students: ids, p_room: roomId });
    if (error) setMsg({ ok: false, text: error.message });
    else {
      setStudents(prev => prev.map(s => ids.includes(s.id) ? { ...s, room_id: roomId, moved: true } : s));
      setMsg({ ok: true, text: `نُقل ${data} طالب إلى ${room?.name}` });
      setSelected(new Set()); setTarget('');
    }
    setBusy(null);
  }

  async function assignUnplaced(sec: number) {
    setBusy('assign'); setMsg(null);
    const { data, error } = await supabase.rpc('exam_assign_students', { p_level: levelId, p_section: sec, p_only_unplaced: true });
    if (error) setMsg({ ok: false, text: error.message });
    else {
      setMsg({ ok: data.unplaced === 0, text: `المجموعة ${sec}: موزَّع ${data.placed} من ${data.total}` + (data.unplaced > 0 ? ` — ${data.unplaced} بلا مكان (الطاقة غير كافية)` : '') });
      await loadLevel(levelId, true);
    }
    setBusy(null);
  }

  async function setWithdrawal(s: Student, on: boolean) {
    if (on && !window.confirm(`تثبيت انقطاع ${s.last_name} ${s.first_name}؟\nيُمنع من كل الامتحانات ويُخرج من قاعته.`)) return;
    setBusy('w:' + s.id); setMsg(null);
    const { error } = await supabase.rpc('exam_set_withdrawal', { p_level: levelId, p_student: s.id, p_on: on, p_note: notes[s.id] || null });
    if (error) setMsg({ ok: false, text: error.message });
    else {
      setStudents(prev => prev.map(x => x.id === s.id ? { ...x, withdrawn: on, withdrawn_note: on ? (notes[s.id] || null) : null, room_id: on ? null : x.room_id } : x));
      setMsg({ ok: true, text: on ? `ثُبّت انقطاع ${s.last_name} ${s.first_name}` : `أُلغي انقطاع ${s.last_name} ${s.first_name} — وزّعه من «القاعات»` });
    }
    setBusy(null);
  }

  // ─── الطباعة ───
  function openPrint(title: string, body: string) {
    const w = window.open('', '_blank');
    if (!w) { setMsg({ ok: false, text: 'المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع' }); return; }
    const dept = level?.department === 'عام' ? 'قسم القانون العام' : level?.department === 'خاص' ? 'قسم القانون الخاص' : '';
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>${escHtml(title)}</title>
    <style>
      @page{size:A4 portrait;margin:12mm}
      body{font-family:Arial,sans-serif;direction:rtl;color:#000;font-size:12px;margin:0}
      .sheet{page-break-after:always}.sheet:last-child{page-break-after:auto}
      .header{text-align:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:10px;line-height:1.5;font-weight:bold;font-size:13px}
      h1{text-align:center;font-size:18px;margin:4px 0}
      .meta{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:13px;font-weight:bold;margin:8px 0 10px}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #000;padding:4px 6px;text-align:right;height:20px}
      th{background:#e5e5e5}.c{text-align:center}
      tr.ex td{background:#eee;color:#444}
      .foot{margin-top:18px;display:flex;justify-content:space-between;font-weight:bold}
    </style></head><body>${body.replace(/__HEADER__/g, `<div class="header"><div>جامعة محمد البشير الإبراهيمي — برج بوعريريج</div><div>كلية الحقوق والعلوم السياسية</div>${dept ? `<div>${dept}</div>` : ''}</div>`)}
    <script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }

  const roomStudents = (sec: number, roomId: string) =>
    active.filter(s => s.section === sec && s.room_id === roomId).sort((a, b) => (a.last_name || '').localeCompare(b.last_name || '', 'ar') || (a.first_name || '').localeCompare(b.first_name || '', 'ar'));
  const printSecs = () => (printSection ? [printSection] : sections);

  function printDoorLists() {
    const sheets: string[] = [];
    for (const sec of printSecs()) for (const rid of sectionRooms[sec] || []) {
      const list = roomStudents(sec, rid);
      if (!list.length) continue;
      sheets.push(`<div class="sheet">__HEADER__<h1>${escHtml(roomById.get(rid)?.name)}</h1>
        <div class="meta"><span>${escHtml(levelLabel)} — المجموعة ${sec}</span><span>${escHtml(periodFull(period))}</span><span>عدد الطلبة: ${list.length}</span></div>
        <table><thead><tr><th class="c" style="width:36px">الرقم</th><th>اللقب والاسم</th><th class="c" style="width:120px">رقم التسجيل</th><th class="c" style="width:50px">الفوج</th></tr></thead><tbody>
        ${list.map((s, i) => `<tr><td class="c">${i + 1}</td><td>${escHtml(s.last_name)} ${escHtml(s.first_name)}</td><td class="c" dir="ltr">${escHtml(s.mat)}</td><td class="c">${escHtml(s.groupe ?? '')}</td></tr>`).join('')}
        </tbody></table></div>`);
    }
    if (!sheets.length) { setMsg({ ok: false, text: 'لا يوجد طلبة موزعون لطباعتهم' }); return; }
    openPrint('قوائم القاعات', sheets.join(''));
  }

  // ─── المحاضر والقوائم (src/lib/examPrint) ───
  const printCtx = (): PCtx => ({
    levelLabel, department: level?.department, period, year: ctx.label,
    roomName: (id: string) => roomById.get(id)?.name || '؟', sectionRooms, students: active,
  });
  const printExams = () => program.filter(p => (!printSection || p.section === printSection) && (!printDate || p.exam_date === printDate));
  const report = (e: string | null) => { if (e) setMsg({ ok: false, text: e }); };

  async function namesOf(ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const { data } = await supabase.from('professors').select('id,last_name,first_name').in('id', ids);
    return new Map((data || []).map((p: any) => [p.id, `${p.last_name || ''} ${p.first_name || ''}`.trim()]));
  }

  async function doConduct() {
    const exams = printExams();
    if (!exams.length) { report('لا يوجد امتحان مبرمج لهذا الاختيار في البرنامج اليومي'); return; }
    const dates = [...new Set(exams.map(e => e.exam_date))];
    const data = await fetchAll(() => supabase.from('exam_room_supervisors').select('exam_date,period_number,room_id,professor_id,is_leading').in('exam_date', dates).eq('is_leading', false).order('exam_date').order('room_id').order('professor_id'));
    const rows = (data || []).filter((r: any) => !period || r.period_number === period);
    const names = await namesOf([...new Set(rows.map((r: any) => r.professor_id))]);
    // الدائمون أولا ثم المؤقتون (اسم المستخدم يبدأ بـ V)
    const ids = [...new Set(rows.map((r: any) => r.professor_id))];
    const { data: us } = ids.length ? await supabase.from('professors').select('id,username').in('id', ids) : { data: [] as any[] };
    const vac = new Set((us || []).filter((p: any) => (p.username || '').toUpperCase().startsWith('V')).map((p: any) => p.id));
    const ord = (a: any, b: any) => Number(vac.has(a.professor_id)) - Number(vac.has(b.professor_id)) || (names.get(a.professor_id) || '').localeCompare(names.get(b.professor_id) || '', 'ar');
    report(printConduct(printCtx(), exams, (d, rid) => rows.filter((r: any) => r.exam_date === d && r.room_id === rid).sort(ord).map((r: any) => names.get(r.professor_id) || '')));
  }

  async function doHandover() {
    const exams = printExams();
    if (!exams.length) { report('لا يوجد امتحان مبرمج لهذا الاختيار في البرنامج اليومي'); return; }
    const { data } = await supabase.from('exam_program_supervisors').select('program_id,professor_id').in('program_id', exams.map(e => e.id));
    const names = await namesOf([...new Set((data || []).map((r: any) => r.professor_id))]);
    report(printHandover(printCtx(), exams, pid => (data || []).filter((r: any) => r.program_id === pid).map((r: any) => names.get(r.professor_id) || '').filter(Boolean)));
  }

  // ─── عرض ───
  const q = norm(search);
  const searchResults = q.length >= 2
    ? students.filter(s => norm(`${s.last_name} ${s.first_name}`).includes(q) || norm(`${s.first_name} ${s.last_name}`).includes(q) || String(s.mat || '').includes(search.trim()))
    : [];

  const StudentBadges = ({ s }: { s: Student }) => (
    <>
      {s.exclusions.map(e => (
        <span key={e.module_id} title="إقصاء مثبَّت" className="text-[10px] bg-red-700 text-white font-bold rounded px-1.5 py-0.5">مقصى: {e.module || 'مقياس'}</span>
      ))}
      {s.withdrawn && <span className="text-[10px] bg-gray-800 text-white rounded px-1.5 py-0.5">منقطع</span>}
      {s.moved && !s.withdrawn && <span title="نُقل يدويا" className="text-[10px] bg-blue-50 text-blue-600 rounded px-1.5 py-0.5">يدوي</span>}
    </>
  );

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  const secRooms = section != null ? (sectionRooms[section] || []) : [];
  const unplaced = section != null ? active.filter(s => s.section === section && !s.room_id) : [];
  const candidates = students.filter(isCandidate);
  const incomplete = students.filter(s => neverPresent(s) && !coverageComplete(s));
  const withdrawnList = students.filter(s => s.withdrawn);
  const selectedSecs = [...new Set(students.filter(s => selected.has(s.id)).map(s => s.section))];
  const targetRooms = selectedSecs.length === 1 ? (sectionRooms[selectedSecs[0]] || []) : [];
  const programDates = [...new Set(program.filter(p => !printSection || p.section === printSection).map(p => p.exam_date))];

  return (
    <div dir="rtl" className="space-y-5 max-w-6xl mx-auto pb-24">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-bold text-[#1a3a6b] text-lg">قوائم الطلبة</h2>
          <p className="text-xs text-gray-500">التوزيع على القاعات، الانقطاع عن الدراسة، والطباعة</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <select value={levelId} onChange={e => { setLevelId(e.target.value); setSearch(''); setMsg(null); loadLevel(e.target.value); }}
            className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white min-w-[240px]">
            <option value="">— اختر المستوى —</option>
            {levels.map(l => <option key={l.id} value={l.id}>{l.name_ar}{l.speciality ? ` — ${l.speciality}` : ''}{appealsPending[l.id] ? ` — ${appealsPending[l.id]} طعن` : ''}</option>)}
          </select>
          {levelId && (
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute right-3 top-2.5" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث بالاسم أو رقم التسجيل"
                className="border border-gray-200 rounded-xl pr-9 pl-3 py-2 text-sm w-64" />
            </div>
          )}
        </div>
      </div>

      {msg && (
        <p className={`flex items-center gap-1.5 text-xs rounded-xl px-3 py-2 border ${msg.ok ? 'text-green-700 bg-green-50 border-green-200' : 'text-red-700 bg-red-50 border-red-200'}`}>
          {msg.ok ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}{msg.text}
          <button onClick={() => setMsg(null)} className="mr-auto"><X className="w-3.5 h-3.5" /></button>
        </p>
      )}

      {!levelId ? (
        <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">اختر مستوى لعرض قوائم طلبته.</p>
      ) : loadingLevel ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              ['الطلبة', stats.total, 'text-gray-800'],
              ['موزَّعون', stats.placed, 'text-green-700'],
              ['بلا قاعة', stats.total - stats.placed, stats.total - stats.placed ? 'text-amber-600' : 'text-gray-400'],
              ['مقصون من مقياس', stats.excluded, stats.excluded ? 'text-red-600' : 'text-gray-400'],
              ['منقطعون', stats.withdrawn, stats.withdrawn ? 'text-gray-900' : 'text-gray-400'],
            ].map(([label, n, cls]) => (
              <div key={label as string} className="bg-white rounded-xl border border-gray-100 px-3 py-2 text-center">
                <p className="text-[11px] text-gray-500">{label}</p>
                <p className={`text-xl font-bold ${cls}`}>{n}</p>
              </div>
            ))}
          </div>

          {searchResults.length > 0 || q.length >= 2 ? (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500">
                  <tr><th className="text-right px-3 py-2">الطالب</th><th className="px-3 py-2">رقم التسجيل</th><th className="px-3 py-2">المجموعة</th><th className="px-3 py-2">القاعة</th><th className="px-3 py-2"></th></tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {searchResults.map(s => (
                    <tr key={s.id} className={s.exclusions.length ? 'bg-red-50' : ''}>
                      <td className="px-3 py-2"><div className="font-medium text-gray-800">{s.last_name} {s.first_name}</div><div className="flex gap-1 flex-wrap mt-0.5"><StudentBadges s={s} /></div></td>
                      <td className="px-3 py-2 text-center text-xs font-mono" dir="ltr">{s.mat}</td>
                      <td className="px-3 py-2 text-center">{s.section}{s.groupe ? ` / ف${s.groupe}` : ''}</td>
                      <td className="px-3 py-2 text-center">
                        {s.withdrawn ? <span className="text-xs text-gray-400">—</span> : (
                          <select value={s.room_id || ''} disabled={busy === 'move'} onChange={e => move([s.id], e.target.value)}
                            className="border border-gray-200 rounded-lg px-2 py-1 text-xs bg-white">
                            <option value="" disabled>بلا قاعة</option>
                            {(sectionRooms[s.section] || []).map(rid => <option key={rid} value={rid}>{roomById.get(rid)?.name} ({occupancy(rid, s.section)}/{roomById.get(rid)?.exam_capacity ?? 0})</option>)}
                          </select>
                        )}
                      </td>
                      <td className="px-3 py-2 text-left">
                        {s.withdrawn
                          ? <button onClick={() => setWithdrawal(s, false)} disabled={busy === 'w:' + s.id} className="text-xs text-[#1a3a6b] underline">إلغاء الانقطاع</button>
                          : <button onClick={() => setWithdrawal(s, true)} disabled={busy === 'w:' + s.id} className="text-xs text-gray-500 hover:text-red-600 flex items-center gap-1"><UserX className="w-3.5 h-3.5" />انقطاع</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!searchResults.length && <p className="text-center text-xs text-gray-400 py-6">لا نتيجة في هذا المستوى</p>}
            </div>
          ) : (
            <>
              <div className="flex gap-1 border-b border-gray-200">
                {([['rooms', 'القاعات'], ['exclusion', 'الإقصاء'], ['appeals', `الطعون${appealsPending[levelId] ? ` (${appealsPending[levelId]})` : ''}`], ['withdrawal', `الانقطاع${stats.candidates ? ` (${stats.candidates} مرشح)` : ''}`], ['print', 'الطباعة']] as [Tab, string][]).map(([k, label]) => (
                  <button key={k} onClick={() => setTab(k)}
                    className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px ${tab === k ? 'border-[#1a3a6b] text-[#1a3a6b]' : 'border-transparent text-gray-500'}`}>{label}</button>
                ))}
              </div>

              {tab === 'rooms' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex gap-1.5 flex-wrap">
                      {sections.map(sec => {
                        const n = active.filter(s => s.section === sec).length;
                        const u = active.filter(s => s.section === sec && !s.room_id).length;
                        return (
                          <button key={sec} onClick={() => { setSection(sec); setSelected(new Set()); }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${section === sec ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white border-gray-200 text-gray-600'}`}>
                            المجموعة {sec} · {n}{u ? <span className={section === sec ? 'text-amber-200' : 'text-amber-600'}> ({u} بلا قاعة)</span> : null}
                          </button>
                        );
                      })}
                    </div>
                    {section != null && unplaced.length > 0 && secRooms.length > 0 && (
                      <button onClick={() => assignUnplaced(section)} disabled={busy === 'assign'}
                        className="flex items-center gap-1 bg-[#c9a227] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">
                        <Shuffle className="w-3.5 h-3.5" /> وزّع غير الموزعين ({unplaced.length}) في الأماكن الشاغرة
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500">المقصى من مقياس يظهر بالأحمر، ويبقى في قاعته ويُعلَّم «لا يجتاز» في قائمة حضور ذلك المقياس. القرار من تبويب «الإقصاء».</p>

                  {section != null && !secRooms.length ? (
                    <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-4">لم تُختر قاعات لهذه المجموعة بعد — اخترها من صفحة «الإعداد».</p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {unplaced.length > 0 && (
                        <RoomCard title="بلا قاعة" tone="amber" count={unplaced.length} students={unplaced} selected={selected} toggle={toggle} Badges={StudentBadges} />
                      )}
                      {secRooms.map(rid => {
                        const list = roomStudents(section!, rid);
                        const cap = roomById.get(rid)?.exam_capacity || 0;
                        return <RoomCard key={rid} title={roomById.get(rid)?.name || '؟'} tone={list.length > cap ? 'red' : 'plain'} count={list.length} cap={cap}
                          students={list} selected={selected} toggle={toggle} Badges={StudentBadges}
                          onSelectAll={() => setSelected(prev => { const n = new Set(prev); const all = list.every(s => n.has(s.id)); list.forEach(s => all ? n.delete(s.id) : n.add(s.id)); return n; })} />;
                      })}
                    </div>
                  )}
                </div>
              )}

              {tab === 'withdrawal' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
                    <p className="font-bold text-gray-800 text-sm">مرشحون للانقطاع — غائبون في كل الحصص، وكل أساتذة فوجهم سجّلوا الحضور</p>
                    <p className="text-[11px] text-gray-500">القرار لرئيس القسم. المنقطع المثبَّت يُمنع من كل الامتحانات ويُخرج من التوزيع.
                      {stats.noRecords > 0 && ` لا يظهر هنا ${stats.noRecords} طالب بلا أي حصة مسجلة (لم يُسجَّل حضور أفواجهم) — لا يمكن الحكم عليهم من المنصة.`}</p>
                    {!candidates.length ? <p className="text-xs text-gray-400">لا يوجد مرشحون في هذا المستوى.</p> : (
                      <div className="divide-y divide-gray-50">
                        {candidates.map(s => (
                          <div key={s.id} className="flex items-center gap-2 flex-wrap py-2">
                            <div className="min-w-[200px] flex-1"><p className="text-sm font-medium">{s.last_name} {s.first_name}</p>
                              <p className="text-[11px] text-gray-500"><span dir="ltr">{s.mat}</span> · المجموعة {s.section}{s.groupe ? ` / ف${s.groupe}` : ''} · غائب في كل الحصص ({s.sessions}) · {s.td_expected} مقياس مسجَّل</p></div>
                            <input value={notes[s.id] || ''} onChange={e => setNotes(n => ({ ...n, [s.id]: e.target.value }))} placeholder="ملاحظة (اختياري)"
                              className="border border-gray-200 rounded-lg px-2 py-1 text-xs w-48" />
                            <button onClick={() => setWithdrawal(s, true)} disabled={busy === 'w:' + s.id}
                              className="flex items-center gap-1 bg-gray-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50"><UserX className="w-3.5 h-3.5" />تثبيت الانقطاع</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {incomplete.length > 0 && (
                    <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-4 space-y-3">
                      <p className="font-bold text-amber-800 text-sm">لا يمكن الحكم بعد ({incomplete.length}) — لم يحضروا، لكن تسجيل الحضور في فوجهم ناقص</p>
                      <p className="text-[11px] text-gray-500">يصبحون مرشحين عندما يسجّل كل أساتذة الأعمال الموجهة لفوجهم الحضور.</p>
                      <div className="divide-y divide-gray-50">
                        {incomplete.map(s => (
                          <div key={s.id} className="py-2">
                            <p className="text-sm font-medium">{s.last_name} {s.first_name} <span className="text-[11px] text-gray-500 font-normal"><span dir="ltr">{s.mat}</span> · المجموعة {s.section}{s.groupe ? ` / ف${s.groupe}` : ''} · غائب في {s.sessions} حصة</span></p>
                            <p className="text-[11px] text-amber-700">{(s.td_expected ?? 0) === 0 ? 'لا أعمال موجهة مسندة لفوجه في المنصة' : `لم يُسجَّل الحضور بعد في: ${(s.td_missing || []).join('، ')}`}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
                    <p className="font-bold text-gray-800 text-sm">منقطعون مثبَّتون ({withdrawnList.length})</p>
                    <p className="text-[11px] text-gray-500">لتثبيت انقطاع طالب غير مرشح، ابحث عنه بالاسم في الأعلى.</p>
                    {!withdrawnList.length ? <p className="text-xs text-gray-400">لا يوجد.</p> : (
                      <div className="divide-y divide-gray-50">
                        {withdrawnList.map(s => (
                          <div key={s.id} className="flex items-center gap-2 flex-wrap py-2">
                            <div className="flex-1 min-w-[200px]"><p className="text-sm font-medium">{s.last_name} {s.first_name}</p>
                              <p className="text-[11px] text-gray-500"><span dir="ltr">{s.mat}</span> · المجموعة {s.section}{s.withdrawn_note ? ` · ${s.withdrawn_note}` : ''}</p></div>
                            <button onClick={() => setWithdrawal(s, false)} disabled={busy === 'w:' + s.id}
                              className="flex items-center gap-1 text-xs text-[#1a3a6b] border border-gray-200 px-3 py-1.5 rounded-lg"><Undo2 className="w-3.5 h-3.5" />إلغاء</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'exclusion' && (
                <ExamExclusionsTab levelId={levelId} levelLabel={levelLabel} department={level?.department}
                  students={active} program={program} onChanged={() => loadLevel(levelId, true)} />
              )}

              {tab === 'appeals' && (
                <ExamAppealsTab levelId={levelId} levelLabel={levelLabel} department={level?.department}
                  onChanged={() => { loadAppealsPending(); loadLevel(levelId, true); }} />
              )}

              {tab === 'print' && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                  <div className="flex gap-2 flex-wrap items-center">
                    <span className="text-xs text-gray-500">المجموعة:</span>
                    <select value={printSection} onChange={e => { setPrintSection(Number(e.target.value)); setPrintDate(''); }} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white">
                      <option value={0}>كل المجموعات</option>
                      {sections.map(sec => <option key={sec} value={sec}>المجموعة {sec}</option>)}
                    </select>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="border border-gray-100 rounded-xl p-4 space-y-2">
                      <p className="font-bold text-sm text-gray-800">قوائم الطلبة</p>
                      <p className="text-[11px] text-gray-500">الطلبة مرتبون أبجديا، مع رقم التسجيل والفوج.</p>
                      <button onClick={printDoorLists} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />طباعة</button>
                    </div>
                    <div className="border border-gray-100 rounded-xl p-4 space-y-2">
                      <p className="font-bold text-sm text-gray-800">قائمة الحضور (محضر الامتحان)</p>
                      <p className="text-[11px] text-gray-500">أفقية، ورقة لكل قاعة، عمود لكل مقياس من البرنامج اليومي (التاريخ، المقياس، الفترة). خانة المقصى مشطوبة.</p>
                      <div className="flex gap-2 flex-wrap">
                        <button onClick={() => report(printAttendance(printCtx(), program, printSection ? [printSection] : sections))} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />PDF</button>
                        <button onClick={() => report(excelAttendance(printCtx(), program, printSection ? [printSection] : sections, `قائمة_الحضور_${levelLabel.replace(/\s+/g, '_')}${printSection ? `_م${printSection}` : ''}.xlsx`))} className="flex items-center gap-1 bg-green-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold"><FileSpreadsheet className="w-3.5 h-3.5" />Excel</button>
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-gray-100 pt-4 space-y-3">
                    <div className="flex gap-2 items-center flex-wrap">
                      <span className="text-xs text-gray-500">يوم الامتحان:</span>
                      <select value={printDate} onChange={e => setPrintDate(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white">
                        <option value="">كل الأيام ({programDates.length})</option>
                        {programDates.map(d => <option key={d} value={d}>{fmtDay(d)}</option>)}
                      </select>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="border border-gray-100 rounded-xl p-4 space-y-2">
                        <p className="font-bold text-sm text-gray-800">محضر سير الامتحان</p>
                        <p className="text-[11px] text-gray-500">ورقة لكل قاعة في كل امتحان: اليوم، القاعة، المقياس، عدد المسجلين، وأسماء المراقبين إن وُزّعوا.</p>
                        <button onClick={doConduct} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />PDF</button>
                      </div>
                      <div className="border border-gray-100 rounded-xl p-4 space-y-2">
                        <p className="font-bold text-sm text-gray-800">محضر تسليم أوراق الامتحان</p>
                        <p className="text-[11px] text-gray-500">ورقة لكل مقياس في كل مجموعة: سطر لكل قاعة، وتعهد مسؤول المقياس بتسليم النقاط خلال 24 ساعة.</p>
                        <button onClick={doHandover} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Printer className="w-3.5 h-3.5" />PDF</button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {selected.size > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-[#1a3a6b] text-white px-4 py-3 shadow-2xl" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
          <div dir="rtl" className="max-w-6xl mx-auto flex items-center gap-3 flex-wrap">
            <span className="text-sm font-bold">{selected.size} طالب محدَّد</span>
            {selectedSecs.length > 1 ? <span className="text-xs text-amber-200">حدّد طلبة مجموعة واحدة للنقل</span> : (
              <>
                <ArrowLeftRight className="w-4 h-4" />
                <select value={target} onChange={e => setTarget(e.target.value)} className="text-gray-800 rounded-lg px-2 py-1.5 text-sm">
                  <option value="">نقل إلى…</option>
                  {targetRooms.map(rid => <option key={rid} value={rid}>{roomById.get(rid)?.name} ({occupancy(rid, selectedSecs[0])}/{roomById.get(rid)?.exam_capacity ?? 0})</option>)}
                </select>
                <button onClick={() => move([...selected], target)} disabled={!target || busy === 'move'}
                  className="bg-[#c9a227] px-4 py-1.5 rounded-lg text-sm font-bold disabled:opacity-50">نقل</button>
              </>
            )}
            <button onClick={() => setSelected(new Set())} className="mr-auto text-xs underline">إلغاء التحديد</button>
          </div>
        </div>
      )}
    </div>
  );
}

function RoomCard({ title, tone, count, cap, students, selected, toggle, Badges, onSelectAll }: {
  title: string; tone: 'plain' | 'red' | 'amber'; count: number; cap?: number; students: Student[];
  selected: Set<string>; toggle: (id: string) => void; Badges: (p: { s: Student }) => JSX.Element; onSelectAll?: () => void;
}) {
  const head = tone === 'red' ? 'bg-red-50 text-red-700' : tone === 'amber' ? 'bg-amber-50 text-amber-700' : 'bg-gray-50 text-gray-700';
  const pct = cap ? Math.min(100, Math.round((count / cap) * 100)) : 0;
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col min-w-0">
      <div className={`px-3 py-2 ${head}`}>
        <div className="flex items-center justify-between">
          <p className="font-bold text-sm">{title}</p>
          <div className="flex items-center gap-2">
            {students.some(s => s.exclusions.length) && <span className="text-[10px] bg-red-700 text-white rounded px-1.5 py-0.5">{students.filter(s => s.exclusions.length).length} مقصى</span>}
            <span className="text-xs font-bold">{count}{cap != null ? ` / ${cap}` : ''}</span>
            {onSelectAll && students.length > 0 && <button onClick={onSelectAll} className="text-[10px] underline">تحديد الكل</button>}
          </div>
        </div>
        {cap != null && <div className="h-1 bg-white/70 rounded mt-1.5"><div className={`h-1 rounded ${tone === 'red' ? 'bg-red-500' : 'bg-[#1a3a6b]'}`} style={{ width: `${pct}%` }} /></div>}
      </div>
      <div className="max-h-80 overflow-y-auto divide-y divide-gray-50">
        {students.map(s => (
          <label key={s.id} className={`flex items-start gap-2 px-3 py-1.5 cursor-pointer ${selected.has(s.id) ? 'bg-blue-50' : s.exclusions.length ? 'bg-red-50 border-r-4 border-red-600 hover:bg-red-100' : 'hover:bg-gray-50'}`}>
            <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} className="mt-1" />
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-medium truncate ${s.exclusions.length ? 'text-red-800' : 'text-gray-800'}`}>{s.last_name} {s.first_name}</p>
              <div className="flex gap-1 flex-wrap items-center"><span className="text-[10px] text-gray-400 font-mono" dir="ltr">{s.mat}</span>{s.groupe ? <span className="text-[10px] text-gray-400">ف{s.groupe}</span> : null}<Badges s={s} /></div>
            </div>
          </label>
        ))}
        {!students.length && <p className="text-[11px] text-gray-400 text-center py-4">فارغة</p>}
      </div>
    </div>
  );
}
