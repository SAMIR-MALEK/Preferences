import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { periodTime as periodFull } from '../lib/examPeriods';
import { ctx, semName } from '../lib/academicContext';

// برنامج الامتحانات في صفحة التوقيت العامة + البحث برقم التسجيل. لا أسماء طلبة.
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const examDay = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return DAYS[new Date(y, m - 1, d).getDay()]; };
export const examDate = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Prog = { published: boolean; rooms_published?: boolean; period?: number | null; remote?: string[] | null; exams?: { date: string; module: string | null; lecturers?: Record<string, string | null> | null }[]; rooms?: Record<string, string[]> | null };

// ملاحظات البرنامج: المقاييس غير المبرمجة (عن بعد) + إعلان القوائم
export const LISTS_NOTE = 'سيتم عرض قوائم الطلبة والطلبة المقصيين لاحقا.';
export const remoteNote = (remote?: string[] | null) =>
  remote && remote.length ? `المقاييس المبرمجة عن بعد: ${remote.join('، ')}.` : null;

export function printExamProgram(opts: { title: string; lines: [string, string][]; period: number | null | undefined; exams: { date: string; module: string | null; excluded?: boolean; professor?: string | null }[]; note?: string; notes?: (string | null)[] }) {
  const w = window.open('', '_blank');
  if (!w) return false;
  const hasEx = opts.exams.some(e => e.excluded);
  const hasProf = opts.exams.some(e => e.professor);
  w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>${esc(opts.title)}</title><style>
    @page{size:A4 portrait;margin:16mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{font-family:Arial,sans-serif;direction:rtl;color:#000;font-size:14px;margin:0}
    .h{text-align:center;font-weight:bold;line-height:1.6;border-bottom:2px solid #000;padding-bottom:8px}
    h1{text-align:center;font-size:22px;margin:16px 0 10px}
    .info{display:grid;grid-template-columns:1fr 1fr;gap:6px 20px;margin:12px 0 16px;font-size:14px}.info b{margin-left:4px}
    table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:9px 8px;text-align:center}th{background:#e5e5e5}
    s{font-weight:bold}.tag{font-weight:bold;border:1.5px solid #000;padding:1px 6px;margin-right:6px}
    .note{margin-top:16px;border:1.5px solid #000;padding:10px;font-weight:bold}.foot{margin-top:24px;font-size:11px;color:#444;text-align:center}
  </style></head><body>
    <div class="h">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية<br>السنة الجامعية <span dir="ltr">${ctx.label}</span></div>
    <h1>${esc(opts.title)}</h1>
    <div class="info">${opts.lines.map(([k, v]) => `<div><b>${esc(k)}:</b>${esc(v)}</div>`).join('')}</div>
    <table><thead><tr><th style="width:8%">الرقم</th><th style="width:16%">اليوم</th><th style="width:18%">التاريخ</th><th>المقياس</th>${hasProf ? '<th style="width:22%">الأستاذ</th>' : ''}<th style="width:20%">التوقيت</th></tr></thead><tbody>
    ${opts.exams.map((e, i) => `<tr><td>${i + 1}</td><td>${esc(examDay(e.date))}</td><td>${esc(examDate(e.date))}</td><td>${e.excluded ? `<s>${esc(e.module || '—')}</s> <span class="tag">مقصى</span>` : esc(e.module || '—')}</td>${hasProf ? `<td>${esc(e.professor || '—')}</td>` : ''}<td>${opts.period ? esc(periodFull(opts.period)) : '—'}</td></tr>`).join('')}
    </tbody></table>
    ${hasEx ? '<div class="note">«مقصى»: لا يحق لك اجتياز امتحان هذا المقياس.</div>' : ''}
    ${opts.note ? `<div class="note">${esc(opts.note)}</div>` : ''}
    ${(opts.notes || []).filter(Boolean).length ? `<div class="note"><div style="margin-bottom:4px">ملاحظات:</div>${(opts.notes || []).filter(Boolean).map(n => `<div>• ${esc(n)}</div>`).join('')}</div>` : ''}
    <div class="foot">طُبع من المنصة البيداغوجية — يُرجى متابعة الإعلانات الرسمية للكلية</div>
    <script>window.onload=function(){window.print();}<\/script></body></html>`);
  w.document.close();
  return true;
}

export default function ExamPublic({ levelId, levelName, section }: { levelId: string; levelName: string; section: number }) {
  const [prog, setProg] = useState<Prog | null>(null);
  const [loading, setLoading] = useState(false);
  const [mat, setMat] = useState('');
  const [look, setLook] = useState<any>(null);
  const [looking, setLooking] = useState(false);

  // قائمة المقصيين للمستوى والمجموعة الظاهرين (إن نشرتها الإدارة)
  const [excl, setExcl] = useState<{ published: boolean; deadline?: string | null; total?: number; modules?: { module: string | null; students: { last_name: string; first_name: string; mat: string }[] }[] } | null>(null);
  const [showExcl, setShowExcl] = useState(false);
  useEffect(() => {
    setShowExcl(false); setExcl(null);
    if (!levelId || !section) return;
    supabase.rpc('exam_public_exclusions', { p_level: levelId, p_section: section }).then(({ data, error }) => { if (!error) setExcl(data); });
  }, [levelId, section]);

  useEffect(() => {
    if (!levelId) { setProg(null); return; }
    setLoading(true);
    supabase.rpc('exam_public_program', { p_level: levelId }).then(({ data }) => { setProg(data); setLoading(false); });
  }, [levelId]);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    if (!mat.trim()) return;
    setLooking(true);
    const { data } = await supabase.rpc('exam_public_lookup', { p_mat: mat.trim() });
    setLook(data); setLooking(false);
  }

  const lookMsg = (l: any) => l?.status === 'ok' ? null
    : l?.status === 'not_found' ? 'رقم التسجيل غير موجود. تأكد منه.'
    : l?.status === 'not_published' ? 'لم تُنشر القاعات بعد.'
    : l?.status === 'no_room' ? 'لم توزَّع بعد على قاعة. راجع القسم.'
    : 'راجع القسم أو فضاءك الطلابي.';

  // أستاذ المحاضرة: للمجموعة المختارة، وإلا كل الأساتذة المختلفين
  const lecturerOf = (e: { lecturers?: Record<string, string | null> | null }) => {
    const l = e.lecturers || {};
    if (section && l[String(section)]) return l[String(section)] as string;
    return [...new Set(Object.values(l).filter(Boolean))].join('، ') || null;
  };
  const exams = (prog?.exams || []).map(e => ({ ...e, professor: lecturerOf(e) }));
  const rooms = prog?.rooms || null;

  return (
    <div className="space-y-4">
      {/* البحث برقم التسجيل — يظهر فقط بعد نشر القاعات */}
      {prog?.rooms_published && <form onSubmit={lookup} className="bg-white rounded-2xl p-4 shadow-xl space-y-2">
        <p className="text-sm font-bold text-[#1a3a6b]">ابحث عن قاعتك برقم التسجيل</p>
        <div className="flex gap-2">
          <input value={mat} onChange={e => setMat(e.target.value)} inputMode="numeric" dir="ltr" placeholder="رقم التسجيل"
            className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-center" />
          <button disabled={looking} className="bg-[#c9a227] text-white px-5 rounded-xl text-sm font-bold disabled:opacity-50">{looking ? '…' : 'بحث'}</button>
        </div>
        {look && (look.status === 'ok' ? (
          <div className="bg-[#1a3a6b] text-white rounded-xl p-4 text-center">
            <p className="text-xs text-white/70">{look.level} — المجموعة {look.section}</p>
            <p className="text-2xl font-bold mt-1">{look.room}</p>
          </div>
        ) : <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{lookMsg(look)}</p>)}
      </form>}

      {!levelId ? (
        <div className="bg-white/10 rounded-2xl p-6 text-center text-white/70 text-sm">اختر المستوى لعرض برنامج امتحاناته.</div>
      ) : loading ? (
        <div className="flex justify-center py-8"><div className="w-8 h-8 border-4 border-white border-t-transparent rounded-full animate-spin" /></div>
      ) : !prog?.published || !exams.length ? (
        <div className="bg-white rounded-2xl p-8 text-center text-gray-400 text-sm">لم يُنشر برنامج امتحانات هذا المستوى بعد.</div>
      ) : (
        <div className="bg-white rounded-2xl shadow-xl overflow-hidden">
          <div className="flex items-center justify-between flex-wrap gap-2 px-5 py-4 border-b border-gray-100">
            <div>
              <p className="font-bold text-[#1a3a6b]">برنامج امتحانات السداسي {semName(ctx.exam)}</p>
              <p className="text-xs text-gray-500">{levelName}{prog.period ? ` — ${periodFull(prog.period)}` : ''}</p>
            </div>
            <button onClick={() => printExamProgram({ title: `برنامج امتحانات السداسي ${semName(ctx.exam)}`, lines: [['المستوى', levelName], ...(section && rooms?.[String(section)] ? [['المجموعة', String(section)] as [string, string], ['القاعات', rooms[String(section)].join('، ')] as [string, string]] : [])], period: prog.period, exams, notes: [remoteNote(prog.remote), LISTS_NOTE] })}
              className="bg-[#c9a227] hover:bg-[#b8911f] text-white px-4 py-2 rounded-xl text-xs font-bold">طباعة البرنامج</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="px-4 py-2 text-right">اليوم</th><th className="px-4 py-2 text-right">التاريخ</th><th className="px-4 py-2 text-right">المقياس</th><th className="px-4 py-2 text-right">الأستاذ</th><th className="px-4 py-2 text-right">التوقيت</th></tr></thead>
              <tbody className="divide-y divide-gray-50">
                {exams.map((e, i) => (
                  <tr key={i}><td className="px-4 py-2.5 font-medium">{examDay(e.date)}</td><td className="px-4 py-2.5" dir="ltr" style={{ textAlign: 'right' }}>{examDate(e.date)}</td><td className="px-4 py-2.5 font-bold text-gray-800">{e.module || '—'}</td><td className="px-4 py-2.5 text-gray-700">{e.professor || '—'}</td><td className="px-4 py-2.5 text-gray-600">{prog.period ? periodFull(prog.period) : '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {excl?.published && (excl.total || 0) > 0 && (
            <div className="border-t border-gray-100 px-5 py-4">
              <button onClick={() => setShowExcl(v => !v)}
                className="w-full flex items-center justify-between gap-2 bg-red-600 hover:bg-red-700 text-white rounded-xl px-4 py-3 text-sm font-bold">
                <span>قائمة الطلبة المقصيين — {levelName} — المجموعة {section} ({excl.total})</span>
                <span>{showExcl ? '▲' : '▼'}</span>
              </button>
              {showExcl && (
                <div className="mt-3 space-y-3">
                  {(excl.modules || []).map((m, i) => (
                    <div key={i} className="border border-red-100 rounded-xl overflow-hidden">
                      <p className="bg-red-50 text-red-800 text-sm font-bold px-3 py-2">{m.module || '—'} <span className="font-normal text-red-600">({m.students.length})</span></p>
                      <table className="w-full text-sm">
                        <thead><tr className="text-gray-500 text-xs"><th className="px-3 py-1.5 text-right w-10">#</th><th className="px-3 py-1.5 text-right">اللقب والاسم</th><th className="px-3 py-1.5 text-right">رقم التسجيل</th></tr></thead>
                        <tbody>{m.students.map((st, k) => (
                          <tr key={k} className="border-t border-gray-50"><td className="px-3 py-1.5 text-gray-400">{k + 1}</td><td className="px-3 py-1.5 font-bold text-gray-800">{st.last_name} {st.first_name}</td><td className="px-3 py-1.5 text-gray-600" dir="ltr">{st.mat}</td></tr>
                        ))}</tbody>
                      </table>
                    </div>
                  ))}
                  <p className="text-sm text-gray-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 leading-relaxed">
                    الطعن في الإقصاء يكون <b>حصرا عبر فضاء الطالب</b>{excl.deadline ? <> قبل <b>{new Date(excl.deadline).toLocaleString('ar-DZ', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</b></> : null}:{' '}
                    <a href="/student" className="text-[#1a3a6b] font-bold underline">فضاء الطالب</a>
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="border-t border-gray-100 px-5 py-3 bg-amber-50/60 space-y-1">
            <p className="text-xs font-bold text-amber-800">ملاحظات</p>
            {remoteNote(prog.remote) && <p className="text-sm text-gray-800">• {remoteNote(prog.remote)}</p>}
            <p className="text-sm text-gray-800">• {LISTS_NOTE}</p>
          </div>
          {prog.rooms_published && rooms && Object.keys(rooms).length > 0 && (
            <div className="border-t border-gray-100 px-5 py-4 space-y-1.5">
              <p className="text-xs font-bold text-gray-600">قاعات الامتحان</p>
              {Object.entries(rooms).sort((a, b) => Number(a[0]) - Number(b[0])).map(([sec, names]) => (
                <p key={sec} className={`text-sm ${Number(sec) === section ? 'font-bold text-[#1a3a6b]' : 'text-gray-700'}`}>المجموعة {sec}: {names.join('، ')}</p>
              ))}
              <p className="text-[11px] text-gray-400">قاعتك بالتحديد: ابحث برقم تسجيلك في الأعلى، أو من فضائك الطلابي.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
