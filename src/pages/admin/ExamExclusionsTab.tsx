import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { escHtml, fmtDay, fmtDayShort } from '../../lib/attendance';
import { Loader2, Printer, Ban, Undo2, ShieldCheck, Plus, Eye } from 'lucide-react';

// تبويب «الإقصاء» في قوائم الطلبة: القرار لرئيس القسم، والإدارة تطّلع فقط.
type Row = {
  student_id: string; last_name: string; first_name: string; mat: string; section: number; groupe: number | null;
  module_id: string; module: string | null; absences: number; dates: string[];
  excluded: boolean; confirmed_by: string | null; confirmed_at: string | null;
  decision: 'waived' | 'manual' | null; reason: string | null; decided_by_name: string | null; decided_at: string | null;
};
type Status = 'pending' | 'excluded' | 'waived';
const statusOf = (r: Row): Status => (r.excluded ? 'excluded' : r.decision === 'waived' ? 'waived' : 'pending');
const norm = (s: string) => String(s || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase();

export default function ExamExclusionsTab({ levelId, levelLabel, department, students, program, onChanged }: {
  levelId: string; levelLabel: string; department: string | undefined;
  students: { id: string; last_name: string; first_name: string; mat: string; section: number; groupe?: number | null }[];
  program: { module_id: string | null; exam_date: string }[];
  onChanged: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [modules, setModules] = useState<{ id: string; name: string }[]>([]);
  const [canDecide, setCanDecide] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fModule, setFModule] = useState('');
  const [fStatus, setFStatus] = useState<Status | 'all'>('pending');
  const [q, setQ] = useState('');
  const [reasonFor, setReasonFor] = useState<string | null>(null); // `${student}|${module}`
  const [reason, setReason] = useState('');
  const [showDates, setShowDates] = useState<string | null>(null);
  const [manual, setManual] = useState({ open: false, student: '', module: '', reason: '', search: '' });
  // مقاييس الأعمال الموجهة وإسنادها لكل فوج (والأستاذ)
  const [td, setTd] = useState<{ module_id: string; module: string; section: number; groupe: number | null; professor: string | null }[] | null>(null);

  async function load() {
    setLoading(true); setErr(null);
    const { data, error } = await supabase.rpc('exam_exclusion_board', { p_level: levelId });
    if (error) setErr(error.message);
    setRows(data?.rows || []); setCanDecide(!!data?.can_decide);
    const t = await supabase.rpc('exam_td_modules', { p_level: levelId });
    const tdList = t.error ? null : (t.data || []);
    setTd(tdList);
    const all = (data?.modules || []) as { id: string; name: string }[];
    // فلتر المقاييس: مقاييس الأعمال الموجهة فقط (إن لم تتوفر الدالة بعد تبقى كل المقاييس)
    setModules(tdList ? all.filter(m => tdList.some((x: any) => x.module_id === m.id)) : all);
    setLoading(false);
  }
  useEffect(() => { load(); }, [levelId]);

  async function decide(r: { student_id: string; module_id: string }, action: 'confirm' | 'manual' | 'waive' | 'cancel', why?: string) {
    const k = `${r.student_id}|${r.module_id}`;
    setBusy(k); setErr(null);
    const { error } = await supabase.rpc('exam_exclusion_decide', { p_level: levelId, p_student: r.student_id, p_module: r.module_id, p_action: action, p_reason: why || null });
    if (error) setErr(error.message);
    else { setReasonFor(null); setReason(''); await load(); onChanged(); }
    setBusy(null);
  }

  const examDate = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of program) if (p.module_id && (!m.has(p.module_id) || p.exam_date < m.get(p.module_id)!)) m.set(p.module_id, p.exam_date);
    return m;
  }, [program]);

  const counts = { pending: 0, excluded: 0, waived: 0 } as Record<Status, number>;
  rows.forEach(r => counts[statusOf(r)]++);
  const nq = norm(q);
  const shown = rows.filter(r => (!fModule || r.module_id === fModule) && (fStatus === 'all' || statusOf(r) === fStatus)
    && (!nq || norm(`${r.last_name} ${r.first_name}`).includes(nq) || String(r.mat || '').includes(q.trim())));
  const byModule = new Map<string, Row[]>();
  for (const r of shown) { const k = r.module_id; if (!byModule.has(k)) byModule.set(k, []); byModule.get(k)!.push(r); }
  const pendingByModule = (mid: string) => rows.filter(r => r.module_id === mid && statusOf(r) === 'pending').length;

  function printExcluded() {
    const list = rows.filter(r => r.excluded && (!fModule || r.module_id === fModule));
    if (!list.length) { setErr('لا يوجد مقصون مثبَّتون لطباعتهم'); return; }
    const groups = new Map<string, Row[]>();
    for (const r of list) { const k = r.module || 'مقياس'; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); }
    const w = window.open('', '_blank');
    if (!w) { setErr('المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع'); return; }
    const dept = department === 'عام' ? 'قسم القانون العام' : department === 'خاص' ? 'قسم القانون الخاص' : '';
    const body = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ar')).map(([mod, rs]) => `
      <div class="sheet"><div class="header"><div>جامعة محمد البشير الإبراهيمي — برج بوعريريج</div><div>كلية الحقوق والعلوم السياسية</div>${dept ? `<div>${dept}</div>` : ''}</div>
      <h1>قائمة الطلبة المقصيين</h1><div class="meta"><span>${escHtml(levelLabel)}</span><span>المقياس: ${escHtml(mod)}</span><span>العدد: ${rs.length}</span></div>
      <table><thead><tr><th class="c" style="width:34px">الرقم</th><th>اللقب والاسم</th><th class="c">رقم التسجيل</th><th class="c" style="width:70px">المجموعة/الفوج</th><th class="c" style="width:60px">الغيابات</th></tr></thead><tbody>
      ${rs.sort((a, b) => (a.last_name || '').localeCompare(b.last_name || '', 'ar')).map((r, i) => `<tr><td class="c">${i + 1}</td><td>${escHtml(r.last_name)} ${escHtml(r.first_name)}</td><td class="c" dir="ltr">${escHtml(r.mat)}</td><td class="c">${r.section}${r.groupe ? ' / ' + r.groupe : ''}</td><td class="c">${r.decision === 'manual' ? 'يدوي' : r.absences}</td></tr>`).join('')}
      </tbody></table><div class="foot"><span>حُرّر بتاريخ: ${fmtDay(new Date().toISOString().slice(0, 10))}</span><span>رئيس القسم</span></div></div>`).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>قائمة المقصيين</title><style>
      @page{size:A4 portrait;margin:12mm}body{font-family:Arial,sans-serif;direction:rtl;font-size:12px;margin:0}
      .sheet{page-break-after:always}.sheet:last-child{page-break-after:auto}
      .header{text-align:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:10px;line-height:1.5;font-weight:bold;font-size:13px}
      h1{text-align:center;font-size:18px;margin:4px 0}.meta{display:flex;justify-content:space-between;font-weight:bold;margin:8px 0 10px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:4px 6px;text-align:right}th{background:#e5e5e5}.c{text-align:center}
      .foot{margin-top:30px;display:flex;justify-content:space-between;font-weight:bold}
    </style></head><body>${body}<script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  // مقاييس الإقصاء اليدوي: الأعمال الموجهة المسندة لفوج الطالب، مع اسم الأستاذ
  const manualStudent = students.find(x => x.id === manual.student);
  const manualModules: { id: string; label: string }[] = !manualStudent ? [] : td
    ? td.filter(x => x.section === manualStudent.section && x.groupe === (manualStudent.groupe ?? null))
        .map(x => ({ id: x.module_id, label: `${x.module} — ${x.professor || 'بلا أستاذ'}` }))
    : modules.map(m => ({ id: m.id, label: m.name }));
  const manualMatches = manual.search.trim().length >= 2
    ? students.filter(s => norm(`${s.last_name} ${s.first_name}`).includes(norm(manual.search)) || String(s.mat || '').includes(manual.search.trim())).slice(0, 8)
    : [];

  return (
    <div className="space-y-4">
      {!canDecide && (
        <p className="flex items-center gap-1.5 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
          <Eye className="w-4 h-4" /> اطلاع فقط — قرار الإقصاء لرئيس القسم.
        </p>
      )}
      {err && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}

      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex gap-1.5 flex-wrap">
          {([['pending', `بانتظار القرار (${counts.pending})`], ['excluded', `مقصون (${counts.excluded})`], ['waived', `عدم إقصاء (${counts.waived})`], ['all', 'الكل']] as [Status | 'all', string][]).map(([k, label]) => (
            <button key={k} onClick={() => setFStatus(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${fStatus === k ? (k === 'pending' && counts.pending ? 'bg-amber-500 text-white border-amber-500' : k === 'excluded' ? 'bg-red-700 text-white border-red-700' : 'bg-[#1a3a6b] text-white border-[#1a3a6b]') : 'bg-white border-gray-200 text-gray-600'}`}>{label}</button>
          ))}
        </div>
        <div className="flex gap-2 flex-wrap">
          <select value={fModule} onChange={e => setFModule(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white max-w-[220px]">
            <option value="">كل المقاييس</option>
            {modules.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث" className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs w-36" />
          <button onClick={printExcluded} className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold text-gray-700"><Printer className="w-3.5 h-3.5" />قائمة المقصيين</button>
          {canDecide && (
            <button onClick={() => setManual(m => ({ ...m, open: !m.open }))} className="flex items-center gap-1 bg-red-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Plus className="w-3.5 h-3.5" />إقصاء يدوي</button>
          )}
        </div>
      </div>

      {canDecide && manual.open && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 space-y-2">
          <p className="text-sm font-bold text-red-800">إقصاء يدوي (قوائم وصلت يدويا مثلا)</p>
          <div className="grid sm:grid-cols-3 gap-2">
            <div className="relative">
              {manual.student ? (
                <div className="flex items-center justify-between bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs">
                  <span>{(() => { const s = students.find(x => x.id === manual.student); return s ? `${s.last_name} ${s.first_name} (${s.mat}) · ${s.groupe ? 'ف' + s.groupe : 'بلا فوج'}` : ''; })()}</span>
                  <button onClick={() => setManual(m => ({ ...m, student: '', search: '' }))} className="text-gray-400">×</button>
                </div>
              ) : (
                <>
                  <input value={manual.search} onChange={e => setManual(m => ({ ...m, search: e.target.value }))} placeholder="الطالب: اسم أو رقم تسجيل"
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs" />
                  {manualMatches.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
                      {manualMatches.map(s => (
                        <button key={s.id} onClick={() => setManual(m => ({ ...m, student: s.id }))} className="block w-full text-right px-2 py-1.5 text-xs hover:bg-gray-50">
                          {s.last_name} {s.first_name} <span className="text-gray-400" dir="ltr">{s.mat}</span> · {s.groupe ? `ف${s.groupe}` : 'بلا فوج'}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            <select value={manual.module} onChange={e => setManual(m => ({ ...m, module: e.target.value }))} disabled={!manual.student}
              className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white disabled:opacity-50">
              <option value="">{manual.student ? (manualModules.length ? 'مقياس الأعمال الموجهة…' : 'لا أعمال موجهة مسندة لفوجه') : 'اختر الطالب أولا'}</option>
              {manualModules.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <input value={manual.reason} onChange={e => setManual(m => ({ ...m, reason: e.target.value }))} placeholder="السبب (إجباري)"
              className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs" />
          </div>
          <button disabled={!manual.student || !manual.module || !manual.reason.trim() || !!busy}
            onClick={async () => { await decide({ student_id: manual.student, module_id: manual.module }, 'manual', manual.reason); setManual({ open: false, student: '', module: '', reason: '', search: '' }); }}
            className="bg-red-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold disabled:opacity-40">تثبيت الإقصاء اليدوي</button>
        </div>
      )}

      {!shown.length ? (
        <p className="text-sm text-gray-400 bg-white rounded-2xl border border-gray-100 p-8 text-center">
          {fStatus === 'pending' ? 'لا يوجد طلبة بانتظار القرار.' : 'لا شيء في هذا الاختيار.'}
        </p>
      ) : [...byModule.entries()].sort((a, b) => (a[1][0].module || '').localeCompare(b[1][0].module || '', 'ar')).map(([mid, rs]) => {
        const d = examDate.get(mid);
        const pend = pendingByModule(mid);
        return (
          <div key={mid} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between flex-wrap gap-2 px-4 py-2.5 bg-gray-50 border-b border-gray-100">
              <p className="font-bold text-sm text-gray-800">{rs[0].module || 'مقياس'} <span className="text-xs text-gray-400 font-normal">({rs.length})</span></p>
              {d && <p className={`text-[11px] font-bold ${pend ? 'text-amber-700' : 'text-gray-500'}`}>امتحانه يوم {fmtDay(d)}{pend ? ` — ${pend} بلا قرار` : ''}</p>}
            </div>
            <div className="divide-y divide-gray-50">
              {rs.map(r => {
                const k = `${r.student_id}|${r.module_id}`;
                const st = statusOf(r);
                return (
                  <div key={k} className={`px-4 py-2.5 space-y-1.5 ${st === 'excluded' ? 'bg-red-50 border-r-4 border-red-600' : st === 'waived' ? 'bg-gray-50' : ''}`}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex-1 min-w-[200px]">
                        <p className={`text-sm font-medium ${st === 'excluded' ? 'text-red-800' : 'text-gray-800'}`}>{r.last_name} {r.first_name}</p>
                        <p className="text-[11px] text-gray-500"><span dir="ltr">{r.mat}</span> · المجموعة {r.section}{r.groupe ? ` / ف${r.groupe}` : ''} ·{' '}
                          <button onClick={() => setShowDates(showDates === k ? null : k)} className="underline">{r.absences} غياب</button>
                        </p>
                      </div>
                      <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${st === 'excluded' ? 'bg-red-700 text-white' : st === 'waived' ? 'bg-gray-200 text-gray-700' : 'bg-amber-100 text-amber-800'}`}>
                        {st === 'excluded' ? (r.decision === 'manual' ? 'مقصى (يدوي)' : 'مقصى') : st === 'waived' ? 'عدم إقصاء' : 'بانتظار القرار'}
                      </span>
                      {canDecide && (
                        <div className="flex gap-1.5">
                          {st === 'pending' && <>
                            <button onClick={() => decide(r, 'confirm')} disabled={busy === k} className="flex items-center gap-1 bg-red-700 text-white px-2.5 py-1 rounded-lg text-xs font-bold disabled:opacity-50"><Ban className="w-3.5 h-3.5" />تثبيت الإقصاء</button>
                            <button onClick={() => { setReasonFor(k); setReason(''); }} disabled={busy === k} className="flex items-center gap-1 border border-gray-300 text-gray-700 px-2.5 py-1 rounded-lg text-xs font-bold"><ShieldCheck className="w-3.5 h-3.5" />عدم الإقصاء</button>
                          </>}
                          {st !== 'pending' && <button onClick={() => decide(r, 'cancel')} disabled={busy === k} className="flex items-center gap-1 border border-gray-300 text-[#1a3a6b] px-2.5 py-1 rounded-lg text-xs font-bold"><Undo2 className="w-3.5 h-3.5" />إلغاء القرار</button>}
                        </div>
                      )}
                    </div>
                    {(r.excluded || r.decision) && (
                      <p className="text-[11px] text-gray-500">
                        {r.excluded && !r.decision && <>ثبّته: {r.confirmed_by || '—'}{r.confirmed_at ? ` يوم ${fmtDay(r.confirmed_at)}` : ''}</>}
                        {r.decision && <>{r.decision === 'manual' ? 'إقصاء يدوي' : 'عدم إقصاء'}: {r.reason} — {r.decided_by_name || '—'}{r.decided_at ? ` يوم ${fmtDay(r.decided_at)}` : ''}</>}
                      </p>
                    )}
                    {showDates === k && <p className="text-[11px] text-gray-600">تواريخ الغياب: {r.dates.length ? r.dates.map(x => fmtDayShort(x)).join('، ') : '—'}</p>}
                    {reasonFor === k && (
                      <div className="flex gap-2 items-center">
                        <input autoFocus value={reason} onChange={e => setReason(e.target.value)} placeholder="سبب عدم الإقصاء (إجباري)"
                          className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-xs" />
                        <button onClick={() => decide(r, 'waive', reason)} disabled={!reason.trim() || busy === k} className="bg-[#1a3a6b] text-white px-3 py-1 rounded-lg text-xs font-bold disabled:opacity-40">حفظ</button>
                        <button onClick={() => setReasonFor(null)} className="text-xs text-gray-500">إلغاء</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
