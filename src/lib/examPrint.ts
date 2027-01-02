// ═══════════════════════════════════════════════════════════════════════════
// مطبوعات الامتحانات: قائمة الحضور (أفقية، كل المقاييس)، محضر سير الامتحان، محضر تسليم الأوراق
// PDF عبر نافذة الطباعة، وقائمة الحضور أيضا Excel.
// ═══════════════════════════════════════════════════════════════════════════
import XLSX from 'xlsx-js-style';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { escHtml, fmtDay } from './attendance';
import { periodFull, periodTime, EXAM_PERIODS } from './examPeriods';
import { ctx as ac, semName } from './academicContext';

export type PStudent = { id: string; last_name: string; first_name: string; mat: string; section: number; room_id: string | null; exclusions: { module_id: string }[] };
export type PProg = { id: string; section: number; exam_date: string; module_id: string | null; module_name: string | null };
export type PCtx = {
  levelLabel: string; department?: string; period: number | null; year: string;
  roomName: (id: string) => string;
  sectionRooms: Record<number, string[]>;
  students: PStudent[]; // غير المنقطعين
};

const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export function dayName(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return DAYS[new Date(y, m - 1, d).getDay()];
}
const periodLabel = (p: number | null) => periodFull(p);
const deptLine = (d?: string) => (d === 'عام' ? 'قسم القانون العام' : d === 'خاص' ? 'قسم القانون الخاص' : '');
const byName = (a: PStudent, b: PStudent) => (a.last_name || '').localeCompare(b.last_name || '', 'ar') || (a.first_name || '').localeCompare(b.first_name || '', 'ar');
export const roomList = (ctx: PCtx, sec: number, rid: string) => ctx.students.filter(s => s.section === sec && s.room_id === rid).sort(byName);
const isExcluded = (s: PStudent, moduleId: string | null) => !!moduleId && s.exclusions.some(e => e.module_id === moduleId);

