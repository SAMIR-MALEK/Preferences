import { useState, useRef } from 'react';
import AdminReminderTab from './AdminReminderTab';
import { callEdgeFunction } from '../../lib/supabase';
import { toArabicNum } from '../../lib/utils';
import { Upload, Send, CheckCircle, AlertCircle, Mail, Users, X, RefreshCw, FileText, Printer } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import * as XLSX from 'xlsx';
import { ctx, semName } from '../../lib/academicContext';

interface AssignmentRow {
  assignment_id: string;
  module_name: string;
  level_name: string;
  teaching_type: string;
  section: number | null;
  group: number | null;
  hours: number;
  day: string | null;
  time_slot: string | null;
  room: string | null;
}

interface ProfessorAssignment {
  id: string;
  last_name: string;
  first_name: string;
  email: string;
  rank: string;
  username: string;
  assignments: AssignmentRow[];
  selected: boolean;
  status: 'pending' | 'sending' | 'sent' | 'failed';
}

interface Recipient {
  id: string;
  last_name: string;
  first_name: string;
  email: string;
  username: string;
  password: string;
  selected: boolean;
  status: 'pending' | 'sending' | 'sent' | 'failed';
  error?: string;
}

const DAY_ORDER: Record<string, number> = {
  'السبت': 0, 'الأحد': 1, 'الاثنين': 2, 'الثلاثاء': 3, 'الأربعاء': 4, 'الخميس': 5,
};

