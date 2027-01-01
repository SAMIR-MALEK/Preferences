// ═══════════════════════════════════════════════════════════════════════════
// السياق الأكاديمي — مصدر واحد للموسم والسداسي في المنصة كلها
//   ctx.year   الموسم الجاري، مثل '2026-2027' (في قاعدة البيانات)
//   ctx.label  نفسه للعرض، مثل '2026/2027'
//   ctx.sem    السداسي الذي يُدرَّس الآن (التوقيت، الغيابات، الحصص، فضاء الطالب والأستاذ…)
//   ctx.prep   السداسي الذي يُحضَّر (الرغبات، الإسناد، الإعلان)
//   ctx.exam   سداسي دورة الامتحانات الجارية (البرنامج، القاعات، المراقبة، الإقصاء والطعون)
// تُقرأ القيم من جدول platform_context مرة واحدة قبل عرض المنصة.
// لا تُحفظ في ثوابت على مستوى الملف: تُقرأ عند الاستعمال (ctx.year) لأنها تُحمَّل بعد استيراد الملفات.
// ═══════════════════════════════════════════════════════════════════════════
import { supabase } from './supabase';

const DEFAULT = { year: '2026-2027', sem: 1 as 1 | 2, prep: 2 as 1 | 2, exam: 1 as 1 | 2 };

export const ctx = {
  year: DEFAULT.year,
  sem: DEFAULT.sem,
  prep: DEFAULT.prep,
  exam: DEFAULT.exam,
  loaded: false,
  get label() { return this.year.replace('-', '/'); },
  /** السنوات السابقة للعرض، الأحدث أولا: ['2025/2026', '2024/2025', …] */
  previousYears(n = 3) {
    const y = parseInt(this.year.slice(0, 4), 10);
    return Array.from({ length: n }, (_, i) => `${y - i - 1}/${y - i}`);
  },
};

export const semName = (s: number) => (s === 2 ? 'الثاني' : 'الأول');

let loading: Promise<void> | null = null;
export function loadAcademicContext(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      try {
        const res = await Promise.race([
          supabase.from('platform_context').select('*').eq('id', 1).maybeSingle(),
          new Promise<any>(r => setTimeout(() => r({ data: null }), 4000)),
        ]);
        const d = (res as any)?.data;
        if (d?.academic_year) {
          ctx.year = d.academic_year;
          ctx.sem = d.current_semester === 2 ? 2 : 1;
          ctx.prep = d.prep_semester === 2 ? 2 : 1;
          ctx.exam = d.exam_semester === 2 ? 2 : 1;
        }
      } catch { /* تبقى القيم الافتراضية */ }
      ctx.loaded = true;
    })();
  }
  return loading;
}
