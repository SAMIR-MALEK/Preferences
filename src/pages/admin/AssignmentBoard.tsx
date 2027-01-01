// ═══════════════════════════════════════════════════════════════════════════
// لوحة الإسناد — لأي سداسي من الموسم الجاري (الافتراضي: السداسي الذي يُحضَّر)
//   رئيس القسم يُسند مقاييس قسمه؛ الإدارة ترى ولا تعدّل.
//   خانة لكل محاضرة (مجموعة) ولكل فوج أعمال موجهة؛ عند الضغط: من طلبوا المقياس مرتبين،
//   ثم بقية الدائمين، ثم المؤقتون (للأعمال الموجهة).
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { fetchAll } from '../../lib/attendance';
import { ctx, semName } from '../../lib/academicContext';
import { BookOpen, Users, Search, X, Loader2, Megaphone, AlertCircle, CheckCircle2, Printer } from 'lucide-react';

const H_LEC = 2.25, H_TD = 1.5;
const RANK: Record<string, number> = { 'أستاذ التعليم العالي': 5, 'أستاذ محاضر - أ': 4, 'أستاذ محاضر - ب': 3, 'أستاذ مساعد - أ': 2, 'أستاذ مساعد - ب': 1 };
const isVac = (u: any) => /^v/i.test(String(u || ''));
const LEC = 'محاضرة', TD = 'أعمال موجهة';

type Slot = { key: string; module: any; type: string; section: number; group: number | null; asg: any | null };