function openPrint(title: string, css: string, body: string): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>${escHtml(title)}</title><style>
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}
    body{font-family:Arial,sans-serif;direction:rtl;color:#000;margin:0}
    .sheet{page-break-after:always}.sheet:last-child{page-break-after:auto}
    table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;text-align:right}.c{text-align:center}
    ${css}</style></head><body>${body}<script>window.onload=function(){window.print();}<\/script></body></html>`);
  w.document.close();
  return true;
}

// خانة المقصى: شطب بخطين (SVG يُطبع حتى لو كانت «خلفيات الصفحة» معطلة في الطباعة) + كلمة «مقصى»
const EX_CELL = '<td class="ex"><div class="x"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/></svg><span>مقصى</span></div></td>';
const ltr = (t: string) => `<span dir="ltr">${escHtml(t)}</span>`;

// ─── 1) قائمة الحضور: أفقية، ورقة لكل قاعة، عمود لكل مقياس ───
function examsOf(prog: PProg[], sec: number) {
  return prog.filter(p => p.section === sec).sort((a, b) => a.exam_date.localeCompare(b.exam_date));
}

// عدد الطلبة في كل ورقة من قائمة الحضور (الطباعة وملف Excel)
const PER_SHEET = 21;

// ضبط طباعة ملف Excel: SheetJS لا يكتب إعداد الصفحة، فنضيفه إلى ملفات الأوراق داخل الحزمة:
// A4 أفقية، في الوسط، بنسبة تصغير محسوبة تُدخل عرض الجدول و21 طالبا في الصفحة، فاصل صفحة بعد كل
// 21 طالبا، والرأس يتكرر في كل صفحة. (لا نستعمل «ملاءمة الصفحة» لأن Excel يتجاهل معها فواصل الصفحات)
function writePrintableXlsx(wb: any, fileName: string, breaks: number[][], scales: number[]) {
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const files = unzipSync(new Uint8Array(buf));
  wb.SheetNames.forEach((_: string, i: number) => {
    const path = `xl/worksheets/sheet${i + 1}.xml`;
    if (!files[path]) return;
    let x = strFromU8(files[path]);
    const setup = `<printOptions horizontalCentered="1"/>`;
    const page = `<pageSetup paperSize="9" orientation="landscape" scale="${scales[i] || 100}"/>`;
    const brk = breaks[i]?.length ? `<rowBreaks count="${breaks[i].length}" manualBreakCount="${breaks[i].length}">${breaks[i].map(r => `<brk id="${r}" max="16383" man="1"/>`).join('')}</rowBreaks>` : '';
    x = x.replace(/(<pageMargins[^>]*\/>)/, `${setup}$1${page}${brk}`);
    files[path] = strToU8(x);
  });
  const out = zipSync(files);
  const url = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function printAttendance(ctx: PCtx, prog: PProg[], sections: number[]): string | null {
  const sheets: string[] = [];
  for (const sec of sections) {
    const exams = examsOf(prog, sec);
    if (!exams.length) continue;
    for (const rid of ctx.sectionRooms[sec] || []) {
      const list = roomList(ctx, sec, rid);
      if (!list.length) continue;
      const head = exams.map(e => `<th class="c mod"><div>${escHtml(dayName(e.exam_date))} ${escHtml(fmtDay(e.exam_date))}</div><div class="mn">${escHtml(e.module_name || '—')}</div><div class="tm" dir="ltr">${escHtml(periodTime(ctx.period) || periodLabel(ctx.period))}</div></th>`).join('');
      // 21 طالبا في كل ورقة (سعة أغلب القاعات)؛ الرأس يتكرر في كل ورقة
      const PER = PER_SHEET, pages = Math.ceil(list.length / PER);
      for (let pg = 0; pg < pages; pg++) {
      const chunk = list.slice(pg * PER, pg * PER + PER);
      const rows = chunk.map((s, k) => { const i = pg * PER + k; return `<tr><td class="c">${i + 1}</td><td class="nm">${escHtml(s.last_name)}</td><td class="nm">${escHtml(s.first_name)}</td>${
        exams.map(e => isExcluded(s, e.module_id) ? EX_CELL : '<td></td>').join('')}</tr>`; }).join('');
      sheets.push(`<div class="sheet">
        <div class="top"><span>جامعة محمد البشير الإبراهيمي — برج بوعريريج · كلية الحقوق والعلوم السياسية${deptLine(ctx.department) ? ` · ${deptLine(ctx.department)}` : ''}</span><span>السنة الجامعية: ${ltr(ctx.year)}</span></div>
        <div class="ttl"><b>محضر امتحان السداسي ${semName(ac.exam)} — ${escHtml(ctx.levelLabel)}</b><span>المجموعة ${sec} — ${escHtml(ctx.roomName(rid))} — عدد الطلبة: ${list.length}${pages > 1 ? ` — الورقة ${pg + 1}/${pages}` : ''}</span></div>
        <table><thead><tr><th class="c" style="width:30px">الرقم</th><th style="width:15%">اللقب</th><th style="width:13%">الاسم</th>${head}</tr></thead>
        <tbody>${rows}</tbody></table></div>`);
      }
    }
  }
  if (!sheets.length) return 'لا يوجد امتحان مبرمج أو طلبة موزعون لهذا الاختيار';
  const ok = openPrint('قائمة الحضور', `
    @page{size:A4 landscape;margin:6mm}
    body{font-size:11px}
    /* ارتفاعات ثابتة بالمليمتر: 198 مم للورقة = 6 (سطر الكلية) + 9 (العنوان) + 15 (رأس الجدول) + 21 × 7.9 مم للطلبة (مع هامش للحدود) */
    .sheet{height:198mm;overflow:hidden}
    .top{display:flex;justify-content:space-between;align-items:center;height:6mm;font-weight:bold;font-size:10px;border-bottom:1.5px solid #000}
    .ttl{display:flex;justify-content:space-between;align-items:center;height:9mm;font-size:13px;font-weight:bold}.ttl b{font-size:15px}
    th,td{padding:2px 4px}thead th{height:15mm;background:#e5e5e5;font-size:11px;vertical-align:middle}
    tbody td{height:7.9mm}
    thead{display:table-header-group}tr{page-break-inside:avoid}
    th.mod .mn{font-size:12px;font-weight:bold;margin:2px 0}th.mod .tm{font-weight:normal}
    td.nm{font-size:15px;font-weight:bold;white-space:nowrap;overflow:hidden}tbody td.c{font-size:13px}
    td.ex{padding:0;position:relative}td.ex .x{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
    td.ex svg{position:absolute;inset:0;width:100%;height:100%}td.ex line{stroke:#000;stroke-width:1.2;vector-effect:non-scaling-stroke}
    td.ex span{position:relative;background:#fff;padding:0 4px;font-weight:bold;font-size:10px}
  `, sheets.join(''));
  return ok ? null : 'المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع';
}

export function excelAttendance(ctx: PCtx, prog: PProg[], sections: number[], fileName: string): string | null {
  const wb = XLSX.utils.book_new();
  const border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
  const base = { font: { name: 'Arial', sz: 11 }, alignment: { horizontal: 'right', vertical: 'center', readingOrder: 2, wrapText: true }, border };
  const center = { ...base, alignment: { ...base.alignment, horizontal: 'center' } };
  const head = { ...center, font: { name: 'Arial', sz: 10, bold: true }, fill: { fgColor: { rgb: 'E5E5E5' } } };
  const nameS = { ...base, font: { name: 'Arial', sz: 13, bold: true } };
  const ex = { ...center, font: { name: 'Arial', sz: 10, bold: true }, fill: { fgColor: { rgb: 'BFBFBF' } } };
  const title = { font: { name: 'Arial', sz: 14, bold: true }, alignment: { horizontal: 'center', vertical: 'center', readingOrder: 2 } };
  const used = new Set<string>();
  const breaks: number[][] = [], scales: number[] = [], titles: any[] = [];
  for (const sec of sections) {
    const exams = examsOf(prog, sec);
    if (!exams.length) continue;
    for (const rid of ctx.sectionRooms[sec] || []) {
      const list = roomList(ctx, sec, rid);
      if (!list.length) continue;
      const ncol = 3 + exams.length;
      const aoa: any[][] = [
        [{ v: `محضر امتحان السداسي ${semName(ac.exam)} — ${ctx.levelLabel}`, s: title }],
        [{ v: `السنة الجامعية ${ctx.year} — المجموعة ${sec} — ${ctx.roomName(rid)} — عدد الطلبة: ${list.length}`, s: { ...title, font: { name: 'Arial', sz: 12, bold: true } } }],
        [{ v: '', s: head }, { v: '', s: head }, { v: '', s: head }, ...exams.map(e => ({ v: `${dayName(e.exam_date)} ${fmtDay(e.exam_date)}`, s: head }))],
        [{ v: '', s: head }, { v: '', s: head }, { v: '', s: head }, ...exams.map(e => ({ v: e.module_name || '—', s: head }))],
        [{ v: 'الرقم', s: head }, { v: 'اللقب', s: head }, { v: 'الاسم', s: head }, ...exams.map(() => ({ v: periodTime(ctx.period) || periodLabel(ctx.period), s: head }))],
        ...list.map((s, i) => [
          { v: i + 1, t: 'n', s: center }, { v: s.last_name || '', s: nameS }, { v: s.first_name || '', s: nameS },
          ...exams.map(e => (isExcluded(s, e.module_id) ? { v: 'مقصى', s: ex } : { v: '', s: base })),
        ]),
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: ncol - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: ncol - 1 } }];
      ws['!cols'] = [{ wch: 6 }, { wch: 22 }, { wch: 20 }, ...exams.map(() => ({ wch: 20 }))];
      const HEAD = [24, 20, 20, 32, 18], ROW = 22;
      ws['!rows'] = [...HEAD.map(h => ({ hpt: h })), ...list.map(() => ({ hpt: ROW }))];
      (ws as any)['!views'] = [{ RTL: true }];
      (ws as any)['!margins'] = { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0.1, footer: 0.1 };
      // فاصل صفحة بعد كل 21 طالبا (الرأس 5 أسطر)
      const np = Math.ceil(list.length / PER_SHEET);
      breaks.push(Array.from({ length: np - 1 }, (_, k) => 5 + (k + 1) * PER_SHEET));
      // نسبة التصغير: مساحة الطباعة في A4 أفقية بهذه الهوامش ≈ 805 × 545 نقطة (عرض العمود محسوب بهامش أمان، لأن LibreOffice يعرضه أعرض من Excel)
      const widthPt = (ws['!cols'] as any[]).reduce((t, c) => t + (c.wch * 8 + 5) * 0.75, 0);
      const heightPt = HEAD.reduce((t, h) => t + h, 0) + Math.min(list.length, PER_SHEET) * ROW;
      scales.push(Math.max(10, Math.min(100, Math.floor(Math.min(805 / widthPt, 545 / heightPt) * 95))));
      let name = `م${sec} ${ctx.roomName(rid)}`.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
      while (used.has(name)) name = name.slice(0, 28) + '_' + used.size;
      used.add(name);
      XLSX.utils.book_append_sheet(wb, ws, name);
      titles.push({ Name: '_xlnm.Print_Titles', Sheet: wb.SheetNames.length - 1, Ref: `'${name.replace(/'/g, "''")}'!$1:$5` });
    }
  }
  if (!wb.SheetNames.length) return 'لا يوجد امتحان مبرمج أو طلبة موزعون لهذا الاختيار';
  (wb as any).Workbook = { Views: [{ RTL: true }], Names: titles };
  writePrintableXlsx(wb, fileName, breaks, scales);
  return null;
}

