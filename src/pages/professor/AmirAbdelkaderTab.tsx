import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, Send, Lock, CheckCircle2 } from 'lucide-react';
import { ctx } from '../../lib/academicContext';

// إرسال مواضيع الأساتذة لمشروع دكتوراه الأمير عبد القادر
// مؤهَّل: أستاذ محاضر - أ، أو أستاذ التعليم العالي فقط. يُغلق تلقائيا بعد الأجل.
export default function AmirAbdelkaderTab({ prof }: { prof: any }) {
  const [loading, setLoading] = useState(true);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [mine, setMine] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    setLoading(true);
    const [{ data: settings }, { data: row }] = await Promise.all([
      supabase.from('academic_settings').select('amir_abdelkader_deadline').eq('academic_year', ctx.year).maybeSingle(),
      supabase.from('amir_abdelkader_proposals').select('*').eq('professor_id', prof.id).eq('academic_year', ctx.year).maybeSingle(),
    ]);
    setDeadline(settings?.amir_abdelkader_deadline || null);
    setMine(row || null);
    if (row) { setTitle(row.title || ''); setDescription(row.description || ''); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  const over = deadline ? new Date(deadline) < new Date() : false;
  const deadlineStr = deadline ? new Date(deadline).toLocaleString('ar-DZ', { dateStyle: 'full', timeStyle: 'short' }) : '';

  async function save() {
    if (!title.trim()) { setMsg({ ok: false, text: 'الموضوع إلزامي' }); return; }
    setSaving(true); setMsg(null);
    const payload = { professor_id: prof.id, academic_year: ctx.year, title: title.trim(), description: description.trim() || null };
    const { error } = await supabase.from('amir_abdelkader_proposals').upsert(payload, { onConflict: 'professor_id,academic_year' });
    if (error) setMsg({ ok: false, text: error.message.includes('row-level') ? 'انتهى الأجل، أو لست من الفئة المسموح لها بالإرسال.' : error.message });
    else { setMsg({ ok: true, text: 'أُرسل موضوعك بنجاح.' }); await load(); }
    setSaving(false);
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4" dir="rtl">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
        <h2 className="font-bold text-[#1a3a6b] text-lg">مشروع دكتوراه الأمير عبد القادر</h2>
        <p className="text-sm text-gray-600 leading-relaxed">
          في إطار تطعيم المشروع المُعلَن عنه سابقاً، يُرجى من الأساتذة الراغبين في المشاركة إرسال مواضيعهم من أجل دراستها.
        </p>
        {deadline && (
          <p className={`text-xs font-bold rounded-lg px-3 py-2 ${over ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
            {over ? 'انتهى أجل الإرسال: ' : 'آخر أجل للإرسال: '}{deadlineStr}
          </p>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
        {mine && <p className="flex items-center gap-1.5 text-xs text-green-700 font-bold"><CheckCircle2 className="w-4 h-4" /> أُرسل موضوعك. يمكنك تعديله قبل الأجل.</p>}
        <div className="space-y-1.5">
          <label className="text-sm font-bold text-gray-700">عنوان الموضوع المقترح</label>
          <textarea value={title} onChange={e => setTitle(e.target.value)} disabled={over}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm disabled:bg-gray-50 disabled:text-gray-500" rows={2} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-bold text-gray-700">وصف مختصر (اختياري)</label>
          <textarea value={description} onChange={e => setDescription(e.target.value)} disabled={over}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm disabled:bg-gray-50 disabled:text-gray-500" rows={4} />
        </div>
        {!over ? (
          <button onClick={save} disabled={saving}
            className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} {mine ? 'حفظ التعديل' : 'إرسال الموضوع'}
          </button>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-gray-500"><Lock className="w-3.5 h-3.5" /> انتهى الأجل، ولم يعد الإرسال أو التعديل ممكناً.</p>
        )}
        {msg && <p className={`text-xs rounded-lg px-3 py-2 ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
