import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { fmtDay } from '../../lib/attendance';
import { Loader2, FileText, Check, X } from 'lucide-react';

// الطعون في الإقصاء المحالة إلى أستاذ الأعمال الموجهة: يتحقق من الغيابات ويبدي رأيه (استشاري — القرار لرئيس القسم)
export type RefAppeal = {
  id: string; last_name: string; first_name: string; mat: string; level: string; section: number; groupe: number | null; module: string | null;
  absences: number | null; dates: string[]; text: string; file_url: string | null; note: string | null; referred_by: string | null;
  referred_at: string; deadline: string | null; status: 'pending' | 'accepted' | 'rejected';
  answer: 'waive' | 'keep' | null; reason: string | null; prof_absences: number | null; answered_at: string | null;
};
const fmtDT = (d?: string | null) => d ? new Date(d).toLocaleString('ar-DZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function ProfAppealsTab({ onChanged }: { onChanged?: () => void }) {
  const [rows, setRows] = useState<RefAppeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, { answer: 'waive' | 'keep' | ''; reason: string; abs: string }>>({});

  async function load() {
    setLoading(true);
    const { data, error } = await supabase.rpc('exam_my_referred_appeals');
    if (error) setErr(error.message);
    setRows(data || []); setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function send(r: RefAppeal) {
    const f = form[r.id] || { answer: '', reason: '', abs: '' };
    setErr(null);
    if (!f.answer) { setErr('اختر رأيك: إلغاء الإقصاء أو رفض الطعن'); return; }
    if (!f.reason.trim()) { setErr('اكتب التعليل'); return; }
    const abs = f.abs.trim() === '' ? null : Number(f.abs);
    if (abs != null && (!Number.isInteger(abs) || abs < 0)) { setErr('عدد الغيابات غير صحيح'); return; }
    setBusy(r.id);
    const { error } = await supabase.rpc('exam_appeal_prof_answer', { p_appeal: r.id, p_answer: f.answer, p_reason: f.reason.trim(), p_absences: abs });
    if (error) setErr(error.message); else { await load(); onChanged?.(); }
    setBusy(null);
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  return (
    <div dir="rtl" className="space-y-3 max-w-3xl mx-auto">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
        <p className="font-bold text-[#1a3a6b]">الطعون في الإقصاء المحالة إليّ</p>
        <p className="text-xs text-gray-500 mt-0.5">أحالها رئيس القسم إليكم بصفتكم أستاذ الأعمال الموجهة. تحققوا من الغيابات المسجلة وأبدوا رأيكم — القرار النهائي لرئيس القسم.</p>
      </div>
      {err && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}
      {!rows.length && <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">لا طعون محالة إليكم.</p>}
      {rows.map(r => {
        const f = form[r.id] || { answer: '', reason: '', abs: '' };
        const set = (p: Partial<typeof f>) => setForm(m => ({ ...m, [r.id]: { ...f, ...p } }));
        const late = r.deadline && new Date(r.deadline) < new Date();
        return (
          <div key={r.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-2">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <p className="text-sm font-bold text-gray-900">{r.last_name} {r.first_name} <span className="text-xs font-normal text-gray-500" dir="ltr">{r.mat}</span></p>
                <p className="text-xs text-gray-600">{r.level} — المجموعة {r.section}{r.groupe ? ` / الفوج ${r.groupe}` : ''} — المقياس: <b>{r.module}</b></p>
              </div>
              {!r.answer && r.status === 'pending' && <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${late ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>{late ? 'انتهت المهلة' : `الرد قبل ${fmtDT(r.deadline)}`}</span>}
            </div>
            <p className="text-xs text-gray-700">الغيابات المسجلة: <b className="text-red-700">{r.absences ?? r.dates.length}</b>
              {r.dates.length > 0 && <span className="text-gray-500"> — {r.dates.map(d => fmtDay(String(d).slice(0, 10))).join('، ')}</span>}</p>
            <p className="text-sm text-gray-800 whitespace-pre-wrap bg-gray-50 rounded-xl px-3 py-2 leading-relaxed">{r.text}</p>
            {r.file_url && <a href={r.file_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-[#1a3a6b] font-bold underline"><FileText className="w-3.5 h-3.5" />وثيقة الطالب</a>}
            {r.note && <p className="text-xs bg-blue-50 border border-blue-100 rounded-xl px-3 py-2">ملاحظة رئيس القسم{r.referred_by ? ` (${r.referred_by})` : ''}: {r.note}</p>}

            {r.answer ? (
              <div className={`rounded-xl px-3 py-2 text-xs border ${r.answer === 'waive' ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
                <p className="font-bold">{r.answer === 'waive' ? '✅ اقترحتم إلغاء الإقصاء' : '❌ رفضتم الطعن'} — {fmtDT(r.answered_at)}</p>
                <p className="whitespace-pre-wrap">{r.reason}</p>
                {r.prof_absences != null && <p>العدد الصحيح للغيابات: <b>{r.prof_absences}</b></p>}
                <p className="text-gray-500 mt-1">{r.status === 'pending' ? 'بانتظار قرار رئيس القسم' : r.status === 'accepted' ? 'قرار رئيس القسم: قُبل الطعن' : 'قرار رئيس القسم: رُفض الطعن'}</p>
              </div>
            ) : r.status !== 'pending' ? (
              <p className="text-xs text-gray-500">بتّ رئيس القسم في هذا الطعن.</p>
            ) : (
              <div className="space-y-2 border-t border-gray-100 pt-2">
                <div className="flex gap-2 flex-wrap">
                  <button onClick={() => set({ answer: 'waive' })} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border ${f.answer === 'waive' ? 'bg-green-700 text-white border-green-700' : 'bg-white border-green-300 text-green-800'}`}><Check className="w-3.5 h-3.5" />أقترح إلغاء الإقصاء</button>
                  <button onClick={() => set({ answer: 'keep' })} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border ${f.answer === 'keep' ? 'bg-red-700 text-white border-red-700' : 'bg-white border-red-300 text-red-700'}`}><X className="w-3.5 h-3.5" />أرفض الطعن</button>
                </div>
                <textarea value={f.reason} onChange={e => set({ reason: e.target.value })} rows={3}
                  placeholder="التعليل: مثلا «تحققت من سجل الحضور: غاب حصتين فقط، والخطأ في التسجيل» أو «الغيابات صحيحة»"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs" />
                <label className="flex items-center gap-2 text-xs text-gray-700">العدد الصحيح للغيابات (إن وُجد خطأ مادي)
                  <input value={f.abs} onChange={e => set({ abs: e.target.value })} inputMode="numeric" className="w-16 border border-gray-200 rounded-lg px-2 py-1 text-xs" placeholder="—" /></label>
                <button onClick={() => send(r)} disabled={busy === r.id} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-4 py-2 rounded-lg text-xs font-bold disabled:opacity-50">
                  {busy === r.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}إرسال الرأي إلى رئيس القسم</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
