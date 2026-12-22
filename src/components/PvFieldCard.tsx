import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Loader2, FileText, Printer, Upload, PauseCircle, PlayCircle } from 'lucide-react';
import { openPvPdf, printPv, uploadFieldPv, fmtSession, loadPvSession } from '../lib/pvPdf';

// المحضر الواحد: مسؤول الميدان يطبعه ويمضيه ويرفعه؛ الإدارة ورئيسا القسمين يطبعون ويطّلعون
export default function PvFieldCard({ onChanged }: { onChanged?: () => void }) {
  const [d, setD] = useState<any>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sess, setSess] = useState<any>(null);
  useEffect(() => { loadPvSession().then(setSess); }, []);

  async function load() {
    const { data, error } = await supabase.rpc('pv_print_data');
    if (error) setMsg({ ok: false, text: error.message }); else setD(data);
  }
  useEffect(() => { load(); }, []);

  if (!d) return msg ? <p className="text-xs text-red-700">{msg.text}</p> : null;
  const specs: any[] = d.specs || [];
  if (!specs.length) return null;
  const sent = specs.filter(s => s.status !== 'draft');
  const waiting = specs.filter(s => s.status === 'submitted');
  const missing = specs.filter(s => s.status === 'draft');
  const canUpload = d.is_field_head && d.field_open;

  async function togglePostponed(val: boolean) {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('pv_set_postponed', { p_val: val });
    if (error) setMsg({ ok: false, text: error.message });
    else setMsg({ ok: true, text: val ? 'عُلِّقت الجلسة، وأُخفي المحضر عن اللجان.' : 'استُؤنفت الجلسة، وعاد المحضر ظاهرا للجان.' });
    await load(); setBusy(false);
  }

  async function confirmUpload() {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const n = await uploadFieldPv(file, waiting.map(s => s.spec_id));
      setMsg({ ok: true, text: n ? `رُفع المحضر، وعُرضت عناوين ${n} تخصصا على اللجنة العلمية.` : 'رُفع المحضر.' });
      setFile(null); await load(); onChanged?.();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
      <h3 className="font-bold text-[#1a3a6b] text-sm">محضر دراسة العناوين — مسؤول الميدان</h3>
      {d.postponed && (
        <p className="text-xs font-bold text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          الجلسة معلَّقة حالياً، والمحضر مخفيّ عن اللجنة العلمية.
        </p>
      )}
      <p className="text-xs text-gray-600">أرسل {sent.length} من {specs.length} تخصصا.</p>
      {missing.length > 0 && (
        <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
          لم يُرسل بعد، ولن يظهر في المحضر: {missing.map(s => s.spec_name).join('، ')}
        </p>
      )}
      <div className="flex gap-2 flex-wrap">
        <button onClick={() => printPv(sent)} disabled={!sent.length}
          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          <Printer className="w-4 h-4" /> طباعة المحضر
        </button>
        {d.pdf_path && (
          <button onClick={() => openPvPdf(d.pdf_path)} className="flex items-center gap-1.5 border border-[#1a3a6b]/30 text-[#1a3a6b] px-4 py-2 rounded-xl text-sm font-bold">
            <FileText className="w-4 h-4" /> المحضر الممضى (PDF)
          </button>
        )}
        {d.is_field_head && (
          <button onClick={() => togglePostponed(!d.postponed)} disabled={busy}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold ${d.postponed ? 'bg-green-700 text-white' : 'border border-red-300 text-red-700'}`}>
            {d.postponed ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
            {d.postponed ? 'استئناف الجلسة' : 'تعليق الجلسة وإخفاء المحضر'}
          </button>
        )}
        {canUpload && (
          <label className="flex items-center gap-1.5 border border-green-700 text-green-800 px-4 py-2 rounded-xl text-sm font-bold cursor-pointer">
            <Upload className="w-4 h-4" /> {d.pdf_path ? 'تغيير المحضر الممضى' : 'رفع المحضر الممضى'}
            <input type="file" accept="application/pdf,.pdf" className="hidden"
              onChange={ev => { setFile(ev.target.files?.[0] || null); setMsg(null); ev.target.value = ''; }} />
          </label>
        )}
      </div>
      {d.is_field_head && <p className="text-[11px] text-gray-500">{d.field_open ? `آخر أجل للرفع: ${fmtSession(sess?.approve_from)}، قبل افتتاح الجلسة.` : 'انتهى أجل رفع المحضر.'}</p>}

      {file && (
        <div className="bg-green-50 border border-green-300 rounded-xl p-3 space-y-2">
          <p className="text-sm text-green-900 break-words">رفع الملف «{file.name}»؟</p>
          {waiting.length > 0 && <p className="text-xs text-green-900 leading-relaxed">تأكد أنه يتضمن: <b>{waiting.map(s => s.spec_name).join('، ')}</b>. تُعرض عناوينها على اللجنة العلمية.</p>}
          <div className="flex gap-2">
            <button onClick={confirmUpload} disabled={busy} className="flex items-center gap-1.5 bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} تأكيد الرفع
            </button>
            <button onClick={() => setFile(null)} disabled={busy} className="px-3 py-2 text-sm text-gray-600">تراجع</button>
          </div>
        </div>
      )}
      {msg && <p className={`text-xs rounded-lg px-3 py-2 ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
    </div>
  );
}
