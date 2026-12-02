import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, Plus, X, Search, Pencil, Trash2 } from 'lucide-react';

// مشاريع القرار 1275 (حاضنة الأعمال): رئيس القسم يسجل المشروع وطلبته من الكلية
// الطالب المضاف يخرج من اختيار العناوين ومن فريقه العادي

async function rpc<T = any>(fn: string, args: Record<string, any> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const EMPTY = { id: null as string | null, title: '', kind: 'مؤسسة ناشئة', supervisor: '', students: [] as any[] };

export default function Projects1275({ dept, onChanged, setMsg }: { dept: string; onChanged: () => void; setMsg: (m: { ok: boolean; text: string } | null) => void }) {
  const [list, setList] = useState<any[]>([]);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<any[]>([]);
  const [busy, setBusy] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  async function load() { try { setList(await rpc('tm_projects_list', { p_dept: dept })); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }
  useEffect(() => { load(); setForm(null); /* eslint-disable-next-line */ }, [dept]);

  useEffect(() => {
    if (!form || q.trim().length < 2) { setFound([]); return; }
    const h = setTimeout(() => rpc('tm_admin_students', { p_dept: dept, p_q: q.trim() }).then(setFound).catch(() => setFound([])), 300);
    return () => clearTimeout(h);
  }, [q, dept, form]);

  async function save() {
    if (!form) return;
    setBusy('save'); setMsg(null);
    try {
      const p = await rpc('tm_project_save', { p_dept: dept, p_id: form.id, p_title: form.title, p_kind: form.kind,
        p_supervisor: form.supervisor, p_students: form.students.map(s => s.id) });
      setMsg({ ok: true, text: `حُفظ المشروع ${p.code}. خرج طلبته من اختيار العناوين.` });
      setForm(null); setQ(''); await load(); onChanged();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy('');
  }

  async function del(id: string, code: string) {
    setBusy(id); setMsg(null);
    try { await rpc('tm_project_delete', { p_dept: dept, p_id: id }); setMsg({ ok: true, text: `حُذف المشروع ${code}. عاد طلبته إلى اختيار العناوين.` }); setConfirmDel(null); await load(); onChanged(); }
    catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy('');
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 font-bold text-gray-800 text-sm">مشاريع القرار 1275 ({list.length})</p>
        {!form && <button onClick={() => { setForm({ ...EMPTY }); setQ(''); }} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Plus className="w-3.5 h-3.5" />مشروع جديد</button>}
      </div>
      <p className="text-xs text-gray-500">طلبة المشروع يخرجون من اختيار العناوين ومن فرقهم العادية. حذف المشروع أو إخراج طالب منه يعيده طالبا عاديا.</p>

      {form && (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2.5">
          <label className="block text-xs font-semibold text-gray-700">عنوان المشروع
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white" /></label>
          <div className="flex gap-2">
            {['مؤسسة ناشئة', 'براءة اختراع'].map(k => (
              <button key={k} onClick={() => setForm({ ...form, kind: k })} className={`flex-1 py-2 rounded-xl text-xs font-bold border ${form.kind === k ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200'}`}>{k}</button>
            ))}
          </div>
          <label className="block text-xs font-semibold text-gray-700">المشرف (اختياري)
            <input value={form.supervisor} onChange={e => setForm({ ...form, supervisor: e.target.value })} className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white" /></label>
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-gray-700">الطلبة ({form.students.length})</p>
            <div className="flex flex-wrap gap-1.5">
              {form.students.map(s => (
                <span key={s.id} className="flex items-center gap-1 bg-white border border-gray-200 rounded-full pr-3 pl-1 py-1 text-xs">{s.name}
                  <button onClick={() => setForm({ ...form, students: form.students.filter(x => x.id !== s.id) })} aria-label="إزالة" className="text-gray-400 px-1"><X className="w-3 h-3" /></button></span>
              ))}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="ابحث عن طالب بالاسم أو رقم التسجيل" className="w-full border border-gray-200 rounded-xl pr-9 pl-3 py-2 text-sm bg-white" />
            </div>
            {found.filter(f => !form.students.some(s => s.id === f.id)).map(f => {
              const other = f.project && f.project !== (list.find(p => p.id === form.id)?.code);
              return (
                <button key={f.id} disabled={!!other} onClick={() => { setForm({ ...form, students: [...form.students, f] }); setQ(''); }}
                  className="w-full flex items-center gap-2 text-right bg-white border border-gray-100 rounded-lg px-3 py-2 disabled:opacity-50">
                  <span className="flex-1 text-sm">{f.name}<span className="block text-[11px] text-gray-400">{f.level}{f.mat ? ` — ${f.mat}` : ''}</span></span>
                  {other ? <span className="text-[11px] text-gray-500">في المشروع {f.project}</span>
                    : f.team ? <span className="text-[11px] text-amber-700">في المذكرة {f.team} — سيخرج منها</span>
                    : <Plus className="w-4 h-4 text-[#1a3a6b]" />}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy === 'save' || form.title.trim().length < 3 || form.students.length === 0}
              className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">{busy === 'save' && <Loader2 className="w-4 h-4 animate-spin" />}حفظ</button>
            <button onClick={() => setForm(null)} className="px-4 py-2 rounded-xl text-sm border border-gray-200 bg-white">إلغاء</button>
          </div>
        </div>
      )}

      {list.map(p => (
        <div key={p.id} className="border border-gray-100 rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#c9a227] tabular-nums" dir="ltr">{p.code}</span>
            <span className="text-[11px] text-gray-400 flex-1">{p.kind}</span>
            <button onClick={() => { setForm({ id: p.id, title: p.title, kind: p.kind, supervisor: p.supervisor || '', students: p.members }); setQ(''); }} aria-label="تعديل" className="text-gray-400 p-1"><Pencil className="w-4 h-4" /></button>
            {confirmDel === p.id
              ? <span className="flex items-center gap-1 text-xs"><button onClick={() => del(p.id, p.code)} disabled={busy === p.id} className="text-red-600 font-bold">حذف؟</button><button onClick={() => setConfirmDel(null)} className="text-gray-400">لا</button></span>
              : <button onClick={() => setConfirmDel(p.id)} aria-label="حذف" className="text-gray-400 p-1"><Trash2 className="w-4 h-4" /></button>}
          </div>
          <p className="text-sm font-semibold">{p.title}</p>
          {p.supervisor && <p className="text-xs text-gray-600">المشرف: {p.supervisor}</p>}
          <p className="text-xs text-gray-600">{p.members.map((m: any) => m.name).join('، ')}</p>
        </div>
      ))}
    </div>
  );
}
