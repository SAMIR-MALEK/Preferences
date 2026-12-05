import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, CheckCircle2, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { ThesisTitle } from '../../components/ThesisTitle';
import { FO_ROLE, FO_DEADLINE_LABEL, NotSent } from '../../components/FieldOpinionsView';

// مسؤول الميدان / الشعبة / التخصص: يطّلع على عناوين المذكرات (دون أسماء) ويبدي رأيا واحدا لكل تخصص.

export default function FieldOpinionTab({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  async function load() {
    const { data } = await supabase.rpc('tfo_my_view');
    setData(data);
    const d: Record<string, string> = {};
    for (const s of (data as any)?.specs || []) for (const r of s.roles || []) d[`${s.spec_id}|${r}`] = s.opinions?.[r] || '';
    setDrafts(d);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function save(spec: string, role: string) {
    const k = `${spec}|${role}`;
    setSaving(k);
    const { error } = await supabase.rpc('tfo_save', { p_spec: spec, p_role: role, p_opinion: drafts[k] || '' });
    setSaving(null);
    setMsg(m => ({ ...m, [k]: error ? { ok: false, text: error.message } : { ok: true, text: (drafts[k] || '').trim() ? 'حُفظ رأيك. يمكنك تعديله إلى غاية الأجل.' : 'حُذف رأيك.' } }));
    if (!error) { await load(); onChanged?.(); }
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;
  const specs: any[] = data?.specs || [];
  const isOpen = !!data?.open;

  return (
    <div className="space-y-4">
      <div className="bg-[#1a3a6b] rounded-2xl px-5 py-4 text-white">
        <h2 className="font-bold">إبداء الرأي في عناوين مذكرات الماستر</h2>
        <p className="text-xs text-gray-300 mt-1 leading-relaxed">
          اطّلع على قائمة العناوين المقترحة في كل تخصص، واكتب رأيا عاما واحدا فيها قبل عرضها على اللجنة العلمية.
          رأيك يطّلع عليه رئيس القسم ونائب العميد والعميد فقط.
        </p>
        <p className={`text-xs font-bold mt-2 ${isOpen ? 'text-[#c9a227]' : 'text-red-300'}`}>
          {isOpen ? `آخر أجل: ${FO_DEADLINE_LABEL}` : 'انتهى أجل إبداء الرأي'}
        </p>
      </div>

      <NotSent list={data?.not_sent || []} />

      {specs.length === 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center text-sm text-gray-400">لا توجد عناوين معروضة عليك</div>
      )}

      {specs.map(s => {
        const shown = open === s.spec_id;
        return (
          <div key={s.spec_id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <button onClick={() => setOpen(shown ? null : s.spec_id)} className="w-full px-5 py-4 flex items-center justify-between gap-3 text-right">
              <div className="min-w-0">
                <p className="font-bold text-gray-800 text-sm">{s.spec_name}</p>
                <p className="text-xs text-gray-500 mt-0.5">{s.n} عنوانا — {Object.keys(s.opinions || {}).length ? <span className="text-green-700 font-semibold">أبديت رأيك</span> : <span className="text-amber-700 font-semibold">لم تُبدِ رأيك بعد</span>}</p>
              </div>
              {shown ? <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />}
            </button>

            {shown && (
              <div className="border-t border-gray-100 px-5 py-4 space-y-4">
                <ol className="space-y-2">
                  {(s.titles || []).map((t: any, i: number) => (
                    <li key={i} className="flex gap-2 text-sm text-gray-800">
                      <span className="text-gray-400 text-xs w-6 shrink-0 pt-0.5">{i + 1}.</span>
                      <div className="flex-1 min-w-0">
                        <ThesisTitle t={t.title} className="leading-relaxed" />
                        <p className="text-xs text-[#1a3a6b] mt-0.5">أ. {t.prof}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                {(s.roles || []).map((r: string) => {
                  const k = `${s.spec_id}|${r}`;
                  const m = msg[k];
                  return (
                    <div key={r} className="space-y-2 border-t border-gray-100 pt-3">
                      <label className="block text-xs font-semibold text-gray-600">رأيك بصفتك {FO_ROLE[r] || r} في عناوين هذا التخصص</label>
                      <textarea value={drafts[k] || ''} disabled={!isOpen} rows={5} maxLength={4000}
                        onChange={e => setDrafts(d => ({ ...d, [k]: e.target.value }))}
                        placeholder="ملاحظاتك العامة: التوافق مع التخصص، التكرار، الصياغة، الحداثة..."
                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm leading-relaxed focus:outline-none focus:border-[#1a3a6b] disabled:bg-gray-50" />
                      {m && (
                        <p className={`flex items-start gap-2 text-xs rounded-lg px-3 py-2 ${m.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>
                          {m.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}{m.text}
                        </p>
                      )}
                      {isOpen && (
                        <button onClick={() => save(s.spec_id, r)} disabled={saving === k || (drafts[k] || '') === (s.opinions?.[r] || '')}
                          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
                          {saving === k && <Loader2 className="w-4 h-4 animate-spin" />} حفظ الرأي
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
