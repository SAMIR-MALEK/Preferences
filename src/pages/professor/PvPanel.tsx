import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, Send, CheckCircle2, AlertCircle } from 'lucide-react';
import { ThesisTitle } from '../../components/ThesisTitle';
import { PV_STATUS, openPvPdf } from '../../lib/pvPdf';

// قرارات فريق التكوين في عناوين تخصص: مسؤول التخصص يسجّلها ثم يرسلها (دون ملف)

const DEC: Record<string, { label: string; on: string }> = {
  accepted: { label: 'مقبول', on: 'bg-green-600 text-white border-green-600' },
  modified: { label: 'مقبول بتعديل', on: 'bg-amber-500 text-white border-amber-500' },
  rejected: { label: 'مرفوض', on: 'bg-red-600 text-white border-red-600' },
};

export default function PvPanel({ s, open, reload }: { s: any; open: boolean; reload: () => Promise<void> }) {
  const pv = s.pv || { status: 'draft' };
  const editable = s.is_spec_head && pv.status === 'draft' && open;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [edit, setEdit] = useState<Record<string, { d: string; t: string; r: string }>>({});
  const [ask, setAsk] = useState<'' | 'submit' | 'withdraw'>('');

  const titles: any[] = s.titles || [];
  const nMod = titles.filter(t => t.decision === 'modified').length;
  const nRej = titles.filter(t => t.decision === 'rejected').length;

  async function run(key: string, fn: () => Promise<any>, ok = '') {
    setBusy(key); setMsg(null);
    try { await fn(); if (ok) setMsg({ ok: true, text: ok }); await reload(); }
    catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy(''); setAsk('');
  }
  const rpc = async (fn: string, args: any) => { const { error } = await supabase.rpc(fn, args); if (error) throw new Error(error.message); };

  function pick(t: any, d: string) {
    if (d === 'accepted') { setEdit(e => { const x = { ...e }; delete x[t.id]; return x; }); run(t.id, () => rpc('pv_item_set', { p_proposal: t.id, p_decision: 'accepted', p_new_title: null, p_reason: null })); return; }
    setEdit(e => ({ ...e, [t.id]: { d, t: t.new_title || t.title, r: t.reason || '' } }));
  }
  function saveItem(t: any) {
    const x = edit[t.id];
    run(t.id, () => rpc('pv_item_set', { p_proposal: t.id, p_decision: x.d, p_new_title: x.t, p_reason: x.r })
      .then(() => setEdit(e => { const y = { ...e }; delete y[t.id]; return y; })));
  }

  return (
    <div className="space-y-3">
      {/* الحالة */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`text-xs font-bold rounded-full px-3 py-1 ${PV_STATUS[pv.status]?.cls}`}>قرارات التخصص: {PV_STATUS[pv.status]?.label}</span>
        {pv.pdf_path && (
          <button onClick={() => openPvPdf(pv.pdf_path)} className="flex items-center gap-1 text-xs font-bold text-[#1a3a6b] underline">
            المحضر الممضى (PDF)
          </button>
        )}
      </div>
      <p className="text-xs text-gray-500">{titles.length} عنوانا: {titles.length - nMod - nRej} مقبول، {nMod} مقبول بتعديل، {nRej} مرفوض.</p>

      {/* العناوين */}
      <ol className="space-y-2">
        {titles.map((t, i) => {
          const e = edit[t.id];
          const cur = e?.d || t.decision;
          return (
            <li key={t.id} className={`rounded-xl px-3 py-2 border ${cur === 'rejected' ? 'border-red-200 bg-red-50/50' : cur === 'modified' ? 'border-amber-200 bg-amber-50/50' : 'border-gray-100'}`}>
              <div className="flex gap-2 text-sm text-gray-800">
                <span className="text-gray-400 text-xs w-6 shrink-0 pt-0.5">{i + 1}.</span>
                <div className="flex-1 min-w-0">
                  <ThesisTitle t={t.title} className={`leading-relaxed ${t.decision === 'modified' || t.decision === 'rejected' ? 'line-through text-gray-500' : ''}`} />
                  <p className="text-xs text-[#1a3a6b] mt-0.5">أ. {t.prof}</p>
                  {t.decision === 'modified' && !e && <p className="text-sm text-amber-800 mt-1">← {t.new_title}</p>}
                  {t.decision === 'rejected' && !e && <p className="text-xs text-red-700 mt-1">سبب الرفض: {t.reason}</p>}
                </div>
              </div>
              {editable && (
                <div className="mt-2 pr-8 space-y-2">
                  <div className="flex gap-1.5 flex-wrap">
                    {Object.entries(DEC).map(([k, v]) => (
                      <button key={k} onClick={() => pick(t, k)} disabled={busy === t.id}
                        className={`px-3 py-1 rounded-lg text-xs font-bold border ${cur === k ? v.on : 'bg-white text-gray-600 border-gray-200'}`}>{v.label}</button>
                    ))}
                    {busy === t.id && <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
                  </div>
                  {e && (
                    <div className="space-y-1.5">
                      {e.d === 'modified' && (
                        <input value={e.t} onChange={ev => setEdit(x => ({ ...x, [t.id]: { ...e, t: ev.target.value } }))} placeholder="الصيغة الجديدة للعنوان"
                          className="w-full border border-amber-300 rounded-lg px-3 py-1.5 text-sm" />
                      )}
                      <input value={e.r} onChange={ev => setEdit(x => ({ ...x, [t.id]: { ...e, r: ev.target.value } }))}
                        placeholder={e.d === 'rejected' ? 'سبب الرفض (إلزامي)' : 'ملاحظة (اختيارية)'}
                        className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm" />
                      <div className="flex gap-2">
                        <button onClick={() => saveItem(t)} disabled={busy === t.id} className="bg-[#1a3a6b] text-white px-4 py-1.5 rounded-lg text-xs font-bold">حفظ</button>
                        <button onClick={() => setEdit(x => { const y = { ...x }; delete y[t.id]; return y; })} className="text-xs text-gray-500 px-2">إلغاء</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {msg && (
        <p className={`flex items-start gap-2 text-xs rounded-lg px-3 py-2 ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>
          {msg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}{msg.text}
        </p>
      )}

      {/* مسؤول التخصص: الإرسال */}
      {s.is_spec_head && pv.status === 'draft' && open && (
        <div className="border-t border-gray-100 pt-3">
          {ask === 'submit' ? (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
              <p className="text-sm text-amber-900">إرسال قرارات التخصص إلى مسؤول الميدان؟ العناوين التي لم تغيّر قرارها تُعدّ مقبولة.</p>
              <div className="flex gap-2">
                <button onClick={() => run('submit', () => rpc('pv_submit', { p_spec: s.spec_id, p_submit: true }), 'أُرسلت القرارات إلى مسؤول الميدان.')}
                  disabled={busy === 'submit'} className="bg-[#1a3a6b] text-white px-4 py-2 rounded-lg text-sm font-bold">تأكيد الإرسال</button>
                <button onClick={() => setAsk('')} className="px-3 py-2 text-sm text-gray-600">تراجع</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setAsk('submit')} disabled={Object.keys(edit).length > 0}
              className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
              <Send className="w-4 h-4" /> إرسال القرارات
            </button>
          )}
        </div>
      )}

      {/* مسؤول التخصص: سحب الإرسال قبل التأكيد */}
      {s.is_spec_head && pv.status === 'submitted' && open && (
        ask === 'withdraw' ? (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex gap-2 items-center flex-wrap">
            <p className="text-sm text-amber-900">سحب الإرسال لتعديل القرارات؟</p>
            <button onClick={() => run('w', () => rpc('pv_submit', { p_spec: s.spec_id, p_submit: false }), 'سُحب الإرسال.')} className="bg-amber-600 text-white px-4 py-1.5 rounded-lg text-xs font-bold">تأكيد</button>
            <button onClick={() => setAsk('')} className="text-xs text-gray-600">تراجع</button>
          </div>
        ) : (
          <button onClick={() => setAsk('withdraw')} className="text-xs text-gray-500 underline">سحب الإرسال للتعديل (قبل رفع المحضر)</button>
        )
      )}

    </div>
  );
}
