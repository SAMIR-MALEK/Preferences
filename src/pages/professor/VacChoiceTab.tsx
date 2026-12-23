import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { fmtDay } from '../../lib/attendance';
import { periodTime } from '../../lib/examPeriods';

// اختيار المؤقت لحصص الحراسة: 12 حصة على الأقل، التزام يُراعى في تكليف السداسي الثاني.
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const dayName = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return DAYS[new Date(y, m - 1, d).getDay()]; };

export default function VacChoiceTab({ onDone }: { onDone?: () => void }) {
  const [info, setInfo] = useState<any>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function apply(data: any) {
    setInfo(data);
    setSel(new Set((data?.chosen || []).map((c: any) => `${c.date}|${c.period}`)));
  }
  useEffect(() => { supabase.rpc('exam_vac_choice_get').then(({ data }) => apply(data)); }, []);

  if (!info) return <p className="text-sm text-gray-400 text-center py-8">جارٍ التحميل…</p>;
  if (!info.eligible) return <p className="text-sm text-gray-400 text-center py-8">هذا الفضاء للأساتذة المؤقتين.</p>;

  const min = info.min || 12;
  const n = sel.size;
  const open = !!info.open;
  const toggle = (k: string) => { if (!open) return; setSel(prev => { const s = new Set(prev); s.has(k) ? s.delete(k) : s.add(k); return s; }); setMsg(null); };

  async function submit() {
    setBusy(true); setMsg(null);
    const slots = [...sel].map(k => { const [date, period] = k.split('|'); return { date, period: Number(period) }; });
    const { data, error } = await supabase.rpc('exam_vac_choice_submit', { p_slots: slots });
    if (error) setMsg({ ok: false, text: error.message });
    else { apply(data); setMsg({ ok: true, text: `سُجّل اختيارك: ${slots.length} حصة.` }); onDone?.(); }
    setBusy(false);
  }

  return (
    <div dir="rtl" className="space-y-3 max-w-3xl mx-auto">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-1">
        <p className="font-bold text-[#1a3a6b]">اختيار حصص الحراسة — امتحانات السداسي الأول</p>
        <p className="text-xs text-gray-600 leading-relaxed">اختر <b>{min} حصة على الأقل</b>، موزعة كما تشاء على أيام الامتحانات. اختيارك التزام بالحضور، ويُراعى في التكليف بالسداسي الثاني.</p>
        {info.deadline && <p className="text-xs text-gray-500">آخر أجل: {new Date(info.deadline).toLocaleString('ar-DZ', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>}
        {info.submitted_at && <p className="text-xs text-green-700 font-bold">أرسلت اختيارك يوم {fmtDay(info.submitted_at)}{open ? ' — يمكنك تعديله قبل الأجل' : ''}</p>}
        {!open && <p className="text-xs text-amber-700 font-bold">الاختيار مغلق.</p>}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-50">
        {(info.days || []).map((d: { date: string; periods: number[] }) => {
          const all = d.periods.every(p => sel.has(`${d.date}|${p}`));
          return (
            <div key={d.date} className="px-4 py-2.5 flex items-center gap-3 flex-wrap">
              <div className="w-28 shrink-0"><p className="text-sm font-bold text-gray-800">{dayName(d.date)}</p><p className="text-xs text-gray-500">{fmtDay(d.date)}</p></div>
              <div className="flex gap-1.5 flex-wrap flex-1">
                {d.periods.map(p => {
                  const k = `${d.date}|${p}`, on = sel.has(k);
                  return (
                    <button key={p} onClick={() => toggle(k)} disabled={!open}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${on ? 'bg-[#c9a227] border-[#c9a227] text-white' : 'bg-white border-gray-200 text-gray-600'} disabled:opacity-60`}>
                      الفترة {p}<span className="block font-normal text-[10px]" dir="ltr">{periodTime(p)}</span>
                    </button>
                  );
                })}
              </div>
              {open && d.periods.length > 1 && (
                <button onClick={() => setSel(prev => { const s = new Set(prev); d.periods.forEach(p => all ? s.delete(`${d.date}|${p}`) : s.add(`${d.date}|${p}`)); return s; })}
                  className="text-[11px] text-[#1a3a6b] underline">{all ? 'إلغاء اليوم' : 'اليوم كله'}</button>
              )}
            </div>
          );
        })}
      </div>

      <div className="sticky bottom-2 bg-white rounded-2xl border border-gray-200 shadow-lg p-3 flex items-center gap-3 flex-wrap">
        <p className={`text-sm font-bold ${n >= min ? 'text-green-700' : 'text-amber-700'}`}>اخترت {n} من {min} على الأقل</p>
        {open && <button onClick={submit} disabled={busy || n < min} className="mr-auto bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">{info.submitted_at ? 'تحديث اختياري' : 'إرسال اختياري'}</button>}
        {msg && <p className={`w-full text-xs ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
