import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { X, Loader2 } from 'lucide-react';

// سجل إظهار كلمات سر Moodle — للمشرف العام

export default function MoodleRevealLog({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    supabase.rpc('ms_reveal_log', { p_limit: 500 }).then(({ data, error }) => { if (error) setErr(error.message); else setRows(data || []); });
  }, []);
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center px-5 py-3 border-b border-gray-100">
          <h3 className="flex-1 font-bold text-gray-800">سجل إظهار حسابات Moodle</h3>
          <button onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        <div className="overflow-y-auto divide-y divide-gray-50">
          {!rows && !err && <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>}
          {err && <p className="text-sm text-red-700 p-5">{err}</p>}
          {rows?.map((r, i) => (
            <div key={i} className="px-5 py-2.5 text-sm flex items-start gap-3">
              <span className="flex-1">{r.student}<span className="block text-[11px] text-gray-400">{r.specialite}</span></span>
              <span className="text-xs text-gray-600 text-left">{r.viewer}<span className="block text-[11px] text-gray-400" dir="ltr">{new Date(r.at).toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' })}</span></span>
            </div>
          ))}
          {rows && rows.length === 0 && <p className="text-sm text-gray-400 text-center py-8">لا شيء بعد</p>}
        </div>
      </div>
    </div>
  );
}
