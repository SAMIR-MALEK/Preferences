import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { MessageSquareText, Loader2 } from 'lucide-react';

// آراء مسؤولي الميدان والشعبة والتخصصات في عناوين المذكرات.
// يراها فقط رئيسا القسمين (كلٌّ قسمه)، نائب العميد والعميد. القرار يبقى للجنة العلمية.

export const FO_ROLE: Record<string, string> = {
  field_head: 'مسؤول الميدان',
  branch_head: 'مسؤول شعبة الحقوق',
  spec_head: 'مسؤول التخصص',
};
export const FO_DEADLINE_LABEL = 'الثلاثاء 08 ديسمبر 2026 على 12:00';
const DEPT: Record<string, string> = { 'عام': 'القانون العام', 'خاص': 'القانون الخاص' };

// الأساتذة الذين لم يرسلوا عناوينهم (دون المتعاقدين والمعفيين)
export function NotSent({ list }: { list: string[] }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-2 text-right">
        <span className="text-sm font-bold text-amber-900">لم يرسلوا عناوينهم: {list.length} أستاذا</span>
        <span className="text-xs text-amber-700">{open ? 'إخفاء' : 'عرض'}</span>
      </button>
      {open && <p className="text-xs text-amber-900 leading-loose mt-2">{list.join('، ')}</p>}
    </div>
  );
}

export default function FieldOpinionsView() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.rpc('tfo_admin_view').then(({ data, error }) => {
      if (error) setErr(error.message); else setData(data);
      setLoading(false);
    });
  }, []);

  if (loading) return <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>;
  if (err || !data) return null;   // غير مصرح أو الوحدة غير مثبتة: لا شيء يظهر
  const specs: any[] = data.specs || [];
  const all = specs.flatMap(s => s.holders || []);
  const done = all.filter(h => h.opinion).length;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-2">
          <MessageSquareText className="w-5 h-5 text-[#1a3a6b] shrink-0 mt-0.5" />
          <div>
            <h3 className="font-bold text-gray-800 text-sm">آراء مسؤولي الميدان والشعبة والتخصصات</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {data.open ? `مفتوح إلى غاية ${FO_DEADLINE_LABEL}` : 'انتهى أجل إبداء الرأي'} — لا يراها أصحاب العناوين.
            </p>
          </div>
        </div>
        <span className="text-xs font-bold rounded-full px-3 py-1 bg-[#1a3a6b]/10 text-[#1a3a6b]">{done} رأيا من {all.length} منتظرا</span>
      </div>

      {(data.not_sent || []).length > 0 && <div className="px-5 pt-4"><NotSent list={data.not_sent} /></div>}
      {specs.length === 0 ? (
        <p className="px-5 py-6 text-sm text-gray-400 text-center">لا توجد تخصصات بعناوين مرسلة</p>
      ) : (
        <div className="divide-y divide-gray-100">
          {specs.map(s => (
            <div key={s.spec_id} className="px-5 py-4 space-y-2">
              <p className="text-sm font-bold text-gray-800">
                {s.spec_name} <span className="text-xs font-normal text-gray-400">— {DEPT[s.department] || s.department} — {s.n} عنوانا</span>
              </p>
              {(s.holders || []).length === 0 && <p className="text-xs text-amber-700">لا يوجد مسؤول معيّن لهذا التخصص في صفحة الهيكل.</p>}
              {(s.holders || []).map((h: any, i: number) => (
                <div key={i} className={`rounded-xl px-3 py-2 text-sm ${h.opinion ? 'bg-gray-50 border border-gray-100' : 'border border-dashed border-gray-200'}`}>
                  <p className="text-xs text-gray-500 mb-0.5">
                    <span className="font-semibold text-[#1a3a6b]">{FO_ROLE[h.role] || h.role}</span> — {h.name}
                    {h.updated_at && <span className="text-gray-400"> — {new Date(h.updated_at).toLocaleString('ar-DZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</span>}
                  </p>
                  {h.opinion
                    ? <p className="text-gray-800 whitespace-pre-line leading-relaxed">{h.opinion}</p>
                    : <p className="text-xs text-gray-400">لم يُبدِ رأيه بعد</p>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
