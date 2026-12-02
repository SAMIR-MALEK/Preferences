import { useEffect, useState } from 'react';
import { callEdgeFunction } from '../../lib/supabase';
import { Send, Loader2, X, AlertCircle } from 'lucide-react';

// نشر حصة (تعويضية، إضافية، تجمع، عن بعد) في صفحة الكلية: نص جاهز قابل للتعديل + ملاحظة اختيارية + تأكيد

export const PLATFORM_URL = 'https://preferences-ei8e-one.vercel.app/student';
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const pad = (n: any) => (n == null ? '' : String(n).padStart(2, '0'));

const TAG: Record<string, string> = { 'تعويضية': '#حصة_تعويضية', 'إضافية': '#حصة_إضافية', 'تجمع': '#تجمع' };
// الروابط تُكتب دون https:// — فيسبوك يجعلها قابلة للضغط ولا يحسبها من حد Meta One (منشوران بروابط في الشهر)
const bare = (u: string) => String(u || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
const FOOTER = ['ـــــــــــــــ', 'لمتابعة توقيتك وغياباتك وكل جديد: فضاء الطالب', `🔗 ${bare(PLATFORM_URL)}`];
// «15» أو «قاعة 15» ← «بالقاعة 15»؛ غير ذلك يُكتب الاسم كما هو بالباء: «بقاعة المحاضرات 04»، «بالمدرج 1»
export function roomPhrase(name: any): string {
  const raw = String(name || '').trim();
  if (!raw) return '';
  const m = raw.match(/^(?:(?:ال)?قاعة\s*)?(\d+)$/);
  return m ? `بالقاعة ${m[1]}` : `ب${raw}`;
}
const isLecture = (t: any) => t === 'محاضرة' || t === 'lecture';
const dayTxt = (d: Date) => `${DAY_AR[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

// «المستوى — المجموعة 01 — الفوج 03»، أو للتجمع: «المستوى — الأفواج 03، 04» / «المجموعات 01، 02»
function whoLine(a: any, groups?: any[] | null): string {
  const lvl = a.level?.name_ar || a.level || '';
  const lecture = isLecture(a.teaching_type);
  if (groups && groups.length) {
    if (lecture) {
      const xs = groups.map(g => pad(g.section));
      return `${lvl} — ${xs.length > 1 ? 'المجموعات' : 'المجموعة'} ${xs.join('، ')}`;
    }
    const secs = new Set(groups.map(g => g.section));
    const xs = groups.map(g => pad(g.group));
    return secs.size === 1
      ? `${lvl} — المجموعة ${pad(groups[0].section)} — ${xs.length > 1 ? 'الأفواج' : 'الفوج'} ${xs.join('، ')}`
      : `${lvl} — ${xs.length > 1 ? 'الأفواج' : 'الفوج'} ${xs.join('، ')}`;
  }
  return lecture ? `${lvl} — المجموعة ${pad(a.section_number)}` : `${lvl} — المجموعة ${pad(a.section_number)} — الفوج ${pad(a.group_number)}`;
}

export function buildMakeupPost(req: any, note: string): string {
  const a = req.assignment || {};
  const d = req.requested_date ? new Date(req.requested_date + 'T12:00:00') : null;
  const time = `${req.time_slot?.start_time?.slice(0, 5) || ''} – ${req.time_slot?.end_time?.slice(0, 5) || ''}`;
  const room = roomPhrase(req.room?.name);
  const lines = [
    `إعلان — ${TAG[req.kind] || TAG['تعويضية']}`,
    whoLine(a, req.kind === 'تجمع' ? req.group_list : null),
    `المقياس: ${a.module?.name_ar || ''} (${isLecture(a.teaching_type) ? 'محاضرة' : 'أعمال موجهة'})`,
    `الأستاذ(ة): ${req.professor?.last_name || ''} ${req.professor?.first_name || ''}`.trim(),
    `📅 ${d ? dayTxt(d) : ''} — على الساعة ${time}${room ? ` — ${room}` : ''}`,
  ];
  if (note.trim()) lines.push(note.trim());
  return [...lines, ...FOOTER].join('\n');
}

// الحصة عن بعد: يُكتب الرابط (فيسبوك يجعله قابلا للضغط)
export function buildRemotePost(rs: any, note: string): string {
  const d = new Date(rs.starts_at);
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Algiers' });
  const local = new Date(d.toLocaleString('en-US', { timeZone: 'Africa/Algiers' }));
  const lines = [
    'إعلان — #حصة_عن_بعد',
    whoLine({ level: rs.level, teaching_type: rs.teaching_type, section_number: rs.section_number, group_number: rs.group_number }),
    `المقياس: ${rs.module || ''}`,
    `الأستاذ(ة): ${rs.professor || ''}`,
    `📅 ${dayTxt(local)} — على الساعة ${hm}`,
    rs.link ? `🔗 رابط الحصة: ${bare(rs.link)}` : 'رابط الحصة متاح في فضاء الطالب',
  ];
  if (note.trim()) lines.push(note.trim());
  return [...lines, ...FOOTER].join('\n');
}

export default function MakeupFbModal({ req, remote, onClose, onDone }: { req: any; remote?: boolean; onClose: () => void; onDone: () => void }) {
  const build = (n: string) => (remote ? buildRemotePost(req, n) : buildMakeupPost(req, n));
  const [note, setNote] = useState('');
  const [text, setText] = useState(() => build(''));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setText(build(note)); }, [note]);  // eslint-disable-line

  async function publish() {
    setBusy(true); setErr('');
    try {
      await callEdgeFunction('fb-publish', remote
        ? { message: text, remote_id: req.id, published: true }
        : { message: text, makeup_id: req.id, published: true });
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
