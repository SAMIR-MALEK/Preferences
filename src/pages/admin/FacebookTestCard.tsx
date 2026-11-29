import { useState } from 'react';
import { callEdgeFunction } from '../../lib/supabase';
import { Send, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

// تجربة النشر في صفحة الكلية على فيسبوك (للمشرف العام فقط في هذه المرحلة)
export default function FacebookTestCard() {
  const [text, setText] = useState('تجربة النشر من المنصة البيداغوجية');
  const [hidden, setHidden] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState<{ id: string; published: boolean } | null>(null);
  const [err, setErr] = useState('');

  async function publish() {
    setBusy(true); setErr(''); setOk(null);
    try {
      const r = await callEdgeFunction('fb-publish', { message: text, published: !hidden });
      setOk({ id: r.id, published: r.published });
      setConfirm(false);
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  const postUrl = ok ? `https://www.facebook.com/${ok.id}` : '';

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 space-y-3">
      <h3 className="font-bold text-gray-800 font-display text-sm flex items-center gap-2">
        <span className="w-6 h-6 rounded-md bg-[#1877F2] text-white text-xs font-bold flex items-center justify-center">f</span>
        النشر في صفحة الكلية — تجربة
      </h3>
      <textarea value={text} onChange={e => { setText(e.target.value); setConfirm(false); }} rows={4} maxLength={5000}
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30" />
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={hidden} onChange={e => { setHidden(e.target.checked); setConfirm(false); }} />
        منشور مخفي (للتجربة: لا يراه المتابعون ولا يصلهم إشعار)
      </label>

      {!confirm ? (
        <button onClick={() => setConfirm(true)} disabled={busy || !text.trim()}
          className="flex items-center gap-2 bg-[#1877F2] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          <Send className="w-4 h-4" /> نشر
        </button>
      ) : (
        <div className={`rounded-xl p-3 border space-y-2 ${hidden ? 'bg-gray-50 border-gray-200' : 'bg-amber-50 border-amber-300'}`}>
          <p className="text-sm font-semibold text-gray-800">
            {hidden ? 'سيُنشر مخفيا في صفحة الكلية. تأكيد؟' : 'سيُنشر علنا في صفحة الكلية ويراه كل المتابعين. تأكيد؟'}
          </p>
          <div className="flex gap-2">
            <button onClick={publish} disabled={busy}
              className="flex items-center gap-1.5 bg-[#1877F2] text-white px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} تأكيد النشر
            </button>
            <button onClick={() => setConfirm(false)} disabled={busy} className="px-4 py-2 rounded-lg text-sm border border-gray-300 bg-white text-gray-600">تراجع</button>
          </div>
        </div>
      )}

      {ok && (
        <div className="flex items-start gap-2 bg-green-50 border border-green-200 text-green-800 rounded-xl px-3 py-2.5 text-sm">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <div>
            <p className="font-bold">تم النشر{ok.published ? '' : ' (مخفي)'} — رقم المنشور: <span dir="ltr">{ok.id}</span></p>
            {ok.published && <a href={postUrl} target="_blank" rel="noreferrer" className="underline">فتح المنشور في فيسبوك</a>}
          </div>
        </div>
      )}
      {err && (
        <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl px-3 py-2.5 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0" /><span>{err}</span>
        </div>
      )}
    </div>
  );
}