export default function AssignmentBoard({ department, isDeptHead, isSuper }: { department: string | null; isDeptHead: boolean; isSuper: boolean }) {
  const [sem, setSem] = useState<1 | 2>(ctx.prep);
  const [view, setView] = useState<'module' | 'prof'>('module');
  const [level, setLevel] = useState('');
  const [q, setQ] = useState('');
  const [d, setD] = useState<any>(null);
  const [pick, setPick] = useState<Slot | null>(null);
  const [pq, setPq] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [announce, setAnnounce] = useState(false);

  async function load() {
    const [mods, ls, asg, profs, ex, wishes] = await Promise.all([
      fetchAll<any>(() => supabase.from('modules').select('id, name_ar, level_id, has_lectures, has_td, display_order, specialty_match, level:levels(id, name_ar, code, department)')
        .eq('semester', sem).eq('is_active', true).order('id')),
      supabase.from('level_semesters').select('level_id, num_sections, num_groups').eq('semester', sem).then(r => r.data || []),
      fetchAll<any>(() => supabase.from('assignments').select('id, module_id, teaching_type, section_number, group_number, professor_id, status, weekly_hours')
        .eq('academic_year', ctx.year).eq('semester', sem).order('id')),
      fetchAll<any>(() => supabase.from('professors').select('id, last_name, first_name, rank, username, max_weekly_hours, degree_speciality, professional_experience')
        .eq('is_active', true).order('id')),
      supabase.rpc('thesis_exempt_ids').then(r => (r.data as string[] | null) || []),
      fetchAll<any>(() => supabase.from('wishes').select('professor_id, module_id, teaching_type, wish_order, taught_before, previous_years')
        .eq('academic_year', ctx.year).eq('semester', sem).order('id')),
    ]);
    const exempt = new Set(ex);
    setD({ mods, ls, asg, profs: profs.filter((p: any) => !exempt.has(p.id)), wishes });
  }
  useEffect(() => { setD(null); load(); /* eslint-disable-next-line */ }, [sem]);

  const canEdit = (lv: any) => isSuper || (isDeptHead && !!department && lv?.department === department);
  const inScope = (lv: any) => !isDeptHead || lv?.department === department;

  const M = useMemo(() => {
    if (!d) return null;
    const prof = new Map<string, any>(d.profs.map((p: any) => [p.id, p]));
    const name = (id: string | null) => { const p = id ? prof.get(id) : null; return p ? `${p.last_name} ${p.first_name}` : ''; };
    const asgKey = (m: string, t: string, s: number, g: number | null) => `${m}|${t}|${s}|${g ?? ''}`;
    const asgMap = new Map<string, any>();
    d.asg.forEach((a: any) => { const k = asgKey(a.module_id, a.teaching_type, a.section_number, a.group_number); if (!asgMap.has(k) || a.professor_id) asgMap.set(k, a); });
    const slots: Slot[] = [];
    const mods = d.mods.filter((m: any) => inScope(m.level)).sort((a: any, b: any) =>
      String(a.level?.code).localeCompare(String(b.level?.code)) || (a.display_order ?? 0) - (b.display_order ?? 0));
    mods.forEach((m: any) => {
      const ls = d.ls.find((x: any) => x.level_id === m.level_id); if (!ls) return;
      if (m.has_lectures) for (let s = 1; s <= ls.num_sections; s++)
        slots.push({ key: asgKey(m.id, LEC, s, null), module: m, type: LEC, section: s, group: null, asg: asgMap.get(asgKey(m.id, LEC, s, null)) || null });
      if (m.has_td) for (let s = 1; s <= ls.num_sections; s++) for (let g = 1; g <= ls.num_groups; g++) {
        const rg = (s - 1) * ls.num_groups + g;
        slots.push({ key: asgKey(m.id, TD, s, rg), module: m, type: TD, section: s, group: rg, asg: asgMap.get(asgKey(m.id, TD, s, rg)) || null });
      }
    });
    // الحجم الساعي لكل أستاذ في هذا السداسي (كل الأقسام)
    const load = new Map<string, number>();
    d.asg.forEach((a: any) => { if (a.professor_id) load.set(a.professor_id, (load.get(a.professor_id) || 0) + (a.teaching_type === LEC ? H_LEC : H_TD)); });
    const wishesOf = new Map<string, any[]>();
    d.wishes.forEach((w: any) => { const k = `${w.module_id}|${w.teaching_type}`; (wishesOf.get(k) || wishesOf.set(k, []).get(k)!).push(w); });
    const levels = [...new Map(mods.map((m: any) => [m.level?.id, m.level])).values()].filter(Boolean)
      .sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)));
    const filled = slots.filter(s => s.asg?.professor_id).length;
    const draft = slots.filter(s => s.asg?.professor_id && s.asg.status !== 'نهائي').length;
    const permIds = d.profs.filter((p: any) => !isVac(p.username)).map((p: any) => p.id);
    const maxOf = (p: any) => Number(p?.max_weekly_hours) || 9;
    const under = permIds.filter((id: string) => (load.get(id) || 0) < maxOf(prof.get(id))).length;
    const over = permIds.filter((id: string) => (load.get(id) || 0) > maxOf(prof.get(id))).length;
    const firstWish = new Set(slots.filter(s => s.asg?.professor_id && (wishesOf.get(`${s.module.id}|${s.type}`) || [])
      .some(w => w.professor_id === s.asg.professor_id && w.wish_order === 1)).map(s => s.asg.professor_id)).size;
    return { prof, name, slots, load, wishesOf, levels, filled, draft, under, over, firstWish, maxOf };
  }, [d, department, isDeptHead]);

  async function assign(s: Slot, profId: string | null) {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('asg_set', { p_module: s.module.id, p_type: s.type, p_section: s.section, p_group: s.group, p_prof: profId });
    setBusy(false);
    if (error) { setMsg({ ok: false, t: error.message }); return; }
    setPick(null); setPq('');
    await load();
  }
  async function doAnnounce() {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('asg_announce', { p_semester: sem, p_profs: null });
    setBusy(false); setAnnounce(false);
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: `أُعلن ${data} إسنادا. يراها الأساتذة الآن في فضائهم.` });
    await load();
  }

  if (!d || !M) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-[#1a3a6b]" /></div>;

  const slotLabel = (s: Slot) => s.type === LEC ? `محاضرة — المجموعة ${s.section}` : `الفوج ${s.group}`;
  const shownSlots = M.slots.filter(s => (!level || s.module.level_id === level) && (!q || s.module.name_ar.includes(q) || M.name(s.asg?.professor_id).includes(q)));
  const byModule = new Map<string, Slot[]>();
  shownSlots.forEach(s => (byModule.get(s.module.id) || byModule.set(s.module.id, []).get(s.module.id)!).push(s));
  const editableAny = isSuper || isDeptHead;

  // القائمة المرتبة لخانة
  const candidates = (s: Slot) => {
    const ws = M.wishesOf.get(`${s.module.id}|${s.type}`) || [];
    const spec: string[] = s.module.specialty_match || [];
    const row = (p: any) => {
      const w = ws.find((x: any) => x.professor_id === p.id);
      const l = M.load.get(p.id) || 0, mx = M.maxOf(p);
      const match = !!p.degree_speciality && spec.some((x: string) => p.degree_speciality.includes(x) || x.includes(p.degree_speciality));
      return { p, w, l, mx, match, exp: w?.previous_years?.length || 0 };
    };
    const filt = (p: any) => !pq || `${p.last_name} ${p.first_name}`.includes(pq);
    const wished = d.profs.filter((p: any) => ws.some((x: any) => x.professor_id === p.id)).map(row)
      .sort((a: any, b: any) => a.w.wish_order - b.w.wish_order || Number(b.match) - Number(a.match) || b.exp - a.exp
        || (b.p.professional_experience || 0) - (a.p.professional_experience || 0) || (RANK[b.p.rank] || 0) - (RANK[a.p.rank] || 0));
    const wishedIds = new Set(wished.map((x: any) => x.p.id));
    const perm = d.profs.filter((p: any) => !isVac(p.username) && !wishedIds.has(p.id) && filt(p)).map(row).sort((a: any, b: any) => (a.l - a.mx) - (b.l - b.mx));
    const vac = s.type === TD ? d.profs.filter((p: any) => isVac(p.username) && !wishedIds.has(p.id) && filt(p)).map(row) : [];
    return { wished: wished.filter((x: any) => filt(x.p)), perm: pq ? perm : perm.filter((x: any) => x.l < x.mx).slice(0, 12), vac: pq ? vac : [] };
  };

  const Cand = ({ c, s }: { c: any; s: Slot }) => (
    <button disabled={busy} onClick={() => assign(s, c.p.id)}
      className="w-full flex items-center gap-2 px-3 py-2 text-right hover:bg-blue-50 rounded-lg disabled:opacity-50">
      {c.w && <span className="w-6 h-6 shrink-0 rounded-full bg-[#1a3a6b] text-white text-[11px] font-bold flex items-center justify-center">{c.w.wish_order}</span>}
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-gray-800 truncate">{c.p.last_name} {c.p.first_name}</span>
        <span className="block text-[11px] text-gray-500 truncate">
          {c.p.rank || (isVac(c.p.username) ? 'مؤقت' : '')}{c.match ? ' · يطابق تخصصه' : ''}{c.exp ? ` · درّسه ${c.exp} ${c.exp === 1 ? 'سنة' : 'سنوات'}` : ''}
        </span>
      </span>
      <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 shrink-0 ${c.l >= c.mx ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>{c.l} من {c.mx} سا</span>
    </button>
  );

  return (
    <div className="space-y-4">
      {/* الرأس */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="bg-[#1a3a6b] px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="font-display font-bold text-white">لوحة الإسناد — السداسي {semName(sem)} {ctx.label}</p>
            <p className="text-[11px] text-blue-100/80">{isDeptHead ? `قسم القانون ${department} — الإسناد لك` : isSuper ? 'كل الأقسام' : 'كل الأقسام — للاطلاع (الإسناد لرئيسي القسمين)'}</p>
          </div>
          <div className="flex gap-1">
            {([1, 2] as const).map(s => (
              <button key={s} onClick={() => setSem(s)} className={`text-xs font-bold rounded-lg px-3 py-1.5 ${sem === s ? 'bg-[#c9a227] text-[#3b2a00]' : 'bg-white/10 text-white'}`}>السداسي {semName(s)}</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-px bg-gray-100">
          {[
            { v: `${M.filled} من ${M.slots.length}`, l: 'خانة مُسندة', c: '#1a3a6b' },
            { v: M.slots.length - M.filled, l: 'خانة شاغرة', c: M.slots.length - M.filled ? '#b45309' : '#15803d' },
            { v: M.under, l: 'دائم لم يكتمل حجمه', c: '#b45309' },
            { v: M.over, l: 'دائم تجاوز حجمه', c: M.over ? '#b91c1c' : '#15803d' },
            { v: M.firstWish, l: 'لُبّيت رغبته الأولى', c: '#15803d' },
          ].map(x => (
            <div key={x.l} className="bg-white py-2.5 text-center"><p className="font-display font-bold text-lg" style={{ color: x.c }}>{x.v}</p><p className="text-[11px] text-gray-500">{x.l}</p></div>
          ))}
        </div>
        <div className="px-4 py-3 flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-gray-200 overflow-hidden text-xs font-bold">
            <button onClick={() => setView('module')} className={`px-3 py-1.5 flex items-center gap-1 ${view === 'module' ? 'bg-[#1a3a6b] text-white' : 'bg-white text-gray-600'}`}><BookOpen className="w-3.5 h-3.5" />حسب المقياس</button>
            <button onClick={() => setView('prof')} className={`px-3 py-1.5 flex items-center gap-1 ${view === 'prof' ? 'bg-[#1a3a6b] text-white' : 'bg-white text-gray-600'}`}><Users className="w-3.5 h-3.5" />حسب الأستاذ</button>
          </div>
          <select value={level} onChange={e => setLevel(e.target.value)} className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
            <option value="">كل المستويات</option>
            {M.levels.map((l: any) => <option key={l.id} value={l.id}>{l.name_ar}</option>)}
          </select>
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-4 h-4 text-gray-400 absolute right-2 top-2" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث عن مقياس أو أستاذ" className="w-full text-sm border border-gray-200 rounded-lg pr-8 pl-2 py-1.5" />
          </div>
          <button onClick={() => window.print()} className="text-xs font-bold rounded-lg px-3 py-1.5 border border-gray-200 flex items-center gap-1"><Printer className="w-3.5 h-3.5" />طباعة</button>
          {editableAny && M.draft > 0 && (
            <button onClick={() => setAnnounce(true)} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-[#c9a227] text-[#3b2a00] flex items-center gap-1"><Megaphone className="w-3.5 h-3.5" />إعلان {M.draft} إسنادا</button>
          )}
        </div>
        {announce && (
          <div className="mx-4 mb-3 rounded-xl bg-amber-50 border border-amber-200 p-3 flex flex-wrap items-center gap-2">
            <span className="flex-1 text-sm text-amber-900">سيرى كل أستاذ إسناده في فضائه ({M.draft} إسنادا{isDeptHead ? ` في قسم القانون ${department}` : ''}). تأكيد؟</span>
            <button disabled={busy} onClick={doAnnounce} className="text-xs font-bold rounded-lg px-3 py-1.5 bg-[#1a3a6b] text-white">تأكيد الإعلان</button>
            <button onClick={() => setAnnounce(false)} className="text-xs text-gray-600 px-2">تراجع</button>
          </div>
        )}
        {msg && <p className={`mx-4 mb-3 text-sm rounded-xl px-3 py-2 flex items-center gap-2 ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}{msg.t}</p>}
      </div>

      {/* حسب المقياس */}
      {view === 'module' && [...byModule.entries()].map(([mid, ss]) => {
        const m = ss[0].module; const ed = canEdit(m.level);
        const ws = (t: string) => (M.wishesOf.get(`${mid}|${t}`) || []).length;
        return (
          <div key={mid} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-gray-100 flex items-center gap-2 flex-wrap">
              <p className="flex-1 font-bold text-sm text-[#1a3a6b]">{m.name_ar}</p>
              <span className="text-[11px] text-gray-500">{m.level?.name_ar}</span>
              {m.has_lectures && <span className="text-[11px] rounded-full px-2 py-0.5 bg-blue-50 text-blue-800">رغبات المحاضرة {ws(LEC)}</span>}
              {m.has_td && <span className="text-[11px] rounded-full px-2 py-0.5 bg-amber-50 text-amber-800">رغبات الأعمال الموجهة {ws(TD)}</span>}
            </div>
            <div className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ss.map(s => {
                const pid = s.asg?.professor_id; const wsS = M.wishesOf.get(`${mid}|${s.type}`) || [];
                const wo = pid ? wsS.find((w: any) => w.professor_id === pid)?.wish_order : null;
                const compete = !pid && wsS.length > 1;
                return (
                  <button key={s.key} disabled={!ed} onClick={() => { setPick(s); setPq(''); }}
                    className={`text-right rounded-xl border px-3 py-2 min-w-0 ${pid ? (s.asg.status === 'نهائي' ? 'border-green-200 bg-green-50' : 'border-blue-200 bg-blue-50') : 'border-dashed border-gray-300 bg-white'} ${ed ? 'hover:shadow-md' : 'cursor-default'}`}>
                    <span className="block text-[11px] text-gray-500">{slotLabel(s)}</span>
                    <span className={`block text-sm font-semibold truncate ${pid ? 'text-gray-900' : 'text-gray-400'}`}>{pid ? M.name(pid) : 'شاغرة'}</span>
                    <span className="block text-[10px] mt-0.5">
                      {wo ? <span className="text-[#1a3a6b] font-bold">الرغبة {wo}</span> : pid ? <span className="text-gray-400">خارج رغباته</span> : null}
                      {compete && <span className="text-amber-700 font-bold">تنافس · {wsS.length}</span>}
                      {pid && s.asg.status !== 'نهائي' && <span className="text-blue-700"> · لم يُعلن</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* حسب الأستاذ */}
      {view === 'prof' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm divide-y divide-gray-100">
          {d.profs.filter((p: any) => !q || `${p.last_name} ${p.first_name}`.includes(q))
            .map((p: any) => ({ p, l: M.load.get(p.id) || 0, mx: M.maxOf(p), vac: isVac(p.username) }))
            .filter((x: any) => !x.vac || x.l > 0)
            .sort((a: any, b: any) => Number(a.vac) - Number(b.vac) || (a.l - a.mx) - (b.l - b.mx) || a.p.last_name.localeCompare(b.p.last_name))
            .map(({ p, l, mx, vac }: any) => {
              const mine = M.slots.filter(s => s.asg?.professor_id === p.id);
              const wl = d.wishes.filter((w: any) => w.professor_id === p.id).sort((a: any, b: any) => a.wish_order - b.wish_order);
              return (
                <div key={p.id} className="px-4 py-3">
                  <div className="flex items-center gap-2 mb-1.5">
                    <p className="flex-1 font-bold text-sm text-gray-800">{p.last_name} {p.first_name} <span className="font-normal text-[11px] text-gray-500">{vac ? 'مؤقت' : p.rank}</span></p>
                    <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${l > mx ? 'bg-red-50 text-red-700' : l >= mx ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>{l} من {mx} سا</span>
                  </div>
                  {wl.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-1">
                      {wl.map((w: any) => {
                        const mod = d.mods.find((m: any) => m.id === w.module_id);
                        const got = mine.some(s => s.module.id === w.module_id && s.type === w.teaching_type);
                        return <span key={w.wish_order + w.module_id + w.teaching_type} className={`text-[11px] rounded-full px-2 py-0.5 ${got ? 'bg-green-50 text-green-800' : 'bg-gray-100 text-gray-500'}`}>{w.wish_order}. {mod?.name_ar || '—'} ({w.teaching_type === LEC ? 'م' : 'أ.م'}){got ? ' ✓' : ''}</span>;
                      })}
                    </div>
                  )}
                  {mine.length > 0 && <p className="text-xs text-gray-600">{mine.map(s => `${s.module.name_ar} — ${slotLabel(s)}`).join(' · ')}</p>}
                </div>
              );
            })}
        </div>
      )}

      {/* نافذة اختيار الأستاذ */}
      {pick && (() => {
        const c = candidates(pick); const cur = pick.asg?.professor_id;
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-2" onClick={() => setPick(null)}>
            <div className="bg-white rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-gray-100 flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-[#1a3a6b] text-sm">{pick.module.name_ar}</p>
                  <p className="text-xs text-gray-500">{pick.module.level?.name_ar} — {slotLabel(pick)} ({pick.type === LEC ? H_LEC : H_TD} سا)</p>
                </div>
                <button onClick={() => setPick(null)}><X className="w-5 h-5 text-gray-400" /></button>
              </div>
              <div className="px-4 pt-3">
                <input value={pq} onChange={e => setPq(e.target.value)} placeholder="بحث عن أستاذ (دائم أو مؤقت)" className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2" />
              </div>
              <div className="overflow-y-auto p-2 space-y-3">
                {cur && (
                  <button disabled={busy} onClick={() => assign(pick, null)} className="w-full text-sm text-red-600 border border-red-200 rounded-lg py-2 font-bold">تفريغ الخانة ({M.name(cur)})</button>
                )}
                <div>
                  <p className="text-[11px] font-bold text-gray-500 px-2 mb-1">طلبوا هذا المقياس ({c.wished.length}) — مرتبون: رقم الرغبة، التخصص، الخبرة، الأقدمية، الرتبة</p>
                  {c.wished.length ? c.wished.map((x: any) => <Cand key={x.p.id} c={x} s={pick} />) : <p className="text-xs text-gray-400 px-3 py-2">لا أحد طلبه</p>}
                </div>
                <div>
                  <p className="text-[11px] font-bold text-gray-500 px-2 mb-1">{pq ? 'دائمون' : 'دائمون لم يكتمل حجمهم الساعي'}</p>
                  {c.perm.map((x: any) => <Cand key={x.p.id} c={x} s={pick} />)}
                </div>
                {pick.type === TD && (
                  <div>
                    <p className="text-[11px] font-bold text-gray-500 px-2 mb-1">مؤقتون {pq ? '' : '— اكتب الاسم في البحث'}</p>
                    {c.vac.map((x: any) => <Cand key={x.p.id} c={x} s={pick} />)}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