export default function AdminEmailPage() {
  const [mainTab, setMainTab] = useState<'credentials' | 'reminder' | 'assignments'>('credentials');
  const [professors, setProfessors] = useState<ProfessorAssignment[]>([]);
  const [loadingProfs, setLoadingProfs] = useState(false);
  const [sendingAssign, setSendingAssign] = useState(false);
  const [assignMessage, setAssignMessage] = useState<{type:'success'|'error';text:string}|null>(null);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function loadProfessors() {
    setLoadingProfs(true);

    // 1. جلب كل الإسنادات مع بيانات المقياس والمستوى والأستاذ
    // جلب الإسنادات
    const { data: asgn } = await supabase
      .from('assignments')
      .select('id, teaching_type, section_number, group_number, module_id, level_id, professor_id')
      .eq('academic_year', ctx.year)
      .eq('semester', ctx.sem)
      .in('status', ['نهائي', 'مؤقت']);

    if (!asgn || asgn.length === 0) { setLoadingProfs(false); return; }

    // جلب جداول المواعيد مع تفاصيل الوقت
    const asgnIds = asgn.map((a: any) => a.id);
    const { data: schedules } = await supabase
      .from('schedules')
      .select('assignment_id, room_id, time_slot_id, time_slot:time_slots(day, start_time, end_time)')
      .in('assignment_id', asgnIds);

    // جلب القاعات
    const roomIds = [...new Set((schedules || []).map((s: any) => s.room_id).filter(Boolean))];
    const { data: roomsData } = roomIds.length > 0
      ? await supabase.from('rooms').select('id, name').in('id', roomIds)
      : { data: [] };
    const roomMap: Record<string, string> = {};
    (roomsData || []).forEach((r: any) => { roomMap[r.id] = r.name; });

    // جلب الأساتذة
    const profIds = [...new Set(asgn.map((a: any) => a.professor_id).filter(Boolean))];
    const { data: profsData } = await supabase
      .from('professors')
      .select('id, last_name, first_name, email, rank, username')
      .in('id', profIds);

    // جلب المقاييس والمستويات
    const moduleIds = [...new Set(asgn.map((a: any) => a.module_id).filter(Boolean))];
    const levelIds = [...new Set(asgn.map((a: any) => a.level_id).filter(Boolean))];
    const { data: modulesData } = await supabase.from('modules').select('id, name_ar').in('id', moduleIds);
    const { data: levelsData } = await supabase.from('levels').select('id, name_ar').in('id', levelIds);

    // بناء خرائط للوصول السريع
    const profMap: Record<string, ProfessorAssignment> = {};
    const schedMap: Record<string, {day:string|null;time_slot:string|null;room:string|null}[]> = {};
    const moduleMap: Record<string, string> = {};
    const levelMap: Record<string, string> = {};

    (profsData || []).forEach((p: any) => {
      profMap[p.id] = { id: p.id, last_name: p.last_name, first_name: p.first_name, email: p.email || '', rank: p.rank || '', username: p.username || '', assignments: [], selected: true, status: 'pending' };
    });
    (schedules || []).forEach((s: any) => {
      if (!schedMap[s.assignment_id]) schedMap[s.assignment_id] = [];
      const ts = s.time_slot as any;
      schedMap[s.assignment_id].push({
        day: ts?.day ?? (s.time_slot_id ? null : 'عن بعد'),
        time_slot: ts ? `${(ts.start_time || '').slice(0, 5)}–${(ts.end_time || '').slice(0, 5)}` : null,
        room: roomMap[s.room_id] || (s.time_slot_id ? null : 'عن بعد'),
      });
    });
    (modulesData || []).forEach((m: any) => { moduleMap[m.id] = m.name_ar; });
    (levelsData || []).forEach((l: any) => { levelMap[l.id] = l.name_ar; });

    asgn.forEach((a: any) => {
      const prof = profMap[a.professor_id];
      if (!prof) return;

      const hours = a.teaching_type === 'محاضرة' ? 2.25 : 1.5;
      const aSchedList = schedMap[a.id] || [];

      if (aSchedList.length > 0) {
        aSchedList.forEach((s: any) => {
          prof.assignments.push({
            assignment_id: a.id,
            module_name: moduleMap[a.module_id] || '—',
            level_name: levelMap[a.level_id] || '—',
            teaching_type: a.teaching_type,
            section: a.section_number ?? null,
            group: a.group_number ?? null,
            hours,
            day: s.day ?? null,
            time_slot: s.time_slot ?? null,
            room: s.room ?? null,
          });
        });
      } else {
        prof.assignments.push({
          assignment_id: a.id,
          module_name: moduleMap[a.module_id] || '—',
          level_name: levelMap[a.level_id] || '—',
          teaching_type: a.teaching_type,
          section: a.section_number ?? null,
          group: a.group_number ?? null,
          hours,
          day: null,
          time_slot: null,
          room: null,
        });
      }
    });

    // ترتيب الإسنادات لكل أستاذ: باليوم ثم الساعة
    Object.values(profMap).forEach(p => {
      p.assignments.sort((a, b) => {
        const da = a.day ? (DAY_ORDER[a.day] ?? 99) : 99;
        const db = b.day ? (DAY_ORDER[b.day] ?? 99) : 99;
        if (da !== db) return da - db;
        return (a.time_slot || 'ω').localeCompare(b.time_slot || 'ω');
      });
    });

    setProfessors(
      Object.values(profMap).sort((a, b) => a.last_name.localeCompare(b.last_name, 'ar'))
    );
    setLoadingProfs(false);
  }

  function printProfCard(p: ProfessorAssignment) {
    const w = window.open('', '_blank');
    if (!w) return;
    const DAY_O: Record<string, number> = {
      'السبت': 0, 'الأحد': 1, 'الاثنين': 2, 'الثلاثاء': 3, 'الأربعاء': 4, 'الخميس': 5,
    };
    const sorted = [...p.assignments].sort((a, b) => {
      const da = a.day ? (DAY_O[a.day] ?? 99) : 99;
      const db = b.day ? (DAY_O[b.day] ?? 99) : 99;
      if (da !== db) return da - db;
      return (a.time_slot || 'ω').localeCompare(b.time_slot || 'ω');
    });
    const totalHours = sorted.reduce((s, a) => s + a.hours, 0);
    const rows = sorted.map(a => {
      const grp = a.teaching_type === 'محاضرة'
        ? (a.section != null ? `م ${a.section}` : '—')
        : (a.group != null ? `ف ${a.group}` : '—');
      return `<tr>
        <td>${a.module_name}</td>
        <td>${a.level_name}</td>
        <td>${a.teaching_type}</td>
        <td style="text-align:center">${grp}</td>
        <td style="text-align:center">${a.hours}س</td>
        <td style="text-align:center">${a.day || '—'}</td>
        <td style="text-align:center;direction:ltr;white-space:nowrap">${a.time_slot || '—'}</td>
        <td style="text-align:center">${a.room || '—'}</td>
      </tr>`;
    }).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8">
<style>
*{box-sizing:border-box}
body{font-family:Arial,Tahoma,sans-serif;padding:24px 28px;color:#1f2937;font-size:14px;direction:rtl}
h2{color:#1a3a6b;margin:0 0 4px;font-size:18px}
.sub{color:#6b7280;font-size:13px;margin:0 0 18px}
table{width:100%;border-collapse:collapse;margin-bottom:14px}
thead tr{background:#1a3a6b;color:#fff}
th,td{padding:8px 10px;font-size:12px;border:1px solid #d1d5db}
tbody tr:nth-child(even){background:#f8fafc}
.total{background:#1a3a6b;color:#fff;padding:10px 16px;border-radius:8px;font-size:15px;font-weight:bold;text-align:center;margin:12px 0}
.header{text-align:center;margin-bottom:20px;border-bottom:2px solid #1a3a6b;padding-bottom:14px}
.sigs{display:flex;justify-content:space-between;margin-top:40px}
.sig{text-align:center;width:180px}
.sig-line{border-top:1px solid #000;padding-top:6px;font-size:11px;color:#6b7280}
@media print{body{padding:12px}}
</style></head><body>
<div class="header">
  <p style="font-size:11px;color:#6b7280;margin:0 0 2px">الجمهورية الجزائرية الديمقراطية الشعبية</p>
  <p style="font-weight:bold;margin:0 0 2px">جامعة محمد البشير الإبراهيمي — برج بوعريريج</p>
  <p style="color:#1a3a6b;font-weight:bold;margin:0 0 6px">كلية الحقوق والعلوم السياسية</p>
  <h2>التكليف البيداغوجي — السداسي ${semName(ctx.sem)} ${ctx.label}</h2>
  <p style="margin:4px 0 0;font-size:14px">أ. <strong>${p.last_name} ${p.first_name}</strong> — ${p.rank || '—'}</p>
</div>
<table>
  <thead><tr>
    <th style="text-align:right">المقياس</th>
    <th style="text-align:right">المستوى</th>
    <th style="text-align:center">النوع</th>
    <th style="text-align:center">الفوج</th>
    <th style="text-align:center">الحجم</th>
    <th style="text-align:center">اليوم</th>
    <th style="text-align:center">الساعة</th>
    <th style="text-align:center">القاعة</th>
  </tr></thead>
  <tbody>${rows}</tbody>
</table>
<div class="total">الحجم الساعي الأسبوعي الإجمالي: ${totalHours.toFixed(2)} ساعة</div>
<div class="sigs">
  <div class="sig"><div class="sig-line">توقيع الأستاذ</div></div>
  <div class="sig"><div class="sig-line">نائب العميد المكلف بالبيداغوجيا</div></div>
</div>
</body></html>`);
    w.document.close();
    w.print();
  }

  async function sendAssignmentEmails() {
    const toSend = professors.filter(p => p.selected && p.email);
    if (toSend.length === 0) {
      setAssignMessage({ type: 'error', text: 'لا يوجد أساتذة محدَّدون لديهم بريد إلكتروني' });
      return;
    }
    if (!window.confirm(`إرسال بطاقة التكليف إلى ${toSend.length} أستاذ؟`)) return;
    setSendingAssign(true);
    setAssignMessage(null);
    setProfessors(prev => prev.map(p => toSend.find(t => t.id === p.id) ? { ...p, status: 'sending' } : p));
    try {
      const result = await callEdgeFunction('send-assignment-email', { recipients: toSend });
      setProfessors(prev => prev.map(p => {
        const found = result.results?.find((r: any) => r.id === p.id);
        if (!found) return p;
        return { ...p, status: found.status === 'sent' ? 'sent' : 'failed' };
      }));
      setAssignMessage({
        type: result.failed_count > 0 ? 'error' : 'success',
        text: `تم الإرسال إلى ${toArabicNum(result.sent_count)} أستاذ بنجاح${result.failed_count > 0 ? ` · فشل ${toArabicNum(result.failed_count)}` : ''}`,
      });
    } catch (e: any) {
      setAssignMessage({ type: 'error', text: e.message });
      setProfessors(prev => prev.map(p => toSend.find(t => t.id === p.id) ? { ...p, status: 'pending' } : p));
    }
    setSendingAssign(false);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const wb = XLSX.read(ev.target?.result, { type: 'binary' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });
      const dataRows = raw.slice(1).filter(r => r.some(c => c !== undefined && c !== ''));
      setRecipients(dataRows.map((r, i) => ({
        id: `r_${i}_${Date.now()}`,
        last_name: String(r[0] || '').trim(),
        first_name: String(r[1] || '').trim(),
        email: String(r[3] || '').trim(),
        username: String(r[4] || '').trim(),
        password: String(r[5] || '').trim(),
        selected: true,
        status: 'pending' as const,
      })));
      setMessage(null);
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  }

  function toggleOne(id: string) {
    setRecipients(prev => prev.map(r => r.id === id ? { ...r, selected: !r.selected } : r));
  }

  function toggleAll() {
    const allSelected = recipients.every(r => r.selected);
    setRecipients(prev => prev.map(r => ({ ...r, selected: !allSelected })));
  }

  async function handleSend() {
    const toSend = recipients.filter(r => r.selected && r.email && r.username && r.password);
    if (toSend.length === 0) {
      setMessage({ type: 'error', text: 'لا يوجد أساتذة محدَّدون ببريد إلكتروني وبيانات دخول كاملة' });
      return;
    }
    if (!window.confirm(`سيتم إرسال بريد إلكتروني بمعلومات الدخول إلى ${toSend.length} أستاذ. هل أنت متأكد؟`)) return;

    setSending(true);
    setMessage(null);
    setRecipients(prev => prev.map(r => toSend.find(t => t.id === r.id) ? { ...r, status: 'sending' as const } : r));

    try {
      const result = await callEdgeFunction('send-credentials-email', {
        recipients: toSend.map(r => ({
          last_name: r.last_name,
          first_name: r.first_name,
          email: r.email,
          username: r.username,
          password: r.password,
        })),
      });
      setRecipients(prev => prev.map(r => {
        const found = result.results?.find((res: any) => res.name === `${r.last_name} ${r.first_name}`);
        if (!found) return r;
        return { ...r, status: (found.status === 'sent' ? 'sent' : 'failed') as 'sent' | 'failed', error: found.error };
      }));
      setMessage({
        type: result.failed_count > 0 ? 'error' : 'success',
        text: `تم الإرسال إلى ${toArabicNum(result.sent_count)} أستاذ بنجاح${result.failed_count > 0 ? `، وفشل الإرسال لـ ${toArabicNum(result.failed_count)}` : ''}`,
      });
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'حدث خطأ أثناء الإرسال' });
      setRecipients(prev => prev.map(r => toSend.find(t => t.id === r.id) ? { ...r, status: 'pending' as const } : r));
    }
    setSending(false);
  }

  const selectedCount = recipients.filter(r => r.selected).length;
  const readyCount = recipients.filter(r => r.selected && r.email && r.username && r.password).length;
  const sentCount = recipients.filter(r => r.status === 'sent').length;
  const failedCount = recipients.filter(r => r.status === 'failed').length;

  return (
    <div className="space-y-5 animate-fade-in pb-8" dir="rtl">
      <div>
        <h2 className="text-xl font-bold text-gray-900 font-display">إرسال بريد</h2>
      </div>

      <div className="flex gap-2 bg-gray-100 p-1 rounded-xl w-fit">
        <button
          onClick={() => setMainTab('credentials')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${mainTab === 'credentials' ? 'bg-white text-[#1a3a6b] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
          <Mail className="w-4 h-4" /> بريد معلومات الدخول
        </button>
        <button
          onClick={() => setMainTab('reminder')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${mainTab === 'reminder' ? 'bg-white text-[#1a3a6b] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
          <AlertCircle className="w-4 h-4" /> تذكير التسجيل
        </button>
        <button
          onClick={() => { setMainTab('assignments'); if (professors.length === 0) loadProfessors(); }}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${mainTab === 'assignments' ? 'bg-white text-[#1a3a6b] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
          <FileText className="w-4 h-4" /> بطاقات التكليف
        </button>
      </div>

      {mainTab === 'reminder' && <AdminReminderTab />}

      {/* ── بطاقات التكليف ── */}
      {mainTab === 'assignments' && (
        <div className="space-y-4">
          {assignMessage && (
            <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm ${assignMessage.type === 'success' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
              {assignMessage.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {assignMessage.text}
            </div>
          )}

          {loadingProfs ? (
            <div className="flex justify-center py-10">
              <div className="w-6 h-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full animate-spin"/>
            </div>
          ) : professors.length === 0 ? (
            <button onClick={loadProfessors} className="flex items-center gap-2 bg-[#1a3a6b] text-white px-4 py-2.5 rounded-xl text-sm font-bold hover:bg-[#0d2040]">
              <RefreshCw className="w-4 h-4" /> تحميل بيانات الأساتذة
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-sm text-gray-600">
                    {toArabicNum(professors.filter(p => p.selected).length)} أستاذ محدَّد
                    <span className="text-gray-400 mr-1">
                      ({toArabicNum(professors.filter(p => p.selected && p.email).length)} لديهم بريد)
                    </span>
                  </span>
                  <button
                    onClick={() => setProfessors(prev => { const all = prev.every(p => p.selected); return prev.map(p => ({ ...p, selected: !all })); })}
                    className="text-xs text-[#1a3a6b] hover:underline">
                    تحديد الكل / إلغاء
                  </button>
                  <button onClick={() => setProfessors([])} className="text-xs text-gray-400 hover:text-gray-600 hover:underline">
                    إعادة التحميل
                  </button>
                </div>
                <button
                  onClick={sendAssignmentEmails}
                  disabled={sendingAssign || professors.filter(p => p.selected && p.email).length === 0}
                  className="flex items-center gap-2 bg-[#1a3a6b] text-white px-5 py-2.5 rounded-xl text-sm font-bold hover:bg-[#0d2040] disabled:opacity-50">
                  <Send className="w-4 h-4" />
                  {sendingAssign ? 'جارٍ الإرسال...' : `إرسال البطاقات (${toArabicNum(professors.filter(p => p.selected && p.email).length)})`}
                </button>
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="max-h-[520px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-gray-50 border-b border-gray-100 z-10">
                      <tr>
                        <th className="px-3 py-3 w-10">
                          <input type="checkbox"
                            checked={professors.every(p => p.selected)}
                            onChange={() => setProfessors(prev => { const all = prev.every(p => p.selected); return prev.map(p => ({ ...p, selected: !all })); })}
                            className="w-4 h-4 accent-[#1a3a6b]" />
                        </th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">الأستاذ</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">البريد</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">الإسنادات</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">المجموع</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">الحالة</th>
                        <th className="px-3 py-3 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {(() => {
                        const permanent = professors.filter(p => !String(p.username || '').startsWith('V'));
                        const vacataire = professors.filter(p => String(p.username || '').startsWith('V'));
                        const renderRow = (p: ProfessorAssignment) => {
                          const totalHours = p.assignments.reduce((s, a) => s + a.hours, 0);
                          return (
                            <tr key={p.id} className={!p.email ? 'bg-red-50/30' : ''}>
                              <td className="px-3 py-2.5">
                                <input type="checkbox" checked={p.selected}
                                  onChange={() => setProfessors(prev => prev.map(x => x.id === p.id ? { ...x, selected: !x.selected } : x))}
                                  className="w-4 h-4 accent-[#1a3a6b]" />
                              </td>
                              <td className="px-3 py-2.5">
                                <p className="font-medium text-gray-800">{p.last_name} {p.first_name}</p>
                                <p className="text-xs text-gray-400">{p.rank}</p>
                              </td>
                              <td className="px-3 py-2.5 text-xs text-gray-400" dir="ltr">
                                {p.email || <span className="text-red-500 font-medium">بدون بريد</span>}
                              </td>
                              <td className="px-3 py-2.5 text-xs text-gray-500">
                                {toArabicNum(p.assignments.filter(a => a.teaching_type === 'محاضرة').length)} م
                                {' · '}
                                {toArabicNum(p.assignments.filter(a => a.teaching_type !== 'محاضرة').length)} TD
                              </td>
                              <td className="px-3 py-2.5 text-xs font-bold text-[#1a3a6b]">
                                {totalHours}سا
                              </td>
                              <td className="px-3 py-2.5">
                                {p.status === 'pending'  && <span className="text-xs text-gray-400">في الانتظار</span>}
                                {p.status === 'sending'  && <RefreshCw className="w-3.5 h-3.5 text-blue-500 animate-spin" />}
                                {p.status === 'sent'     && <span className="text-xs text-green-600 flex items-center gap-1"><CheckCircle className="w-3.5 h-3.5" /> أُرسل</span>}
                                {p.status === 'failed'   && <span className="text-xs text-red-500 flex items-center gap-1"><AlertCircle className="w-3.5 h-3.5" /> فشل</span>}
                              </td>
                              <td className="px-3 py-2.5">
                                <button onClick={() => printProfCard(p)} title="طباعة / PDF"
                                  className="text-gray-400 hover:text-[#1a3a6b] transition-colors">
                                  <Printer className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        };
                        return (
                          <>
                            {permanent.length > 0 && (
                              <>
                                <tr className="bg-[#1a3a6b]/5">
                                  <td colSpan={7} className="px-3 py-2 text-xs font-bold text-[#1a3a6b] text-right">
                                    الأساتذة الدائمون ({toArabicNum(permanent.length)})
                                  </td>
                                </tr>
                                {permanent.map(renderRow)}
                              </>
                            )}
                            {vacataire.length > 0 && (
                              <>
                                <tr className="bg-amber-50">
                                  <td colSpan={7} className="px-3 py-2 text-xs font-bold text-amber-700 text-right">
                                    الأساتذة المؤقتون ({toArabicNum(vacataire.length)})
                                  </td>
                                </tr>
                                {vacataire.map(renderRow)}
                              </>
                            )}
                          </>
                        );
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── بريد معلومات الدخول ── */}
      {mainTab === 'credentials' && (
        <div className="space-y-5">
          <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0 text-amber-600" />
            <div className="text-xs text-amber-700 space-y-1">
              <p><strong>تنبيه مهم:</strong> هذه الميزة تُستخدَم للإرسال الأولي فقط (عند انطلاق المنصة).</p>
              <p>الملف المطلوب: أعمدة بالترتيب — اللقب، الاسم، الرتبة، البريد الإلكتروني، اسم المستخدم، كلمة المرور.</p>
            </div>
          </div>

          {message && (
            <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm ${message.type === 'success' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
              {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {message.text}
            </div>
          )}

          {recipients.length === 0 && (
            <div
              onClick={() => fileRef.current?.click()}
              className="border-2 border-dashed border-[#1a3a6b]/30 rounded-2xl p-14 text-center cursor-pointer hover:border-[#1a3a6b]/60 transition-all">
              <Mail className="w-14 h-14 text-[#1a3a6b]/30 mx-auto mb-3" />
              <p className="font-display font-bold text-gray-700 mb-1">اضغط لرفع ملف Excel ببيانات الدخول</p>
              <p className="text-gray-400 text-sm">يحتوي اللقب، الاسم، الرتبة، البريد، اسم المستخدم، كلمة المرور</p>
              <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleFile} className="hidden" />
            </div>
          )}

          {recipients.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-4 flex-wrap bg-white rounded-xl px-4 py-3 border border-gray-100 shadow-sm">
                <span className="text-sm text-gray-600 font-medium flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#1a3a6b]" /> {toArabicNum(recipients.length)} أستاذ في الملف
                </span>
                <span className="text-sm text-blue-600 font-medium">{toArabicNum(selectedCount)} محدَّد</span>
                <span className="text-sm text-gray-400">({toArabicNum(readyCount)} جاهز للإرسال)</span>
                {sentCount > 0 && <span className="text-sm text-green-600 font-medium flex items-center gap-1"><CheckCircle className="w-3.5 h-3.5" /> {toArabicNum(sentCount)} أُرسل</span>}
                {failedCount > 0 && <span className="text-sm text-red-600 font-medium flex items-center gap-1"><AlertCircle className="w-3.5 h-3.5" /> {toArabicNum(failedCount)} فشل</span>}
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-gray-50 z-10">
                      <tr className="border-b border-gray-100">
                        <th className="px-3 py-3 w-10">
                          <input type="checkbox" checked={recipients.every(r => r.selected)} onChange={toggleAll} className="w-4 h-4 accent-[#1a3a6b]" />
                        </th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">الأستاذ</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">البريد الإلكتروني</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">م.مستخدم</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">ك.مرور</th>
                        <th className="text-right px-3 py-3 text-xs font-semibold text-gray-500">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {recipients.map(r => (
                        <tr key={r.id} className={!r.email || !r.username || !r.password ? 'bg-red-50/30' : ''}>
                          <td className="px-3 py-2.5">
                            <input type="checkbox" checked={r.selected} onChange={() => toggleOne(r.id)} className="w-4 h-4 accent-[#1a3a6b]" />
                          </td>
                          <td className="px-3 py-2.5 text-gray-700 font-medium">{r.last_name} {r.first_name}</td>
                          <td className="px-3 py-2.5 text-gray-500 text-xs" dir="ltr">{r.email || <span className="text-red-500">بدون بريد</span>}</td>
                          <td className="px-3 py-2.5"><code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">{r.username || '—'}</code></td>
                          <td className="px-3 py-2.5"><code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">{r.password || '—'}</code></td>
                          <td className="px-3 py-2.5">
                            {r.status === 'pending' && <span className="text-xs text-gray-400">في الانتظار</span>}
                            {r.status === 'sending' && <RefreshCw className="w-3.5 h-3.5 text-blue-500 animate-spin" />}
                            {r.status === 'sent' && <span className="text-xs text-green-600 flex items-center gap-1"><CheckCircle className="w-3.5 h-3.5" /> أُرسل</span>}
                            {r.status === 'failed' && <span title={r.error} className="text-xs text-red-500 flex items-center gap-1"><AlertCircle className="w-3.5 h-3.5" /> فشل</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="px-4 py-3 border-t border-gray-100 flex items-center gap-3 flex-wrap">
                  <button onClick={() => { setRecipients([]); setMessage(null); }}
                    className="flex items-center gap-2 text-gray-400 text-sm hover:text-gray-600">
                    <X className="w-4 h-4" /> إلغاء وبدء من جديد
                  </button>
                  <button onClick={() => fileRef.current?.click()}
                    className="flex items-center gap-2 text-gray-400 text-sm hover:text-gray-600">
                    <Upload className="w-4 h-4" /> رفع ملف آخر
                  </button>
                  <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleFile} className="hidden" />
                  <div className="mr-auto">
                    <button onClick={handleSend} disabled={sending || readyCount === 0}
                      className="flex items-center gap-2 bg-[#1a3a6b] text-white px-6 py-2.5 rounded-xl text-sm font-bold hover:bg-[#0d2040] transition-colors disabled:opacity-50">
                      <Send className="w-4 h-4" />
                      {sending ? 'جارٍ الإرسال...' : `إرسال البريد إلى ${toArabicNum(readyCount)} أستاذ`}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
