import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { studentRpc } from '../lib/studentRpc';
import { fmtDay } from '../lib/attendance';
import { Ban, ChevronDown, ChevronUp, Upload, Send, CheckCircle2, XCircle, Clock, FileText } from 'lucide-react';

// فضاء الطالب — الإقصاء والطعن: يظهر أعلى الفضاء أول ما يدخل الطالب المقصى.
// طعن واحد لكل مقياس، كتابةً مع وثيقة اختيارية، خلال المدة التي تحددها الإدارة. القرار لرئيس القسم ونهائي.
const MAX_FILE_MB = 5;
const MIN_TEXT = 20, MAX_TEXT = 3000;

type Appeal = { status: 'pending' | 'accepted' | 'rejected'; text: string; file_url: string | null; reason: string | null; decided_at: string | null; created_at: string };
type Item = { module_id: string; module: string | null; confirmed_at: string | null; absences: number; dates: string[]; appeal: Appeal | null };
type Info = { start: string | null; end: string | null; open_now: boolean; items: Item[]; accepted: { module: string; reason: string | null; decided_at: string }[] };

const fmtDT = (d?: string | null) => d ? new Date(d).toLocaleString('ar-DZ', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function StudentExclusions({ student }: { student: { id: string } }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [open, setOpen] = useState(true);
  const [form, setForm] = useState<string | null>(null);      // module_id
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const { data } = await studentRpc('student_exclusion_info', {});
    if (data) setInfo(data);
  }
  useEffect(() => { load(); }, [student.id]);

  if (!info || (!info.items.length && !info.accepted.length)) return null;

  const before = !!info.start && new Date() < new Date(info.start);
  const after = !!info.end && new Date() > new Date(info.end);
  const pendingCount = info.items.filter(i => !i.appeal).length;

  async function submit(moduleId: string) {
    setMsg(null);
    const t = text.trim();
    if (t.length < MIN_TEXT) { setMsg({ ok: false, text: `اكتب نص الطعن (${MIN_TEXT} حرفا على الأقل)` }); return; }
    if (t.length > MAX_TEXT) { setMsg({ ok: false, text: `نص الطعن طويل جدا (${MAX_TEXT} حرف على الأكثر)` }); return; }
    if (file && file.size > MAX_FILE_MB * 1024 * 1024) { setMsg({ ok: false, text: `حجم الوثيقة يجب ألا يتجاوز ${MAX_FILE_MB} ميغابايت` }); return; }
    setBusy(true);
    try {
      let url: string | null = null;
      if (file) {
        const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `justifications/appeals/${student.id}/${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${ext}`;
        const { error: upErr } = await supabase.storage.from('attachments').upload(path, file);
        if (upErr) throw new Error('تعذّر رفع الوثيقة: ' + upErr.message);
        url = supabase.storage.from('attachments').getPublicUrl(path).data.publicUrl;
      }
      const { error } = await studentRpc('student_appeal_submit', { p_module: moduleId, p_text: t, p_file_url: url });
      if (error) throw new Error(error.message);
      setMsg({ ok: true, text: 'تم إيداع طعنك. سيظهر هنا قرار رئيس القسم، ويصلك بالبريد إن كان بريدك مسجلا.' });
      setForm(null); setText(''); setFile(null);
      await load();
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'حدث خطأ أثناء الإيداع' });
    }
    setBusy(false);
  }

  return (
    <div className="border-b-4 border-red-600 bg-red-50">
      <button onClick={() => setOpen(v => !v)} className="w-full flex items-center gap-3 px-4 py-4 text-right">
        <Ban className="w-7 h-7 text-red-600 shrink-0" />
        <span className="flex-1">
          {info.items.length > 0 ? (
            <>
              <span className="block text-base font-extrabold text-red-700">أنت مقصى من {info.items.length === 1 ? 'مقياس واحد' : info.items.length === 2 ? 'مقياسين' : `${info.items.length} مقاييس`}</span>
              <span className="block text-xs text-red-600 mt-0.5">
                {info.open_now
                  ? `الطعون مفتوحة حتى ${fmtDT(info.end)}${pendingCount ? ' — اضغط للاطلاع والطعن' : ''}`
                  : before ? `تفتح الطعون يوم ${fmtDT(info.start)}`
                  : after ? `انتهت مدة الطعون يوم ${fmtDT(info.end)}`
                  : 'لم تُحدد مدة الطعون بعد'}
              </span>
            </>
          ) : (
            <span className="block text-base font-extrabold text-green-700">قُبل طعنك وأُلغي إقصاؤك</span>
          )}
        </span>
        {open ? <ChevronUp className="w-5 h-5 text-red-600" /> : <ChevronDown className="w-5 h-5 text-red-600" />}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3">
          {msg && (
            <div className={`rounded-xl px-4 py-3 text-sm border ${msg.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-white border-red-200 text-red-700'}`}>{msg.text}</div>
          )}

          {info.items.map(it => {
            const ap = it.appeal;
            return (
              <div key={it.module_id} className="bg-white border border-red-200 rounded-2xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-gray-900">{it.module || '—'}</p>
                    <p className="text-xs text-gray-500 mt-0.5">ثُبّت الإقصاء يوم {fmtDay(it.confirmed_at)}</p>
                  </div>
                  <span className="shrink-0 text-xs font-bold px-2.5 py-1 rounded-full bg-red-600 text-white">مقصى</span>
                </div>
                <p className="text-xs text-gray-700 mt-3">
                  عدد الغيابات: <b className="text-red-700">{it.absences}</b>
                  <span className="text-gray-400"> — حد الإقصاء 5 غيابات</span>
                </p>
                {it.dates.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {it.dates.map((d, i) => <span key={i} className="text-[11px] px-2 py-0.5 rounded-lg bg-gray-50 border border-gray-200 text-gray-700">{fmtDay(d)}</span>)}
                  </div>
                )}
                <p className="text-xs font-bold text-red-700 mt-3">لا يحق لك اجتياز امتحان هذا المقياس ما لم يُقبل طعنك.</p>

                {/* الطعن */}
                {ap ? (
                  <div className="mt-3 border-t border-gray-100 pt-3 space-y-2">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      {ap.status === 'pending' && <><Clock className="w-4 h-4 text-amber-600" /><span className="text-amber-700">طعنك قيد الدراسة لدى رئيس القسم</span></>}
                      {ap.status === 'rejected' && <><XCircle className="w-4 h-4 text-red-600" /><span className="text-red-700">رُفض طعنك — القرار نهائي</span></>}
                    </div>
                    {ap.status === 'rejected' && ap.reason && <p className="text-xs text-gray-700 bg-gray-50 rounded-lg px-3 py-2">سبب الرفض: {ap.reason}</p>}
                    <p className="text-[11px] text-gray-400">أودعته يوم {fmtDT(ap.created_at)}{ap.file_url ? ' — مع وثيقة' : ''}{ap.decided_at ? ` · القرار يوم ${fmtDT(ap.decided_at)}` : ''}</p>
                  </div>
                ) : info.open_now ? (
                  form === it.module_id ? (
                    <div className="mt-3 border-t border-gray-100 pt-3 space-y-3">
                      <p className="text-xs text-gray-500 leading-relaxed">اكتب طعنك بوضوح، ويمكنك إرفاق وثيقة تدعمه. لا يُقبل إلا طعن واحد في هذا المقياس، ولا يمكن تعديله بعد الإيداع.</p>
                      <textarea value={text} onChange={e => setText(e.target.value)} rows={5} maxLength={MAX_TEXT}
                        placeholder="نص الطعن…" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#1a3a6b]" />
                      <p className="text-[11px] text-gray-400 -mt-2">{text.trim().length} / {MAX_TEXT}</p>
                      <label className="flex items-center gap-2 border border-dashed border-gray-300 rounded-xl px-3 py-2.5 text-xs text-gray-600 cursor-pointer">
                        <Upload className="w-4 h-4 shrink-0" />
                        <span className="truncate">{file ? file.name : `وثيقة (اختيارية) — PDF أو صورة، ${MAX_FILE_MB} ميغابايت على الأكثر`}</span>
                        <input type="file" accept=".pdf,image/*" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} />
                      </label>
                      <div className="flex gap-2">
                        <button onClick={() => submit(it.module_id)} disabled={busy}
                          className="flex-1 flex items-center justify-center gap-2 bg-red-700 hover:bg-red-800 text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-50">
                          <Send className="w-4 h-4" /> {busy ? 'جارٍ الإيداع…' : 'إيداع الطعن'}
                        </button>
                        <button onClick={() => { setForm(null); setText(''); setFile(null); setMsg(null); }} disabled={busy}
                          className="px-4 py-2.5 rounded-xl text-sm border border-gray-200 text-gray-600">إلغاء</button>
                      </div>
                    </div>
                  ) : (
                    <button onClick={() => { setForm(it.module_id); setText(''); setFile(null); setMsg(null); }}
                      className="mt-3 w-full flex items-center justify-center gap-2 bg-red-700 hover:bg-red-800 text-white py-2.5 rounded-xl text-sm font-bold">
                      <FileText className="w-4 h-4" /> تقديم طعن
                    </button>
                  )
                ) : (
                  <p className="mt-3 text-xs text-gray-500 border-t border-gray-100 pt-3">
                    {before ? `يمكنك الطعن ابتداء من ${fmtDT(info.start)}` : after ? 'انتهت مدة الطعون.' : 'لم تُحدد مدة الطعون بعد.'}
                  </p>
                )}
              </div>
            );
          })}

          {info.accepted.map((a, i) => (
            <div key={i} className="bg-white border border-green-200 rounded-2xl p-4 flex items-start gap-2">
              <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-gray-900">{a.module}</p>
                <p className="text-xs text-green-700 mt-0.5">قُبل طعنك وأُلغي إقصاؤك، ويحق لك اجتياز امتحان هذا المقياس.</p>
                {a.reason && <p className="text-xs text-gray-600 mt-1">ملاحظة رئيس القسم: {a.reason}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
