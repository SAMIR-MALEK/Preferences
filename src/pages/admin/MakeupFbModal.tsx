import { useEffect, useState } from 'react';
import { callEdgeFunction } from '../../lib/supabase';
import { Send, Loader2, X, AlertCircle } from 'lucide-react';

// نشر حصة تعويضية مقبولة في صفحة الكلية: نص جاهز قابل للتعديل + ملاحظة اختيارية + تأكيد

export const PLATFORM_URL = 'https://preferences-ei8e-one.vercel.app';
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const pad = (n: any) => (n == null ? '' : String(n).padStart(2, '0'));

export function buildMakeupPost(req: any, note: string): string {
  const a = req.assignment || {};
  const lecture = a.teaching_type === 'محاضرة' || a.teaching_type === 'lecture';
  const d = req.requested_date ? new Date(req.requested_date + 'T12:00:00') : null;
  const dateTxt = d ? `${DAY_AR[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : '';
  const time = `${req.time_slot?.start_time?.slice(0, 5) || ''} – ${req.time_slot?.end_time?.slice(0, 5) || ''}`;
  const who = lecture
    ? `${a.level?.name_ar || ''} — المجموعة ${pad(a.section_number)}`
    : `${a.level?.name_ar || ''} — المجموعة ${pad(a.section_number)} — الفوج ${pad(a.group_number)}`;
  // «القاعة 15» أو «15» ← «بالقاعة 15»
  const roomRaw = String(req.room?.name || '').trim().replace(/^(ال)?قاعة\s*/, '');
  const lines = [
    'إعلان — #حصة_تعويضية',
    `المقياس: ${a.module?.name_ar || ''} (${lecture ? 'محاضرة' : 'أعمال موجهة'})`,
    `الأستاذ: ${req.professor?.last_name || ''} ${req.professor?.first_name || ''}`.trim(),
    who,
    `📅 ${dateTxt} — على الساعة ${time} — بالقاعة ${roomRaw}`,
  ];
  if (note.trim()) lines.push(note.trim());
  lines.push('ـــــــــــــــ', 'لمتابعة توقيتك وغياباتك وكل جديد: فضاء الطالب', `🔗 ${PLATFORM_URL}`);
  return lines.join('\n');
}

export default function MakeupFbModal({ req, onClose, onDone }: { req: any; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [text, setText] = useState(() => buildMakeupPost(req, ''));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setText(buildMakeupPost(req, note)); }, [note]);  // eslint-disable-line

  async function publish() {
    setBusy(true); setErr('');
    try {
      await callEdgeFunction('fb-publish', { message: text, makeup_id: req.id, published: true });
      onDone();
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !busy && onClose()}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92vh] flex flex-col" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
          <p className="font-bold text-sm flex items-center gap-2">
            <span className="w-6 h-6 rounded-md bg-[#1877F2] text-white text-xs font-bold flex items-center justify-center">f</span>
            نشر في صفحة الكلية
          </p>
          <button onClick={onClose} disabled={busy}><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        <div className="p-5 space-y-3 overflow-y-auto">
          <label className="block text-xs text-gray-500">ملاحظة اختيارية (مثلا: تعويضا عن حصة يوم الخميس 27/11)
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={300}
              className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30" />
          </label>
          <label className="block text-xs text-gray-500">نص المنشور (يمكن تعديله)
            <textarea value={text} onChange={e => setText(e.target.value)} rows={12} maxLength={5000}
              className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30" />
          </label>
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">سيُنشر علنا في صفحة الكلية ويراه كل المتابعين.</p>
          {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}
        </div>
        <div className="px-5 py-3 border-t border-gray-100 flex gap-2">
          <button onClick={publish} disabled={busy || !text.trim()}
            className="flex-1 flex items-center justify-center gap-2 bg-[#1877F2] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} تأكيد النشر
          </button>
          <button onClick={onClose} disabled={busy} className="px-5 rounded-xl text-sm border border-gray-300 text-gray-600">لاحقا</button>
        </div>
      </div>
    </div>
  );
}
