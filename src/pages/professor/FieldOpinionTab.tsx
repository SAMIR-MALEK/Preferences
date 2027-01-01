import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, CheckCircle2, AlertCircle, ChevronDown, ChevronUp, Printer } from 'lucide-react';
import { ThesisTitle } from '../../components/ThesisTitle';
import { FO_ROLE, FO_DEADLINE_LABEL, NotSent } from '../../components/FieldOpinionsView';
import PvPanel from './PvPanel';
import PvFieldCard from '../../components/PvFieldCard';
import { PV_STATUS } from '../../lib/pvPdf';
import { ctx } from '../../lib/academicContext';

// طباعة قائمة عناوين تخصص (تحضيرا لمحضر دراسة العناوين)
// pvTitles: العناوين مع قرار الفريق المحفوظ (مقبول ما لم يُغيَّر)
function printSpec(s: any, pvTitles?: any[]) {
  const esc = (x: any) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  const titles: any[] = pvTitles?.length ? pvTitles : (s.titles || []);
  const opinion = (t: any) => {
    if (t.decision === 'rejected')
      return `<b>مرفوض</b>${t.reason ? `<br>السبب: ${esc(t.reason)}` : ''}`;
    if (t.decision === 'modified')
      return `<b>مقبول بتعديل</b><br>الصيغة الجديدة: ${esc(t.new_title)}${t.reason ? `<br>ملاحظة: ${esc(t.reason)}` : ''}`;
    return 'مقبول';
  };
  const rows = titles.map((t: any, i: number) =>
    `<tr><td class="n">${i + 1}</td><td>${esc(t.title)}</td><td class="p">${esc(t.prof)}</td><td class="d">${opinion(t)}</td></tr>`).join('');
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(s.spec_name)}</title>
<style>body{font-family:'Amiri','Traditional Arabic',serif;margin:24px;color:#000}h1{font-size:17px;text-align:center;margin:0 0 4px}
h2{font-size:14px;text-align:center;margin:0 0 14px;font-weight:normal}table{width:100%;border-collapse:collapse;font-size:13px}
th,td{border:1px solid #000;padding:5px 7px;vertical-align:top}th{background:#eee}.n{width:28px;text-align:center}.p{width:18%}.d{width:30%}
@media print{button{display:none}}</style></head><body>
<h1>قائمة عناوين مذكرات الماستر المقترحة — ${esc(s.spec_name)}</h1>
<h2>الموسم الجامعي ${ctx.year} — ${titles.length} عنوانا</h2>
<table><thead><tr><th>#</th><th>العنوان</th><th>الأستاذ</th><th>رأي فريق التكوين</th></tr></thead><tbody>${rows}</tbody></table>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

// مسؤول الميدان / الشعبة / التخصص: يطّلع على عناوين المذكرات (دون أسماء) ويبدي رأيا واحدا لكل تخصص.

export default function FieldOpinionTab({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  const [pv, setPv] = useState<{ open: boolean; specs: Record<string, any> }>({ open: false, specs: {} });

  async function load() {
    const [{ data }, { data: pvd }] = await Promise.all([supabase.rpc('tfo_my_view'), supabase.rpc('pv_view')]);
    setData(data);
    const m: Record<string, any> = {};
    for (const x of (pvd as any)?.specs || []) m[x.spec_id] = x;
    setPv({ open: !!(pvd as any)?.open, specs: m });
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
  const isFieldHead = specs.some(s => (s.roles || []).includes('field_head'));

  return (
    <div className="space-y-4">
      <div className="bg-[#1a3a6b] rounded-2xl px-5 py-4 text-white">
        <h2 className="font-bold">دراسة عناوين مذكرات الماستر</h2>
        <p className="text-xs text-gray-300 mt-1 leading-relaxed">
          مسؤول التخصص يسجّل قرار فريق التكوين في كل عنوان ثم يرسله. بعدها يطبع مسؤول الميدان محضرا واحدا لكل التخصصات، يمضيه ويرفعه، فتُعرض العناوين المقبولة على اللجنة العلمية.
        </p>
        <p className={`text-xs font-bold mt-2 ${isOpen ? 'text-[#c9a227]' : 'text-red-300'}`}>
          {isOpen ? `آخر أجل: ${FO_DEADLINE_LABEL}` : 'انتهى أجل إبداء الرأي'}
        </p>
      </div>

      {isFieldHead && <PvFieldCard onChanged={load} />}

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
                <p className="text-xs text-gray-500 mt-0.5">{s.n} عنوانا — {(() => { const st = pv.specs[s.spec_id]?.pv?.status || 'draft'; return <span className={`font-semibold rounded px-1.5 ${PV_STATUS[st]?.cls}`}>{PV_STATUS[st]?.label}</span>; })()}</p>
              </div>
              {shown ? <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />}
            </button>

            {shown && (
              <div className="border-t border-gray-100 px-5 py-4 space-y-4">
                <button onClick={() => printSpec(s, pv.specs[s.spec_id]?.titles)} className="flex items-center gap-1.5 text-xs font-bold text-[#1a3a6b] border border-[#1a3a6b]/30 rounded-lg px-3 py-1.5">
                  <Printer className="w-3.5 h-3.5" /> طباعة قائمة عناوين التخصص
                </button>
                {pv.specs[s.spec_id] ? <PvPanel s={pv.specs[s.spec_id]} open={pv.open} reload={load} /> : <ol className="space-y-2">
                  {(s.titles || []).map((t: any, i: number) => (
                    <li key={i} className="flex gap-2 text-sm text-gray-800">
                      <span className="text-gray-400 text-xs w-6 shrink-0 pt-0.5">{i + 1}.</span>
                      <div className="flex-1 min-w-0">
                        <ThesisTitle t={t.title} className="leading-relaxed" />
                        <p className="text-xs text-[#1a3a6b] mt-0.5">أ. {t.prof}</p>
                      </div>
                    </li>
                  ))}
                </ol>}

                {(s.roles || []).map((r: string) => {
                  const k = `${s.spec_id}|${r}`;
                  const m = msg[k];
                  return (
                    <div key={r} className="space-y-2 border-t border-gray-100 pt-3">
                      <label className="block text-xs font-semibold text-gray-600">ملاحظة عامة بصفتك {FO_ROLE[r] || r} (اختيارية)</label>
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
