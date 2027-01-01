import { useEffect, useMemo, useState } from 'react';
import FieldOpinionsView from '../../components/FieldOpinionsView';
import PvDeptSection from '../../components/PvDeptSection';
import PvFieldCard from '../../components/PvFieldCard';
import { supabase } from '../../lib/supabase';
import { ThesisTitle, isEnglishThesis, EN_LABEL } from '../../components/ThesisTitle';
import { Printer, Users, CheckCircle2, AlertCircle, Loader2, Hash, Eye, EyeOff, Lock } from 'lucide-react';
import { ctx } from '../../lib/academicContext';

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
  // الإدارة: القسمان معا دون فصل؛ رئيس القسم: قسمه فقط
  const depts = department ? [department] : ['عام', 'خاص'];
  const deptSpecs = useMemo(() => specs.filter(s => !department || s.department === department), [specs, department]);
  const specIds = useMemo(() => new Set(deptSpecs.map(s => String(s.id))), [deptSpecs]);
  const titles = useMemo(() => rows.filter(r => specIds.has(r.spec_id) && ['مُرسَل', 'مقبول', 'مرفوض'].includes(r.status)), [rows, specIds]);

  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <div className="space-y-4">
      {msg && (
        <p className={`flex items-start gap-2 text-sm rounded-xl px-4 py-3 border ${msg.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          {msg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}{msg.text}
        </p>
      )}

      <FieldOpinionsView />
      <PvFieldCard />
      <PrintSection specs={deptSpecs} titles={titles} />
      {depts.map(d => {
        const ds = deptSpecs.filter(s => s.department === d);
        const ids = new Set(ds.map(s => String(s.id)));
        return <CommitteeSection key={d} dept={d} numbering={d === depts[depts.length - 1]} titles={titles.filter(t => ids.has(t.spec_id))} isAdmin={isAdmin} onChanged={onChanged} setMsg={setMsg} specs={ds} />;
      })}
    </div>
  );
}

// ═══ 1. الطباعة ═════════════════════════════════════════════════════════════

function PrintSection({ specs, titles }: { specs: any[]; titles: any[] }) {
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
        <button disabled={!chosen.length} onClick={() => printTitles(specs, titles, chosen, 'named')}
          className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          <Printer className="w-4 h-4" /> طباعة بأسماء الأساتذة
        </button>
        <button disabled={!chosen.length} onClick={() => printTitles(specs, titles, chosen, 'anonymous')}
          className="flex items-center gap-1.5 bg-white text-[#1a3a6b] border border-[#1a3a6b]/30 px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
          <Printer className="w-4 h-4" /> طباعة دون أسماء
        </button>
        {numbered && (
          <button disabled={!chosen.length} onClick={() => printTitles(specs, titles, chosen, 'final')}
            className="flex items-center gap-1.5 bg-green-700 text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            <Printer className="w-4 h-4" /> القائمة النهائية بالأرقام
          </button>
        )}
      </div>
      <p className="text-[11px] text-gray-400">ورقة لكل تخصص. تُطبع العناوين المرسلة فقط. «دون أسماء»: مرتبة أبجديا حتى لا يُستدل على صاحبها من ترتيبها.</p>
    </Card>
  );
}

// خانة العنوان في الطباعة (بلا ترجمة): المذكرة الإنجليزية تُكتب من اليسار مع الإشارة إلى لغتها
const titleCells = (t: any) => isEnglishThesis(t.title_ar)
  ? `<td><b>(${EN_LABEL})</b><div dir="ltr" style="text-align:left">${esc(t.title_ar)}</div></td>`
  : `<td>${esc(t.title_ar)}</td>`;

function printTitles(specs: any[], titles: any[], chosen: string[], kind: 'named' | 'anonymous' | 'final') {
  const w = window.open('', '_blank');
  if (!w) { alert('اسمح بالنوافذ المنبثقة للطباعة'); return; }
  const pages = specs.filter(s => chosen.includes(String(s.id))).map((s, i) => {
    const id = String(s.id);
    let list = titles.filter(t => t.spec_id === id && (kind === 'final' ? t.status === 'مقبول' : t.status === 'مُرسَل'));
    if (kind === 'named') list = list.sort((a, b) => byAr(a.professor_name, b.professor_name) || byAr(a.title_ar, b.title_ar));
    else if (kind === 'anonymous') list = list.sort((a, b) => byAr(a.title_ar, b.title_ar));
    else list = list.sort((a, b) => (a.official_no ?? 9999) - (b.official_no ?? 9999));
    const head = kind === 'final'
      ? '<th style="width:48px">الرقم</th><th>عنوان المذكرة</th><th style="width:22%">الأستاذ المشرف</th>'
      : `<th style="width:34px">الرقم</th><th>عنوان المذكرة</th>${kind === 'named' ? '<th style="width:20%">الأستاذ</th>' : ''}<th style="width:14%">الرأي</th>`;
    const body = list.map((t, n) => kind === 'final'
      ? `<tr><td class="c"><b>${pad3(t.official_no)}</b></td>${titleCells(t)}<td>${esc(t.professor_name)}</td></tr>`
      : `<tr><td class="c">${n + 1}</td>${titleCells(t)}${kind === 'named' ? `<td>${esc(t.professor_name)}</td>` : ''}<td></td></tr>`).join('');
    const caption = kind === 'final' ? 'القائمة النهائية لعناوين مذكرات الماستر المقبولة' : 'قائمة عناوين مذكرات الماستر المعروضة على اللجنة العلمية';
    return `<section${i > 0 ? ' class="brk"' : ''}>
      <div class="hd">الجمهورية الجزائرية الديمقراطية الشعبية<br>وزارة التعليم العالي والبحث العلمي<br>جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية — ${esc(DEPT_LABEL[s.department] || '')}</div>
      <h2>${caption}<br><span>${esc(s.name_ar)} — السنة الجامعية ${ctx.label} — ${list.length} عنوانا</span></h2>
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

function CommitteeSection({ dept, titles, specs, isAdmin, onChanged, setMsg, numbering = true }: {
  dept: string; titles: any[]; specs: any[]; isAdmin: boolean; onChanged: () => void; numbering?: boolean;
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

  if (loading) return <Card icon={<Users className="w-4 h-4" />} title={`المذكرات — ${DEPT_LABEL[dept]}`}><div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div></Card>;

  const saved = data?.settings || {};
  const changed = saved.mode !== mode || (mode === 'named' && saved.vote_mode !== voteMode);
  const issues = sent.filter(t => (votesBy.get(t.id) || []).some(v => v.vote === 'مرفوض' || v.note));
  const shown = (onlyIssues ? issues : sent).slice().sort((a, b) => byAr(a.spec_name, b.spec_name) || byAr(a.professor_name, b.professor_name));

  return (
    <>
      {/* محاضر دراسة العناوين ← مصادقة اللجنة العلمية ← قرار رئيس القسم */}
      <PvDeptSection dept={dept} onChanged={onChanged} setMsg={setMsg} />

      {/* الترقيم — الإدارة فقط */}
      {isAdmin && numbering && (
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
