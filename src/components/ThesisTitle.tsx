// لغة المذكرة: عنوان بلا أي حرف عربي وفيه حروف لاتينية = مذكرة تُنجز باللغة الإنجليزية
// (الأستاذ يختار ذلك في نموذج الاقتراح، ويكتب العنوان الإنجليزي في الخانة الرئيسية)

export const isEnglishThesis = (t: any) => {
  const s = String(t ?? '');
  return !/[؀-ۿ]/.test(s) && /[A-Za-z]/.test(s);
};

export const EN_LABEL = 'مذكرة باللغة الإنجليزية';

export function EnBadge() {
  return (
    <span className="inline-block align-middle text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200 rounded-full px-2 py-0.5 whitespace-nowrap">
      {EN_LABEL}
    </span>
  );
}

// عرض عنوان المذكرة: الإنجليزي من اليسار إلى اليمين مع الوسم، والعربي كما هو
export function ThesisTitle({ t, className = '', as: Tag = 'p' }: { t: any; className?: string; as?: 'p' | 'h2' | 'span' }) {
  if (!isEnglishThesis(t)) return <Tag className={className}>{t}</Tag>;
  return (
    <Tag className={className}>
      <span className="block mb-1"><EnBadge /></span>
      <span dir="ltr" className="block text-left">{t}</span>
    </Tag>
  );
}
