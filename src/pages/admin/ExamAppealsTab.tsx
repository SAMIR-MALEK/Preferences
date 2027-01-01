import { useEffect, useMemo, useState } from 'react';
import { supabase, callEdgeFunction } from '../../lib/supabase';
import { escHtml, fmtDay } from '../../lib/attendance';
import { Loader2, Printer, Eye, Check, X, FileText, Mail, CalendarClock, Save, Send, UserCheck } from 'lucide-react';

// تبويب «الطعون» في قوائم الطلبة: الطعن في الإقصاء. القرار لرئيس القسم (نهائي)، والإدارة تطّلع وتحدد مدة الطعون.
type Row = {
  id: string; student_id: string; last_name: string; first_name: string; mat: string; section: number; groupe: number | null; email: string | null;
  module_id: string; module: string | null; absences: number | null; text: string; file_url: string | null;
  status: 'pending' | 'accepted' | 'rejected'; reason: string | null; decided_by_name: string | null; decided_at: string | null;
  notified_at: string | null; created_at: string;
  td_prof: string | null; referred: boolean; referred_at: string | null; referral_note: string | null; referral_deadline: string | null;
  referral_notified_at: string | null; prof_answer: 'waive' | 'keep' | null; prof_reason: string | null; prof_absences: number | null; prof_answered_at: string | null;
};
type F = 'pending' | 'accepted' | 'rejected' | 'all';
const LABEL: Record<Row['status'], string> = { pending: 'قيد الدراسة', accepted: 'مقبول', rejected: 'مرفوض' };
const STYLE: Record<Row['status'], string> = { pending: 'bg-amber-100 text-amber-800', accepted: 'bg-green-100 text-green-800', rejected: 'bg-red-100 text-red-800' };
const fmtDT = (d?: string | null) => d ? new Date(d).toLocaleString('ar-DZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
// datetime-local ↔ ISO بتوقيت الجهاز
const toLocal = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

export default function ExamAppealsTab({ levelId, levelLabel, department, onChanged }: {
  levelId: string; levelLabel: string; department: string | undefined; onChanged: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [canDecide, setCanDecide] = useState(false);
  const [cfg, setCfg] = useState<any>(null);
  const [win, setWin] = useState({ start: '', end: '', just: true });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [f, setF] = useState<F>('pending');
  const [q, setQ] = useState('');
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [referFor, setReferFor] = useState<string | null>(null);
  const [note, setNote] = useState('');

  async function resendReferral(r: Row) {
    setBusy(r.id); setErr(null); setInfo(null);
    try { const res: any = await callEdgeFunction('notify-appeal-decision', { id: r.id, kind: 'referral' });
      if (res?.sent) setInfo('أُرسل البريد إلى الأستاذ.'); else setErr('لم يُرسل البريد: تأكد أن دالة notify-appeal-decision محدَّثة، وأن للأستاذ بريدا في ملفه.'); }
    catch (e: any) { setErr('تعذّر إرسال البريد: ' + (e?.message || '')); }
    await load(); setBusy(null);
  }
  async function refer(r: Row) {
    setBusy(r.id); setErr(null); setInfo(null);
    const { data, error } = await supabase.rpc('exam_appeal_refer', { p_appeal: r.id, p_note: note.trim() || null });
    if (error) { setErr(error.message); setBusy(null); return; }
    setReferFor(null); setNote('');
    try { const res: any = await callEdgeFunction('notify-appeal-decision', { id: r.id, kind: 'referral' });
      setInfo(`أُحيل الطعن إلى ${data?.professor || 'الأستاذ'}${res?.sent ? ' وأُبلغ بالبريد' : ' — لم يُرسل البريد (تحقق من تحديث دالة البريد، ثم اضغط «إرسال البريد إلى الأستاذ»)'}.`); }
    catch (e: any) { setInfo(`أُحيل الطعن إلى ${data?.professor || 'الأستاذ'}، لكن تعذّر إرسال البريد: ${e?.message || ''}`); }
    await load(); setBusy(null);
  }

  async function load() {
    setLoading(true); setErr(null);
    const [b, s] = await Promise.all([
      supabase.rpc('exam_appeals_board', { p_level: levelId }),
      supabase.rpc('exam_appeal_settings_get'),
    ]);
    if (b.error) setErr(b.error.message);
    setRows(b.data?.rows || []); setCanDecide(!!b.data?.can_decide);
    if (s.data) { setCfg(s.data); setWin({ start: toLocal(s.data.start), end: toLocal(s.data.end), just: s.data.justifications_open !== false }); }
    setLoading(false);
  }
  useEffect(() => { load(); }, [levelId]);

  async function saveWindow() {
    setErr(null); setInfo(null);
    if ((win.start && !win.end) || (!win.start && win.end)) { setErr('حدد بداية الطعون ونهايتها معا'); return; }
    setBusy('cfg');
    const { data, error } = await supabase.rpc('exam_appeal_settings_set', {
      p_start: win.start ? new Date(win.start).toISOString() : null,
      p_end: win.end ? new Date(win.end).toISOString() : null,
      p_just_open: win.just,
    });
    if (error) setErr(error.message); else { setCfg(data); setInfo('حُفظت مدة الطعون.'); }
    setBusy(null);
  }

  async function decide(r: Row, action: 'accept' | 'reject', why?: string) {
    setBusy(r.id); setErr(null); setInfo(null);
    const { error } = await supabase.rpc('exam_appeal_decide', { p_appeal: r.id, p_action: action, p_reason: why || null });
    if (error) { setErr(error.message); setBusy(null); return; }
    setRejectFor(null); setReason('');
    if (r.email) {
      try { const res: any = await callEdgeFunction('notify-appeal-decision', { id: r.id }); if (res?.sent) setInfo('سُجّل القرار وأُبلغ الطالب بالبريد.'); }
      catch (e: any) { setInfo('سُجّل القرار، لكن تعذّر إرسال البريد: ' + (e?.message || '')); }
    }
    await load(); onChanged();
    setBusy(null);
  }

  const counts = useMemo(() => ({
    pending: rows.filter(r => r.status === 'pending').length,
    accepted: rows.filter(r => r.status === 'accepted').length,
    rejected: rows.filter(r => r.status === 'rejected').length,
  }), [rows]);

  const shown = rows.filter(r => (f === 'all' || r.status === f) &&
    (!q.trim() || `${r.last_name} ${r.first_name} ${r.mat} ${r.module || ''}`.includes(q.trim())));

  function print() {
    const list = rows.filter(r => f === 'all' || r.status === f);
    if (!list.length) { setErr('لا طعون لطباعتها'); return; }
    const w = window.open('', '_blank');
    if (!w) { setErr('المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع'); return; }
    const dept = department === 'عام' ? 'قسم القانون العام' : department === 'خاص' ? 'قسم القانون الخاص' : '';
    const sorted = [...list].sort((a, b) => (a.module || '').localeCompare(b.module || '', 'ar') || (a.last_name || '').localeCompare(b.last_name || '', 'ar'));
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>محضر الطعون</title><style>
      @page{size:A4 landscape;margin:10mm}body{font-family:Arial,sans-serif;direction:rtl;font-size:11px;margin:0}
      .header{text-align:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;line-height:1.5;font-weight:bold;font-size:13px}
      h1{text-align:center;font-size:17px;margin:4px 0}.meta{display:flex;justify-content:space-between;font-weight:bold;margin:6px 0 8px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:4px 5px;text-align:right;vertical-align:top}th{background:#e5e5e5}.c{text-align:center}
      .foot{margin-top:26px;display:flex;justify-content:space-between;font-weight:bold}
    </style></head><body>
      <div class="header"><div>جامعة محمد البشير الإبراهيمي — برج بوعريريج</div><div>كلية الحقوق والعلوم السياسية</div>${dept ? `<div>${dept}</div>` : ''}</div>
      <h1>محضر الطعون في الإقصاء</h1><div class="meta"><span>${escHtml(levelLabel)}</span><span>العدد: ${list.length} — مقبول ${list.filter(r => r.status === 'accepted').length}، مرفوض ${list.filter(r => r.status === 'rejected').length}، قيد الدراسة ${list.filter(r => r.status === 'pending').length}</span></div>
      <table><thead><tr><th class="c" style="width:28px">الرقم</th><th style="width:150px">اللقب والاسم</th><th class="c" style="width:90px">رقم التسجيل</th><th style="width:150px">المقياس</th><th class="c" style="width:44px">الغيابات</th><th>ملخص الطعن</th><th class="c" style="width:62px">القرار</th><th style="width:150px">السبب / الملاحظة</th></tr></thead><tbody>
      ${sorted.map((r, i) => `<tr><td class="c">${i + 1}</td><td>${escHtml(r.last_name)} ${escHtml(r.first_name)}</td><td class="c" dir="ltr">${escHtml(r.mat)}</td><td>${escHtml(r.module)}</td><td class="c">${r.absences ?? ''}</td><td>${escHtml(r.text.length > 220 ? r.text.slice(0, 220) + '…' : r.text)}${r.file_url ? ' <b>(مع وثيقة)</b>' : ''}</td><td class="c">${LABEL[r.status]}</td><td>${escHtml(r.reason || '')}${r.prof_answer ? `<br><small>رأي أستاذ الأعمال الموجهة (${escHtml(r.td_prof)}): ${r.prof_answer === 'waive' ? 'إلغاء الإقصاء' : 'رفض'}</small>` : ''}</td></tr>`).join('')}
      </tbody></table><div class="foot"><span>حُرّر بتاريخ: ${fmtDay(new Date().toISOString().slice(0, 10))}</span><span>رئيس القسم</span></div>
      <script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  return (
    <div className="space-y-4">
      {/* مدة الطعون — الإدارة تحدد، الباقون يطّلعون */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#1a3a6b]"><CalendarClock className="w-4 h-4" />مدة الطعون (للكلية كلها)
          <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${cfg?.open_now ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>{cfg?.open_now ? 'مفتوحة الآن' : 'مغلقة الآن'}</span>
        </div>
        {cfg?.can_manage ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-gray-600">من<input type="datetime-local" value={win.start} onChange={e => setWin(w => ({ ...w, start: e.target.value }))} className="block border border-gray-200 rounded-lg px-2 py-1.5 text-xs mt-1" /></label>
            <label className="text-xs text-gray-600">إلى<input type="datetime-local" value={win.end} onChange={e => setWin(w => ({ ...w, end: e.target.value }))} className="block border border-gray-200 rounded-lg px-2 py-1.5 text-xs mt-1" /></label>
            <label className="flex items-center gap-2 text-xs text-gray-700 pb-1.5">
              <input type="checkbox" checked={win.just} onChange={e => setWin(w => ({ ...w, just: e.target.checked }))} />
              إظهار تبرير الغياب للطلبة
            </label>
            <button onClick={saveWindow} disabled={busy === 'cfg'} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50"><Save className="w-3.5 h-3.5" />حفظ</button>
          </div>
        ) : (
          <p className="text-xs text-gray-600">من {fmtDT(cfg?.start)} إلى {fmtDT(cfg?.end)}</p>
        )}
      </div>

      {!canDecide && (
        <p className="flex items-center gap-1.5 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
          <Eye className="w-4 h-4" /> اطلاع فقط — القرار في الطعون لرئيس القسم.
        </p>
      )}
      {err && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}
      {info && <p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-xl px-3 py-2">{info}</p>}

      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex gap-1.5 flex-wrap">
          {([['pending', `قيد الدراسة (${counts.pending})`], ['accepted', `مقبولة (${counts.accepted})`], ['rejected', `مرفوضة (${counts.rejected})`], ['all', 'الكل']] as [F, string][]).map(([k, label]) => (
            <button key={k} onClick={() => setF(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${f === k ? (k === 'pending' && counts.pending ? 'bg-amber-500 text-white border-amber-500' : 'bg-[#1a3a6b] text-white border-[#1a3a6b]') : 'bg-white border-gray-200 text-gray-600'}`}>{label}</button>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث" className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs w-36" />
          <button onClick={print} className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold text-gray-700"><Printer className="w-3.5 h-3.5" />محضر الطعون</button>
        </div>
      </div>

      {!shown.length && <p className="text-center text-xs text-gray-400 py-8">لا طعون {f === 'pending' ? 'تنتظر القرار' : 'في هذا التصنيف'}</p>}

      <div className="space-y-3">
        {shown.map(r => (
          <div key={r.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900">{r.last_name} {r.first_name}
                  <span className="text-xs font-normal text-gray-500 mr-2" dir="ltr">{r.mat}</span>
                  <span className="text-xs font-normal text-gray-500">— م{r.section}{r.groupe ? ` / ف${r.groupe}` : ''}</span>
                </p>
                <p className="text-xs text-gray-600 mt-0.5">المقياس: <b>{r.module}</b> — الغيابات: <b className="text-red-700">{r.absences ?? '—'}</b> — أُودع يوم {fmtDT(r.created_at)}</p>
              </div>
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${STYLE[r.status]}`}>{LABEL[r.status]}</span>
            </div>
            <p className="text-sm text-gray-800 whitespace-pre-wrap bg-gray-50 rounded-xl px-3 py-2 mt-3 leading-relaxed">{r.text}</p>
            <div className="flex items-center gap-3 flex-wrap mt-2 text-xs">
              {r.file_url
                ? <a href={r.file_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[#1a3a6b] font-bold underline"><FileText className="w-3.5 h-3.5" />فتح الوثيقة</a>
                : <span className="text-gray-400">بلا وثيقة</span>}
              <span className="flex items-center gap-1 text-gray-400"><Mail className="w-3.5 h-3.5" />بريد الطالب: {r.email ? (r.notified_at ? 'أُبلغ بالقرار' : 'مسجل') : 'غير مسجل'}</span>
            </div>

            {r.referred && (
              <div className={`mt-3 rounded-xl px-3 py-2 text-xs border ${r.prof_answer ? (r.prof_answer === 'waive' ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200') : 'bg-blue-50 border-blue-200'}`}>
                <p className="font-bold text-gray-800 flex items-center gap-1 flex-wrap"><UserCheck className="w-3.5 h-3.5" />أُحيل إلى أستاذ الأعمال الموجهة: {r.td_prof} — {fmtDT(r.referred_at)}
                  {r.referral_notified_at ? <span className="font-normal text-green-700">(أُبلغ بالبريد)</span>
                    : canDecide && r.status === 'pending' && <button onClick={() => resendReferral(r)} disabled={busy === r.id} className="font-bold text-[#1a3a6b] underline mr-1">إرسال البريد إلى الأستاذ</button>}</p>
                {r.referral_note && <p className="text-gray-600 mt-0.5">ملاحظتك: {r.referral_note}</p>}
                {r.prof_answer ? (
                  <>
                    <p className="mt-1 font-bold">{r.prof_answer === 'waive' ? '✅ رأي الأستاذ: يقترح إلغاء الإقصاء' : '❌ رأي الأستاذ: يرفض الطعن'} — {fmtDT(r.prof_answered_at)}</p>
                    <p className="text-gray-700 whitespace-pre-wrap">{r.prof_reason}</p>
                    {r.prof_absences != null && <p className="text-gray-700">العدد الصحيح للغيابات حسب الأستاذ: <b>{r.prof_absences}</b> (المسجل {r.absences ?? '—'})</p>}
                  </>
                ) : (
                  <p className="mt-1 text-blue-800">{r.referral_deadline && new Date(r.referral_deadline) < new Date() ? 'لم يُجب — انتهت المهلة، يمكنك القرار دون انتظار' : `ينتظر جواب الأستاذ حتى ${fmtDT(r.referral_deadline)}`}</p>
                )}
              </div>
            )}

            {r.status !== 'pending' && (
              <p className="text-xs text-gray-600 mt-2">{r.decided_by_name} — {fmtDT(r.decided_at)}{r.reason ? ` — ${r.reason}` : ''}</p>
            )}

            {r.status === 'pending' && canDecide && referFor === r.id && (
              <div className="mt-3 space-y-2 bg-blue-50 border border-blue-200 rounded-xl p-3">
                <p className="text-xs text-gray-800">إحالة الطعن إلى أستاذ الأعمال الموجهة <b>{r.td_prof}</b> لإبداء رأيه (استشاري) خلال 24 ساعة. يُبلَّغ بالبريد، والطالب يرى «قيد الدراسة» فقط.</p>
                <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="ملاحظة للأستاذ (اختيارية)"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs bg-white" />
                <div className="flex gap-2">
                  <button onClick={() => refer(r)} disabled={busy === r.id} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">
                    {busy === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}تأكيد الإحالة</button>
                  <button onClick={() => setReferFor(null)} className="px-3 py-1.5 rounded-lg text-xs border border-gray-200 text-gray-600">إلغاء</button>
                </div>
              </div>
            )}
            {r.status === 'pending' && canDecide && referFor !== r.id && (
              rejectFor === r.id ? (
                <div className="mt-3 space-y-2">
                  <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="سبب الرفض (يراه الطالب)"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs" />
                  <div className="flex gap-2">
                    <button onClick={() => reason.trim() ? decide(r, 'reject', reason) : setErr('اكتب سبب الرفض')} disabled={busy === r.id}
                      className="flex items-center gap-1 bg-red-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50"><X className="w-3.5 h-3.5" />تأكيد الرفض (نهائي)</button>
                    <button onClick={() => { setRejectFor(null); setReason(''); }} className="px-3 py-1.5 rounded-lg text-xs border border-gray-200 text-gray-600">إلغاء</button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2 mt-3">
                  <button onClick={() => decide(r, 'accept')} disabled={busy === r.id}
                    className="flex items-center gap-1 bg-green-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50">
                    {busy === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}قبول — إلغاء الإقصاء
                  </button>
                  <button onClick={() => { setRejectFor(r.id); setReason(''); }} disabled={busy === r.id}
                    className="flex items-center gap-1 border border-red-300 text-red-700 bg-white px-3 py-1.5 rounded-lg text-xs font-bold"><X className="w-3.5 h-3.5" />رفض</button>
                  {!r.referred && (
                    <button onClick={() => { setReferFor(r.id); setNote(''); }} disabled={busy === r.id || !r.td_prof} title={r.td_prof ? '' : 'لا أستاذ أعمال موجهة مسند لفوجه'}
                      className="flex items-center gap-1 border border-[#1a3a6b] text-[#1a3a6b] bg-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-40"><Send className="w-3.5 h-3.5" />إحالة إلى الأستاذ</button>
                  )}
                </div>
              )
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
