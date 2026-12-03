import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { X, Copy, Check, Printer, Loader2, AlertCircle } from 'lucide-react';

// إظهار حساب Moodle لطالب (لكل المسؤولين) — كل إظهار يُسجَّل

const STUDENT_URL = 'preferences-ei8e-one.vercel.app/student';
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export default function MoodleRevealModal({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    supabase.rpc('ms_reveal', { p_student: studentId }).then(({ data, error }) => {
      if (error) setErr(error.message);
      else if (data?.status !== 'ok') setErr('لا يوجد حساب Moodle لهذا الطالب في المنصة.');
      else setD(data);
    });
  }, [studentId]);

  function copy(text: string, k: string) {
    const done = () => { setCopied(k); setTimeout(() => setCopied(''), 1500); };
    try { navigator.clipboard.writeText(text).then(done, () => {}); } catch { /* */ }
  }

  function print() {
    const w = window.open('', '_blank');
    if (!w || !d) return;
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>حساب Moodle</title><style>
      @page{size:A6 landscape;margin:8mm} body{font-family:'Traditional Arabic','Amiri',Tahoma,serif;font-size:13pt}
      .hd{text-align:center;font-weight:bold;font-size:11pt;line-height:1.5;border-bottom:1px solid #000;padding-bottom:4px;margin-bottom:8px}
      table{width:100%;border-collapse:collapse} td{border:1px solid #000;padding:6px 8px} td.l{width:38%;background:#eee;font-weight:bold}
      .v{font-family:Consolas,monospace;font-size:15pt;direction:ltr;text-align:left} .ft{margin-top:8px;font-size:10pt;text-align:center}
    </style></head><body>
      <div class="hd">كلية الحقوق والعلوم السياسية — جامعة برج بوعريريج<br>حساب Moodle وفضاء الطالب</div>
      <table>
        <tr><td class="l">الطالب</td><td>${esc(d.name)}</td></tr>
        <tr><td class="l">المستوى</td><td>${esc(d.specialite)}${d.groupe ? ` — الفوج ${esc(d.groupe)}` : ''}</td></tr>
        <tr><td class="l">اسم المستخدم</td><td class="v">${esc(d.username)}</td></tr>
        <tr><td class="l">كلمة السر</td><td class="v">${esc(d.password)}</td></tr>
      </table>
      <p class="ft">فضاء الطالب: <b dir="ltr">${STUDENT_URL}</b> — بنفس اسم المستخدم وكلمة السر</p>
      <script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>`);
    w.document.close();
  }

  const Row = ({ label, value, k }: { label: string; value: string; k: string }) => (
    <div>
      <p className="text-xs text-gray-500 mb-1">{label}</p>
      <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3">
        <span className="flex-1 font-mono text-xl font-bold text-gray-900 break-all" dir="ltr">{value}</span>
        <button onClick={() => copy(value, k)} className="flex items-center gap-1 text-xs font-semibold text-[#1a3a6b] bg-white border border-gray-200 rounded-lg px-2.5 py-1.5">
          {copied === k ? <><Check className="w-3.5 h-3.5 text-green-600" />تم</> : <><Copy className="w-3.5 h-3.5" />نسخ</>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center">
          <h3 className="flex-1 font-bold text-gray-800">حساب Moodle</h3>
          <button onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        {!d && !err && <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>}
        {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}
        {d && (
          <>
            <p className="text-sm"><b>{d.name}</b><span className="block text-xs text-gray-500">{d.specialite}{d.groupe ? ` — الفوج ${d.groupe}` : ''}</span></p>
            <Row label="اسم المستخدم" value={d.username || ''} k="u" />
            <Row label="كلمة السر" value={d.password || ''} k="p" />
            <p className="text-xs text-gray-500">يدخل الطالب بهما إلى Moodle وإلى فضاء الطالب: <span dir="ltr" className="font-mono">{STUDENT_URL}</span></p>
            <button onClick={print} className="w-full flex items-center justify-center gap-2 bg-[#1a3a6b] text-white rounded-xl py-2.5 text-sm font-bold">
              <Printer className="w-4 h-4" /> طباعة ورقة للطالب
            </button>
            <p className="text-[11px] text-gray-400 text-center">يُسجَّل هذا الاطلاع باسمك.</p>
          </>
        )}
      </div>
    </div>
  );
}