// ─── 2) محضر سير الامتحان: ورقة لكل قاعة في كل امتحان ───
export function printConduct(ctx: PCtx, exams: PProg[], supervisorsOf: (date: string, roomId: string) => string[]): string | null {
  const sheets: string[] = [];
  for (const e of [...exams].sort((a, b) => a.exam_date.localeCompare(b.exam_date) || a.section - b.section)) {
    for (const rid of ctx.sectionRooms[e.section] || []) {
      const list = roomList(ctx, e.section, rid);
      if (!list.length) continue;
      const nEx = list.filter(s => isExcluded(s, e.module_id)).length;
      const sup = supervisorsOf(e.exam_date, rid);
      const lines = sup.length ? sup : ['', '', '', ''];
      sheets.push(`<div class="sheet">
        <div class="rep">الجمهورية الجزائرية الديمقراطية الشعبية<br>وزارة التعليم العالي والبحث العلمي</div>
        <div class="uni">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية${deptLine(ctx.department) ? `<br>${deptLine(ctx.department)}` : ''}</div>
        <div class="band">محضر سير الامتحان<div>— السداسي ${semName(ac.exam)} —</div></div>
        <div class="f"><b>اليوم:</b> ${escHtml(dayName(e.exam_date))} ${escHtml(fmtDay(e.exam_date))}</div>
        <div class="f"><b>المستوى:</b> ${escHtml(ctx.levelLabel)} — المجموعة ${e.section}</div>
        <div class="f"><b>القاعة:</b> ${escHtml(ctx.roomName(rid))}</div>
        <div class="f"><b>المقياس:</b> ${escHtml(e.module_name || '—')}</div>
        <div class="f"><b>التوقيت:</b> ${ctx.period && EXAM_PERIODS[ctx.period] ? `الفترة ${ctx.period} — من <span dir="ltr">${EXAM_PERIODS[ctx.period].from}</span> إلى <span dir="ltr">${EXAM_PERIODS[ctx.period].to}</span>` : 'من: ............ إلى: ............'}</div>
        <div class="f"><b>عدد المسجلين:</b> ${list.length}${nEx ? ` (منهم ${nEx} مقصى)` : ''}</div>
        <div class="f"><b>عدد الأوراق:</b> <span class="dots"></span></div>
        <div class="f"><b>عدد الغائبين:</b> <span class="dots"></span></div>
        <div class="f"><b>ملاحظات:</b> <span class="dots"></span></div>
        <div class="dots full"></div><div class="dots full"></div><div class="dots full"></div>
        <div class="f" style="margin-top:14px"><b><u>أسماء وتوقيع المراقبين:</u></b></div>
        <table class="sup"><thead><tr><th class="c" style="width:30px">الرقم</th><th>الاسم واللقب</th><th class="c" style="width:35%">التوقيع</th></tr></thead>
        <tbody>${lines.map((n, i) => `<tr><td class="c">${i + 1}</td><td>${escHtml(n)}</td><td></td></tr>`).join('')}</tbody></table>
      </div>`);
    }
  }
  if (!sheets.length) return 'لا يوجد امتحان مبرمج أو طلبة موزعون لهذا الاختيار';
  const ok = openPrint('محضر سير الامتحان', `
    @page{size:A4 portrait;margin:14mm}
    body{font-size:14px}
    .rep{text-align:center;font-weight:bold;line-height:1.6}
    .uni{font-weight:bold;line-height:1.6;margin-top:8px;border-bottom:2px solid #000;padding-bottom:6px}
    .band{background:#e5e5e5;text-align:center;font-size:22px;font-weight:bold;padding:8px;margin:14px 0}.band div{font-size:14px}
    .f{margin:10px 0;display:flex;gap:6px;align-items:flex-end}.f b{white-space:nowrap}
    .dots{flex:1;border-bottom:1px dotted #000;height:16px;display:inline-block;min-width:60%}.dots.full{display:block;margin:14px 0;width:100%}
    table.sup td,table.sup th{padding:8px;height:32px}table.sup th{background:#e5e5e5}
  `, sheets.join(''));
  return ok ? null : 'المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع';
}

