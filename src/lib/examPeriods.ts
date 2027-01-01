// مواعيد فترات امتحانات السداسي الأول 2026/2027
export const EXAM_PERIODS: Record<number, { from: string; to: string }> = {
  1: { from: '08:30', to: '10:30' },
  2: { from: '11:00', to: '13:00' },
  3: { from: '13:30', to: '15:30' },
};
// «من 08:30 إلى 10:30»: صيغة عربية لا يقلبها أي متصفح
export const periodTime = (p?: number | null) => (p && EXAM_PERIODS[p] ? `من ${EXAM_PERIODS[p].from} إلى ${EXAM_PERIODS[p].to}` : '');
// «الفترة 1 (من 08:30 إلى 10:30)»
export const periodFull = (p?: number | null) => (p ? `الفترة ${p}${EXAM_PERIODS[p] ? ` (${periodTime(p)})` : ''}` : '');
