import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, Plus, Trash2, Users } from 'lucide-react';

type Level = { id: string; name_ar: string; speciality: string | null; display_order: number };
type Module = { id: string; name_ar: string; level_id: string };

export default function AdminExamDailyProgramPage() {
  const [date, setDate] = useState('');
  const [levels, setLevels] = useState<Level[]>([]);
  const [modules, setModules] = useState<Module[]>([]);
  const [sectionsByLevel, setSectionsByLevel] = useState<Record<string, number[]>>({});
  const [program, setProgram] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<{ level: string; section: number | ''; module: string }>({ level: '', section: '', module: '' });
  const [suggested, setSuggested] = useState<any[]>([]);
  const [chosenProfs, setChosenProfs] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data: lv }, { data: md }, { data: esr }] = await Promise.all([
        supabase.from('levels').select('id,name_ar,speciality,display_order').eq('is_active', true).order('display_order'),
        supabase.from('modules').select('id,name_ar,level_id').eq('is_active', true).eq('semester', 1),
        supabase.from('exam_section_rooms').select('level_id,section'),
      ]);
      setLevels(lv || []); setModules(md || []);
      const sbl: Record<string, Set<number>> = {};
      for (const r of esr || []) (sbl[r.level_id] ||= new Set()).add(r.section);
      setSectionsByLevel(Object.fromEntries(Object.entries(sbl).map(([k, v]) => [k, [...v].sort()])));
      setLoading(false);
    })();
  }, []);

  async function loadDay(d: string) {
    setDate(d);
    if (!d) { setProgram([]); return; }
    const { data } = await supabase.rpc('exam_day_program', { p_date: d });
    setProgram(data || []);
  }

  async function pickModule(moduleId: string) {
    setPicked(p => ({ ...p, module: moduleId }));
    if (picked.level && picked.section !== '' && moduleId) {
      const { data } = await supabase.rpc('exam_module_supervisors_suggest', { p_level: picked.level, p_section: picked.section, p_module: moduleId });
      setSuggested(data || []);
      setChosenProfs((data || []).map((s: any) => s.professor_id));
    }
  }

  async function save() {
    if (!date || !picked.level || picked.section === '' || !picked.module) { setMsg('أكمل الاختيار أولا'); return; }
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('exam_save_program', {
      p_level: picked.level, p_section: picked.section, p_date: date, p_module: picked.module, p_supervisor_ids: chosenProfs,
    });
    if (error) setMsg(error.message);
    else { setPicked({ level: '', section: '', module: '' }); setSuggested([]); setChosenProfs([]); await loadDay(date); }
    setBusy(false);
  }

  async function remove(levelId: string, section: number) {
    setBusy(true);
    await supabase.rpc('exam_remove_program', { p_level: levelId, p_section: section, p_date: date });
    await loadDay(date); setBusy(false);
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  const levelSections = picked.level ? (sectionsByLevel[picked.level] || []) : [];
  const levelModules = picked.level ? modules.filter(m => m.level_id === picked.level) : [];

  return (
    <div dir="rtl" className="space-y-6 max-w-3xl mx-auto">
      <h2 className="font-bold text-[#1a3a6b] text-lg">البرنامج اليومي للامتحانات</h2>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
        <label className="text-sm font-bold text-gray-700">التاريخ</label>
        <input type="date" value={date} onChange={e => loadDay(e.target.value)}
          className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
      </div>

      {date && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
          <h3 className="font-bold text-gray-700 text-sm">إضافة مجموعة لهذا اليوم</h3>
          <div className="flex flex-wrap gap-2">
            <select value={picked.level} onChange={e => setPicked({ level: e.target.value, section: '', module: '' })}
              className="border border-gray-200 rounded-xl px-2 py-1.5 text-sm flex-1 min-w-[160px]">
              <option value="">المستوى...</option>
              {levels.map(l => <option key={l.id} value={l.id}>{l.name_ar}{l.speciality ? ` — ${l.speciality}` : ''}</option>)}
            </select>
            <select value={picked.section} disabled={!picked.level}
              onChange={e => setPicked(p => ({ ...p, section: Number(e.target.value) }))}
              className="border border-gray-200 rounded-xl px-2 py-1.5 text-sm">
              <option value="">المجموعة...</option>
              {levelSections.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={picked.module} disabled={picked.section === ''} onChange={e => pickModule(e.target.value)}
              className="border border-gray-200 rounded-xl px-2 py-1.5 text-sm flex-1 min-w-[160px]">
              <option value="">المقياس...</option>
              {levelModules.map(m => <option key={m.id} value={m.id}>{m.name_ar}</option>)}
            </select>
          </div>
          {picked.module && (
            <div className="bg-gray-50 rounded-xl p-3 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-gray-600"><Users className="w-3.5 h-3.5" /> مسؤول(و) المقياس (يُعفَون من الحراسة في فترة هذا الامتحان فقط، ويحرسون باقي فترات اليوم):</p>
              {suggested.length ? suggested.map((s: any) => (
                <p key={s.professor_id} className="text-xs text-gray-700">{s.last_name} {s.first_name}</p>
              )) : <p className="text-xs text-amber-600">لم يُعثَر على مسؤول تلقائيا — راجع جدول التوزيع يدويا إن لزم.</p>}
            </div>
          )}
          <button onClick={save} disabled={busy} className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} حفظ في برنامج اليوم
          </button>
          {msg && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{msg}</p>}
        </div>
      )}

      {date && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-2">
          <h3 className="font-bold text-gray-700 text-sm">برنامج {date}</h3>
          {!program.length && <p className="text-xs text-gray-400">لا شيء مُبرمَج بعد لهذا اليوم.</p>}
          {program.map((p: any) => (
            <div key={p.id} className="flex items-center justify-between border-t border-gray-100 pt-2 text-sm">
              <div>
                <p className="font-bold text-gray-800">{p.level_name} — المجموعة {p.section} <span className="text-xs text-gray-400">(فترة {p.period_number ?? '؟'})</span></p>
                <p className="text-xs text-gray-500">{p.module_name || '—'} — مسؤول: {(p.supervisors || []).map((s: any) => `${s.last_name} ${s.first_name}`).join('، ') || '—'}</p>
              </div>
              <button onClick={() => remove(p.level_id, p.section)} className="text-red-500"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