// ─── 3) محضر تسليم أوراق الامتحان: ورقة لكل مقياس في كل مجموعة ───
export function printHandover(ctx: PCtx, exams: PProg[], leadsOf: (programId: string) => string[]): string | null {
  const sheets: string[] = [];
  for (const e of [...exams].sort((a, b) => a.exam_date.localeCompare(b.exam_date) || a.section - b.section)) {
    const rooms = (ctx.sectionRooms[e.section] || []).filter(rid => roomList(ctx, e.section, rid).length);
    if (!rooms.length) continue;
    const leads = leadsOf(e.id);
    const pledges = (leads.length ? leads : ['']).map(n => `
      <div class="pl"><p>أنا الأستاذ(ة): <b>${n ? escHtml(n) : '.........................................'}</b> مسؤول(ة) مقياس: <b>${escHtml(e.module_name || '—')}</b></p>
      <p>أشهد أني استلمت: ............. ورقة، وأتعهد بتسليم النقاط خلال 24 ساعة من تاريخ إجراء الامتحان.</p>
      <div class="sg"><span>برج بوعريريج في: ............................</span><span>الإمضاء: ............................</span></div></div>`).join('');
    sheets.push(`<div class="sheet">
      <div class="uni">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية${deptLine(ctx.department) ? `<br>${deptLine(ctx.department)}` : ''}<br>السنة الجامعية: ${ltr(ctx.year)}<br>امتحانات السداسي ${semName(ac.exam)} — ${escHtml(ctx.levelLabel)}</div>
      <h1>محضر تسليم أوراق الامتحان</h1>
      <div class="sub">المقياس: ${escHtml(e.module_name || '—')} — المجموعة ${e.section} — ${escHtml(dayName(e.exam_date))} ${escHtml(fmtDay(e.exam_date))}${ctx.period ? ` — ${periodLabel(ctx.period)}` : ''}</div>
      <table><thead><tr><th class="c">القاعة</th><th class="c" style="width:26%">الأستاذ</th><th class="c">المجموعة</th><th class="c">المقياس</th><th class="c" style="width:12%">عدد الأوراق المسلّمة</th><th class="c" style="width:14%">الإمضاء</th></tr></thead>
      <tbody>${rooms.map(rid => `<tr><td class="c"><b>${escHtml(ctx.roomName(rid))}</b></td><td></td><td class="c">المجموعة ${e.section}</td><td class="c">${escHtml(e.module_name || '—')}</td><td></td><td></td></tr>`).join('')}</tbody></table>
      ${pledges}
    </div>`);
  }
  if (!sheets.length) return 'لا يوجد امتحان مبرمج أو طلبة موزعون لهذا الاختيار';
  const ok = openPrint('محضر تسليم أوراق الامتحان', `
    @page{size:A4 portrait;margin:14mm}
    body{font-size:13px}
    .uni{font-weight:bold;line-height:1.6;border-bottom:2px solid #000;padding-bottom:6px}
    h1{text-align:center;font-size:20px;text-decoration:underline;margin:18px 0 6px}.sub{text-align:center;font-weight:bold;margin-bottom:14px}
    th,td{padding:8px;height:40px}th{background:#e5e5e5}
    .pl{margin-top:34px;line-height:2}.pl p{margin:0}.sg{display:flex;justify-content:space-between;margin-top:8px}
  `, sheets.join(''));
  return ok ? null : 'المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع';
}
