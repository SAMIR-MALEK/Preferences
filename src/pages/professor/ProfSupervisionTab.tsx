import { escHtml, fmtDay } from '../../lib/attendance';
import { periodTime } from '../../lib/examPeriods';
import { ctx, semName } from '../../lib/academicContext';

// التكليف بمراقبة الامتحانات: الأيام، الفترات، القاعات، ومسؤولية المقياس (القاعات وعدد الطلبة). طباعة في صفحة A4 واحدة.
export type SupItem = { date: string; period: number; room: string | null; room_type: string | null; floor?: number | null; students?: number | null; leading: boolean; presence?: boolean; exams: { level: string; section: number; module: string | null }[] };
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const dayName = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return DAYS[new Date(y, m - 1, d).getDay()]; };
const FLOORS = ['الطابق الأرضي', 'الطابق الأول', 'الطابق الثاني', 'الطابق الثالث', 'الطابق الرابع'];
export const floorName = (f?: number | null) => f == null ? '' : (FLOORS[f] || `الطابق ${f}`);
const roomFloor = (it: SupItem) => `${it.room || ''}${it.floor != null ? ` (${floorName(it.floor)})` : ''}`;
const examLine = (it: SupItem) => it.exams.map(e => `${e.level} م${e.section}${e.module ? ` — ${e.module}` : ''}`).join(' / ');

// مسؤولية المقياس: كل مجموعة بمقياسها وقاعاتها، ثم عدد الأوراق لكل مقياس
type LeadGroup = { level: string; module: string; rooms: SupItem[]; total: number };
const leadGroups = (l: SupItem[]): LeadGroup[] => {
  const m = new Map<string, LeadGroup>();
  for (const i of l) {
    const e = i.exams[0];
    const key = e ? `${e.level}|${e.section}|${e.module || ''}` : '?';
    if (!m.has(key)) m.set(key, { level: e ? `${e.level} م${e.section}` : '', module: e?.module || '', rooms: [], total: 0 });
    const g = m.get(key)!; g.rooms.push(i); g.total += i.students || 0;
  }
  return [...m.values()].map(g => ({ ...g, rooms: g.rooms.sort((a, b) => (a.floor ?? 0) - (b.floor ?? 0) || (a.room || '').localeCompare(b.room || '', 'ar', { numeric: true })) }));
};
const paperTotals = (gs: LeadGroup[]) => {
  const t = new Map<string, number>();
  gs.forEach(g => t.set(g.module, (t.get(g.module) || 0) + g.total));
  return [...t.entries()];
};

