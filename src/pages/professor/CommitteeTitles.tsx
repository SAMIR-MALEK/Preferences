import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { ThesisTitle } from '../../components/ThesisTitle';
import { Loader2, AlertCircle, CheckCircle2, FileText, Check } from 'lucide-react';
import { openPvPdf, fmtSession, loadPvSession } from '../../lib/pvPdf';

// عضو اللجنة العلمية: التخصصات الواردة في محضر الميدان فقط،
// بالعناوين المقبولة من فريق التكوين (بصيغتها النهائية) والمحضر الممضى،
// والمصادقة على عناوين التخصص كاملة بزر واحد.

const DEPT_LABEL: Record<string, string> = { 'عام': 'قسم القانون العام', 'خاص': 'قسم القانون الخاص' };

export default function CommitteeTitles() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState('');
  const [ask, setAsk] = useState<{ spec: string; ok: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sess, setSess] = useState<any>(null);
  useEffect(() => { loadPvSession().then(setSess); }, []);

  async function load() {
    const { data, error } = await supabase.rpc('pv_committee_view');
    if (error) setErr(error.message); else setData(data);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function approve(spec: string, yes: boolean) {
    setBusy(spec); setErr(''); setOk(''); setAsk(null);
    const { error } = await supabase.rpc('pv_approve', { p_spec: spec, p_ok: yes });
    if (error) setErr(error.message); else setOk(yes ? 'سُجّلت مصادقتك على عناوين التخصص.' : 'أُلغيت مصادقتك.');
    await load();
    setBusy('');
  }

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;
  if (!data) return <p className="text-center text-gray-500 py-16">هذه الصفحة لأعضاء اللجنة العلمية.</p>;
  const specs: any[] = data.specs || [];

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-2">
        <h2 className="font-bold text-[#1a3a6b]">عناوين مذكرات الماستر — {DEPT_LABEL[data.department] || ''}</h2>
        <p className="text-sm text-gray-600">تظهر هنا التخصصات الواردة في محضر دراسة العناوين، بالعناوين التي قبلها فريق التكوين.</p>
        {data.postponed ? (
          <p className="text-sm font-semibold text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            تأجلت جلسة اللجنة العلمية، وسيُعلن عن موعد جديد لاحقا. العناوين أدناه للاطلاع فقط.
          </p>
        ) : !data.approve_open && specs.length > 0 && (
          <p className="text-sm font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            {data.approve_closed ? 'انتهت جلسة المصادقة. العناوين للاطلاع فقط.'
              : `تفتح المصادقة ${fmtSession(sess?.approve_from)} وتُغلق على ${fmtSession(sess?.approve_until, false)}. العناوين الآن للاطلاع فقط.`}
          </p>
        )}
      </div>

      {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}
      {ok && <p className="flex items-start gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl px-4 py-3"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />{ok}</p>}

      {specs.length === 0 && !data.postponed && (
        <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-sm text-gray-500">
          لم يُرفع بعد محضر دراسة العناوين. تظهر عناوين قسمك هنا بعد أن يرفعه مسؤول الميدان ممضى.
        </div>
      )}

      {specs.map(s => {
        const a = s.approval || {};
        const decided = s.status === 'decided';
        const shown = open === s.spec_id;
        return (
          <div key={s.spec_id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-gray-50 space-y-2">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-800">{s.spec_name} <span className="font-normal text-gray-400">({(s.titles || []).length} عنوانا)</span></p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    المحضر ممضى من مسؤول الميدان: {s.confirmed_by || '—'} —
                    صادق {a.approved || 0} من {a.members || 0}{a.head_approved ? '، منهم رئيس اللجنة' : ''}
                    {a.done && <b className="text-green-700"> — مصادق عليه</b>}
                  </p>
                </div>
                {s.pdf_path && !data.postponed && (
                  <button onClick={() => openPvPdf(s.pdf_path)} className="flex items-center gap-1 text-xs font-bold text-[#1a3a6b] border border-[#1a3a6b]/30 rounded-lg px-3 py-1.5">
                    <FileText className="w-3.5 h-3.5" /> المحضر (PDF)
                  </button>
                )}
              </div>

              {decided ? (
                <p className="text-xs font-bold text-green-800">اتُّخذ القرار في هذا التخصص.</p>
              ) : data.approve_open && (
                ask?.spec === s.spec_id ? (
                  <div className={`rounded-xl p-3 space-y-2 border ${ask!.ok ? 'bg-green-50 border-green-300' : 'bg-amber-50 border-amber-300'}`}>
                    <p className="text-sm font-semibold text-gray-800">{ask!.ok ? `تأكيد المصادقة على عناوين «${s.spec_name}» كاملة (${(s.titles || []).length})؟` : 'إلغاء مصادقتك على عناوين هذا التخصص؟'}</p>
                    <div className="flex gap-2">
                      <button onClick={() => approve(s.spec_id, ask!.ok)} disabled={busy === s.spec_id}
                        className={`text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40 ${ask!.ok ? 'bg-green-700' : 'bg-amber-600'}`}>تأكيد</button>
                      <button onClick={() => setAsk(null)} className="px-4 py-2 rounded-xl text-sm text-gray-600">تراجع</button>
                    </div>
                  </div>
                ) : s.my_approved ? (
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1 text-sm font-bold text-green-700"><Check className="w-4 h-4" /> صادقت على عناوين التخصص</span>
                    <button onClick={() => setAsk({ spec: s.spec_id, ok: false })} className="text-xs text-gray-500 underline">إلغاء</button>
                  </div>
                ) : (
                  <button onClick={() => setAsk({ spec: s.spec_id, ok: true })} disabled={busy === s.spec_id}
                    className="flex items-center gap-1.5 bg-green-700 text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
                    {busy === s.spec_id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} المصادقة على عناوين التخصص
                  </button>
                )
              )}
              <button onClick={() => setOpen(shown ? null : s.spec_id)} className="text-xs text-[#1a3a6b] underline">
                {shown ? 'إخفاء العناوين' : 'عرض العناوين'}
              </button>
            </div>
            {shown && (
              <ol className="divide-y divide-gray-50">
                {(s.titles || []).map((t: any, i: number) => (
                  <li key={i} className="px-4 py-2.5 flex gap-3">
                    <span className="text-xs text-gray-400 tabular-nums pt-0.5">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <ThesisTitle t={t.title} className="text-sm text-gray-800 leading-relaxed" />
                      <p className="text-[11px] text-gray-500">أ. {t.prof}{t.modified && <span className="text-amber-700"> — صيغة معدّلة من فريق التكوين</span>}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        );
      })}
    </div>
  );
}
