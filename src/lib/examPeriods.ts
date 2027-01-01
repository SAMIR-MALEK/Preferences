// مواعيد فترات امتحانات السداسي الأول 2026/2027
export const EXAM_PERIODS: Record<number, { from: string; to: string }> = {
  1: { from: '08:30', to: '10:30' },
  2: { from: '11:00', to: '13:00' },
  3: { from: '13:30', to: '15:30' },
};
// \u2066…\u2069: عزل اتجاه النص من اليسار لليمين، فتبقى «08:30 - 10:30» بهذا الترتيب داخل أي نص عربي
export const periodTime = (p?: number | null) => (p && EXAM_PERIODS[p] ? `\u2066${EXAM_PERIODS[p].from} - ${EXAM_PERIODS[p].to}\u2069` : '');
// «الفترة 1 (08:30 - 10:30)»
export const periodFull = (p?: number | null) => (p ? `الفترة ${p}${EXAM_PERIODS[p] ? ` (${periodTime(p)})` : ''}` : '');
