import { escHtml, fmtDay } from '../../lib/attendance';
import { periodTime } from '../../lib/examPeriods';

// حراساتي: الأيام، الفترات، القاعات، والامتحانات التي يسيّرها مسؤولا عن المقياس. طباعة A4.
export type SupItem = { date: string; period: number; room: string | null; room_type: string | null; floor?: number | null; students?: number | null; leading: boolean; presence?: boolean; exams: { level: string; section: number; module: string | null }[] };
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const dayName = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return DAYS[new Date(y, m - 1, d).getDay()]; };
const roomFloor = (it: SupItem) => `${it.room || ''}${it.floor != null ? ` (الطابق ${it.floor})` : ''}`;
const leadRooms = (l: SupItem[]) => l.map(i => `${roomFloor(i)}: ${i.students ?? 0} طالبا`);
const leadTotal = (l: SupItem[]) => l.reduce((t, i) => t + (i.students || 0), 0);
const examLine = (it: SupItem) => it.exams.map(e => `${e.level} م${e.section}${e.module ? ` — ${e.module}` : ''}`).join(' / ');

function group(items: SupItem[]) {
  const m = new Map<string, SupItem[]>();
  for (const it of items) { if (!m.has(it.date)) m.set(it.date, []); m.get(it.date)!.push(it); }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export default function ProfSupervisionTab({ items, name }: { items: SupItem[]; name: string }) {
  const days = group(items);
  const leadDays = new Set(items.filter(i => i.leading).map(i => i.date));
  const supDays = new Set(items.filter(i => !i.leading).map(i => i.date));

  function print() {
    const w = window.open('', '_blank');
    if (!w) return;
    const rows = days.map(([d, its]) => {
      const lead = its.filter(i => i.leading);
      const sup = its.filter(i => !i.leading).sort((a, b) => a.period - b.period);
      const leadPeriods = [...new Set(lead.map(i => i.period))];
      return [
        ...leadPeriods.map(p => { const l = lead.filter(i => i.period === p); return `<tr><td>${escHtml(dayName(d))} ${escHtml(fmtDay(d))}</td><td class="c">${p}<br><small dir="ltr">${periodTime(p)}</small></td><td><b>مسؤول المقياس</b>: ${escHtml(l[0] ? examLine(l[0]) : '')}<br>${leadRooms(l).map(x => escHtml(x)).join('<br>')}<br><b>المجموع: ${leadTotal(l)} طالبا</b></td></tr>`; }),
        ...sup.map(i => `<tr><td>${escHtml(dayName(d))} ${escHtml(fmtDay(d))}</td><td class="c">${i.period}<br><small dir="ltr">${periodTime(i.period)}</small></td><td>${i.presence ? '<b>حضور</b> — يُحدَّد مكانك عند الوصول' : `حراسة — <b>${escHtml(roomFloor(i))}</b><br><small>${escHtml(examLine(i))}</small>`}</td></tr>`),
      ].join('');
    }).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>حراساتي</title><style>
      @page{size:A4;margin:15mm}body{font-family:Arial,sans-serif;direction:rtl;font-size:13px;margin:0}
      .h{text-align:center;font-weight:bold;line-height:1.6;border-bottom:2px solid #000;padding-bottom:6px}h1{text-align:center;font-size:19px;margin:14px 0 6px}
      .n{text-align:center;font-weight:bold;margin-bottom:12px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:7px;text-align:right}th{background:#e5e5e5}.c{text-align:center}
    </style></head><body><div class="h">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية<br>امتحانات السداسي الأول — <span dir="ltr">2026/2027</span></div>
    <h1>جدول حراستي</h1><div class="n">الأستاذ(ة): ${escHtml(name)}</div>
    <table><thead><tr><th style="width:26%">اليوم</th><th class="c" style="width:10%">الفترة</th><th>المهمة والقاعة</th></tr></thead><tbody>${rows}</tbody></table>
    <script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }

  return (
    <div dir="rtl" className="space-y-3 max-w-3xl mx-auto">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center justify-between flex-wrap gap-2">
        <div>
          <p className="font-bold text-[#1a3a6b]">حراساتي — امتحانات السداسي الأول</p>
          <p className="text-xs text-gray-500">{supDays.size} يوم {items.some(i => i.presence) ? 'حضور' : 'حراسة'}{leadDays.size ? ` · مسؤول مقياس في ${leadDays.size} يوم` : ''}</p>
        </div>
        {items.length > 0 && <button onClick={print} className="bg-[#c9a227] text-white px-4 py-2 rounded-xl text-xs font-bold">طباعة</button>}
      </div>
      {!items.length ? <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">لا حراسة مسندة إليك.</p> : days.map(([d, its]) => {
        const lead = its.filter(i => i.leading);
        const leadPeriods = [...new Set(lead.map(i => i.period))];
        return (
          <div key={d} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <p className="px-4 py-2 bg-gray-50 border-b border-gray-100 font-bold text-sm text-[#1a3a6b]">{dayName(d)} {fmtDay(d)}</p>
            <div className="divide-y divide-gray-50">
              {leadPeriods.map(p => {
                const l = lead.filter(i => i.period === p);
                return (
                  <div key={'l' + p} className="px-4 py-2.5 flex gap-3">
                    <span className="w-24 shrink-0 text-xs font-bold text-gray-500">الفترة {p}<span className="block font-normal" dir="ltr">{periodTime(p)}</span></span>
                    <div><p className="text-sm font-bold text-gray-900">مسؤول المقياس: {l[0] ? examLine(l[0]) : ''}</p>
                      {leadRooms(l).map((x, k) => <p key={k} className="text-xs text-gray-600">{x}</p>)}
                      <p className="text-xs font-bold text-[#1a3a6b] mt-0.5">المجموع: {leadTotal(l)} طالبا</p></div>
                  </div>
                );
              })}
              {its.filter(i => !i.leading).sort((a, b) => a.period - b.period).map((i, k) => (
                <div key={k} className="px-4 py-2.5 flex gap-3">
                  <span className="w-24 shrink-0 text-xs font-bold text-gray-500">الفترة {i.period}<span className="block font-normal" dir="ltr">{periodTime(i.period)}</span></span>
                  {i.presence
                    ? <div><p className="text-sm font-bold text-[#1a3a6b]">حضور</p><p className="text-xs text-gray-500">يُحدَّد مكانك عند وصولك، قبل بداية الامتحان بربع ساعة</p></div>
                    : <div><p className="text-sm font-bold text-[#1a3a6b]">حراسة — {roomFloor(i)}</p><p className="text-xs text-gray-500">{examLine(i)}</p></div>}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
