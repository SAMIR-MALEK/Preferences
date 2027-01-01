import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { toArabicNum, toArabicFixed } from '../../lib/utils';
import type { Professor, Wish, Module, Level } from '../../types';
import {
  Search, Download, BarChart2, Users, BookOpen,
  AlertTriangle, Filter, ChevronDown, ChevronUp,
  CheckCircle, Clock, Info, Star
} from 'lucide-react';
import { ctx } from '../../lib/academicContext';

function exportCSV(rows: (string|number)[][], filename: string) {
  const BOM = '\uFEFF';
  const csv = BOM + rows.map(r =>
    r.map(c => {
      const s = String(c);
      return s.includes(',') || s.includes('\n') ? `"${s.replace(/"/g,'""')}"` : s;
    }).join(',')
  ).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  a.download = filename;
  a.click();
}

interface WishFull extends Wish {
  professor?: Professor;
  module?: Module;
  level?: Level;
}

type ViewMode = 'late' | 'by_prof' | 'by_module' | 'table' | 'conflicts' | 'stats';

const RANK_SCORE: Record<string, number> = {
  'أستاذ التعليم العالي': 5,
  'أستاذ محاضر - أ': 4,
  'أستاذ محاضر - ب': 3,
  'أستاذ مساعد - أ': 2,
  'أستاذ مساعد - ب': 1,
};

interface WishesViewerProps {
  allowedLevelCodes?: string[] | null;
}

