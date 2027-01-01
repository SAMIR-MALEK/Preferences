import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, AlertCircle, Printer } from 'lucide-react';
import { ctx } from '../../lib/academicContext';

// الإدارة: ترشحات الطلبة للمجالس التأديبية — فتح/غلق، الأجل، القائمة، الطباعة

const LABEL: Record<string, string> = {
  'كلية': 'المجلس التأديبي للكلية',
  'عام': 'المجلس التأديبي لقسم القانون العام',
  'خاص': 'المجلس التأديبي لقسم القانون الخاص',
};
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export default function StudentDisciplinaryAdmin({ canToggle }: { canToggle: boolean }) {
  const [data, setData] = useState<any>(null);
  const [council, setCouncil] = useState<string>('');
  const [deadline, setDeadline] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    const { data: d, error } = await supabase.rpc('dc_admin_get');
    if (error) setErr(error.message); else { setData(d); setDeadline(d.settings?.deadline || ''); }
  }
  useEffect(() => { load(); }, []);

  async function save(open: boolean) {
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('dc_admin_set', { p_open: open, p_deadline: deadline || null });
    if (error) setErr(error.message); else await load();
    setBusy(false);
  }

  if (!data) return err ? <p className="text-sm text-red-700">{err}</p> : <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;

  const list: any[] = data.list || [];
  const shown = council ? list.filter(n => n.council === council) : list;
  const count = (c: string) => list.filter(n => n.council === c).length;
  const open = !!data.settings?.open;

  function print() {
    const w = window.open('', '_blank');
    if (!w) return;
    const groups = (council ? [council] : ['كلية', 'عام', 'خاص']).map((c, i) => {
      const rows = list.filter(n => n.council === c);
      return `<section${i ? ' class="brk"' : ''}><h2>قائمة المترشحين لعضوية ${esc(LABEL[c])}<br><span>تمثيل الطلبة — السنة الجامعية ${ctx.label} — ${rows.length} مترشحا</span></h2>
        <table><thead><tr><th>الرقم</th><th>الاسم واللقب</th><th>المستوى</th><th>الفوج</th><th>الهاتف</th></tr></thead><tbody>
        ${rows.map((n, k) => `<tr><td class="c">${k + 1}</td><td>${esc(n.name)}</td><td>${esc(n.level)}</td><td class="c">${esc(n.section ?? '')}/${esc(n.group ?? '')}</td><td class="c" dir="ltr">${esc(n.phone)}</td></tr>`).join('')}
        </tbody></table></section>`;
    }).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>المترشحون</title><style>
      @page{size:A4;margin:12mm} body{font-family:'Traditional Arabic','Amiri',serif;font-size:12pt}
      h2{text-align:center;font-size:14pt} h2 span{font-size:11pt;font-weight:normal}
      .hd{text-align:center;font-weight:bold;line-height:1.5} table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #000;padding:4px 6px;text-align:right} th{background:#e8e8e8} .c{text-align:center} .brk{page-break-before:always}
    </style></head><body><div class="hd">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية</div>${groups}
    <script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>`);
    w.document.close();
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
        <p className="text-sm">
          <b>{data.open_now ? 'الترشح مفتوح للطلبة' : 'الترشح مغلق للطلبة'}</b>
          <span className="block text-xs text-gray-500 mt-0.5">يظهر للطالب في فضاء الطالب. التصويت خارج المنصة.</span>
        </p>
        <div className="flex items-end gap-3 flex-wrap">
          <label className="text-xs font-semibold text-gray-600">آخر يوم للترشح
            <input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} disabled={!canToggle}
              className="block mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
          {canToggle && (
            <>
              <button onClick={() => save(!open)} disabled={busy}
                className={`px-5 py-2 rounded-xl text-sm font-bold ${open ? 'bg-white border border-red-200 text-red-600' : 'bg-green-700 text-white'}`}>
                {busy && <Loader2 className="w-4 h-4 animate-spin inline" />} {open ? 'إغلاق الترشح' : 'فتح الترشح'}
              </button>
              {deadline !== (data.settings?.deadline || '') && <button onClick={() => save(open)} disabled={busy} className="px-4 py-2 rounded-xl text-sm border border-gray-200">حفظ الأجل</button>}
            </>
          )}
        </div>
        {err && <p className="flex items-center gap-2 text-sm text-red-700"><AlertCircle className="w-4 h-4" />{err}</p>}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {['كلية', 'عام', 'خاص'].map(c => (
          <button key={c} onClick={() => setCouncil(council === c ? '' : c)}
            className={`text-right rounded-2xl border p-3 ${council === c ? 'border-[#1a3a6b] bg-[#1a3a6b]/5' : 'border-gray-100 bg-white'}`}>
            <b className="block text-2xl text-[#1a3a6b] tabular-nums">{count(c)}</b>
            <span className="text-[11px] text-gray-500">{LABEL[c].replace('المجلس التأديبي ', '')}</span>
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
          <p className="flex-1 text-sm font-bold">{council ? LABEL[council] : 'كل المترشحين'} ({shown.length})</p>
          <button onClick={print} disabled={!list.length} className="flex items-center gap-1.5 text-xs font-bold border border-gray-200 rounded-lg px-3 py-1.5 disabled:opacity-40"><Printer className="w-3.5 h-3.5" />طباعة</button>
        </div>
        <div className="divide-y divide-gray-50">
          {shown.map(n => (
            <div key={n.id} className="px-4 py-2.5 flex items-center gap-3 flex-wrap">
              <span className="flex-1 min-w-[160px] text-sm">{n.name}<span className="block text-[11px] text-gray-400">{n.level} — {n.section ?? ''}/{n.group ?? ''}</span></span>
              {!council && <span className="text-[11px] bg-gray-100 rounded-full px-2 py-0.5">{LABEL[n.council].replace('المجلس التأديبي ', '')}</span>}
              <span className="text-xs text-gray-600 tabular-nums" dir="ltr">{n.phone}</span>
            </div>
          ))}
          {shown.length === 0 && <p className="text-sm text-gray-400 text-center py-8">لا ترشحات بعد</p>}
        </div>
      </div>
    </div>
  );
}
