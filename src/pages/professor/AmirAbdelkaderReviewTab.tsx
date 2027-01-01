import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, Download } from 'lucide-react';
import { ctx } from '../../lib/academicContext';

// للعميد ونائبيه: كل مواضيع الأساتذة المرسلة لمشروع دكتوراه الأمير عبد القادر
export default function AmirAbdelkaderReviewTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('amir_abdelkader_proposals')
        .select('title, description, created_at, professors(last_name, first_name, rank, email)')
        .eq('academic_year', ctx.year)
        .order('created_at', { ascending: true });
      setRows(data || []);
      setLoading(false);
    })();
  }, []);

  function exportCsv() {
    const header = ['الاسم واللقب', 'الرتبة', 'البريد', 'الموضوع', 'الوصف', 'تاريخ الإرسال'];
    const lines = rows.map(r => [
      `${r.professors?.last_name || ''} ${r.professors?.first_name || ''}`,
      r.professors?.rank || '', r.professors?.email || '', r.title || '', r.description || '',
      new Date(r.created_at).toLocaleString('ar-DZ'),
    ]);
    const csv = '\uFEFF' + [header, ...lines].map(row => row.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'مواضيع-مشروع-الأمير-عبد-القادر.csv'; a.click();
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  return (
    <div dir="rtl" className="space-y-4 max-w-4xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="font-bold text-[#1a3a6b] text-lg">مشروع دكتوراه الأمير عبد القادر — المواضيع المرسلة ({rows.length})</h2>
        <button onClick={exportCsv} disabled={!rows.length}
          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          <Download className="w-4 h-4" /> تصدير CSV
        </button>
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="bg-gray-50 border-b border-gray-100">
            <th className="text-right font-semibold px-4 py-2.5">الأستاذ</th>
            <th className="text-right font-semibold px-4 py-2.5">الرتبة</th>
            <th className="text-right font-semibold px-4 py-2.5">الموضوع</th>
            <th className="text-right font-semibold px-4 py-2.5">الوصف</th>
            <th className="text-right font-semibold px-4 py-2.5">تاريخ الإرسال</th>
          </tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-gray-50 align-top">
                <td className="px-4 py-2.5 whitespace-nowrap">{r.professors?.last_name} {r.professors?.first_name}</td>
                <td className="px-4 py-2.5 whitespace-nowrap text-gray-500">{r.professors?.rank}</td>
                <td className="px-4 py-2.5">{r.title}</td>
                <td className="px-4 py-2.5 text-gray-500">{r.description || '—'}</td>
                <td className="px-4 py-2.5 whitespace-nowrap text-gray-400 text-xs">{new Date(r.created_at).toLocaleString('ar-DZ')}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="text-center py-8 text-gray-400">لا مواضيع مُرسَلة بعد</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
