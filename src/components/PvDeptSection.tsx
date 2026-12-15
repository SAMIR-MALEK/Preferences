import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Loader2, Printer, Gavel } from 'lucide-react';
import { PV_STATUS, printPv } from '../lib/pvPdf';

// رئيس القسم (والإدارة): حالة محاضر دراسة العناوين ومصادقة اللجنة العلمية لكل تخصص،
// والقرار: تُطبَّق نتيجة المحضر على كل تخصص صادقت عليه اللجنة.

const DEPT_LABEL: Record<string, string> = { 'عام': 'قسم القانون العام', 'خاص': 'قسم القانون الخاص' };

export default function PvDeptSection({ dept, onChanged, setMsg }: {
  dept: string; onChanged: () => void; setMsg: (m: { ok: boolean; text: string } | null) => void;
}) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState<any[]>([]);
  useEffect(() => {
    supabase.rpc('pv_print_data').then(({ data }) => setFull((data as any)?.specs || []));
  }, [rows]);

  async function load() {
    const { data, error } = await supabase.rpc('pv_admin_view', { p_dept: dept });
    if (!error) setRows((data as any[]) || []);
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [dept]);

  const ready = rows.filter(r => r.pv?.status === 'confirmed' && r.approval?.done);

  async function decide() {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('pv_decide', { p_dept: dept });
    if (error) setMsg({ ok: false, text: error.message });
    else setMsg({ ok: true, text: `تم القرار في ${(data as any).specs} تخصص: ${(data as any).accepted} عنوانا مقبولا، و${(data as any).rejected} مرفوضا.` });
    setAsk(false); setBusy(false); onChanged(); await load();
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
      <h3 className="font-bold text-[#1a3a6b] text-sm flex items-center gap-2"><Gavel className="w-4 h-4" /> محاضر دراسة العناوين ومصادقة اللجنة العلمية — {DEPT_LABEL[dept]}</h3>
      {loading ? <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-gray-500 border-b">
                <th className="text-right py-2 font-semibold">التخصص</th><th className="text-right font-semibold">القرارات</th>
                <th className="text-right font-semibold">نتيجة الفريق</th><th className="text-right font-semibold">اللجنة العلمية</th>
              </tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.spec_id} className="border-b border-gray-50 align-top">
                    <td className="py-2 font-semibold text-gray-800">{r.spec_name}</td>
                    <td className="py-2">
                      <span className={`rounded px-1.5 py-0.5 font-bold ${PV_STATUS[r.pv?.status || 'draft']?.cls}`}>{PV_STATUS[r.pv?.status || 'draft']?.label}</span>
                      {full.some(f => f.spec_id === r.spec_id) && (
                        <button onClick={() => printPv(full.filter(f => f.spec_id === r.spec_id))} className="flex items-center gap-1 text-[#1a3a6b] underline mt-1">
                          <Printer className="w-3 h-3" /> طباعة
                        </button>
                      )}
                    </td>
                    <td className="py-2 text-gray-600">{r.modified} بتعديل، {r.rejected} مرفوض</td>
                    <td className="py-2 text-gray-600">
                      {r.approval?.approved || 0} من {r.approval?.members || 0}{r.approval?.head_approved ? '، والرئيس' : ''}
                      {r.approval?.done && <b className="text-green-700 block">مصادق عليه</b>}
                      {!r.approval?.done && r.approval?.closed && r.pv?.status === 'confirmed' && <b className="text-red-700 block">أُغلقت المصادقة ولم تكتمل</b>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!ask ? (
            <button onClick={() => setAsk(true)} disabled={ready.length === 0}
              className="bg-green-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold disabled:opacity-40">
              قرار رئيس القسم: اعتماد عناوين التخصصات المصادق عليها ({ready.length})
            </button>
          ) : (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
              <p className="text-sm text-amber-900">
                سيُطبَّق محضر كل تخصص من: <b>{ready.map(r => r.spec_name).join('، ')}</b>. العناوين المقبولة تصبح «مقبولة» (بالصيغة المعدّلة إن وُجدت)،
                والمرفوضة «مرفوضة»، ويراها الأساتذة في عناوينهم. تأكيد القرار؟
              </p>
              <div className="flex gap-2">
                <button onClick={decide} disabled={busy} className="flex items-center gap-1.5 bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} تأكيد القرار
                </button>
                <button onClick={() => setAsk(false)} className="px-4 py-2 rounded-lg text-sm border border-gray-300 bg-white">تراجع</button>
              </div>
            </div>
          )}
          <p className="text-[11px] text-gray-400">يُعتبر التخصص مصادقا عليه بمصادقة رئيس اللجنة، أو بمصادقة كل أعضائها.</p>
        </>
      )}
    </div>
  );
}
