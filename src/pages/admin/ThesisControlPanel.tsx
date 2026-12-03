import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { ThesisTitle, isEnglishThesis, EN_LABEL } from '../../components/ThesisTitle';
import { Printer, Users, CheckCircle2, AlertCircle, Loader2, Hash, Eye, EyeOff, Lock } from 'lucide-react';

// لوحة تحكم المذكرات: الطباعة، العرض على اللجنة العلمية، النتائج، القرار النهائي، الترقيم

const DEPT_LABEL: Record<string, string> = { 'عام': 'قسم القانون العام', 'خاص': 'قسم القانون الخاص' };
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const pad3 = (n: any) => (n == null ? '' : String(n).padStart(3, '0'));
const byAr = (a: string, b: string) => (a || '').localeCompare(b || '', 'ar');

async function rpc<T = any>(fn: string, args: Record<string, any> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

type Mode = 'closed' | 'named' | 'anonymous';

export default function ThesisControlPanel({ department, specs, rows, isAdmin, onChanged }: {
  department: string | null;     // قسم رئيس القسم، أو null للإدارة (تختار)
  specs: any[];                  // مستويات ماستر 2 (التخصصات)
  rows: any[];                   // العناوين كما تحمّلها صفحة العناوين
  isAdmin: boolean;              // المشرف العام والإدارة: الترقيم
  onChanged: () => void;
}) {
  const [dept, setDept] = useState<string>(department || 'عام');
  const deptSpecs = useMemo(() => specs.filter(s => !department ? s.department === dept : true), [specs, dept, department]);
  const specIds = useMemo(() => new Set(deptSpecs.map(s => String(s.id))), [deptSpecs]);
  const titles = useMemo(() => rows.filter(r => specIds.has(r.spec_id) && ['مُرسَل', 'مقبول', 'مرفوض'].includes(r.status)), [rows, specIds]);

  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <div className="space-y-4">
      {!department && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-1.5 flex gap-1">
          {(['عام', 'خاص'] as const).map(d => (
            <button key={d} onClick={() => setDept(d)}
              className={`flex-1 py-2 rounded-xl text-sm font-bold ${dept === d ? 'bg-[#1a3a6b] text-white' : 'text-gray-500'}`}>{DEPT_LABEL[d]}</button>
          ))}
        </div>
      )}

      {msg && (
        <p className={`flex items-start gap-2 text-sm rounded-xl px-4 py-3 border ${msg.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          {msg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}{msg.text}
        </p>
      )}

      <PrintSection dept={dept} specs={deptSpecs} titles={titles} />
      <CommitteeSection key={dept} dept={dept} titles={titles} isAdmin={isAdmin} onChanged={onChanged} setMsg={setMsg} specs={deptSpecs} />
    </div>
  );
}

// ═══ 1. الطباعة ═════════════════════════════════════════════════════════════

function PrintSection({ dept, specs, titles }: { dept: string; specs: any[]; titles: any[] }) {
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => { setChosen(specs.map(s => String(s.id))); }, [specs]);
  const toggle = (id: string) => setChosen(c => c.includes(id) ? c.filter(x => x !== id) : [...c, id]);
  const sentCount = (id: string) => titles.filter(t => t.spec_id === id && t.status === 'مُرسَل').length;
  const accepted = titles.filter(t => t.status === 'مقبول');
  const numbered = accepted.some(t => t.official_no != null);

  return (
    <Card icon={<Printer className="w-4 h-4" />} title="الطباعة">
      <div className="flex flex-wrap gap-2">
        {specs.map(s => {
          const id = String(s.id); const on = chosen.includes(id);
          return (
            <button key={id} onClick={() => toggle(id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border ${on ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200'}`}>
              {on ? '✓ ' : ''}{s.name_ar} <span className="opacity-70">({sentCount(id)})</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <button disabled={!chosen.length} onClick={() => printTitles(dept, specs, titles, chosen, 'named')}
          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          <Printer className="w-4 h-4" /> طباعة بأسماء الأساتذة
        </button>
        <button disabled={!chosen.length} onClick={() => printTitles(dept, specs, titles, chosen, 'anonymous')}
          className="flex items-center gap-1.5 bg-white text-[#1a3a6b] border border-[#1a3a6b]/30 px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          <Printer className="w-4 h-4" /> طباعة دون أسماء
        </button>
        {numbered && (
          <button disabled={!chosen.length} onClick={() => printTitles(dept, specs, titles, chosen, 'final')}
            className="flex items-center gap-1.5 bg-green-700 text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            <Printer className="w-4 h-4" /> القائمة النهائية بالأرقام
          </button>
        )}
      </div>
      <p className="text-[11px] text-gray-400">ورقة لكل تخصص. تُطبع العناوين المرسلة فقط. «دون أسماء»: مرتبة أبجديا حتى لا يُستدل على صاحبها من ترتيبها.</p>
    </Card>
  );
}

// خانتا العنوان في الطباعة: المذكرة الإنجليزية تُكتب من اليسار مع الإشارة إلى لغتها، بلا ترجمة
const titleCells = (t: any) => isEnglishThesis(t.title_ar)
  ? `<td><b>(${EN_LABEL})</b><div dir="ltr" style="text-align:left">${esc(t.title_ar)}</div></td><td></td>`
  : `<td>${esc(t.title_ar)}</td><td dir="ltr">${esc(t.title_fr)}</td>`;

function printTitles(dept: string, specs: any[], titles: any[], chosen: string[], kind: 'named' | 'anonymous' | 'final') {
  const w = window.open('', '_blank');
  if (!w) { alert('اسمح بالنوافذ المنبثقة للطباعة'); return; }
  const pages = specs.filter(s => chosen.includes(String(s.id))).map((s, i) => {
    const id = String(s.id);
    let list = titles.filter(t => t.spec_id === id && (kind === 'final' ? t.status === 'مقبول' : t.status === 'مُرسَل'));
    if (kind === 'named') list = list.sort((a, b) => byAr(a.professor_name, b.professor_name) || byAr(a.title_ar, b.title_ar));
    else if (kind === 'anonymous') list = list.sort((a, b) => byAr(a.title_ar, b.title_ar));
    else list = list.sort((a, b) => (a.official_no ?? 9999) - (b.official_no ?? 9999));
    const head = kind === 'final'
      ? '<th style="width:48px">الرقم</th><th>عنوان المذكرة</th><th>Intitulé</th><th style="width:22%">الأستاذ المشرف</th>'
      : `<th style="width:34px">الرقم</th><th>عنوان المذكرة</th><th>Intitulé</th>${kind === 'named' ? '<th style="width:20%">الأستاذ</th>' : ''}<th style="width:14%">الرأي</th>`;
    const body = list.map((t, n) => kind === 'final'
      ? `<tr><td class="c"><b>${pad3(t.official_no)}</b></td>${titleCells(t)}<td>${esc(t.professor_name)}</td></tr>`
      : `<tr><td class="c">${n + 1}</td>${titleCells(t)}${kind === 'named' ? `<td>${esc(t.professor_name)}</td>` : ''}<td></td></tr>`).join('');
    const caption = kind === 'final' ? 'القائمة النهائية لعناوين مذكرات الماستر المقبولة' : 'قائمة عناوين مذكرات الماستر المعروضة على اللجنة العلمية';
    return `<section${i > 0 ? ' class="brk"' : ''}>
      <div class="hd">الجمهورية الجزائرية الديمقراطية الشعبية<br>وزارة التعليم العالي والبحث العلمي<br>جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية — ${esc(DEPT_LABEL[dept] || '')}</div>
      <h2>${caption}<br><span>${esc(s.name_ar)} — السنة الجامعية 2026/2027 — ${list.length} عنوانا</span></h2>
      <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
      <div class="sig"><span>رئيس اللجنة العلمية</span><span>رئيس القسم</span></div>
    </section>`;
  }).join('');
  w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>عناوين المذكرات</title>
  <style>
    @page{size:A4;margin:12mm}
    body{font-family:'Traditional Arabic','Amiri','Times New Roman',serif;font-size:12pt;color:#000}
    .hd{text-align:center;line-height:1.5;font-weight:bold;font-size:11.5pt}
    h2{text-align:center;font-size:14pt;margin:12px 0}
    h2 span{font-size:11.5pt;font-weight:normal}
    table{width:100%;border-collapse:collapse}
    th,td{border:1px solid #000;padding:4px 6px;text-align:right;vertical-align:top}
    th{background:#e8e8e8}.c{text-align:center}
    thead{display:table-header-group} tr{page-break-inside:avoid}
    .brk{page-break-before:always}
    .sig{display:flex;justify-content:space-between;margin-top:26px;font-weight:bold;padding:0 30px}
  </style></head><body>${pages}
  <script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>`);
  w.document.close();
}

// ═══ 2-5. العرض على اللجنة، النتائج، القرار، الترقيم ═══════════════════════

function CommitteeSection({ dept, titles, specs, isAdmin, onChanged, setMsg }: {
  dept: string; titles: any[]; specs: any[]; isAdmin: boolean; onChanged: () => void;
  setMsg: (m: { ok: boolean; text: string } | null) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Mode>('closed');
  const [voteMode, setVoteMode] = useState<'title' | 'list'>('title');
  const [busy, setBusy] = useState('');
  const [rejected, setRejected] = useState<string[]>([]);
  const [onlyIssues, setOnlyIssues] = useState(true);
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [confirmNum, setConfirmNum] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const d = await rpc('tc_admin_get', { p_dept: dept });
      setData(d); setMode(d.settings.mode); setVoteMode(d.settings.vote_mode);
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [dept]);

  const members: any[] = data?.members || [];
  const memberName = (id: string) => members.find(m => m.id === id)?.name || '—';
  const votesBy = useMemo(() => {
    const m = new Map<string, any[]>();
    (data?.votes || []).forEach((v: any) => { if (!m.has(v.proposal_id)) m.set(v.proposal_id, []); m.get(v.proposal_id)!.push(v); });
    return m;
  }, [data]);
  const sent = titles.filter(t => t.status === 'مُرسَل');
  const decided = titles.filter(t => t.status === 'مقبول' || t.status === 'مرفوض');
  const accepted = titles.filter(t => t.status === 'مقبول');
  const specName = (id: string) => specs.find(s => String(s.id) === id)?.name_ar || '';

  async function saveMode() {
    setBusy('mode'); setMsg(null);
    try {
      await rpc('tc_admin_set', { p_dept: dept, p_mode: mode, p_vote_mode: voteMode });
      setMsg({ ok: true, text: mode === 'closed' ? 'أُغلق العرض على اللجنة.' : 'فُتح العرض لأعضاء اللجنة العلمية في حساباتهم.' });
      await load();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy('');
  }

  async function finalize() {
    setBusy('final'); setMsg(null);
    try {
      const r = await rpc('tc_finalize', { p_dept: dept, p_rejected: rejected });
      setMsg({ ok: true, text: `تم القرار: ${r.accepted} عنوانا مقبولا، و${r.rejected} مرفوضا. وأُغلق العرض على اللجنة.` });
      setConfirmFinal(false); onChanged(); await load();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy('');
  }

  async function numberAll() {
    setBusy('num'); setMsg(null);
    try {
      const n = await rpc<number>('tc_number');
      setMsg({ ok: true, text: `رُقّمت ${n} عنوانا مقبولا في الكلية كلها، من 001، مرتبة حسب الأستاذ.` });
      setConfirmNum(false); onChanged();
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy('');
  }

  if (loading) return <Card icon={<Users className="w-4 h-4" />} title="العرض على اللجنة العلمية"><div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div></Card>;

  const saved = data?.settings || {};
  const changed = saved.mode !== mode || (mode === 'named' && saved.vote_mode !== voteMode);
  const issues = sent.filter(t => (votesBy.get(t.id) || []).some(v => v.vote === 'مرفوض' || v.note));
  const shown = (onlyIssues ? issues : sent).slice().sort((a, b) => byAr(a.spec_name, b.spec_name) || byAr(a.professor_name, b.professor_name));

  return (
    <>
      {/* العرض على اللجنة */}
      <Card icon={<Users className="w-4 h-4" />} title="العرض على اللجنة العلمية">
        <p className="text-xs text-gray-500">أعضاء اللجنة: {members.length ? members.map(m => `${m.name}${m.role === 'sci_head' ? ' (الرئيس)' : ''}`).join('، ') : 'لا أحد معيَّن في الهيكل البيداغوجي'}</p>
        <div className="grid sm:grid-cols-3 gap-2">
          {([
            ['closed', 'مغلق', 'لا يرى الأعضاء شيئا', <Lock key="l" className="w-4 h-4" />],
            ['named', 'بأسماء الأساتذة، مع الموافقة', 'الأعضاء يوافقون أو يرفضون', <Eye key="e" className="w-4 h-4" />],
            ['anonymous', 'دون أسماء، للاطلاع فقط', 'قراءة فقط، دون تصويت', <EyeOff key="o" className="w-4 h-4" />],
          ] as const).map(([k, l, d, icon]) => (
            <button key={k} onClick={() => setMode(k as Mode)}
              className={`text-right rounded-xl p-3 border ${mode === k ? 'border-[#1a3a6b] bg-[#1a3a6b]/5 ring-2 ring-[#1a3a6b]/15' : 'border-gray-200 bg-white'}`}>
              <p className="text-sm font-bold text-gray-800 flex items-center gap-1.5">{icon}{l}</p>
              <p className="text-[11px] text-gray-500 mt-0.5">{d}</p>
            </button>
          ))}
        </div>
        {mode === 'named' && (
          <div>
            <p className="text-xs font-semibold text-gray-600 mb-1.5">طريقة الموافقة</p>
            <div className="flex gap-2">
              {([['title', 'بالعنوان (مع زر «موافق على الكل»)'], ['list', 'على القائمة كاملة']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setVoteMode(k)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border ${voteMode === k ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200'}`}>{l}</button>
              ))}
            </div>
          </div>
        )}
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={saveMode} disabled={!changed || busy === 'mode'}
            className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            {busy === 'mode' && <Loader2 className="w-4 h-4 animate-spin" />} حفظ
          </button>
          <span className="text-xs text-gray-500">الحالة الآن: <b>{saved.mode === 'named' ? `بالأسماء، الموافقة ${saved.vote_mode === 'list' ? 'على القائمة' : 'بالعنوان'}` : saved.mode === 'anonymous' ? 'دون أسماء للاطلاع' : 'مغلق'}</b></span>
        </div>
      </Card>

      {/* نتائج اللجنة */}
      <Card icon={<CheckCircle2 className="w-4 h-4" />} title={`نتائج اللجنة والقرار النهائي — ${sent.length} عنوانا مرسلا`}>
        {(data?.list_votes || []).length > 0 && (
          <div className="bg-gray-50 rounded-xl p-3 space-y-1">
            <p className="text-xs font-bold text-gray-700">الموافقة على القائمة كاملة</p>
            {data.list_votes.map((v: any) => (
              <p key={v.member_id} className="text-xs"><b className={v.vote === 'موافق' ? 'text-green-700' : 'text-red-700'}>{v.vote}</b> — {memberName(v.member_id)}{v.note ? `: ${v.note}` : ''}</p>
            ))}
          </div>
        )}

        {sent.length > 0 && (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex bg-gray-100 rounded-lg p-1 text-xs">
                <button onClick={() => setOnlyIssues(true)} className={`px-3 py-1.5 rounded-md font-semibold ${onlyIssues ? 'bg-white shadow text-red-600' : 'text-gray-500'}`}>فيها رفض أو ملاحظة ({issues.length})</button>
                <button onClick={() => setOnlyIssues(false)} className={`px-3 py-1.5 rounded-md font-semibold ${!onlyIssues ? 'bg-white shadow text-[#1a3a6b]' : 'text-gray-500'}`}>كل العناوين</button>
              </div>
              <button onClick={() => setRejected(issues.filter(t => (votesBy.get(t.id) || []).some(v => v.vote === 'مرفوض')).map(t => t.id))}
                className="text-xs font-semibold text-red-700 border border-red-200 rounded-lg px-3 py-1.5">تحديد كل عنوان رفضه عضو</button>
              {rejected.length > 0 && <button onClick={() => setRejected([])} className="text-xs text-gray-500 underline">إلغاء التحديد</button>}
            </div>
            <div className="border border-gray-100 rounded-xl divide-y divide-gray-50 max-h-[420px] overflow-y-auto">
              {shown.length === 0 && <p className="text-sm text-gray-400 text-center py-6">لا شيء</p>}
              {shown.map(t => {
                const vs = votesBy.get(t.id) || [];
                const yes = vs.filter(v => v.vote === 'موافق').length;
                const no = vs.filter(v => v.vote === 'مرفوض');
                const on = rejected.includes(t.id);
                return (
                  <label key={t.id} className={`flex items-start gap-3 px-3 py-2.5 cursor-pointer ${on ? 'bg-red-50' : ''}`}>
                    <input type="checkbox" className="mt-1" checked={on} onChange={() => setRejected(r => on ? r.filter(x => x !== t.id) : [...r, t.id])} />
                    <div className="flex-1 min-w-0">
                      <ThesisTitle t={t.title_ar} className="text-sm text-gray-800" />
                      <p className="text-[11px] text-gray-500">{specName(t.spec_id)} — {t.professor_name}</p>
                      {no.map(v => <p key={v.member_id} className="text-[11px] text-red-700">✗ {memberName(v.member_id)}{v.note ? `: ${v.note}` : ''}</p>)}
                      {vs.filter(v => v.vote === 'موافق' && v.note).map(v => <p key={v.member_id} className="text-[11px] text-gray-600">✓ {memberName(v.member_id)}: {v.note}</p>)}
                    </div>
                    <span className="text-xs tabular-nums shrink-0"><b className="text-green-700">{yes}</b> / <b className="text-red-700">{no.length}</b></span>
                  </label>
                );
              })}
            </div>
            <p className="text-[11px] text-gray-400">ضع علامة على العناوين التي تقرر رفضها؛ كل العناوين الأخرى تُقبل.</p>
            {!confirmFinal ? (
              <button onClick={() => setConfirmFinal(true)} className="bg-green-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold">قبول العناوين</button>
            ) : (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
                <p className="text-sm text-amber-900">سيُقبل <b>{sent.length - rejected.length}</b> عنوانا ويُرفض <b>{rejected.length}</b>، ويراه الأساتذة في عناوينهم، ويُغلق العرض على اللجنة. تأكيد؟</p>
                <div className="flex gap-2">
                  <button onClick={finalize} disabled={busy === 'final'} className="flex items-center gap-1.5 bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50">
                    {busy === 'final' && <Loader2 className="w-4 h-4 animate-spin" />} تأكيد القرار
                  </button>
                  <button onClick={() => setConfirmFinal(false)} className="px-4 py-2 rounded-lg text-sm border border-gray-300 bg-white">تراجع</button>
                </div>
              </div>
            )}
          </>
        )}
        {decided.length > 0 && (
          <p className="text-xs text-gray-600">تقرّر: <b className="text-green-700">{accepted.length}</b> مقبولا، <b className="text-red-700">{decided.length - accepted.length}</b> مرفوضا.
            {sent.length > 0 && ' (والعناوين المرسلة بعد القرار تنتظر قرارا جديدا.)'}</p>
        )}
        {sent.length === 0 && decided.length === 0 && <p className="text-sm text-gray-400 text-center py-4">لا توجد عناوين مرسلة</p>}
      </Card>

      {/* الترقيم — الإدارة فقط */}
      {isAdmin && (
        <Card icon={<Hash className="w-4 h-4" />} title="الترقيم الرسمي (الكلية كلها)">
          <p className="text-xs text-gray-500">رقم واحد للكلية من 001، للعناوين المقبولة في القسمين، مرتبة حسب الأستاذ أبجديا. يُنفَّذ بعد قرار القسمين، ويمكن إعادته إن تغيّر قرار.</p>
          {!confirmNum ? (
            <button onClick={() => setConfirmNum(true)} className="bg-[#1a3a6b] text-white px-5 py-2 rounded-xl text-sm font-bold">ترقيم العناوين المقبولة</button>
          ) : (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
              <p className="text-sm text-amber-900">تأكد أن القسمين اتخذا قرارهما. الأرقام السابقة، إن وُجدت، تُعاد. تأكيد؟</p>
              <div className="flex gap-2">
                <button onClick={numberAll} disabled={busy === 'num'} className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50">
                  {busy === 'num' && <Loader2 className="w-4 h-4 animate-spin" />} تأكيد الترقيم
                </button>
                <button onClick={() => setConfirmNum(false)} className="px-4 py-2 rounded-lg text-sm border border-gray-300 bg-white">تراجع</button>
              </div>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

function Card({ icon, title, children }: { icon: any; title: string; children: any }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
      <p className="font-bold text-gray-800 text-sm flex items-center gap-2"><span className="text-[#1a3a6b]">{icon}</span>{title}</p>
      {children}
    </div>
  );
}
