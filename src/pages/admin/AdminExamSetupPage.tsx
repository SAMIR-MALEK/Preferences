import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, Save, AlertTriangle, Shuffle, ChevronDown } from 'lucide-react';

// الإعداد التأسيسي لامتحانات السداسي الأول: فترة ثابتة لكل مستوى، وقاعات
// ثابتة لكل (مستوى+مجموعة) طوال فترة الامتحانات كاملة.
type Level = { id: string; name_ar: string; speciality: string | null; department: string; display_order: number };
type Room = { id: string; name: string; type: string; capacity: number; exam_capacity: number | null };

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
  const [roster, setRoster] = useState<any[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);

  async function load() {
    setLoading(true);
    const [lvR, rmR, lpR, esrR] = await Promise.all([
      supabase.from('levels').select('id,name_ar,speciality,department,display_order').eq('is_active', true).order('display_order'),
      supabase.from('rooms').select('id,name,type,capacity,exam_capacity').eq('is_active', true).order('name'),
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
      const results = await Promise.all(lv.map((l: any) => supabase.rpc('exam_level_sections', { p_level: l.id })));
      const rpcErr = results.find(r => r.error);
      if (rpcErr?.error) setMsg(m => (m ? m + ' | ' : '') + 'خطأ في exam_level_sections: ' + rpcErr.error!.message);
      const sbl: Record<string, any[]> = {};
      lv.forEach((l: any, i: number) => { sbl[l.id] = results[i].data || []; });
      setSectionsByLevel(sbl);
    }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function savePeriod(levelId: string, period: number) {
    setSavingKey('period:' + levelId); setMsg(null);
    const { error } = await supabase.from('exam_level_period').upsert({ level_id: levelId, period_number: period }, { onConflict: 'level_id' });
    setMsg(error ? error.message : null);
    setPeriods(p => ({ ...p, [levelId]: period }));
    setSavingKey(null);
  }

  // قاعة مُسنَدة مسبقا لمجموعة أخرى (في أي مستوى)؟
  function roomTakenBy(roomId: string, exceptKey: string): string | null {
    for (const [k, ids] of Object.entries(roomAssign)) {
      if (k !== exceptKey && ids.includes(roomId)) return k;
    }
    return null;
  }

  async function toggleRoom(levelId: string, section: number, roomId: string) {
    const key = `${levelId}:${section}`;
    const current = roomAssign[key] || [];
    const taken = roomTakenBy(roomId, key);
    if (!current.includes(roomId) && taken) {
      setMsg(`هذه القاعة مخصَّصة أصلا لمجموعة أخرى (${taken}). قاعة واحدة لا يمكن أن تُشارَك.`);
      return;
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
      <h2 className="font-bold text-[#1a3a6b] text-lg">تسيير الامتحانات — الإعداد التأسيسي</h2>
      {msg && <p className="flex items-center gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"><AlertTriangle className="w-4 h-4 shrink-0" />{msg}</p>}

      {levels.map(level => {
        const sections = sectionsByLevel[level.id] || [];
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
                  <button key={p} onClick={() => savePeriod(level.id, p)} disabled={savingKey === 'period:' + level.id}
                    className={`w-8 h-8 rounded-lg text-sm font-bold ${period === p ? 'bg-[#1a3a6b] text-white' : 'border border-gray-200 text-gray-500'}`}>
                    {p}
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
              const short = totalCap < s.student_count;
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
                      const takenElsewhere = !on && roomTakenBy(r.id, key);
                      return (
                        <button key={r.id} onClick={() => toggleRoom(level.id, s.section, r.id)}
                          disabled={savingKey === 'rooms:' + key || !!takenElsewhere}
                          title={takenElsewhere ? `مخصَّصة لمجموعة أخرى` : ''}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                            on ? 'bg-[#c9a227] text-white border-[#c9a227]'
                               : takenElsewhere ? 'bg-gray-50 text-gray-300 border-gray-100 cursor-not-allowed'
                               : 'border-gray-200 text-gray-600'}`}>
                          {r.name} ({r.type}·{r.exam_capacity ?? '—'})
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
