import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { fmtDay } from '../../lib/attendance';
import { periodFull } from '../../lib/examPeriods';
import { Loader2, Plus, Trash2, Users, AlertTriangle, CheckCircle, CalendarDays } from 'lucide-react';
import { ctx } from '../../lib/academicContext';

// البرنامج اليومي: الامتحان يُضاف للمستوى كله (كل مجموعاته، نفس اليوم، نفس المقياس، فترة المستوى).
// مسؤول المقياس قد يختلف من مجموعة لأخرى، فيُقترح لكل مجموعة ويمكن تعديله.
type Level = { id: string; name_ar: string; speciality: string | null; display_order: number };
type Module = { id: string; name_ar: string; level_id: string };
type Row = { id: string; level_id: string; section: number; exam_date: string; module_id: string | null };
type Sugg = { professor_id: string; last_name: string; first_name: string };
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const dayName = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return DAYS[new Date(y, m - 1, d).getDay()]; };

export default function AdminExamDailyProgramPage() {
  const [levels, setLevels] = useState<Level[]>([]);
  const [modules, setModules] = useState<Module[]>([]);
  const [sections, setSections] = useState<Record<string, number[]>>({});
  const [periods, setPeriods] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<Row[]>([]);
  const [leads, setLeads] = useState<Record<string, string[]>>({}); // program_id → أسماء
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState('');
  const [level, setLevel] = useState('');
  const [module, setModule] = useState('');
  const [sugg, setSugg] = useState<Record<number, Sugg[]>>({});
  const [chosen, setChosen] = useState<Record<number, string[]>>({});
  const [suggLoading, setSuggLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [fLevel, setFLevel] = useState('');
  const [fDate, setFDate] = useState('');

  async function loadProgram(levelIds: string[]) {
    if (!levelIds.length) { setRows([]); return; }
    const { data } = await supabase.from('exam_daily_program').select('id,level_id,section,exam_date,module_id').in('level_id', levelIds).order('exam_date');
    const list: Row[] = data || [];
    setRows(list);
    const ids = list.map(r => r.id);
    if (!ids.length) { setLeads({}); return; }
    const { data: ps } = await supabase.from('exam_program_supervisors').select('program_id,professor_id').in('program_id', ids);
    const pids = [...new Set((ps || []).map((x: any) => x.professor_id))];
    const { data: profs } = pids.length ? await supabase.from('professors').select('id,last_name,first_name').in('id', pids) : { data: [] as any[] };
    const nm = new Map((profs || []).map((p: any) => [p.id, `${p.last_name || ''} ${p.first_name || ''}`.trim()]));
    const out: Record<string, string[]> = {};
    for (const x of ps || []) (out[x.program_id] ||= []).push(nm.get(x.professor_id) || '');
    setLeads(out);
  }

  useEffect(() => {
    (async () => {
      const [mine, lv, md, lp] = await Promise.all([
        supabase.rpc('exam_my_levels'),
        supabase.from('levels').select('id,name_ar,speciality,display_order').eq('is_active', true).order('display_order'),
        supabase.from('modules').select('id,name_ar,level_id').eq('is_active', true).eq('semester', ctx.exam).order('name_ar'),
        supabase.from('exam_level_period').select('level_id,period_number'),
      ]);
      const ids = new Set<string>((mine.data || []).map((x: any) => (typeof x === 'string' ? x : x.exam_my_levels)));
      const my = (lv.data || []).filter((l: Level) => ids.has(l.id));
      setLevels(my); setModules(md.data || []);
      setPeriods(Object.fromEntries((lp.data || []).map((r: any) => [r.level_id, r.period_number])));
      const secs: Record<string, number[]> = {};
      await Promise.all(my.map(async (l: Level) => {
        const { data } = await supabase.rpc('exam_level_sections', { p_level: l.id });
        secs[l.id] = (data || []).map((x: any) => x.section);
      }));
      setSections(secs);
      await loadProgram(my.map((l: Level) => l.id));
      setLoading(false);
    })();
  }, []);

  const levelName = (id: string) => { const l = levels.find(x => x.id === id); return l ? l.name_ar + (l.speciality ? ` — ${l.speciality}` : '') : '؟'; };
  const moduleName = (id: string | null) => modules.find(m => m.id === id)?.name_ar || '—';

  // مقاييس المستوى المبرمجة (المقياس → التاريخ)
  const scheduledOf = (levelId: string) => {
    const m = new Map<string, string>();
    for (const r of rows) if (r.level_id === levelId && r.module_id) m.set(r.module_id, r.exam_date);
    return m;
  };
  const sameDay = level && date ? rows.filter(r => r.level_id === level && r.exam_date === date) : [];

  async function pickModule(mid: string) {
    setModule(mid); setSugg({}); setChosen({});
    if (!mid || !level) return;
    setSuggLoading(true);
    const secs = sections[level] || [];
    const res = await Promise.all(secs.map(s => supabase.rpc('exam_module_supervisors_suggest', { p_level: level, p_section: s, p_module: mid })));
    const sg: Record<number, Sugg[]> = {}, ch: Record<number, string[]> = {};
    secs.forEach((s, i) => { sg[s] = res[i].data || []; ch[s] = (res[i].data || []).map((x: Sugg) => x.professor_id); });
    setSugg(sg); setChosen(ch); setSuggLoading(false);
  }

  async function save() {
    if (!date || !level || !module) { setMsg({ ok: false, text: 'اختر اليوم والمستوى والمقياس' }); return; }
    const prev = sameDay.find(r => r.module_id && r.module_id !== module);
    if (prev && !window.confirm(`${levelName(level)} له امتحان «${moduleName(prev.module_id)}» في نفس اليوم. هل تستبدله؟`)) return;
    const other = rows.find(r => r.level_id === level && r.module_id === module && r.exam_date !== date);
    if (other) { setMsg({ ok: false, text: `هذا المقياس مبرمج لهذا المستوى يوم ${fmtDay(other.exam_date)}` }); return; }
    const secs = sections[level] || [];
    if (!secs.length) { setMsg({ ok: false, text: 'لا مجموعات (طلبة مسجلون) في هذا المستوى' }); return; }
    setBusy(true); setMsg(null);
    // مجموعة بعد مجموعة بالدالة الموجودة exam_save_program (لا يحتاج SQL جديدا)
    let error: { message: string } | null = null;
    for (const sec of secs) {
      const r = await supabase.rpc('exam_save_program', { p_level: level, p_section: sec, p_date: date, p_module: module, p_supervisor_ids: chosen[sec] || [] });
      if (r.error) { error = r.error; break; }
    }
    if (error) { setMsg({ ok: false, text: error.message + ' — أعد المحاولة لتكتمل كل المجموعات' }); await loadProgram(levels.map(l => l.id)); }
    else {
      setMsg({ ok: true, text: `بُرمج «${moduleName(module)}» لـ${levelName(level)} يوم ${fmtDay(date)} — ${secs.length} مجموعة` });
      setModule(''); setSugg({}); setChosen({});
      await loadProgram(levels.map(l => l.id));
    }
    setBusy(false);
  }

  async function remove(levelId: string, d: string) {
    if (!window.confirm(`حذف امتحان ${levelName(levelId)} يوم ${fmtDay(d)} لكل المجموعات؟`)) return;
    setBusy(true);
    const secs = [...new Set(rows.filter(r => r.level_id === levelId && r.exam_date === d).map(r => r.section))];
    for (const sec of secs) {
      const { error } = await supabase.rpc('exam_remove_program', { p_level: levelId, p_section: sec, p_date: d });
      if (error) { setMsg({ ok: false, text: error.message }); break; }
    }
    await loadProgram(levels.map(l => l.id)); setBusy(false);
  }

  // البرنامج مجمَّعا: اليوم → المستوى → (المقياس، المجموعات، المسؤولون) — مع الفلترة
  const grouped = useMemo(() => {
    const byDate = new Map<string, Map<string, Row[]>>();
    for (const r of rows) {
      if ((fLevel && r.level_id !== fLevel) || (fDate && r.exam_date !== fDate)) continue;
      if (!byDate.has(r.exam_date)) byDate.set(r.exam_date, new Map());
      const m = byDate.get(r.exam_date)!;
      if (!m.has(r.level_id)) m.set(r.level_id, []);
      m.get(r.level_id)!.push(r);
    }
    return [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows, fLevel, fDate]);

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  const levelModules = level ? modules.filter(m => m.level_id === level) : [];
  const sched = level ? scheduledOf(level) : new Map<string, string>();
  const remaining = levelModules.filter(m => !sched.has(m.id));

  return (
    <div dir="rtl" className="space-y-5 max-w-4xl mx-auto">
      <div>
        <h2 className="font-bold text-[#1a3a6b] text-lg">البرنامج اليومي للامتحانات</h2>
        <p className="text-xs text-gray-500">الامتحان يُبرمج للمستوى كله: كل المجموعات، نفس اليوم، نفس المقياس، في فترة المستوى.</p>
      </div>

      {/* ─── فلترة البرنامج ─── */}
      {(() => {
        const withSecs = levels.filter(l => (sections[l.id] || []).length);
        const allDates = [...new Set(rows.map(r => r.exam_date))].sort();
        const fl = fLevel ? modules.filter(m => m.level_id === fLevel) : [];
        const fs = fLevel ? scheduledOf(fLevel) : new Map<string, string>();
        const left = fl.filter(m => !fs.has(m.id));
        return (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-gray-600">عرض:</span>
              <select value={fLevel} onChange={e => { setFLevel(e.target.value); if (e.target.value && !level) { setLevel(e.target.value); setModule(''); } }}
                className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white min-w-[220px]">
                <option value="">كل المستويات ({withSecs.length})</option>
                {withSecs.map(l => {
                  const n = scheduledOf(l.id).size, t = modules.filter(m => m.level_id === l.id).length;
                  return <option key={l.id} value={l.id}>{levelName(l.id)} — {n}/{t}</option>;
                })}
              </select>
              <select value={fDate} onChange={e => setFDate(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white">
                <option value="">كل الأيام ({allDates.length})</option>
                {allDates.map(d => <option key={d} value={d}>{dayName(d)} {fmtDay(d)}</option>)}
              </select>
              {(fLevel || fDate) && <button onClick={() => { setFLevel(''); setFDate(''); }} className="text-xs text-[#1a3a6b] underline mr-auto">إلغاء الفلترة</button>}
            </div>
            {fLevel && (
              <p className="text-[11px] text-gray-600">
                <b>{levelName(fLevel)}</b>: {fs.size} من {fl.length} مقياس مبرمج{periods[fLevel] ? ` — ${periodFull(periods[fLevel])}` : ' — الفترة لم تُحدَّد'}
                {left.length > 0 && <span className="text-amber-700"> · لم يُبرمج بعد: {left.map(m => m.name_ar).join('، ')}</span>}
              </p>
            )}
          </div>
        );
      })()}

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
        <h3 className="font-bold text-gray-700 text-sm">إضافة امتحان</h3>
        <div className="grid sm:grid-cols-3 gap-2">
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
          <select value={level} onChange={e => { setLevel(e.target.value); setModule(''); setSugg({}); setChosen({}); }}
            className="border border-gray-200 rounded-xl px-2 py-2 text-sm bg-white">
            <option value="">المستوى…</option>
            {levels.filter(l => (sections[l.id] || []).length).map(l => <option key={l.id} value={l.id}>{levelName(l.id)}</option>)}
          </select>
          <select value={module} disabled={!level} onChange={e => pickModule(e.target.value)}
            className="border border-gray-200 rounded-xl px-2 py-2 text-sm bg-white disabled:opacity-50">
            <option value="">المقياس…</option>
            {levelModules.map(m => (
              <option key={m.id} value={m.id} disabled={sched.has(m.id) && sched.get(m.id) !== date}>
                {m.name_ar}{sched.has(m.id) ? ` (مبرمج ${fmtDay(sched.get(m.id)!)})` : ''}
              </option>
            ))}
          </select>
        </div>

        {level && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500">
            <span>المجموعات: {(sections[level] || []).join('، ') || '—'}</span>
            <span>الفترة: {periods[level] ? <b className="text-gray-700">{periods[level]}</b> : <b className="text-amber-600">لم تُحدَّد في الإعداد</b>}</span>
            <span>مقاييس لم تُبرمج بعد: <b className={remaining.length ? 'text-amber-600' : 'text-green-700'}>{remaining.length}</b> من {levelModules.length}</span>
          </div>
        )}
        {sameDay.length > 0 && !sameDay.some(r => r.module_id === module) && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">لهذا المستوى امتحان في نفس اليوم: «{moduleName(sameDay[0].module_id)}». الحفظ يستبدله.</p>
        )}

        {module && (
          <div className="bg-gray-50 rounded-xl p-3 space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-gray-600"><Users className="w-3.5 h-3.5" /> مسؤول(و) المقياس في كل مجموعة — يُعفَون من الحراسة في فترة هذا الامتحان فقط، ويحرسون باقي فترات اليوم</p>
            {suggLoading ? <Loader2 className="w-4 h-4 animate-spin text-gray-400" /> : (sections[level] || []).map(sec => (
              <div key={sec} className="flex items-start gap-3 text-xs border-t border-gray-100 pt-1.5">
                <span className="font-bold text-gray-700 w-20 shrink-0">المجموعة {sec}</span>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {(sugg[sec] || []).length ? sugg[sec].map(p => (
                    <label key={p.professor_id} className="flex items-center gap-1">
                      <input type="checkbox" checked={(chosen[sec] || []).includes(p.professor_id)}
                        onChange={e => setChosen(c => ({ ...c, [sec]: e.target.checked ? [...(c[sec] || []), p.professor_id] : (c[sec] || []).filter(x => x !== p.professor_id) }))} />
                      {p.last_name} {p.first_name}
                    </label>
                  )) : <span className="text-amber-600">لم يُعثر على مسؤول تلقائيا</span>}
                </div>
              </div>
            ))}
          </div>
        )}

        <button onClick={save} disabled={busy || !date || !level || !module}
          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} برمجة الامتحان لكل مجموعات المستوى
        </button>
        {msg && (
          <p className={`flex items-center gap-1.5 text-xs rounded-xl px-3 py-2 border ${msg.ok ? 'text-green-700 bg-green-50 border-green-200' : 'text-red-700 bg-red-50 border-red-200'}`}>
            {msg.ok ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}{msg.text}
          </p>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="flex items-center gap-1.5 font-bold text-gray-700 text-sm"><CalendarDays className="w-4 h-4" /> البرنامج الكامل</h3>
        {!grouped.length && <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-6 text-center">{fLevel || fDate ? 'لا شيء في هذا الاختيار.' : 'لا شيء مبرمج بعد.'}</p>}
        {grouped.map(([d, byLevel]) => (
          <div key={d} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${d === date ? 'border-[#1a3a6b]/40' : 'border-gray-100'}`}>
            <button onClick={() => setDate(d)} className="w-full text-right px-4 py-2 bg-gray-50 border-b border-gray-100 font-bold text-sm text-[#1a3a6b]">
              {dayName(d)} {fmtDay(d)}
            </button>
            <div className="divide-y divide-gray-50">
              {[...byLevel.entries()].sort((a, b) => (levels.find(l => l.id === a[0])?.display_order ?? 0) - (levels.find(l => l.id === b[0])?.display_order ?? 0)).map(([lid, rs]) => {
                const mods = [...new Set(rs.map(r => r.module_id))];
                const all = sections[lid] || [];
                const missing = all.filter(s => !rs.some(r => r.section === s));
                const leadLine = rs.sort((a, b) => a.section - b.section).map(r => `م${r.section}: ${(leads[r.id] || []).join('، ') || '—'}`).join(' · ');
                return (
                  <div key={lid} className="px-4 py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-800">{levelName(lid)} <span className="text-xs text-gray-400 font-normal">— {periods[lid] ? periodFull(periods[lid]) : 'الفترة ؟'}</span></p>
                      <p className="text-sm text-gray-700">{mods.map(moduleName).join(' / ')}</p>
                      <p className="text-[11px] text-gray-500">المسؤولون — {leadLine}</p>
                      {(missing.length > 0 || mods.length > 1) && (
                        <p className="text-[11px] text-amber-700">
                          {mods.length > 1 ? 'مقاييس مختلفة بين المجموعات في نفس اليوم. ' : ''}
                          {missing.length ? `غير مبرمج للمجموعة ${missing.join('، ')}. ` : ''}أعد البرمجة لتوحيدها.
                        </p>
                      )}
                    </div>
                    <button onClick={() => remove(lid, d)} disabled={busy} title="حذف لكل المجموعات" className="text-red-500 shrink-0"><Trash2 className="w-4 h-4" /></button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
