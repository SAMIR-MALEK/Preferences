import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { ThesisTitle } from '../../components/ThesisTitle';
import { Loader2, AlertCircle, CheckCircle2, Check, X, User } from 'lucide-react';

// الأستاذ: طلبات الفرق على عناوينه المقبولة — قبول أو رفض

const pad3 = (n: any) => (n == null ? '' : String(n).padStart(3, '0'));
const days = (n: number) => (n <= 0 ? 'اليوم' : n === 1 ? 'منذ يوم' : n === 2 ? 'منذ يومين' : n <= 10 ? `منذ ${n} أيام` : `منذ ${n} يوما`);

export default function ThesisRequests() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [confirm, setConfirm] = useState<{ id: string; accept: boolean } | null>(null);

  async function load() {
    const { data: d, error } = await supabase.rpc('tm_prof_view');
    if (error) setErr(error.message); else setData(d);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function decide(id: string, accept: boolean, team: number) {
    setBusy(id); setErr(''); setOk('');
    const { error } = await supabase.rpc('tm_decide', { p_req: id, p_accept: accept });
    if (error) setErr(error.message.includes('STALE') ? 'خطأ، يجب تحديث الصفحة. تم تحديثها.' : error.message);
    else setOk(accept ? `قُبل الفريق ${team}، وصار عنوانك مذكرته.` : `رُفض طلب الفريق ${team}.`);
    setConfirm(null);
    await load();
    setBusy('');
  }

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;
  if (!data?.enabled) return <p className="text-center text-gray-500 py-16">اختيار المذكرات غير مفتوح حاليا.</p>;

  const titles: any[] = data.titles || [];
  const full = data.cap != null && data.count >= data.cap;
  const pendingTotal = titles.reduce((s, t) => s + (t.team ? 0 : t.requests.length), 0);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-2">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 font-bold text-[#1a3a6b]">طلبات الطلبة على عناويني</h2>
          {data.cap != null && <span className={`text-xs rounded-full px-3 py-1 ${full ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>{data.count} من {data.cap} فرق</span>}
        </div>
        <p className="text-sm text-gray-600">
          {full ? 'بلغت الحد الأقصى. عناوينك المتبقية لم تعد تظهر للطلبة.'
            : pendingTotal ? `${pendingTotal} ${pendingTotal === 1 ? 'طلب ينتظر' : 'طلبات تنتظر'} ردك. حين تقبل فريقا تسقط طلباته عند بقية الأساتذة.`
            : 'لا توجد طلبات تنتظر ردك.'}
        </p>
      </div>

      {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}
      {ok && <p className="flex items-start gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl px-4 py-3"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />{ok}</p>}

      {titles.map(t => (
        <div key={t.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
          <div className="flex items-center gap-2">
            {t.official_no != null && <span className="text-xs font-bold text-[#c9a227] tabular-nums">{pad3(t.official_no)}</span>}
            <span className="flex-1 text-[11px] text-gray-400">{t.spec}</span>
            {t.team ? <span className="text-xs bg-green-50 text-green-700 rounded-full px-2.5 py-1">المذكرة {t.team.no}</span>
              : t.requests.length ? <span className="text-xs bg-amber-50 text-amber-700 rounded-full px-2.5 py-1">{t.requests.length} {t.requests.length === 1 ? 'طلب' : 'طلبات'}</span>
              : <span className="text-xs bg-gray-100 text-gray-500 rounded-full px-2.5 py-1">لا طلبات</span>}
          </div>
          <ThesisTitle t={t.title_ar} className="text-sm font-semibold text-gray-800 leading-relaxed" />
          {t.team && <p className="text-xs text-gray-600 flex items-center gap-1.5"><User className="w-3.5 h-3.5" />{(t.team.members || []).join('، ')}</p>}
          {!t.team && t.requests.map((r: any) => (
            <div key={r.id} className="bg-gray-50 rounded-xl p-3 space-y-2">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">الفريق {r.team_no}</p>
                  <p className="text-xs text-gray-600">{(r.members || []).join('، ')}</p>
                  <p className="text-[11px] text-gray-400">{days(r.days)}</p>
                </div>
                {confirm?.id !== r.id && (
                  <div className="flex gap-1.5 shrink-0">
                    <button onClick={() => setConfirm({ id: r.id, accept: true })} disabled={full || !!busy}
                      className="flex items-center gap-1 bg-green-700 text-white rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-40"><Check className="w-3.5 h-3.5" />قبول</button>
                    <button onClick={() => setConfirm({ id: r.id, accept: false })} disabled={!!busy}
                      className="flex items-center gap-1 bg-white text-red-600 border border-red-200 rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-40"><X className="w-3.5 h-3.5" />رفض</button>
                  </div>
                )}
              </div>
              {confirm && confirm.id === r.id && (
                <div className={`flex items-center gap-2 flex-wrap rounded-lg px-3 py-2 ${confirm.accept ? 'bg-green-50' : 'bg-red-50'}`}>
                  <span className="flex-1 text-xs">{confirm.accept ? `تأكيد قبول الفريق ${r.team_no} لهذا العنوان؟` : `تأكيد رفض طلب الفريق ${r.team_no}؟`}</span>
                  <button onClick={() => decide(r.id, confirm.accept, r.team_no)} disabled={busy === r.id}
                    className={`flex items-center gap-1 text-white rounded-lg px-3 py-1.5 text-xs font-bold ${confirm.accept ? 'bg-green-700' : 'bg-red-600'}`}>
                    {busy === r.id && <Loader2 className="w-3 h-3 animate-spin" />}تأكيد</button>
                  <button onClick={() => setConfirm(null)} className="text-xs text-gray-500 px-2">تراجع</button>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
      {titles.length === 0 && <p className="text-center text-gray-400 py-8 text-sm">لا توجد لك عناوين مقبولة</p>}
    </div>
  );
}
