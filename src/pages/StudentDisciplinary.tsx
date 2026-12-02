import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Shield, Loader2, AlertCircle, CheckCircle2, Check } from 'lucide-react';

// فضاء الطالب: الترشح لعضوية المجالس التأديبية (القرار 371، المادة 6)

interface Stu { mat_bac: string; annee_bac: number | null }

export function useDisc(student: Stu | null) {
  const [data, setData] = useState<any>(null);
  async function load() {
    if (!student) return;
    const { data: d, error } = await supabase.rpc('dc_student_view', { p_bac: student.mat_bac, p_year: student.annee_bac });
    setData(error ? null : d);
  }
  useEffect(() => { setData(null); load(); /* eslint-disable-next-line */ }, [student?.mat_bac]);
  return { data, visible: !!data?.visible, reload: load };
}

const DEPT = { 'عام': 'قسم القانون العام', 'خاص': 'قسم القانون الخاص' } as Record<string, string>;
const LABEL = (c: string) => (c === 'كلية' ? 'المجلس التأديبي للكلية' : `المجلس التأديبي ل${DEPT[c] || ''}`);
const MSG: Record<string, string> = {
  bad_password: 'كلمة سر Moodle غير صحيحة.',
  closed: 'انتهى أجل الترشح.',
  not_eligible: 'غير مسموح.',
  wrong_dept: 'لا يمكنك الترشح إلا لمجلس قسمك.',
  none: 'اختر مجلسا واحدا على الأقل.',
};
const fmt = (d: string) => new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('ar-DZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export default function StudentDisciplinary({ student, data, onChanged }: { student: Stu; data: any; onChanged: () => Promise<void> | void }) {
  const noms: any[] = data.nominations || [];
  const has = (c: string) => noms.some(n => n.council === c);
  const options = ['كلية', ...(data.dept ? [data.dept] : [])];
  const [pick, setPick] = useState<string[]>([]);
  const [phone, setPhone] = useState<string>(data.phone || '');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [withdraw, setWithdraw] = useState<string | null>(null);

  async function call(fn: string, args: any, okText: string) {
    setBusy(true); setErr(''); setOk('');
    const { data: r, error } = await supabase.rpc(fn, { p_bac: student.mat_bac, p_year: student.annee_bac, p_pw: pw, ...args });
    if (error) setErr(error.message);
    else if (r?.status !== 'ok') setErr(MSG[r?.status] || 'تعذر الحفظ.');
    else { setOk(okText); setPick([]); setPw(''); setWithdraw(null); await onChanged(); }
    setBusy(false);
  }

  const left = options.filter(c => !has(c));

  return (
    <div className="space-y-4">
      <div className="rounded-2xl px-5 py-4 text-white" style={{ background: '#0F2942' }}>
        <p className="flex items-center gap-2 font-bold"><Shield className="w-5 h-5 text-[#c9a227]" />الترشح لعضوية المجالس التأديبية</p>
        <p className="text-xs text-white/70 mt-1">لكل مجلس عضو دائم وعضو إضافي ينتخبهما الطلبة من بينهم (القرار 371 المؤرخ في 11 جوان 2014، المادة 6).</p>
        {data.deadline && <p className="text-xs mt-2 bg-white/10 inline-block rounded-lg px-3 py-1">{data.open ? 'آخر أجل للترشح: ' : 'انتهى أجل الترشح: '}{fmt(data.deadline)}</p>}
      </div>

      {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}
      {ok && <p className="flex items-start gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl px-4 py-3"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />{ok}</p>}

      {noms.length > 0 && (
        <div className="bg-white border-2 border-green-600 rounded-2xl p-4 space-y-2">
          <p className="font-bold text-green-800 text-sm">ترشحك مسجّل</p>
          {noms.map(n => (
            <div key={n.council} className="flex items-center gap-2 flex-wrap text-sm">
              <Check className="w-4 h-4 text-green-700" />
              <span className="flex-1">{LABEL(n.council)}</span>
              <span className="text-[11px] text-gray-400">{new Date(n.created_at).toLocaleDateString('ar-DZ')}</span>
              {data.open && (withdraw === n.council
                ? <button onClick={() => call('dc_student_withdraw', { p_council: n.council }, 'سُحب ترشحك.')} disabled={busy || !pw}
                    className="text-xs font-bold text-red-600 disabled:opacity-40">تأكيد السحب</button>
                : <button onClick={() => { setWithdraw(n.council); setErr(''); }} className="text-xs text-gray-500 underline">سحب</button>)}
            </div>
          ))}
          {withdraw && (
            <label className="block text-xs font-semibold text-gray-700">لسحب الترشح، اكتب كلمة سر Moodle الخاصة بك
              <input type="password" value={pw} onChange={e => setPw(e.target.value)} dir="ltr" className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
          )}
          <p className="text-xs text-gray-500">الهاتف: <span dir="ltr">{noms[0].phone}</span></p>
        </div>
      )}

      {data.open && left.length > 0 && !withdraw && (
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-4 space-y-3">
          <p className="font-bold text-sm text-gray-800">{noms.length ? 'الترشح لمجلس آخر' : 'اختر المجلس'}</p>
          {left.map(c => {
            const on = pick.includes(c);
            return (
              <button key={c} onClick={() => setPick(p => on ? p.filter(x => x !== c) : [...p, c])}
                className={`w-full text-right flex items-center gap-3 px-4 py-3 rounded-xl border ${on ? 'border-[#0F2942] bg-slate-50' : 'border-gray-200'}`}>
                <span className={`w-5 h-5 rounded flex items-center justify-center border-2 ${on ? 'bg-[#0F2942] border-[#0F2942]' : 'border-gray-300'}`}>{on && <Check className="w-3 h-3 text-white" />}</span>
                <span className="text-sm font-semibold">{LABEL(c)}</span>
              </button>
            );
          })}
          {!data.dept && <p className="text-xs text-amber-700">لم نتمكن من تحديد قسمك، فيمكنك الترشح لمجلس الكلية فقط. راجع الإدارة.</p>}
          <label className="block text-xs font-semibold text-gray-700">رقم الهاتف
            <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" dir="ltr" placeholder="05xxxxxxxx" className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
          <label className="block text-xs font-semibold text-gray-700">كلمة سر Moodle الخاصة بك (لتأكيد أنك صاحب الترشح)
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} dir="ltr" className="block w-full mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm" /></label>
          <button onClick={() => call('dc_student_nominate', { p_councils: pick, p_phone: phone }, 'سُجّل ترشحك.')}
            disabled={busy || pick.length === 0 || !pw || phone.replace(/\D/g, '').length < 10}
            className="w-full flex items-center justify-center gap-2 bg-[#0F2942] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} تأكيد الترشح
          </button>
        </div>
      )}
      {!data.open && noms.length === 0 && <p className="text-sm text-gray-500 text-center py-6">الترشح مغلق.</p>}
    </div>
  );
}