function group(items: SupItem[]) {
  const m = new Map<string, SupItem[]>();
  for (const it of items) { if (!m.has(it.date)) m.set(it.date, []); m.get(it.date)!.push(it); }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export default function ProfSupervisionTab({ items, name }: { items: SupItem[]; name: string }) {
  const days = group(items);
  const leadDays = new Set(items.filter(i => i.leading).map(i => i.date));
  const supDays = new Set(items.filter(i => !i.leading).map(i => i.date));
  const isVac = items.some(i => i.presence);

  function print() {
    const w = window.open('', '_blank');
    if (!w) return;
    const leadHtml = (gs: LeadGroup[]) => `<b>مسؤول المقياس (امتحانك)${gs.length > 1 ? ` (${gs.length} مجموعات في الوقت نفسه)` : ''}</b>` + gs.map(g => `
      <div class="g"><b>${escHtml(g.module)}</b> — ${escHtml(g.level)}<br>${
        g.rooms.map(i => `${escHtml(i.room)} (${escHtml(floorName(i.floor))}) — ${i.students ?? 0} طالبا`).join('<br>')}<br><b>المجموع: ${g.total} طالبا</b></div>`).join('')
      + (gs.length > 1 ? `<div class="p">عدد الأوراق: ${paperTotals(gs).map(([mo, n]) => `${escHtml(mo)}: <b>${n}</b>`).join(' — ')}</div>` : '');
    const rows = days.map(([d, its]) => {
      const lead = its.filter(i => i.leading);
      const sup = its.filter(i => !i.leading);
      const periods = [...new Set(its.map(i => i.period))].sort();
      return periods.map((p, k) => {
        const l = lead.filter(i => i.period === p);
        const s = sup.filter(i => i.period === p);
        const task = l.length ? leadHtml(leadGroups(l))
          : s.map(i => i.presence ? '<b>حضور</b> — يُحدَّد المكان عند الوصول' : `مراقبة — <b>${escHtml(roomFloor(i))}</b><br><small>${escHtml(examLine(i))}</small>`).join('<br>');
        return `<tr>${k === 0 ? `<td rowspan="${periods.length}"><b>${escHtml(dayName(d))}</b><br>${escHtml(fmtDay(d))}</td>` : ''}<td class="c">${p}<br><small>${periodTime(p)}</small></td><td>${task}</td></tr>`;
      }).join('');
    }).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>تكليف بمراقبة الامتحانات</title><style>
      @page{size:A4;margin:10mm}body{font-family:Arial,sans-serif;direction:rtl;font-size:11px;margin:0;line-height:1.35}
      .h{text-align:center;font-weight:bold;line-height:1.5;border-bottom:2px solid #000;padding-bottom:4px;font-size:11.5px}
      h1{text-align:center;font-size:16px;margin:8px 0 3px}.n{text-align:center;margin-bottom:6px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:3px 5px;text-align:right;vertical-align:top}th{background:#e5e5e5}.c{text-align:center}
      tr{page-break-inside:avoid}.g{margin-top:3px}
      .p{margin-top:3px;font-weight:bold}.s{margin-top:14px;display:flex;justify-content:space-between;font-size:11.5px}
    </style></head><body><div class="h">الجمهورية الجزائرية الديمقراطية الشعبية<br>جامعة محمد البشير الإبراهيمي — برج بوعريريج — كلية الحقوق والعلوم السياسية<br>نيابة العمادة المكلفة بالبيداغوجيا</div>
    <h1>تكليف بمراقبة امتحانات السداسي ${semName(ctx.exam)} — <span dir="ltr">${ctx.label}</span></h1>
    <div class="n">يُكلَّف الأستاذ(ة): <b>${escHtml(name)}</b> بمراقبة الامتحانات وفق الجدول الآتي${leadDays.size ? '، وبمسؤولية المقاييس المذكورة' : ''}:</div>
    <table><thead><tr><th style="width:15%">اليوم</th><th class="c" style="width:11%">الفترة</th><th>المهمة</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="s"><span>برج بوعريريج في: ${new Date().toLocaleDateString('ar-DZ')}</span><span><b>نائب العميد المكلف بالبيداغوجيا</b></span></div>
    <script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }

  return (
    <div dir="rtl" className="space-y-3 max-w-3xl mx-auto">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center justify-between flex-wrap gap-2">
        <div>
          <p className="font-bold text-[#1a3a6b]">تكليف بمراقبة الامتحانات — السداسي {semName(ctx.exam)}</p>
          <p className="text-xs text-gray-500">{supDays.size} يوم {isVac ? 'حضور' : 'مراقبة'}{leadDays.size ? ` · مسؤول مقياس في ${leadDays.size} يوم` : ''}</p>
        </div>
        {items.length > 0 && <button onClick={print} className="bg-[#c9a227] text-white px-4 py-2 rounded-xl text-xs font-bold">طباعة التكليف</button>}
      </div>
      {!items.length ? <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">لا مراقبة مسندة إليك.</p> : days.map(([d, its]) => {
        const periods = [...new Set(its.map(i => i.period))].sort();
        return (
          <div key={d} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <p className="px-4 py-2 bg-gray-50 border-b border-gray-100 font-bold text-sm text-[#1a3a6b]">{dayName(d)} {fmtDay(d)}</p>
            <div className="divide-y divide-gray-50">
              {periods.map(p => {
                const lead = its.filter(i => i.leading && i.period === p);
                const sup = its.filter(i => !i.leading && i.period === p);
                const gs = leadGroups(lead);
                return (
                  <div key={p} className="px-4 py-3 flex gap-3">
                    <span className="w-24 shrink-0 text-xs font-bold text-gray-500">الفترة {p}<span className="block font-normal">{periodTime(p)}</span></span>
                    <div className="flex-1 min-w-0 space-y-2">
                      {lead.length > 0 && <>
                        <p className="text-sm font-bold text-gray-900">مسؤول المقياس (امتحانك){gs.length > 1 ? ` — ${gs.length} مجموعات في الوقت نفسه` : ''}</p>
                        {gs.map((g, gi) => (
                          <div key={gi}>
                            <p className="text-xs text-gray-800"><b className="text-[#1a3a6b]">{g.module}</b> — {g.level}</p>
                            {g.rooms.map((i, k) => <p key={k} className="text-xs text-gray-700">{i.room} ({floorName(i.floor)}) — <b>{i.students ?? 0}</b> طالبا</p>)}
                            <p className="text-xs font-bold text-[#1a3a6b]">المجموع: {g.total} طالبا</p>
                          </div>
                        ))}
                        {gs.length > 1 && <p className="text-xs font-bold text-white bg-[#1a3a6b] rounded-lg px-3 py-1.5 w-fit">عدد الأوراق: {paperTotals(gs).map(([mo, n]) => `${mo}: ${n}`).join(' — ')}</p>}
                      </>}
                      {sup.map((i, k) => i.presence
                        ? <div key={k}><p className="text-sm font-bold text-[#1a3a6b]">حضور</p><p className="text-xs text-gray-500">يُحدَّد مكانك عند وصولك، قبل بداية الامتحان بربع ساعة</p></div>
                        : <div key={k}><p className="text-sm font-bold text-[#1a3a6b]">مراقبة — {roomFloor(i)}</p><p className="text-xs text-gray-500">{examLine(i)}</p></div>)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
