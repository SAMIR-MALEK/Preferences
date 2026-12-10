import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, FileText, Upload, Send, CheckCircle2, AlertCircle } from 'lucide-react';
import { ThesisTitle } from '../../components/ThesisTitle';
import { PV_STATUS, PV_ROLE, openPvPdf, uploadPvPdf } from '../../lib/pvPdf';

// محضر دراسة عناوين تخصص:
//   مسؤول التخصص: قرار الفريق في كل عنوان + رفع المحضر الممضى PDF + الإرسال
//   مسؤول الشعبة أو الميدان: الاطلاع + تأكيد المحضر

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
  const [ask, setAsk] = useState<'' | 'submit' | 'withdraw' | 'confirm'>('');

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
        <span className={`text-xs font-bold rounded-full px-3 py-1 ${PV_STATUS[pv.status]?.cls}`}>محضر دراسة العناوين: {PV_STATUS[pv.status]?.label}</span>
        {pv.confirmed_by && <span className="text-xs text-gray-500">أكّده {PV_ROLE[pv.confirmed_role] || ''}: {pv.confirmed_by}</span>}
        {pv.pdf_path && (
          <button onClick={() => openPvPdf(pv.pdf_path)} className="flex items-center gap-1 text-xs font-bold text-[#1a3a6b] underline">
            <FileText className="w-3.5 h-3.5" /> المحضر الممضى (PDF)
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

      {/* مسؤول التخصص: المحضر والإرسال */}
      {s.is_spec_head && pv.status === 'draft' && open && (
        <div className="border-t border-gray-100 pt-3 space-y-2">
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 cursor-pointer w-fit">
            <span className="flex items-center gap-1.5 border border-[#1a3a6b]/40 text-[#1a3a6b] rounded-lg px-3 py-1.5 text-xs font-bold">
              {busy === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {pv.pdf_path ? 'تغيير المحضر الممضى (PDF)' : 'رفع المحضر الممضى (PDF)'}
            </span>
            <input type="file" accept="application/pdf,.pdf" className="hidden" disabled={busy === 'pdf'}
              onChange={ev => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) run('pdf', () => uploadPvPdf(s.spec_id, f), 'رُفع المحضر.'); }} />
          </label>
          {ask === 'submit' ? (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
              <p className="text-sm text-amber-900">تأكيد إرسال المحضر للتأكيد؟ بعد الإرسال لا يمكن تعديل قرارات العناوين ولا الملف.</p>
              <div className="flex gap-2">
                <button onClick={() => run('submit', () => rpc('pv_submit', { p_spec: s.spec_id, p_submit: true }), 'أُرسل المحضر إلى مسؤول الشعبة للتأكيد.')}
                  disabled={busy === 'submit'} className="bg-[#1a3a6b] text-white px-4 py-2 rounded-lg text-sm font-bold">تأكيد الإرسال</button>
                <button onClick={() => setAsk('')} className="px-3 py-2 text-sm text-gray-600">تراجع</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setAsk('submit')} disabled={!pv.pdf_path}
              className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
              <Send className="w-4 h-4" /> إرسال المحضر للتأكيد
            </button>
          )}
          {!pv.pdf_path && <p className="text-[11px] text-gray-500">ارفع المحضر الممضى أولا.</p>}
        </div>
      )}

      {/* مسؤول التخصص: سحب الإرسال قبل التأكيد */}
      {s.is_spec_head && pv.status === 'submitted' && open && (
        ask === 'withdraw' ? (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex gap-2 items-center flex-wrap">
            <p className="text-sm text-amber-900">سحب الإرسال لتعديل المحضر؟</p>
            <button onClick={() => run('w', () => rpc('pv_submit', { p_spec: s.spec_id, p_submit: false }), 'سُحب الإرسال.')} className="bg-amber-600 text-white px-4 py-1.5 rounded-lg text-xs font-bold">تأكيد</button>
            <button onClick={() => setAsk('')} className="text-xs text-gray-600">تراجع</button>
          </div>
        ) : (
          <button onClick={() => setAsk('withdraw')} className="text-xs text-gray-500 underline">سحب الإرسال للتعديل (قبل التأكيد)</button>
        )
      )}

      {/* مسؤول الشعبة / الميدان: التأكيد */}
      {s.can_confirm && pv.status === 'submitted' && open && (
        ask === 'confirm' ? (
          <div className="bg-green-50 border border-green-300 rounded-xl p-3 space-y-2">
            <p className="text-sm text-green-900">تأكيد المحضر؟ تُعرض العناوين المقبولة بعدها على اللجنة العلمية.</p>
            <div className="flex gap-2">
              <button onClick={() => run('confirm', () => rpc('pv_confirm', { p_spec: s.spec_id }), 'أُكّد المحضر، والعناوين معروضة على اللجنة العلمية.')}
                disabled={busy === 'confirm'} className="bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-bold">تأكيد المحضر</button>
              <button onClick={() => setAsk('')} className="px-3 py-2 text-sm text-gray-600">تراجع</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAsk('confirm')} className="flex items-center gap-1.5 bg-green-700 text-white px-5 py-2 rounded-xl text-sm font-bold">
            <CheckCircle2 className="w-4 h-4" /> تأكيد المحضر
          </button>
        )
      )}
      {s.can_confirm && pv.status === 'draft' && <p className="text-xs text-gray-500">لم يُرسل مسؤول التخصص المحضر بعد.</p>}
    </div>
  );
}