export default function AdminWishesViewerPage({ allowedLevelCodes }: WishesViewerProps) {
  const [wishes, setWishes] = useState<WishFull[]>([]);
  const [professors, setProfessors] = useState<Professor[]>([]);
  const [levelSemesters, setLevelSemesters] = useState<{level_id: string; semester: number; num_sections: number; num_groups: number}[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('late');
  const [sem, setSem] = useState<1|2>(2);   // السداسي المعروض (الثاني افتراضيا)
  const semFilter = sem;
  const semName = sem === 1 ? 'الأول' : 'الثاني';
  const isLocked = (p?: Professor | null) => !!(p && (sem === 1 ? p.wishes_locked_s1 : p.wishes_locked_s2));
  const [exemptIds, setExemptIds] = useState<Set<string>>(new Set());
  const [s2Modules, setS2Modules] = useState<any[]>([]);
  const [lateQ, setLateQ] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [covFilter, setCovFilter] = useState<'all' | 'none' | 'short' | 'compete' | 'ok'>('all');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [lateRank, setLateRank] = useState('');
  const [copied, setCopied] = useState(false);
  const [typeFilter, setTypeFilter] = useState('');
  const [rankFilter, setRankFilter] = useState('');
  const [lockFilter, setLockFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [expandedProf, setExpandedProf] = useState<string|null>(null);
  const [expandedMod, setExpandedMod] = useState<string|null>(null);

  useEffect(() => { loadData(); }, [sem]);

  async function loadData() {
    setLoading(true);
    // السداسي المختار وحده
    const [{ data: ws }, { data: profs }, { data: ls }, { data: ex }, { data: mods }] = await Promise.all([
      supabase.from('wishes')
        .select(`*, professor:professors(*), module:modules(*), level:levels(*)`)
        .eq('academic_year', ctx.year).eq('semester', sem)
        .order('wish_order'),
      supabase.from('professors').select('*').eq('is_active', true),
      supabase.from('level_semesters').select('level_id, semester, num_sections, num_groups').eq('semester', sem),
      supabase.rpc('thesis_exempt_ids'),
      supabase.from('modules').select('*, level:levels(*)').eq('semester', sem).eq('is_active', true),
    ]);
    setExemptIds(new Set((ex as string[] | null) || []));
    const { data: st } = await supabase.from('academic_settings').select('registration_deadline').eq('academic_year', ctx.year).maybeSingle();
    setDeadline(st?.registration_deadline || null);
    setS2Modules(((mods || []) as any[]).filter(m => !allowedLevelCodes || (m.level?.code && allowedLevelCodes.includes(m.level.code))));
    if (ws) {
      const filteredWs = allowedLevelCodes
        ? ws.filter((w: WishFull) => w.level?.code && allowedLevelCodes.includes(w.level.code))
        : ws;
      setWishes(filteredWs);
    }
    if (profs) setProfessors(profs);
    if (ls) setLevelSemesters(ls);
    setLoading(false);
  }

  const filtered = useMemo(() => {
    return wishes.filter(w => {
      const prof = w.professor;
      if (w.semester !== semFilter) return false;
      if (typeFilter && w.teaching_type !== typeFilter) return false;
      if (levelFilter && w.level_id !== levelFilter) return false;
      if (rankFilter && prof?.rank !== rankFilter) return false;
      if (lockFilter === 'locked' && !isLocked(prof)) return false;
      if (lockFilter === 'pending' && isLocked(prof)) return false;
      if (search) {
        const s = search.toLowerCase();
        const hay = `${prof?.last_name} ${prof?.first_name} ${w.module?.name_ar} ${w.level?.name_ar}`.toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });
  }, [wishes, semFilter, typeFilter, levelFilter, rankFilter, lockFilter, search]);

  const conflicts = useMemo(() => {
    // تجميع الرغبات حسب (مقياس + نوع تدريس + رقم الرغبة + سداسي)
    const groups = new Map<string, WishFull[]>();
    wishes.forEach(w => {
      const key = `${w.module_id}|${w.teaching_type}|${w.wish_order}|${w.semester}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(w);
    });

    const found: { w1: WishFull; w2: WishFull; key: string }[] = [];

    for (const [key, group] of groups) {
      if (group.length <= 1) continue;

      // احسب الطاقة الاستيعابية الفعلية لهذا المقياس
      const levelId = group[0].level_id;
      const sem = group[0].semester;
      const teachingType = group[0].teaching_type;
      const ls = levelSemesters.find(x => x.level_id === levelId && x.semester === sem);

      let capacity = 1;
      if (ls) {
        capacity = teachingType === 'محاضرة' ? ls.num_sections : ls.num_sections * ls.num_groups;
      }

      // التصادم الحقيقي فقط إذا كان عدد الطالبين > الطاقة الاستيعابية
      if (group.length > capacity) {
        group.forEach((w1, i) => {
          group.slice(i + 1).forEach(w2 => {
            if (!found.some(f => f.key === key &&
              ((f.w1.professor_id === w1.professor_id && f.w2.professor_id === w2.professor_id) ||
               (f.w1.professor_id === w2.professor_id && f.w2.professor_id === w1.professor_id)))) {
              found.push({ w1, w2, key });
            }
          });
        });
      }
    }
    return found;
  }, [wishes, levelSemesters]);

  const stats = useMemo(() => {
    const modCount: Record<string, { name: string; type: string; count: number }> = {};
    wishes.forEach(w => {
      const k = `${w.module?.name_ar}|${w.teaching_type}`;
      if (!modCount[k]) modCount[k] = { name: w.module?.name_ar || '', type: w.teaching_type, count: 0 };
      modCount[k].count++;
    });
    const topModules = Object.values(modCount).sort((a, b) => b.count - a.count).slice(0, 10);
    return { topModules };
  }, [wishes]);

  const moduleGroups = useMemo(() => {
    const seen = new Set<string>();
    const groups: { key: string; modName: string; level: string; sem: number; type: string; ws: WishFull[] }[] = [];
    filtered.forEach(w => {
      const key = `${w.module_id}|${w.teaching_type}|${w.semester}`;
      if (!seen.has(key)) {
        seen.add(key);
        const ws = filtered.filter(x => x.module_id === w.module_id && x.teaching_type === w.teaching_type && x.semester === w.semester).sort((a,b)=>a.wish_order-b.wish_order);
        groups.push({ key, modName: w.module?.name_ar||'', level: w.level?.name_ar||'', sem: w.semester, type: w.teaching_type, ws });
      }
    });
    return groups.sort((a,b)=>a.modName.localeCompare(b.modName,'ar'));
  }, [filtered]);

  const profGroups = useMemo(() => {
    return professors.filter(prof => {
      if (lockFilter==='locked' && !isLocked(prof)) return false;
      if (lockFilter==='pending' && isLocked(prof)) return false;
      if (rankFilter && prof.rank!==rankFilter) return false;
      if (search) {
        const s = search.toLowerCase();
        if (!`${prof.last_name} ${prof.first_name}`.toLowerCase().includes(s)) return false;
      }
      return wishes.some(w => w.professor_id === prof.id);
    });
  }, [professors, wishes, lockFilter, rankFilter, search]);

  const wishBadge = (n: number) => ({
    width: 26, height: 26, borderRadius: 7, display: 'inline-flex' as const,
    alignItems: 'center' as const, justifyContent: 'center' as const,
    fontSize: 11, fontWeight: 800, flexShrink: 0 as const,
    background: n===1?'#1a3a6b':n===2?'#c9a227':n===3?'#6366f1':n===4?'#10b981':'#e5e7eb',
    color: n<=4?'white':'#475569',
  });

  // ── كل الـ hooks قبل أي return ──
  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="animate-spin h-8 w-8 border-4 border-[#1a3a6b] border-t-transparent rounded-full" />
    </div>
  );

  // المطالبون برغبات السداسي: الدائمون النشطون، دون المحالين على الاستيداع
  const required = professors.filter(p => !(p.username || '').toUpperCase().startsWith('V') && !exemptIds.has(p.id));
  const wishCount = (id: string) => wishes.filter(w => w.professor_id === id).length;
  const lastWish = (id: string) => wishes.filter(w => w.professor_id === id).map(w => w.created_at).sort().pop();
  const lockedProfs = required.filter(p => isLocked(p)).length;
  const pendingList = required.filter(p => !isLocked(p) && wishCount(p.id) > 0);
  const notStarted = required.filter(p => !isLocked(p) && wishCount(p.id) === 0);
  const pendingProfs = pendingList.length;
  const donePct = required.length ? Math.round(lockedProfs * 100 / required.length) : 0;
  const lateFilter = (p: Professor) => (!lateRank || p.rank === lateRank) && (!lateQ.trim() || `${p.last_name} ${p.first_name}`.includes(lateQ.trim()));
  const byName = (a: Professor, b: Professor) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`, 'ar');
  const lateRows = [...notStarted.map(p => ({ p, st: 'لم يبدأ' })), ...pendingList.map(p => ({ p, st: 'بدأ ولم يُقفل' }))]
    .filter(x => lateFilter(x.p)).sort((a, b) => byName(a.p, b.p));
  function exportLate() {
    exportCSV([['الأستاذ', 'الرتبة', 'التخصص', 'الحالة', 'عدد الرغبات', 'آخر رغبة', 'الهاتف', 'البريد'],
      ...lateRows.map(({ p, st }) => [`${p.last_name} ${p.first_name}`, p.rank, p.degree_speciality || '', st, wishCount(p.id),
        lastWish(p.id)?.slice(0, 10) || '', p.phone || '', p.email || ''])], `المتأخرون_رغبات_السداسي_${semName}.csv`);
  }
  function printLate() {
    const w = window.open('', '_blank'); if (!w) return;
    const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const table = (title: string, list: Professor[]) => list.length ? `<h2>${title} (${list.length})</h2><table><thead><tr><th style="width:5%">الرقم</th><th>الأستاذ</th><th style="width:22%">الرتبة</th><th style="width:10%">الرغبات</th><th style="width:18%">الهاتف</th></tr></thead><tbody>${list.map((p, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(p.last_name)} ${esc(p.first_name)}</td><td>${esc(p.rank)}</td><td style="text-align:center">${wishCount(p.id)}</td><td dir="ltr">${esc(p.phone)}</td></tr>`).join('')}</tbody></table>` : '';
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>رغبات السداسي ${semName}</title><style>@page{size:A4;margin:14mm}body{font-family:Arial,sans-serif;direction:rtl;font-size:12px}.h{text-align:center;font-weight:bold;line-height:1.6;border-bottom:2px solid #000;padding-bottom:6px}h1{text-align:center;font-size:17px}h2{font-size:14px;background:#eee;padding:4px 6px;margin:14px 0 4px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:5px}th{background:#e5e5e5}</style></head><body>
      <div class="h">جامعة محمد البشير الإبراهيمي — برج بوعريريج<br>كلية الحقوق والعلوم السياسية</div>
      <h1>الأساتذة الذين لم يُكملوا رغبات السداسي ${semName} — ${ctx.label}</h1>
      <p style="text-align:center">المطالبون: ${required.length} — أقفلوا: ${lockedProfs} (${donePct}%) — بدأوا ولم يُقفلوا: ${pendingList.length} — لم يبدأوا: ${notStarted.length}</p>
      ${table('لم يسجلوا أي رغبة', notStarted.filter(lateFilter).sort(byName))}${table('بدأوا ولم يُقفلوا', pendingList.filter(lateFilter).sort(byName))}
      <script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }
  async function copyEmails() {
    const em = lateRows.map(x => x.p.email).filter(Boolean).join(', ');
    try { await navigator.clipboard.writeText(em); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* */ }
  }
  // تغطية المقاييس: مقاييس السداسي الثاني بلا أي رغبة
  const uncovered = s2Modules.flatMap((m: any) => [
    ...(m.has_lectures ? [{ m, type: 'محاضرة' }] : []), ...(m.has_td ? [{ m, type: 'أعمال موجهة' }] : []),
  ]).filter(x => !wishes.some(w => w.module_id === x.m.id && w.teaching_type === x.type))
    .sort((a, b) => (a.m.level?.name_ar || '').localeCompare(b.m.level?.name_ar || '', 'ar') || a.m.name_ar.localeCompare(b.m.name_ar, 'ar'));
  // تغطية كل مقياس × نوع: الرغبات مقابل الحاجة (المحاضرة: عدد المجموعات، الأعمال الموجهة: عدد الأفواج)
  const covRows = s2Modules.flatMap((m: any) => [
    ...(m.has_lectures ? ['محاضرة'] : []), ...(m.has_td ? ['أعمال موجهة'] : []),
  ].map(type => {
    const ls = levelSemesters.find(x => x.level_id === m.level_id && x.semester === sem);
    const need = ls ? (type === 'محاضرة' ? ls.num_sections : ls.num_sections * ls.num_groups) : 1;
    const ws = filtered.filter(w => w.module_id === m.id && w.teaching_type === type).sort((a, b) => a.wish_order - b.wish_order);
    const all = wishes.filter(w => w.module_id === m.id && w.teaching_type === type).length;
    const st: 'none' | 'short' | 'compete' | 'ok' = all === 0 ? 'none' : all < need ? 'short' : all > need ? 'compete' : 'ok';
    return { key: `${m.id}|${type}`, m, type, need, ws, all, st };
  })).filter(r => (!levelFilter || r.m.level_id === levelFilter) && (!typeFilter || r.type === typeFilter)
      && (covFilter === 'all' || r.st === covFilter)
      && (!search || `${r.m.name_ar} ${r.m.level?.name_ar || ''} ${r.ws.map(w => `${w.professor?.last_name} ${w.professor?.first_name}`).join(' ')}`.includes(search)))
    .sort((a, b) => (a.m.level?.name_ar || '').localeCompare(b.m.level?.name_ar || '', 'ar') || a.m.name_ar.localeCompare(b.m.name_ar, 'ar') || a.type.localeCompare(b.type, 'ar'));
  const COV: Record<string, { l: string; c: string; bg: string }> = {
    none: { l: 'بلا رغبات', c: '#b91c1c', bg: '#fef2f2' }, short: { l: 'رغبات أقل من الحاجة', c: '#b45309', bg: '#fffbeb' },
    compete: { l: 'تنافس', c: '#1d4ed8', bg: '#eff6ff' }, ok: { l: 'متوازن', c: '#15803d', bg: '#f0fdf4' },
  };
  const covCount = (k: string) => s2Modules.flatMap((m: any) => [...(m.has_lectures ? ['محاضرة'] : []), ...(m.has_td ? ['أعمال موجهة'] : [])].map(type => {
    const ls = levelSemesters.find(x => x.level_id === m.level_id && x.semester === sem);
    const need = ls ? (type === 'محاضرة' ? ls.num_sections : ls.num_sections * ls.num_groups) : 1;
    const all = wishes.filter(w => w.module_id === m.id && w.teaching_type === type).length;
    return { m, type, st: all === 0 ? 'none' : all < need ? 'short' : all > need ? 'compete' : 'ok' };
  })).filter(r => (!levelFilter || r.m.level_id === levelFilter) && (!typeFilter || r.type === typeFilter) && (k === 'all' || r.st === k)).length;

  function exportFull() {
    const header = ['الأستاذ','الرتبة','التخصص','السداسي','رقم الرغبة','المستوى','المقياس','نوع التدريس','الساعات','درّسه سابقاً','السنوات','حالة الأستاذ'];
    const rows = filtered.map(w => {
      const prof = w.professor;
      return [
        `${prof?.last_name} ${prof?.first_name}`,
        prof?.rank || '',
        prof?.degree_speciality || '',
        `السداسي ${w.semester === 1 ? 'الأول' : 'الثاني'}`,
        `الرغبة ${w.wish_order}`,
        w.level?.name_ar || '',
        w.module?.name_ar || '',
        w.teaching_type,
        w.teaching_type === 'محاضرة' ? '2.25' : '1.50',
        w.taught_before ? 'نعم' : 'لا',
        (w.previous_years || []).join(' / ') || '—',
        isLocked(prof) ? 'مقفل' : 'قيد الإدخال',
      ];
    });
    exportCSV([header, ...rows], `رغبات_الكاملة_${ctx.year}.csv`);
  }

  function exportByProf() {
    const header = ['الأستاذ','الرتبة','الخبرة','السداسي','الرغبة 1','ن1','الرغبة 2','ن2','الرغبة 3','ن3','الرغبة 4','ن4','الرغبة 5','ن5'];
    const rows: (string|number)[][] = [];
    professors.forEach(prof => {
      [sem].forEach(sem => {
        const ws = wishes.filter(w => w.professor_id === prof.id && w.semester === sem).sort((a,b)=>a.wish_order-b.wish_order);
        if (ws.length === 0) return;
        const row: (string|number)[] = [
          `${prof.last_name} ${prof.first_name}`,
          prof.rank,
          prof.professional_experience,
          `السداسي ${sem===1?'الأول':'الثاني'}`,
        ];
        for (let i = 1; i <= 5; i++) {
          const w = ws.find(x => x.wish_order === i);
          row.push(w ? `${w.module?.name_ar} (${w.level?.name_ar})` : '—');
          row.push(w ? w.teaching_type : '—');
        }
        rows.push(row);
      });
    });
    exportCSV([header, ...rows], `رغبات_حسب_الأستاذ_${ctx.year}.csv`);
  }

  function exportByModule() {
    const header = ['المقياس','المستوى','السداسي','نوع التدريس','عدد الطلبات','الأساتذة بالترتيب'];
    const seen = new Set<string>();
    const rows: (string|number)[][] = [];
    wishes.forEach(w => {
      const k = `${w.module_id}|${w.teaching_type}|${w.semester}`;
      if (seen.has(k)) return;
      seen.add(k);
      const ws = wishes.filter(x => x.module_id === w.module_id && x.teaching_type === w.teaching_type && x.semester === w.semester).sort((a,b)=>a.wish_order-b.wish_order);
      const profsStr = ws.map(x => {
        const p = x.professor;
        return `${p?.last_name} ${p?.first_name} (رغبة ${x.wish_order} — ${p?.rank?.replace('أستاذ ','أ. ')})`;
      }).join(' | ');
      rows.push([w.module?.name_ar||'', w.level?.name_ar||'', `السداسي ${w.semester===1?'الأول':'الثاني'}`, w.teaching_type, ws.length, profsStr]);
    });
    exportCSV([header, ...rows], `رغبات_حسب_المقياس_${ctx.year}.csv`);
  }

  function exportConflicts() {
    const header = ['المقياس','النوع','السداسي','رقم الرغبة','الأستاذ الأول','رتبته','تخصصه','درّسه؟','الأستاذ الثاني','رتبته','تخصصه','درّسه؟'];
    const rows = conflicts.map(c => {
      const p1 = c.w1.professor; const p2 = c.w2.professor;
      return [
        c.w1.module?.name_ar||'', c.w1.teaching_type,
        `السداسي ${c.w1.semester===1?'الأول':'الثاني'}`, `الرغبة ${c.w1.wish_order}`,
        `${p1?.last_name} ${p1?.first_name}`, p1?.rank||'', p1?.degree_speciality||'', c.w1.taught_before?'نعم':'لا',
        `${p2?.last_name} ${p2?.first_name}`, p2?.rank||'', p2?.degree_speciality||'', c.w2.taught_before?'نعم':'لا',
      ];
    });
    exportCSV([header, ...rows], `التصادمات_المحتملة_${ctx.year}.csv`);
  }

  return (
    <div className="space-y-5 animate-fade-in pb-6" dir="rtl">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-display font-bold text-gray-900 text-xl">استعراض الرغبات الخام</h2>
          <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit mt-2">
            {([2, 1] as const).map(x => (
              <button key={x} onClick={() => setSem(x)} className={`px-4 py-1.5 rounded-lg text-sm font-bold ${sem === x ? 'bg-[#1a3a6b] text-white shadow' : 'text-gray-600'}`}>السداسي {x === 1 ? 'الأول' : 'الثاني'}</button>
            ))}
          </div>
          <p className="text-gray-500 text-sm mt-1">
            السداسي {semName} · {toArabicNum(wishes.length)} رغبة · {toArabicNum(filtered.length)} مطابق للفلاتر ·
            <span className="text-amber-600 font-semibold"> قبل أي إسناد أو خوارزمية</span>
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button onClick={exportFull} className="flex items-center gap-2 text-white px-4 py-2 rounded-xl text-sm font-medium" style={{background:'linear-gradient(135deg,#16a34a,#15803d)'}}>
            <Download className="w-4 h-4" /> القائمة الكاملة
          </button>
          <button onClick={exportByProf} className="flex items-center gap-2 bg-[#1a3a6b]/10 text-[#1a3a6b] hover:bg-[#1a3a6b]/20 px-4 py-2 rounded-xl text-sm font-medium transition-colors">
            <Users className="w-4 h-4" /> حسب الأستاذ
          </button>
          <button onClick={exportByModule} className="flex items-center gap-2 bg-[#c9a227]/10 text-[#a07820] hover:bg-[#c9a227]/20 px-4 py-2 rounded-xl text-sm font-medium transition-colors">
            <BookOpen className="w-4 h-4" /> حسب المقياس
          </button>
          {conflicts.length > 0 && (
            <button onClick={exportConflicts} className="flex items-center gap-2 bg-red-50 text-red-700 hover:bg-red-100 px-4 py-2 rounded-xl text-sm font-medium transition-colors">
              <AlertTriangle className="w-4 h-4" /> التصادمات
            </button>
          )}
        </div>
      </div>

      {/* Stats bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { l: 'المطالبون (الدائمون)', v: required.length, c: '#1a3a6b', bg: 'rgba(26,58,107,.08)', i: Users },
          { l: 'أرسلوا وأقفلوا', v: lockedProfs, c: '#059669', bg: 'rgba(5,150,105,.08)', i: CheckCircle },
          { l: 'بدأوا ولم يُقفلوا', v: pendingProfs, c: '#d97706', bg: 'rgba(217,119,6,.08)', i: Clock, action: () => setViewMode('late') },
          { l: 'لم يسجلوا شيئا', v: notStarted.length, c: '#dc2626', bg: 'rgba(220,38,38,.07)', i: AlertTriangle, action: () => setViewMode('late') },
          { l: 'إجمالي الرغبات', v: wishes.length, c: '#7c3aed', bg: 'rgba(124,58,237,.08)', i: Star },
        ].map(s => {
          const Icon = s.i;
          return (
            <div key={s.l} onClick={s.action}
              className={`bg-white rounded-xl p-3 border border-gray-100 shadow-sm transition-all ${s.action ? 'cursor-pointer hover:shadow-md' : ''}`}
              onMouseEnter={e => s.action && (e.currentTarget.style.transform = 'translateY(-1px)')}
              onMouseLeave={e => (e.currentTarget.style.transform = 'none')}>
              <div className="flex justify-between items-start">
                <div>
                  <p className="font-display font-bold text-2xl" style={{ color: s.c }}>{s.v}</p>
                  <p className="text-gray-400 text-xs mt-1">{s.l}</p>
                </div>
                <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: s.bg }}>
                  <Icon className="w-4 h-4" style={{ color: s.c }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-3">
        {sem === 2 && deadline && (() => { const dl = new Date(String(deadline).replace(' ', 'T')); const left = Math.ceil((dl.getTime() - Date.now()) / 86400000);
          return <p className={`text-xs font-bold mb-2 ${left > 0 ? 'text-[#1a3a6b]' : 'text-red-700'}`}>آخر أجل: {dl.toLocaleString('ar-DZ', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} — {left > 0 ? `بقي ${left} ${left === 1 ? 'يوم' : 'أيام'}` : 'انقضى الأجل'}</p>; })()}
        <div className="flex justify-between text-xs mb-1.5"><span className="font-bold text-gray-700">نسبة الإنجاز: {donePct}% ({lockedProfs} من {required.length})</span>
          <span className="text-gray-400">المحالون على الاستيداع والمؤقتون غير معنيين</span></div>
        <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden flex">
          <div className="h-full bg-green-600" style={{ width: `${donePct}%` }} />
          <div className="h-full bg-amber-400" style={{ width: `${required.length ? pendingProfs * 100 / required.length : 0}%` }} />
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="space-y-3">
        <div className="flex gap-2 bg-white rounded-xl p-1 border border-gray-100 shadow-sm w-fit flex-wrap">
          {[
            { id: 'late', l: 'المتأخرون', i: Clock, badge: notStarted.length + pendingProfs },
            { id: 'by_prof', l: 'حسب الأستاذ', i: Users },
            { id: 'by_module', l: 'حسب المقياس', i: BookOpen, badge: uncovered.length },
            { id: 'table', l: 'جدول كامل', i: Filter },
            { id: 'conflicts', l: 'التصادمات', i: AlertTriangle, badge: conflicts.length },
            { id: 'stats', l: 'إحصاءات', i: BarChart2 },
          ].map(v => {
            const Icon = v.i;
            return (
              <button key={v.id} onClick={() => setViewMode(v.id as ViewMode)}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all"
                style={{ background: viewMode === v.id ? '#1a3a6b' : 'transparent', color: viewMode === v.id ? 'white' : '#64748b' }}>
                <Icon className="w-3.5 h-3.5" />
                {v.l}
                {v.badge !== undefined && v.badge > 0 && (
                  <span className="w-5 h-5 rounded-full text-xs font-bold flex items-center justify-center"
                    style={{ background: viewMode === v.id ? 'rgba(255,255,255,.3)' : '#dc2626', color: 'white' }}>
                    {v.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex gap-3 flex-wrap">
          <div className="relative flex-1 min-w-40">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو المقياس..."
              className="w-full border border-gray-200 rounded-xl pr-10 pl-4 py-2.5 text-sm focus:outline-none bg-white" />
          </div>
          {[
            { val: levelFilter, set: setLevelFilter, opts: [['كل التخصصات',''], ...[...new Map(s2Modules.map((m: any) => [m.level_id, m.level?.name_ar || ''])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'ar')).map(([id, n]) => [n, id])] },
            { val: typeFilter, set: setTypeFilter, opts: [['كل الأنواع',''],['محاضرة','محاضرة'],['أعمال موجهة','أعمال موجهة']] },
            { val: rankFilter, set: setRankFilter, opts: [['كل الرتب',''],['أستاذ التعليم العالي','أستاذ التعليم العالي'],['أستاذ محاضر - أ','أستاذ محاضر - أ'],['أستاذ محاضر - ب','أستاذ محاضر - ب'],['أستاذ مساعد - أ','أستاذ مساعد - أ'],['أستاذ مساعد - ب','أستاذ مساعد - ب']] },
            { val: lockFilter, set: setLockFilter, opts: [['كل الحالات','all'],['مقفل ✓','locked'],['قيد الإدخال','pending']] },
          ].map((f, i) => (
            <select key={i} value={f.val} onChange={e => f.set(e.target.value)}
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none bg-white text-gray-600">
              {f.opts.map(([l, v]) => <option key={v} value={v}>{l}</option>)}
            </select>
          ))}
        </div>
      </div>

      {/* VIEW: المتأخرون */}
      {viewMode === 'late' && (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 flex items-center gap-2 flex-wrap">
            <input value={lateQ} onChange={e => setLateQ(e.target.value)} placeholder="بحث بالاسم" className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm w-44" />
            <select value={lateRank} onChange={e => setLateRank(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white">
              <option value="">كل الرتب</option>{Object.keys(RANK_SCORE).map(r => <option key={r} value={r}>{r}</option>)}
            </select>
            <div className="flex gap-2 mr-auto">
              <button onClick={exportLate} className="flex items-center gap-1 bg-green-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold"><Download className="w-3.5 h-3.5" />Excel</button>
              <button onClick={printLate} className="flex items-center gap-1 bg-[#1a3a6b] text-white px-3 py-1.5 rounded-lg text-xs font-bold">طباعة للتعليق</button>
              <button onClick={copyEmails} className="flex items-center gap-1 border border-gray-200 bg-white px-3 py-1.5 rounded-lg text-xs font-bold text-gray-700">{copied ? '✓ نُسخت' : 'نسخ البريد'}</button>
            </div>
          </div>
          {[{ t: 'لم يسجلوا أي رغبة', list: notStarted, col: '#dc2626' }, { t: 'بدأوا ولم يُقفلوا', list: pendingList, col: '#d97706' }].map(({ t, list, col }) => {
            const rows = list.filter(lateFilter).sort(byName);
            return (
              <div key={t} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <p className="px-4 py-2.5 border-b border-gray-100 font-bold text-sm" style={{ color: col }}>{t} ({rows.length})</p>
                {!rows.length ? <p className="px-4 py-4 text-xs text-gray-400">لا أحد</p> : (
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500"><tr>
                      <th className="px-3 py-2 text-right w-10">#</th><th className="px-3 py-2 text-right">الأستاذ</th><th className="px-3 py-2 text-right">الرتبة</th>
                      <th className="px-3 py-2 text-center">الرغبات</th><th className="px-3 py-2 text-right">آخر رغبة</th><th className="px-3 py-2 text-right">الهاتف</th><th className="px-3 py-2 text-right">البريد</th>
                    </tr></thead>
                    <tbody className="divide-y divide-gray-50">{rows.map((p, i) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2 text-xs text-gray-400">{i + 1}</td>
                        <td className="px-3 py-2 font-bold text-gray-800">{p.last_name} {p.first_name}<span className="block text-[11px] font-normal text-gray-400">{p.degree_speciality}</span></td>
                        <td className="px-3 py-2 text-xs">{p.rank}</td>
                        <td className="px-3 py-2 text-center text-xs font-bold">{wishCount(p.id)}</td>
                        <td className="px-3 py-2 text-xs text-gray-500">{lastWish(p.id)?.slice(0, 10) || '—'}</td>
                        <td className="px-3 py-2 text-xs" dir="ltr">{p.phone ? <a href={`tel:${p.phone}`} className="text-[#1a3a6b] underline">{p.phone}</a> : '—'}</td>
                        <td className="px-3 py-2 text-xs" dir="ltr">{p.email || '—'}</td>
                      </tr>))}</tbody>
                  </table></div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW: حسب الأستاذ */}
      {viewMode === 'by_prof' && (
        <div className="space-y-3">
          {profGroups.map(prof => {
            const profWishes = filtered.filter(w => w.professor_id === prof.id);
            const s2 = profWishes.filter(w => w.semester === sem).sort((a,b) => a.wish_order - b.wish_order);
            const isExp = expandedProf === prof.id;
            const totalH = profWishes.reduce((a, w) => a + (w.teaching_type === 'محاضرة' ? 2.25 : 1.5), 0);
            return (
              <div key={prof.id} className="bg-white rounded-2xl shadow-sm overflow-hidden border border-gray-100">
                <button onClick={() => setExpandedProf(isExp ? null : prof.id)}
                  className="w-full flex items-center gap-3 p-4 text-right hover:bg-gray-50/50 transition-colors">
                  <div className="w-11 h-11 rounded-xl bg-[#1a3a6b]/08 flex items-center justify-center font-display font-bold text-[#1a3a6b] text-sm flex-shrink-0">
                    {prof.last_name?.[0]}{prof.first_name?.[0]}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-display font-bold text-gray-800">{prof.last_name} {prof.first_name}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-[#1a3a6b]/08 text-[#1a3a6b]">{prof.rank}</span>
                      <span className="text-xs text-gray-400">{prof.degree_speciality}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${isLocked(prof) ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
                        {isLocked(prof) ? '✓ مقفل' : '⏳ قيد الإدخال'}
                      </span>
                    </div>
                    <div className="flex gap-4 text-xs text-gray-500 flex-wrap">
                      <span>{toArabicNum(profWishes.length)} رغبة</span>
                      <span>ساعات محتملة: <strong>{toArabicFixed(totalH)}س</strong></span>
                    </div>
                  </div>
                  {isExp ? <ChevronUp className="w-4 h-4 text-gray-400 flex-shrink-0" /> : <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />}
                </button>
                {isExp && (
                  <div className="border-t border-gray-100 p-4">
                    {[{ sm: sem, list: s2, col: '#c9a227' }].map(({ sm, list, col }) =>
                      list.length > 0 && (
                        <div key={sem}>
                          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-gray-100">
                            <span className="w-6 h-6 rounded-lg flex items-center justify-center text-white text-xs font-bold font-display" style={{ background: col }}>{sem}</span>
                            <span className="font-display font-semibold text-gray-800 text-sm">السداسي {sem === 1 ? 'الأول' : 'الثاني'}</span>
                            <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: `${col}18`, color: col }}>{toArabicNum(list.length)} رغبات</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {list.map(w => (
                              <div key={w.id} className="flex gap-3 items-start p-3 rounded-xl border transition-all hover:shadow-sm"
                                style={{ borderColor: w.wish_order === 1 ? col+'55' : w.wish_order === 2 ? col+'30' : '#e5e7eb', background: w.wish_order === 1 ? `${col}06` : '#fafafa' }}>
                                <div style={wishBadge(w.wish_order)} className="font-display mt-0.5">{w.wish_order}</div>
                                <div className="flex-1 min-w-0">
                                  <p className="font-semibold text-gray-800 text-sm truncate">{w.module?.name_ar}</p>
                                  <div className="flex gap-1.5 mt-1 flex-wrap">
                                    <span className="text-xs px-1.5 py-0.5 rounded"
                                      style={{ background: w.teaching_type==='محاضرة'?'rgba(26,58,107,.1)':'rgba(201,162,39,.1)', color: w.teaching_type==='محاضرة'?'#1a3a6b':'#92400e' }}>
                                      {w.teaching_type}
                                    </span>
                                    <span className="text-xs text-gray-400 truncate">{w.level?.name_ar}</span>
                                  </div>
                                  {w.taught_before && <p className="text-xs text-green-600 mt-1">✓ {w.previous_years?.join(' · ')}</p>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {profGroups.length === 0 && <div className="bg-white rounded-2xl p-10 text-center text-gray-400 text-sm">لا توجد نتائج مطابقة</div>}
        </div>
      )}

      {/* VIEW: حسب المقياس */}
      {viewMode === 'by_module' && (
        <div className="space-y-3">
          <div className="flex gap-1.5 flex-wrap">
            {(['all', 'none', 'short', 'compete', 'ok'] as const).map(k => (
              <button key={k} onClick={() => setCovFilter(k)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold border"
                style={covFilter === k ? { background: k === 'all' ? '#1a3a6b' : COV[k].c, color: 'white', borderColor: 'transparent' } : { background: 'white', color: k === 'all' ? '#475569' : COV[k].c, borderColor: '#e5e7eb' }}>
                {k === 'all' ? 'الكل' : COV[k].l} ({covCount(k)})
              </button>
            ))}
          </div>
          {!covRows.length && <div className="bg-white rounded-2xl p-10 text-center text-gray-400 text-sm">لا توجد نتائج مطابقة</div>}
          {[...new Set(covRows.map(r => r.m.level_id))].map(lid => {
            const rows = covRows.filter(r => r.m.level_id === lid);
            return (
              <div key={lid} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <p className="px-4 py-2.5 bg-gray-50 border-b border-gray-100 font-bold text-sm text-[#1a3a6b] flex items-center gap-2 flex-wrap">{rows[0].m.level?.name_ar}
                  <span className="text-xs font-normal text-gray-500">{rows.length} مقياس/نوع · بلا رغبات: <b className="text-red-700">{rows.filter(r => r.st === 'none').length}</b></span></p>
                <div className="divide-y divide-gray-50">
                  {rows.map(r => {
                    const isExp = expandedMod === r.key;
                    return (
                      <div key={r.key}>
                        <button onClick={() => r.ws.length && setExpandedMod(isExp ? null : r.key)} className="w-full flex items-center gap-3 px-4 py-2.5 text-right hover:bg-gray-50/60">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-gray-800">{r.m.name_ar}
                              <span className="text-xs font-normal px-2 py-0.5 rounded-full mr-2" style={{ background: r.type === 'محاضرة' ? 'rgba(26,58,107,.08)' : 'rgba(201,162,39,.12)', color: r.type === 'محاضرة' ? '#1a3a6b' : '#92400e' }}>{r.type}</span></p>
                            <p className="text-xs text-gray-500 mt-0.5">الحاجة: <b>{r.need}</b> {r.type === 'محاضرة' ? (r.need === 1 ? 'مجموعة' : 'مجموعات') : (r.need === 1 ? 'فوج' : 'أفواج')} · الرغبات: <b>{r.all}</b>
                              {r.ws.length > 0 && <span className="text-gray-400"> — {r.ws.slice(0, 4).map(w => `${w.professor?.last_name} (${w.wish_order})`).join('، ')}{r.ws.length > 4 ? '…' : ''}</span>}</p>
                          </div>
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full shrink-0" style={{ background: COV[r.st].bg, color: COV[r.st].c }}>{COV[r.st].l}</span>
                          {r.ws.length > 0 && (isExp ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />)}
                        </button>
                        {isExp && (
                          <div className="border-t border-gray-100 overflow-x-auto">
                            <table className="w-full text-sm">
                              <thead><tr className="bg-gray-50 border-b border-gray-100">
                                {['الرغبة', 'الأستاذ', 'الرتبة', 'التخصص', 'الخبرة', 'درّسه سابقاً', 'الحالة'].map(h => <th key={h} className="text-right px-4 py-2 text-xs font-semibold text-gray-500 whitespace-nowrap">{h}</th>)}
                              </tr></thead>
                              <tbody className="divide-y divide-gray-50">
                                {r.ws.map(w => { const prof = w.professor; return (
                                  <tr key={w.id}>
                                    <td className="px-4 py-2"><div style={wishBadge(w.wish_order)} className="font-display">{w.wish_order}</div></td>
                                    <td className="px-4 py-2 font-semibold text-gray-800 whitespace-nowrap">{prof?.last_name} {prof?.first_name}</td>
                                    <td className="px-4 py-2 text-xs whitespace-nowrap">{prof?.rank?.replace('أستاذ ', 'أ. ')}</td>
                                    <td className="px-4 py-2 text-xs text-gray-500">{prof?.degree_speciality}</td>
                                    <td className="px-4 py-2 text-xs text-center">{prof?.professional_experience}س</td>
                                    <td className="px-4 py-2 text-xs" style={{ color: w.taught_before ? '#15803d' : '#94a3b8' }}>{w.taught_before ? `✓ ${w.previous_years?.join(' · ') || ''}` : '—'}</td>
                                    <td className="px-4 py-2 text-xs">{isLocked(prof) ? '✓ مقفل' : '⏳ قيد الإدخال'}</td>
                                  </tr>); })}
                              </tbody>
                            </table>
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
      )}

      {/* VIEW: جدول كامل */}
      {viewMode === 'table' && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
            <Filter className="w-4 h-4 text-[#1a3a6b]" />
            <span className="font-display font-semibold text-gray-800 text-sm">الجدول الكامل</span>
            <span className="text-gray-400 text-xs">{toArabicNum(filtered.length)} سطر</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  {['الأستاذ','الرتبة','س','الرغبة','المستوى','المقياس','نوع','ساعات','سابقاً','السنوات','الحالة'].map(h => (
                    <th key={h} className="text-right px-3 py-2.5 text-xs font-semibold text-gray-500 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filtered.map((w, i) => {
                  const prof = w.professor;
                  const h = w.teaching_type==='محاضرة'?2.25:1.5;
                  return (
                    <tr key={w.id} style={{ background: i%2===0?'white':'#fafafa' }}
                      onMouseEnter={e => e.currentTarget.style.background='#eff6ff'}
                      onMouseLeave={e => e.currentTarget.style.background=i%2===0?'white':'#fafafa'}>
                      <td className="px-3 py-2.5 font-semibold text-gray-800 whitespace-nowrap">{prof?.last_name} {prof?.first_name}</td>
                      <td className="px-3 py-2.5"><span className="text-xs bg-[#1a3a6b]/08 text-[#1a3a6b] px-2 py-0.5 rounded-full whitespace-nowrap">{prof?.rank?.replace('أستاذ ','أ. ')}</span></td>
                      <td className="px-3 py-2.5"><span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: w.semester===1?'rgba(26,58,107,.09)':'rgba(201,162,39,.1)', color: w.semester===1?'#1a3a6b':'#92400e' }}>س{w.semester}</span></td>
                      <td className="px-3 py-2.5"><div style={wishBadge(w.wish_order)} className="font-display">{w.wish_order}</div></td>
                      <td className="px-3 py-2.5 text-xs text-gray-500 whitespace-nowrap">{w.level?.name_ar}</td>
                      <td className="px-3 py-2.5 font-medium text-gray-800">{w.module?.name_ar}</td>
                      <td className="px-3 py-2.5"><span className="text-xs px-2 py-0.5 rounded-full" style={{ background: w.teaching_type==='محاضرة'?'rgba(26,58,107,.08)':'rgba(201,162,39,.09)', color: w.teaching_type==='محاضرة'?'#1a3a6b':'#92400e' }}>{w.teaching_type}</span></td>
                      <td className="px-3 py-2.5 text-center"><span className="font-display font-bold text-xs text-[#1a3a6b]">{h}س</span></td>
                      <td className="px-3 py-2.5 text-xs text-center" style={{ color: w.taught_before?'#15803d':'#94a3b8' }}>{w.taught_before?'✓':'—'}</td>
                      <td className="px-3 py-2.5 text-xs text-gray-500">{w.previous_years?.join(' · ')||'—'}</td>
                      <td className="px-3 py-2.5"><span className={`text-xs px-2 py-0.5 rounded-full ${isLocked(prof)?'bg-green-50 text-green-700':'bg-amber-50 text-amber-700'}`}>{isLocked(prof)?'✓ مقفل':'⏳ جارٍ'}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length === 0 && <p className="text-center py-10 text-gray-400 text-sm">لا توجد نتائج</p>}
          </div>
        </div>
      )}

      {/* VIEW: التصادمات */}
      {viewMode === 'conflicts' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-sm text-amber-800">
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div>
              <strong>التصادمات المحتملة</strong> — أساتذة طلبوا نفس المقياس بنفس النوع وبنفس رقم الرغبة.<br/>
              هذا يعني أن الخوارزمية ستستخدم المعايير لتحديد الأولوية.
            </div>
          </div>
          {conflicts.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center">
              <div className="w-14 h-14 rounded-2xl bg-green-100 flex items-center justify-center mx-auto mb-4">
                <CheckCircle className="w-7 h-7 text-green-600" />
              </div>
              <h3 className="font-display font-bold text-green-700 text-lg mb-2">لا توجد تصادمات!</h3>
              <p className="text-gray-400 text-sm">كل الرغبات متمايزة في رقمها بالنسبة لنفس المقياس</p>
            </div>
          ) : (
            conflicts.map((conf, i) => {
              const p1 = conf.w1.professor; const p2 = conf.w2.professor;
              const p1Score = (RANK_SCORE[p1?.rank||'']||0)*30 + (conf.w1.taught_before?20:0) + (p1?.professional_experience||0)*0.5;
              const p2Score = (RANK_SCORE[p2?.rank||'']||0)*30 + (conf.w2.taught_before?20:0) + (p2?.professional_experience||0)*0.5;
              const winner = p1Score > p2Score ? 'p1' : p2Score > p1Score ? 'p2' : 'tie';
              return (
                <div key={i} className="bg-white rounded-2xl p-5 border-2 border-amber-200 shadow-sm">
                  <div className="flex items-center gap-3 mb-4">
                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                    <div>
                      <span className="font-display font-bold text-gray-800">{conf.w1.module?.name_ar}</span>
                      <span className="text-gray-400 text-sm mr-2">({conf.w1.teaching_type}) — السداسي {conf.w1.semester===1?'الأول':'الثاني'} — الرغبة {conf.w1.wish_order}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr,auto,1fr] gap-4 items-center">
                    {[{w:conf.w1,p:p1,score:p1Score,side:'p1'},{w:conf.w2,p:p2,score:p2Score,side:'p2'}].map(({w,p,score,side})=>(
                      <div key={side} className="rounded-xl p-4 border-2"
                        style={{ borderColor: winner===side?'#22c55e':winner==='tie'?'#f59e0b':'#e5e7eb', background: winner===side?'#f0fdf4':'#fafafa' }}>
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-display font-bold text-gray-800 text-sm">{p?.last_name} {p?.first_name}</span>
                          {winner===side && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">أولوية ↑</span>}
                        </div>
                        <div className="space-y-1 text-xs text-gray-600">
                          <div><span className="text-gray-400">الرتبة: </span>{p?.rank?.replace('أستاذ ','أ. ')}</div>
                          <div><span className="text-gray-400">التخصص: </span>{p?.degree_speciality}</div>
                          <div><span className="text-gray-400">الخبرة: </span>{p?.professional_experience} سنة</div>
                          <div><span className="text-gray-400">درّس سابقاً: </span>
                            <span style={{color:w.taught_before?'#15803d':'#94a3b8'}}>{w.taught_before?`✓ ${w.previous_years?.join(', ')}`:'—'}</span>
                          </div>
                        </div>
                        <div className="mt-3 pt-3 border-t border-gray-200">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs text-gray-400">نقاط المعايير (تقريبي)</span>
                            <span className="font-display font-bold text-sm" style={{color:winner===side?'#15803d':'#475569'}}>{toArabicNum(score.toFixed(0))}</span>
                          </div>
                          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full rounded-full" style={{width:`${Math.max(score,0)}%`,background:winner===side?'#22c55e':'#94a3b8'}} />
                          </div>
                        </div>
                      </div>
                    ))}
                    <div className="text-center">
                      <div className="w-10 h-10 rounded-full bg-amber-100 border-2 border-amber-300 flex items-center justify-center mx-auto mb-1">
                        <AlertTriangle className="w-5 h-5 text-amber-500" />
                      </div>
                      <p className="text-xs text-gray-400">تصادم</p>
                    </div>
                  </div>
                  <div className="mt-4 bg-blue-50 rounded-lg px-4 py-2.5 text-xs text-blue-700 flex items-center gap-2">
                    <Info className="w-3.5 h-3.5 flex-shrink-0" />
                    {winner==='tie'?'النقاط متساوية — الخوارزمية ستختار عشوائياً أو حسب وقت التسجيل'
                      :`بناءً على المعايير: ${winner==='p1'?p1?.last_name:p2?.last_name} ${winner==='p1'?p1?.first_name:p2?.first_name} سيحصل على هذا المقياس`}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* VIEW: إحصاءات */}
      {viewMode === 'stats' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
            <h3 className="font-display font-bold text-gray-800 text-sm mb-4 flex items-center gap-2">
              <Star className="w-4 h-4 text-[#c9a227]" /> أكثر المقاييس طلباً
            </h3>
            {stats.topModules.map((m, i) => (
              <div key={i} className="flex items-center gap-3 mb-3">
                <span className="w-6 h-6 rounded-full bg-[#1a3a6b]/09 text-[#1a3a6b] text-xs font-bold flex items-center justify-center flex-shrink-0">{i+1}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-medium text-gray-800 truncate">{m.name}</span>
                      <span className="text-xs px-1.5 py-0.5 rounded" style={{background:m.type==='محاضرة'?'rgba(26,58,107,.09)':'rgba(201,162,39,.1)',color:m.type==='محاضرة'?'#1a3a6b':'#92400e'}}>{m.type}</span>
                    </div>
                    <span className="font-display font-bold text-gray-700 text-sm flex-shrink-0 mr-2">{m.count}</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{width:`${(m.count/(stats.topModules[0]?.count||1))*100}%`,background:'linear-gradient(90deg,#1a3a6b,#c9a227)'}} />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
            <h3 className="font-display font-bold text-gray-800 text-sm mb-4 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#1a3a6b]" /> توزيع الرغبات حسب الرتبة
            </h3>
            {['أستاذ التعليم العالي','أستاذ محاضر - أ','أستاذ محاضر - ب','أستاذ مساعد - أ','أستاذ مساعد - ب'].map(rank => {
              const profs = professors.filter(p => p.rank === rank);
              const count = wishes.filter(w => profs.some(p => p.id === w.professor_id)).length;
              const colors: Record<string,string> = {'أستاذ التعليم العالي':'#1a3a6b','أستاذ محاضر - أ':'#0d9488','أستاذ محاضر - ب':'#6366f1','أستاذ مساعد - أ':'#f59e0b','أستاذ مساعد - ب':'#ef4444'};
              const c = colors[rank];
              if (count === 0) return null;
              return (
                <div key={rank} className="flex items-center gap-3 mb-3">
                  <div className="w-1 h-9 rounded-full flex-shrink-0" style={{background:c}} />
                  <div className="flex-1">
                    <div className="flex justify-between mb-1">
                      <span className="text-xs text-gray-600">{rank.replace('أستاذ ','أ. ')}</span>
                      <span className="font-display font-bold text-xs" style={{color:c}}>{count}</span>
                    </div>
                    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{width:`${(count/wishes.length)*100}%`,background:c}} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
            <h3 className="font-display font-bold text-gray-800 text-sm mb-4 flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-[#6366f1]" /> توزيع حسب النوع
            </h3>
            {[{sem:sem,col:'#c9a227'}].map(({sem,col})=>{
              const lect = wishes.filter(w=>w.semester===sem&&w.teaching_type==='محاضرة').length;
              const td = wishes.filter(w=>w.semester===sem&&w.teaching_type==='أعمال موجهة').length;
              return (
                <div key={sem} className="mb-4">
                  <p className="font-display font-bold text-sm mb-2" style={{color:col}}>السداسي {sem===1?'الأول':'الثاني'} — {lect+td} رغبة</p>
                  <div className="flex gap-2">
                    <div className="flex-1 rounded-xl p-3 text-center" style={{background:col,color:'white'}}>
                      <p className="font-display font-bold text-xl">{lect}</p>
                      <p className="text-xs opacity-80">محاضرة</p>
                    </div>
                    <div className="flex-1 rounded-xl p-3 text-center border-2" style={{borderColor:col,color:col}}>
                      <p className="font-display font-bold text-xl">{td}</p>
                      <p className="text-xs">أعمال موجهة</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
            <h3 className="font-display font-bold text-gray-800 text-sm mb-4 flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#059669]" /> حالة التسجيل لكل أستاذ
            </h3>
            <div className="space-y-2">
              {required.map(prof => {
                const count = wishes.filter(w=>w.professor_id===prof.id).length;
                return (
                  <div key={prof.id} className="flex items-center gap-3 py-2 border-b border-gray-50">
                    <div className="w-2 h-2 rounded-full flex-shrink-0" style={{background:isLocked(prof)?'#22c55e':'#f59e0b'}} />
                    <span className="flex-1 text-sm text-gray-800 font-medium truncate">{prof.last_name} {prof.first_name}</span>
                    <span className="font-display font-bold text-xs text-[#1a3a6b] w-10 text-center">{count}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full flex-shrink-0 ${isLocked(prof)?'bg-green-50 text-green-700':'bg-amber-50 text-amber-700'}`}>
                      {isLocked(prof)?'✓':'⏳'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}