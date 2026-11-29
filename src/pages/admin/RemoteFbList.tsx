import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Video, Loader2 } from 'lucide-react';
import MakeupFbModal from './MakeupFbModal';

// الحصص عن بعد القادمة (يبرمجها الأستاذ) — زر النشر في فيسبوك فقط، دون الرابط
const pad = (n: any) => (n == null ? '' : String(n).padStart(2, '0'));

export default function RemoteFbList({ canFb, openMatch }: { canFb: boolean; openMatch?: { startsAt: string; module: string } | null }) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<any>(null);

  async function load() {
    setLoading(true); setErr('');
    const { data, error } = await supabase.rpc('rs_admin_list');
    if (error) setErr(error.message);
    else {
      const list = (data as any[]) || [];
      setRows(list);
      // بعد «حفظ ونشر» من نموذج البرمجة: تُفتح نافذة النشر للحصة الجديدة مباشرة
      if (openMatch) {
        const t = new Date(openMatch.startsAt).getTime();
        const hit = list.find(r => new Date(r.starts_at).getTime() === t && r.module === openMatch.module && !r.fb_post_id);
        if (hit) setPick(hit);
      }
    }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const fmt = (iso: string) => new Date(iso).toLocaleString('ar-DZ', {
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Algiers',
  });

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <p className="px-5 py-3 border-b border-gray-100 text-sm font-bold text-gray-800 flex items-center gap-2">
        <Video className="w-4 h-4 text-purple-600" /> الحصص عن بعد القادمة <span className="text-xs font-normal text-gray-400">(يبرمجها الأساتذة)</span>
      </p>
      {loading ? <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>
        : err ? <p className="text-sm text-red-600 p-4">{err}</p>
        : rows.length === 0 ? <p className="text-sm text-gray-400 text-center py-6">لا توجد حصص عن بعد قادمة</p>
        : (
          <div className="divide-y divide-gray-50">
            {rows.map(r => {
              const lecture = r.teaching_type === 'محاضرة' || r.teaching_type === 'lecture';
              return (
                <div key={r.id} className="px-5 py-3 flex items-center gap-3 flex-wrap">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">{r.module} <span className="text-xs font-normal text-gray-500">— {r.professor}</span></p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {r.level} — {lecture ? `المجموعة ${pad(r.section_number)}` : `الفوج ${pad(r.group_number)}`} — {fmt(r.starts_at)}
                    </p>
                  </div>
                  {r.fb_post_id ? (
                    <a href={`https://www.facebook.com/${r.fb_post_id}`} target="_blank" rel="noreferrer"
                      className="text-[11px] px-2 py-0.5 rounded-full bg-[#1877F2]/10 text-[#1877F2] font-bold">منشور على فيسبوك ✓</a>
                  ) : canFb && (
                    <button onClick={() => setPick(r)}
                      className="flex items-center gap-1.5 text-xs font-bold text-white bg-[#1877F2] px-3 py-1.5 rounded-lg">
                      <span className="font-black">f</span> نشر في فيسبوك
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      {pick && <MakeupFbModal req={pick} remote onClose={() => setPick(null)} onDone={() => { setPick(null); load(); }} />}
    </div>
  );
}
