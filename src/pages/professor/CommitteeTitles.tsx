import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { ThesisTitle, isEnglishThesis } from '../../components/ThesisTitle';
import { Loader2, AlertCircle, CheckCircle2, Search, Check, X } from 'lucide-react';

// عضو اللجنة العلمية: العناوين المعروضة من رئيس القسم
// بالأسماء مع الموافقة (بالعنوان أو على القائمة كاملة)، أو دون أسماء للاطلاع فقط

async function rpc<T = any>(fn: string, args: Record<string, any> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const DEPT_LABEL: Record<string, string> = { 'عام': 'قسم القانون العام', 'خاص': 'قسم القانون الخاص' };

export default function CommitteeTitles() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [q, setQ] = useState('');
  const [spec, setSpec] = useState('');
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState<string | null>(null);   // عنوان يُكتب سبب رفضه
  const [note, setNote] = useState('');

  async function load() {
    try { setData(await rpc('tc_member_view')); } catch (e: any) { setErr(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const titles: any[] = data?.titles || [];
  const specs = useMemo(() => [...new Map(titles.map(t => [t.spec_id, t.spec_name])).entries()], [titles]);
  const shown = titles.filter(t => (!spec || t.spec_id === spec) &&
    (!q.trim() || `${t.title_ar} ${t.title_fr || ''} ${t.prof_name || ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const groups = useMemo(() => {
    const m = new Map<string, any[]>();
    shown.forEach(t => { if (!m.has(t.spec_name)) m.set(t.spec_name, []); m.get(t.spec_name)!.push(t); });
    return [...m.entries()];
  }, [shown]);

  const named = data?.mode === 'named';
  const byTitle = named && data?.vote_mode === 'title';
  const byList = named && data?.vote_mode === 'list';
  const votable = titles.filter(t => !t.own);
  const done = votable.filter(t => t.my_vote).length;

  async function act(key: string, fn: () => Promise<any>, okText = '') {
    setBusy(key); setErr(''); setOk('');
    try { await fn(); if (okText) setOk(okText); await load(); } catch (e: any) { setErr(e.message); }
    setBusy('');
  }

  const vote = (id: string, v: string | null, n = '') =>
    act(id, () => rpc('tc_vote', { p_proposal: id, p_vote: v, p_note: n }));

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;
  if (!data || data.mode === 'closed') return <p className="text-center text-gray-500 py-16">العرض على اللجنة العلمية مغلق حاليا.</p>;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-2">
        <h2 className="font-bold text-[#1a3a6b]">عناوين مذكرات الماستر — {DEPT_LABEL[data.department] || ''}</h2>
        <p className="text-sm text-gray-600">
          {byTitle && <>ضع رأيك في كل عنوان. <b>{done}</b> من <b>{votable.length}</b>. عناوينك لا تصوّت عليها.</>}
          {byList && <>اطّلع على القائمة ثم ضع رأيك في القائمة كاملة أسفل الصفحة.</>}
          {!named && <>للاطلاع فقط. {titles.length} عنوانا.</>}
        </p>
        {byTitle && (
          <div className="flex items-center gap-3 flex-wrap pt-1">
            <button onClick={() => act('all', async () => { const n = await rpc<number>('tc_vote_all'); return n; }, 'سُجّلت موافقتك على كل العناوين التي لم تصوّت عليها.')}
              disabled={busy === 'all' || done === votable.length}
              className="flex items-center gap-1.5 bg-green-700 text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
              {busy === 'all' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} موافق على كل العناوين
            </button>
            <span className="text-[11px] text-gray-400">ما رفضته من قبل يبقى مرفوضا.</span>
          </div>
        )}
      </div>

      {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}
      {ok && <p className="flex items-start gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl px-4 py-3"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />{ok}</p>}

      <div className="flex gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث في العناوين"
            className="w-full bg-white border border-gray-200 rounded-xl pr-9 pl-3 py-2 text-sm" />
        </div>
        <select value={spec} onChange={e => setSpec(e.target.value)} className="bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm">
          <option value="">كل التخصصات</option>
          {specs.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
      </div>

      {groups.map(([sname, list]) => (
        <div key={sname} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <p className="px-4 py-2.5 bg-gray-50 text-sm font-bold text-gray-700">{sname} <span className="font-normal text-gray-400">({list.length})</span></p>
          <div className="divide-y divide-gray-50">
            {list.map((t, i) => (
              <div key={t.id} className={`px-4 py-3 space-y-1.5 ${t.my_vote === 'مرفوض' ? 'bg-red-50/60' : t.my_vote === 'موافق' ? 'bg-green-50/40' : ''}`}>
                <div className="flex gap-3">
                  <span className="text-xs text-gray-400 tabular-nums pt-0.5">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <ThesisTitle t={t.title_ar} className="text-sm text-gray-800 font-medium" />
                    {t.title_fr && !isEnglishThesis(t.title_ar) && <p className="text-xs text-gray-500" dir="ltr">{t.title_fr}</p>}
                    {named && <p className="text-[11px] text-[#1a3a6b] mt-0.5">{t.prof_name}{t.own ? ' — عنوانك' : ''}</p>}
                  </div>
                </div>

                {byTitle && !t.own && (
                  rejecting === t.id ? (
                    <div className="flex gap-2 flex-wrap pr-6">
                      <input autoFocus value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="سبب الرفض أو الملاحظة (اختياري)"
                        className="flex-1 min-w-[180px] border border-gray-200 rounded-lg px-3 py-1.5 text-xs" />
                      <button onClick={() => { vote(t.id, 'مرفوض', note); setRejecting(null); }} className="bg-red-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold">تأكيد الرفض</button>
                      <button onClick={() => setRejecting(null)} className="px-3 py-1.5 rounded-lg text-xs border border-gray-200">تراجع</button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pr-6 flex-wrap">
                      <button onClick={() => vote(t.id, t.my_vote === 'موافق' ? null : 'موافق')} disabled={busy === t.id}
                        className={`flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold border ${t.my_vote === 'موافق' ? 'bg-green-700 text-white border-green-700' : 'bg-white text-green-700 border-green-200'}`}>
                        <Check className="w-3.5 h-3.5" /> موافق
                      </button>
                      <button onClick={() => t.my_vote === 'مرفوض' ? vote(t.id, null) : (setNote(''), setRejecting(t.id))} disabled={busy === t.id}
                        className={`flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold border ${t.my_vote === 'مرفوض' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-red-600 border-red-200'}`}>
                        <X className="w-3.5 h-3.5" /> مرفوض
                      </button>
                      {busy === t.id && <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
                      {t.my_note && <span className="text-[11px] text-gray-600">«{t.my_note}»</span>}
                    </div>
                  )
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
      {groups.length === 0 && <p className="text-center text-gray-400 py-8 text-sm">لا توجد عناوين</p>}

      {byList && <ListVote mine={data.my_list_vote} onSave={(v, n) => act('list', () => rpc('tc_list_vote', { p_vote: v, p_note: n }), v ? 'سُجّل رأيك في القائمة.' : 'أُلغي رأيك.')} busy={busy === 'list'} total={titles.length} />}
    </div>
  );
}

function ListVote({ mine, onSave, busy, total }: { mine: any; onSave: (v: string | null, n: string) => void; busy: boolean; total: number }) {
  const [note, setNote] = useState(mine?.note || '');
  return (
    <div className="bg-white rounded-2xl border-2 border-[#1a3a6b]/20 shadow-sm p-5 space-y-3 sticky bottom-3">
      <p className="font-bold text-sm text-gray-800">رأيك في القائمة كاملة ({total} عنوانا)</p>
      {mine && <p className="text-xs">رأيك الحالي: <b className={mine.vote === 'موافق' ? 'text-green-700' : 'text-red-700'}>{mine.vote}</b></p>}
      <input value={note} onChange={e => setNote(e.target.value)} maxLength={1000} placeholder="ملاحظة (اختياري): مثلا عنوان تقترح تعديله"
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm" />
      <div className="flex gap-2 flex-wrap">
        <button onClick={() => onSave('موافق', note)} disabled={busy} className="flex items-center gap-1.5 bg-green-700 text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} موافق على القائمة
        </button>
        <button onClick={() => onSave('مرفوض', note)} disabled={busy} className="flex items-center gap-1.5 bg-white text-red-600 border border-red-200 px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
          <X className="w-4 h-4" /> غير موافق
        </button>
        {mine && <button onClick={() => onSave(null, '')} disabled={busy} className="text-xs text-gray-500 underline">إلغاء رأيي</button>}
      </div>
    </div>
  );
}
