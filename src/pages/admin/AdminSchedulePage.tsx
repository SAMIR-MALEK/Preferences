import { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { toArabicNum } from '../../lib/utils';
import { X, Save, CheckCircle, AlertCircle, RefreshCw, Zap, Plus, Printer } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { logAction } from '../../lib/logAction';
import RemoteSessionsPanel from '../../components/RemoteSessionsPanel';
import { ctx, semName } from '../../lib/academicContext';

const DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
const SLOT_NUMBERS = [1, 2, 3, 4, 5];

interface TimeSlot { id: string; day: string; slot_number: number; start_time: string; end_time: string; }
interface Room { id: string; name: string; code: string; type: string; capacity: number; }
interface Level { id: string; name_ar: string; }
interface LevelSemester { level_id: string; num_sections: number; num_groups: number; }
interface Assignment {
  id: string;
  professor_id: string;
  professor_name: string;
  module_name: string;
  level_id: string;
  level_name: string;
  teaching_type: 'محاضرة' | 'أعمال موجهة';
  section_number: number;
  group_number: number | null;
  weekly_sessions: number;
}
interface ScheduleEntry {
  id: string;
  assignment_id: string | null;
  room_id: string | null;       // فارغ للمحاضرة عن بعد
  time_slot_id: string | null;  // فارغ للمحاضرة عن بعد (لا وقت ولا قاعة)
  status: string;
  custom_module?: string;
  custom_professor?: string;
  created_by_name?: string;
  joint_id?: string | null;   // حصة مشتركة: الحصص التي لها المعرّف نفسه تُدرَّس معاً (وقت وقاعة واحدان)
}
interface ModalState { day: string; slotId: string; slotLabel: string; }

export default function AdminSchedulePage() {
  const { user } = useAuth();
  const [timeSlots, setTimeSlots] = useState<TimeSlot[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [levelSemesters, setLevelSemesters] = useState<LevelSemester[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [algoResult, setAlgoResult] = useState<{added:number;skipped:number;conflicts:string[]} | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [selectedLevel, setSelectedLevel] = useState('');
  const [selectedSection, setSelectedSection] = useState(1);
  const [displayFilter, setDisplayFilter] = useState<'all' | 'lec' | 'td'>('all');
  const [selectedGroup, setSelectedGroup] = useState(1);

  const printRef = useRef<HTMLDivElement>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [openRemote, setOpenRemote] = useState<string | null>(null);
  const [viewCell, setViewCell] = useState<{day:string;slotId:string;slotLabel:string} | null>(null);
  const [mergeAssignment, setMergeAssignment] = useState('');            // إسناد مختار للدمج (حصة مشتركة)
  const [mergeSaving, setMergeSaving] = useState(false);
  const [delAsk, setDelAsk] = useState<ScheduleEntry | null>(null);        // حذف حصة مشتركة: هذه فقط أم الكل؟
  const [roomEditId, setRoomEditId] = useState<string | null>(null);       // الحصة التي نغيّر قاعتها
  const [delConfirm, setDelConfirm] = useState<ScheduleEntry | null>(null); // تأكيد حذف حصة عادية
  const [modalTab, setModalTab] = useState<'assigned' | 'custom' | 'merge'>('assigned');
  const [modalTypeFilter, setModalTypeFilter] = useState<'all' | 'lec' | 'td'>('all');
  const [modalAssignment, setModalAssignment] = useState('');
  const [modalRoom, setModalRoom] = useState('');
  const [modalSearch, setModalSearch] = useState('');
  const [customModule, setCustomModule] = useState('');
  const [customModuleId, setCustomModuleId] = useState('');
  const [unassignedModules, setUnassignedModules] = useState<any[]>([]);
  const [selectedEmptySlot, setSelectedEmptySlot] = useState<any>(null);

  useEffect(() => {
    if (modalTab !== 'custom' || !selectedLevel) return;
    const ls = levelSemesters.find(l => l.level_id === selectedLevel);
    if (!ls) return;

    Promise.all([
      supabase.from('modules').select('id, name_ar, has_lectures, has_td').eq('is_active', true).eq('semester', ctx.sem).eq('level_id', selectedLevel),
      supabase.from('assignments').select('module_id, teaching_type, section_number, group_number').eq('academic_year', ctx.year).eq('semester', ctx.sem),
    ]).then(([{ data: mods }, { data: asgn }]) => {
      if (!mods) return;
      const items: any[] = [];
      mods.forEach((m: any) => {
        if (m.has_lectures) {
          for (let sec = 1; sec <= ls.num_sections; sec++) {
            const assigned = (asgn || []).some((a: any) =>
              a.module_id === m.id && a.teaching_type === 'محاضرة' && a.section_number === sec
            );
            if (!assigned) items.push({
              id: `${m.id}_lec_${sec}`, module_id: m.id, name_ar: m.name_ar,
              _type: 'محاضرة', _section: sec, _group: null,
              _label: `${m.name_ar} — محاضرة (م${sec})`,
            });
          }
        }
        if (m.has_td) {
          for (let sec = 1; sec <= ls.num_sections; sec++) {
            const base = (sec - 1) * ls.num_groups;
            for (let g = 1; g <= ls.num_groups; g++) {
              const grp = base + g;
              const assigned = (asgn || []).some((a: any) =>
                a.module_id === m.id && a.teaching_type === 'أعمال موجهة' &&
                a.section_number === sec && a.group_number === grp
              );
              if (!assigned) items.push({
                id: `${m.id}_td_${sec}_${grp}`, module_id: m.id, name_ar: m.name_ar,
                _type: 'أعمال موجهة', _section: sec, _group: grp,
                _label: `${m.name_ar} — أعمال موجهة (م${sec}-ف${grp})`,
              });
            }
          }
        }
      });
      setUnassignedModules(items);
    });
  }, [modalTab, selectedLevel, levelSemesters]);
  const [customProfessor, setCustomProfessor] = useState('');

  useEffect(() => { loadData(); }, []);

  async function runAlgo() {
    if (!window.confirm('سيتم توليد التوقيت تلقائياً للإسنادات غير المجدولة. هل تريد المتابعة؟')) return;
    setRunning(true);
    setAlgoResult(null);
    const result = await runSchedulingAlgorithm(
      assignments, rooms, timeSlots, schedule, levelSemesters, ctx.year
    );
    setAlgoResult(result);
    await loadData();
    setRunning(false);
  }

  async function loadData() {
    setLoading(true);
    const [{ data: ts }, { data: rm }, { data: lv }, { data: ls }, { data: asgn }, { data: sched }] = await Promise.all([
      supabase.from('time_slots').select('*').order('slot_number'),
      supabase.from('rooms').select('*').eq('is_active', true).order('name'),
      supabase.from('levels').select('id, name_ar').order('display_order'),
      supabase.from('level_semesters').select('level_id, num_sections, num_groups').eq('semester', ctx.sem),
      supabase.from('assignments')
        .select('id, section_number, group_number, teaching_type, weekly_hours, level_id, professor:professors(id, last_name, first_name), module:modules(name_ar, weekly_sessions), level:levels(id, name_ar)')
        .eq('academic_year', ctx.year).eq('semester', ctx.sem).in('status', ['نهائي', 'مؤقت']),
      supabase.from('schedules')
        .select('id, assignment_id, room_id, time_slot_id, status, custom_module, custom_professor, joint_id')
        .eq('academic_year', ctx.year).eq('semester', ctx.sem),
    ]);

    if (ts) setTimeSlots(ts);
    if (rm) setRooms(rm);
    if (lv) setLevels(lv);
    if (ls) setLevelSemesters(ls);
    if (asgn) setAssignments(asgn.map((a: any) => ({
      id: a.id,
      professor_id: a.professor?.id || '',
      professor_name: a.professor ? a.professor.last_name + ' ' + a.professor.first_name : '—',
      module_name: a.module?.name_ar || '—',
      level_id: a.level_id || (a.level as any)?.id || '',
      level_name: (a.level as any)?.name_ar || '—',
      teaching_type: a.teaching_type,
      section_number: a.section_number,
      group_number: a.group_number,
      weekly_sessions: a.teaching_type === 'محاضرة' ? (a.module?.weekly_sessions || 1) : 1,
    })));
    if (sched) setSchedule(sched.map((s: any) => ({
      id: s.id, assignment_id: s.assignment_id, room_id: s.room_id,
      time_slot_id: s.time_slot_id, status: s.status,
      custom_module: s.custom_module, custom_professor: s.custom_professor,
      joint_id: s.joint_id || null,
    })));
    setLoading(false);
  }

  // المجموعة التي ينتمي إليها الفوج
  function getSectionForGroup(levelId: string, groupNumber: number): number {
    const ls = levelSemesters.find(l => l.level_id === levelId);
    if (!ls || ls.num_groups === 0) return 1;
    return Math.ceil(groupNumber / ls.num_groups);
  }

  function getSlotId(day: string, slotNum: number) {
    return timeSlots.find(ts => ts.day === day && ts.slot_number === slotNum)?.id || null;
  }

  function getSlotLabel(slotNum: number) {
    const slot = timeSlots.find(ts => ts.slot_number === slotNum);
    if (!slot) return `${slotNum}`;
    return `${slot.start_time.substring(0,5)}–${slot.end_time.substring(0,5)}`;
  }

  // الأفواج التابعة لمجموعة معينة — من level_semesters
  function getGroupsForSection(levelId: string, section: number): number[] {
    const ls = levelSemesters.find(l => l.level_id === levelId);
    if (!ls) return [];
    const numGroups = ls.num_groups;
    const startGroup = (section - 1) * numGroups + 1;
    return Array.from({ length: numGroups }, (_, i) => startGroup + i);
  }

  // الإسنادات المجدولة في slot معين
  function getScheduledInSlot(slotId: string): { profIds: Set<string>; roomIds: Set<string>; groups: Set<string> } {
    const entries = schedule.filter(s => s.time_slot_id === slotId);
    const profIds = new Set<string>();
    const roomIds = new Set<string>();
    const groups = new Set<string>(); // "levelId_section_group" أو "levelId_section_lec"

    entries.forEach(e => {
      if (e.room_id) roomIds.add(e.room_id);
      if (e.assignment_id) {
        const a = assignments.find(x => x.id === e.assignment_id);
        if (a) {
          if (a.professor_id) profIds.add(a.professor_id);
          if (a.teaching_type === 'محاضرة') {
            groups.add(`${a.level_id}_${a.section_number}_lec`);
            groups.add(`${a.level_id}_${a.section_number}_td_all`);
          } else {
            // الفوج محجوز — والمجموعة الأم محجوزة أيضاً
            groups.add(`${a.level_id}_${a.section_number}_${a.group_number}`);
            const sec = getSectionForGroup(a.level_id, a.group_number || 0);
            groups.add(`${a.level_id}_${sec}_td_partial`);
          }
        }
      }
    });
    return { profIds, roomIds, groups };
  }

  function scheduledCount(assignmentId: string) {
    return schedule.filter(s => s.assignment_id === assignmentId).length;
  }

  // محاضرة عن بعد: حصة بلا وقت ولا قاعة
  function isRemoteEntry(e: ScheduleEntry) { return !e.time_slot_id; }

  function isFullyScheduled(a: Assignment) {
    if (schedule.some(s => s.assignment_id === a.id && isRemoteEntry(s))) return true;
    const required = a.teaching_type === 'محاضرة' ? a.weekly_sessions : 1;
    return scheduledCount(a.id) >= required;
  }

  // تعارض المجموعة/الفوج فقط (دون الأستاذ): هل المجموعة أو الفوج حرّ في هذا الوقت؟
  function groupsFree(a: Assignment, slotId: string): boolean {
    const { groups } = getScheduledInSlot(slotId);
    if (a.teaching_type === 'محاضرة') {
      if (groups.has(`${a.level_id}_${a.section_number}_lec`)) return false;
      if (groups.has(`${a.level_id}_${a.section_number}_td_all`)) return false;
      for (const g of groups) {
        if (g.startsWith(`${a.level_id}_${a.section_number}_`) && !g.endsWith('_lec') && !g.endsWith('_td_all')) return false;
      }
    } else {
      if (groups.has(`${a.level_id}_${a.section_number}_${a.group_number}`)) return false;
      if (groups.has(`${a.level_id}_${a.section_number}_lec`)) return false;
      if (groups.has(`${a.level_id}_${a.section_number}_td_all`)) return false;
    }
    return true;
  }

  // هل الإسناد متاح في slot معين (بدون تعارض)
  function isAvailableInSlot(a: Assignment, slotId: string): boolean {
    if (isFullyScheduled(a)) return false;
    const { profIds } = getScheduledInSlot(slotId);
    // تعارض الأستاذ (تجاهل null)
    if (a.professor_id && a.professor_id !== '' && profIds.has(a.professor_id)) return false;
    return groupsFree(a, slotId);
  }

  // دمج حصتين (حالة استثنائية): إسنادات المستوى غير المبرمجة بعد، التي أستاذها مشغول فعلاً في هذا الوقت
  // بحصة من النوع نفسه. لا نشترط تطابق اسم المقياس: القرار للمشرف.
  function getMergeCandidates(slotId: string): { a: Assignment; host: ScheduleEntry | null; hostA: Assignment | null; blocked: boolean }[] {
    const inSlot = schedule.filter(e => e.time_slot_id === slotId && e.assignment_id);
    const out: { a: Assignment; host: ScheduleEntry | null; hostA: Assignment | null; blocked: boolean }[] = [];
    for (const a of assignments) {
      if (a.level_id !== selectedLevel || a.section_number !== selectedSection) continue;
      if (!a.professor_id || isFullyScheduled(a)) continue;
      if (modalTypeFilter === 'lec' && a.teaching_type !== 'محاضرة') continue;
      if (modalTypeFilter === 'td' && a.teaching_type !== 'أعمال موجهة') continue;
      if (modalSearch && !a.module_name.includes(modalSearch) && !a.professor_name.includes(modalSearch)) continue;
      // حصة الأستاذ نفسها في هذا الوقت، من النوع نفسه
      const host = inSlot.find(e => {
        const h = assignments.find(x => x.id === e.assignment_id);
        return h && h.professor_id === a.professor_id && h.teaching_type === a.teaching_type;
      });
      if (!host) continue;                       // الأستاذ غير مشغول: يظهر في القائمة العادية
      if (!groupsFree(a, slotId)) continue;      // مجموعة/فوج هذا الإسناد مشغول بحصة أخرى
      const hostA = assignments.find(x => x.id === host.assignment_id) || null;
      // الحد الأقصى حصتان: إن كانت الحصة مدمجة فعلاً مع أخرى فلا دمج ثالث
      const blocked = !!host.joint_id && inSlot.some(e => e.joint_id === host.joint_id && e.id !== host.id);
      out.push({ a, host, hostA, blocked });
    }
    return out;
  }

  async function doMerge(c: { a: Assignment; host: ScheduleEntry | null; hostA: Assignment | null }) {
    if (!modal || !c.host) return;
    setMergeSaving(true);
    const jid = c.host.joint_id || (crypto as any).randomUUID();
    const row: any = {
      assignment_id: c.a.id, room_id: c.host.room_id, time_slot_id: modal.slotId,
      academic_year: ctx.year, semester: ctx.sem, status: 'مسودة', joint_id: jid,
      ...(user?.admin?.id ? { created_by: user.admin.id } : {}),
    };
    const { data: ins, error } = await supabase.from('schedules').insert(row).select('id').single();
    if (error || !ins) { setMessage({ type: 'error', text: 'تعذّر الدمج: ' + (error?.message || '') }); setMergeSaving(false); return; }
    if (!c.host.joint_id) {
      const { error: e2 } = await supabase.from('schedules').update({ joint_id: jid }).eq('id', c.host.id);
      if (e2) {
        await supabase.from('schedules').delete().eq('id', ins.id);   // تراجع كامل
        setMessage({ type: 'error', text: 'تعذّر الدمج: ' + e2.message }); setMergeSaving(false); return;
      }
    }
    await audit('add_schedule', {
      module_name: c.a.module_name, prof_name: c.a.professor_name,
      day: modal.day, time: modal.slotLabel,
      room: rooms.find(r => r.id === c.host!.room_id)?.name || '—',
      joint: true, assignment_ids: [c.a.id, c.host.assignment_id],
    });
    setMessage({ type: 'success', text: 'تم الدمج: حصة مشتركة' });
    setModal(null); setMergeAssignment('');
    await loadData();
    setMergeSaving(false);
  }

  function openAdd(day: string, slotId: string, slotLabel: string) {
    if (user?.admin?.readOnly) return;   // المصالح: عرض فقط
    setModal({ day, slotId, slotLabel });
    setModalTab('assigned'); setModalAssignment(''); setModalRoom('');
    setModalSearch(''); setModalTypeFilter('all');
    setCustomModule(''); setCustomModuleId(''); setCustomProfessor('');
    // جلب المقاييس غير المُسنَدة
    supabase.from('modules')
      .select('id, name_ar, level:levels(name_ar)')
      .eq('is_active', true)
      .eq('semester', ctx.sem)
      .then(({ data: mods }) => {
        if (!mods) return;
        supabase.from('assignments')
          .select('module_id')
          .eq('academic_year', ctx.year)
          .eq('semester', ctx.sem)
          .then(({ data: asgn }) => {
            const assignedIds = new Set((asgn || []).map((a: any) => a.module_id));
            setUnassignedModules(mods.filter((m: any) => !assignedIds.has(m.id)));
          });
      });
  }

  function getAvailableAssignments(slotId: string): Assignment[] {
    return assignments
      .filter(a => {
        if (a.level_id !== selectedLevel || a.section_number !== selectedSection) return false;
        if (modalTypeFilter === 'lec' && a.teaching_type !== 'محاضرة') return false;
        if (modalTypeFilter === 'td' && a.teaching_type !== 'أعمال موجهة') return false;
        // إسناد بدون أستاذ — أظهره دائماً إن لم يكن مجدولاً بعد
        if (!a.professor_id) return scheduledCount(a.id) === 0;
        if (!isAvailableInSlot(a, slotId)) return false;
        if (modalSearch && !a.module_name.includes(modalSearch) && !a.professor_name.includes(modalSearch)) return false;
        return true;
      })
      .sort((a, b) => {
        // ① محاضرات أولاً
        if (a.teaching_type !== b.teaching_type) {
          return a.teaching_type === 'محاضرة' ? -1 : 1;
        }
        // ② المجدولة جزئياً قبل غير المجدولة
        const aDone = scheduledCount(a.id);
        const bDone = scheduledCount(b.id);
        const aTotal = a.teaching_type === 'محاضرة' ? a.weekly_sessions : 1;
        const bTotal = b.teaching_type === 'محاضرة' ? b.weekly_sessions : 1;
        const aRemain = aTotal - aDone;
        const bRemain = bTotal - bDone;
        if (aRemain !== bRemain) return aRemain - bRemain;
        // ③ أبجدي باسم المقياس
        return a.module_name.localeCompare(b.module_name, 'ar');
      });
  }

  function getAvailableRooms(slotId: string): Room[] {
    const { roomIds } = getScheduledInSlot(slotId);
    return rooms.filter(r => !roomIds.has(r.id));
  }

  function getCellEntries(day: string, slotNum: number): ScheduleEntry[] {
    const slotId = getSlotId(day, slotNum);
    if (!slotId || !selectedLevel) return [];
    const allInSlot = schedule.filter(s => s.time_slot_id === slotId);
    console.log('slot:', day, slotNum, 'slotId:', slotId, 'entries:', allInSlot.length, 'selectedLevel:', selectedLevel, 'selectedSection:', selectedSection);
    return schedule.filter(s => {
      if (s.time_slot_id !== slotId) return false;
      if (!s.assignment_id) return true;
      const a = assignments.find(x => x.id === s.assignment_id);
      if (!a || a.level_id !== selectedLevel || a.section_number !== selectedSection) return false;
      if (displayFilter === 'lec' && a.teaching_type !== 'محاضرة') return false;
      if (displayFilter === 'td' && a.teaching_type !== 'أعمال موجهة') return false;
      if (displayFilter === 'td' && selectedGroup > 0 && a.group_number !== selectedGroup) return false;
      // عند "الكل" مع فوج محدد: محاضرات المجموعة + أعمال موجهة الفوج فقط
      if (displayFilter === 'all' && selectedGroup > 0) {
        if (a.teaching_type === 'أعمال موجهة' && a.group_number !== selectedGroup) return false;
      }
      return true;
    });
  }

  function handlePrint() {
    const levelName = levelObj?.name_ar ?? '';
    const sectionLabel = `المجموعة ${toArabicNum(selectedSection)}`;
    const groupLabel = selectedGroup > 0 ? ` — الفوج ${toArabicNum(selectedGroup)}` : '';

    // بناء رأس الجدول
    const slotHeaders = SLOT_NUMBERS.map(n => {
      const slot = timeSlots.find(s => s.slot_number === n && s.day === DAYS[0]);
      const label = slot ? `${slot.start_time.slice(0,5)} – ${slot.end_time.slice(0,5)}` : `الحصة ${toArabicNum(n)}`;
      return `<th>${label}</th>`;
    }).join('');

    // بناء صفوف الأيام
    const rows = DAYS.map(day => {
      const cells = SLOT_NUMBERS.map(slotNum => {
        const entries = getCellEntries(day, slotNum);
        if (entries.length === 0) return '<td></td>';
        const inner = entries.map(entry => {
          const a = assignments.find(x => x.id === entry.assignment_id);
          const room = rooms.find(r => r.id === entry.room_id);
          const isCustom = !entry.assignment_id;
          const isLec = a?.teaching_type === 'محاضرة';
          const cls = isCustom ? 'custom' : isLec ? 'lec' : 'td-entry';
          const prof = a?.professor_name ?? '';
          const roomName = room?.name ?? '';
          const profRoom = [prof, roomName].filter(Boolean).join(' | ');
          const name = isCustom
            ? (entry.custom_module || '') + (entry.custom_professor ? `<br/><small>${entry.custom_professor}</small>` : '')
            : `<span class="mod-name">${a?.module_name ?? ''}</span><br/><small>${profRoom}</small>`;
          return `<div class="${cls}">${name}</div>`;
        }).join('');
        return `<td>${inner}</td>`;
      }).join('');
      return `<tr><td class="day-cell">${day}</td>${cells}</tr>`;
    }).join('');

    const win = window.open('', '_blank', 'width=1100,height=700');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head>
<meta charset="utf-8"/>
<title>التوقيت الأسبوعي</title>
<style>
  @page { size: A4 landscape; margin: 0.8cm; }
  body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; margin: 0; padding: 8px; direction: rtl; background: #fff; color: #111; }
  p.univ { text-align: center; font-size: 13px; font-weight: bold; margin: 0 0 2px; }
  p.faculty { text-align: center; font-size: 12px; margin: 0 0 6px; }
  h2 { text-align: center; font-size: 16px; font-weight: bold; margin: 0 0 3px; }
  p.sub { text-align: center; font-size: 12px; color: #444; margin: 0 0 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; table-layout: fixed; }
  th { background: #fff; color: #000; padding: 6px 4px; text-align: center;
       border: 2px solid #000; font-size: 11px; font-weight: bold; }
  td { border: 2px solid #000; padding: 4px 3px; vertical-align: top; height: 70px; }
  td.day-cell { font-weight: bold; color: #1a3a6b; text-align: center; vertical-align: middle;
                background: #eef2f9; font-size: 12px; white-space: nowrap; width: 52px; }
  .lec { background: #fff; color: #000; padding: 3px 4px; margin-bottom: 3px; font-size: 11px; line-height: 1.4; }
  .td-entry { background: #fff; color: #000; padding: 3px 4px; margin-bottom: 3px; font-size: 11px; line-height: 1.4; }
  .custom { background: #fff; color: #000; padding: 3px 4px; margin-bottom: 3px; font-size: 11px; line-height: 1.4; }
  .mod-name { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
              font-weight: bold; max-width: 100%; }
  small { font-size: 9.5px; opacity: 0.9; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  @media print {
    body { padding: 0; }
    button, .no-print { display: none !important; }
  }
</style>
</head><body>
<p class="univ">جامعة محمد البشير الإبراهيمي - برج بوعريريج</p>
<p class="faculty">كلية الحقوق والعلوم السياسية</p>
<h2>التوقيت الأسبوعي — السداسي ${semName(ctx.sem)}</h2>
<p class="sub">${levelName} — ${sectionLabel}${groupLabel}</p>
<table>
  <thead><tr><th>اليوم</th>${slotHeaders}</tr></thead>
  <tbody>${rows}</tbody>
</table>
</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 500);
  }

  // وصف الحصة لسجل التدقيق (يكفي لاسترجاعها لاحقاً)
  function describeEntry(e: ScheduleEntry) {
    const a = assignments.find(x => x.id === e.assignment_id);
    const slot = timeSlots.find(t => t.id === e.time_slot_id);
    const room = rooms.find(r => r.id === e.room_id);
    return {
      module_name: a ? a.module_name : (e.custom_module || '—'),
      prof_name: a ? a.professor_name : (e.custom_professor || '—'),
      level: a?.level_name || '—',
      teaching_type: a?.teaching_type || '—',
      section: a?.section_number ?? null,
      group: a?.group_number ?? null,
      day: slot?.day || (isRemoteEntry(e) ? 'عن بعد' : '—'),
      time: slot ? `${slot.start_time.substring(0, 5)}–${slot.end_time.substring(0, 5)}` : (isRemoteEntry(e) ? 'عن بعد' : '—'),
      room_name: room?.name || (isRemoteEntry(e) ? 'عن بعد' : '—'),
      remote: isRemoteEntry(e),
      // معرّفات للاسترجاع
      assignment_id: e.assignment_id, room_id: e.room_id, time_slot_id: e.time_slot_id,
      status: e.status, joint_id: e.joint_id || null,
      custom_module: e.custom_module || null, custom_professor: e.custom_professor || null,
    };
  }
  function audit(action: string, details: object) {
    return logAction(user?.admin?.id, user?.admin?.full_name, action, 'schedule', details);
  }

  async function removeEntry(id: string) {
    const entry = schedule.find(s => s.id === id);
    if (!entry) return;
    // حصة مشتركة: نسأل هل نحذف هذه فقط أم الحصص المشتركة كلها
    if (entry.joint_id && schedule.some(s => s.joint_id === entry.joint_id && s.id !== id)) {
      setDelAsk(entry);
      return;
    }
    // حصة عادية: تأكيد قبل الحذف
    setDelConfirm(entry);
  }

  async function confirmDelete(entry: ScheduleEntry) {
    setDelConfirm(null);
    const { error } = await supabase.from('schedules').delete().eq('id', entry.id);
    if (error) { setMessage({ type: 'error', text: 'تعذّر الحذف: ' + error.message }); return; }
    await audit('delete_schedule', describeEntry(entry));
    setSchedule(prev => prev.filter(s => s.id !== entry.id));
    setMessage({ type: 'success', text: 'تم حذف الحصة' });
  }

  async function removeJoint(entry: ScheduleEntry, all: boolean) {
    setDelAsk(null);
    const jid = entry.joint_id;
    const gone = all && jid ? schedule.filter(s => s.joint_id === jid) : [entry];
    const { error } = await supabase.from('schedules').delete().in('id', gone.map(s => s.id));
    if (error) { setMessage({ type: 'error', text: error.message }); return; }
    for (const g of gone) await audit('delete_schedule', describeEntry(g));
    // إن بقيت حصة واحدة فقط من المجموعة المشتركة فلم تعد مشتركة
    if (!all && jid) {
      const left = schedule.filter(s => s.joint_id === jid && s.id !== entry.id);
      if (left.length === 1) await supabase.from('schedules').update({ joint_id: null }).eq('id', left[0].id);
    }
    await loadData();
  }

  // تغيير قاعة حصة (وكل الحصص المشتركة معها)
  async function changeRoom(entry: ScheduleEntry, roomId: string) {
    const ids = entry.joint_id ? schedule.filter(s => s.joint_id === entry.joint_id).map(s => s.id) : [entry.id];
    const { error } = await supabase.from('schedules').update({ room_id: roomId }).in('id', ids);
    if (error) { setMessage({ type: 'error', text: 'تعذّر تغيير القاعة: ' + error.message }); return; }
    await audit('change_room', {
      ...describeEntry(entry),
      from_room: rooms.find(r => r.id === entry.room_id)?.name || '—',
      room_name: rooms.find(r => r.id === roomId)?.name || '—',
      room_id: roomId,
    });
    setSchedule(prev => prev.map(s => ids.includes(s.id) ? { ...s, room_id: roomId } : s));
    setRoomEditId(null);
    setMessage({ type: 'success', text: 'تم تغيير القاعة' });
  }

  function partnerLabels(entry: ScheduleEntry): string[] {
    if (!entry.joint_id) return [];
    return schedule.filter(s => s.joint_id === entry.joint_id && s.id !== entry.id).map(s => {
      const a = assignments.find(x => x.id === s.assignment_id);
      if (!a) return '';
      return `${a.level_name} ${a.teaching_type === 'محاضرة' ? 'م' + a.section_number : 'ف' + a.group_number}`;
    }).filter(Boolean);
  }

  // تسجيل محاضرة «عن بعد»: بلا فترة ولا قاعة (موعدها يحدده الأستاذ في كل مرة)
  async function addRemote() {
    if (user?.admin?.readOnly) return;
    if (!modal || modalTab !== 'assigned' || !modalAssignment) return;
    const a = assignments.find(x => x.id === modalAssignment);
    if (!a || a.teaching_type !== 'محاضرة') { setMessage({ type: 'error', text: 'خيار «عن بعد» للمحاضرات فقط' }); return; }
    if (schedule.some(s => s.assignment_id === a.id && isRemoteEntry(s))) { setMessage({ type: 'error', text: 'هذه المحاضرة مسجّلة عن بعد أصلاً' }); return; }
    setSaving(true);
    const { error } = await supabase.from('schedules').insert({
      assignment_id: a.id, room_id: null, time_slot_id: null,
      academic_year: ctx.year, semester: ctx.sem, status: 'مسودة',
      ...(user?.admin?.id ? { created_by: user.admin.id } : {}),
    });
    if (error) { setMessage({ type: 'error', text: error.message }); }
    else {
      await audit('add_schedule', {
        assignment_ids: [a.id], remote: true, day: 'عن بعد', time: 'عن بعد', room: 'عن بعد', joint: false,
        module_name: a.module_name, prof_name: a.professor_name,
      });
      setMessage({ type: 'success', text: 'سُجّلت المحاضرة عن بعد' });
      setModal(null); setModalAssignment(''); setModalRoom('');
      await loadData();
    }
    setSaving(false);
  }

  async function addEntry() {
    if (!modal) return;
    if (modalTab === 'assigned' && !modalAssignment) { setMessage({ type: 'error', text: 'اختر الإسناد' }); return; }
    if (!modalRoom) { setMessage({ type: 'error', text: 'اختر القاعة' }); return; }
    if (modalTab === 'custom' && !customModule) { setMessage({ type: 'error', text: 'اختر المقياس على الأقل' }); return; }

    setSaving(true);
    const insertData: any = {
      room_id: modalRoom, time_slot_id: modal.slotId,
      academic_year: ctx.year, semester: ctx.sem, status: 'مسودة',
      ...(user?.admin?.id ? { created_by: user.admin.id } : {}),
    };
    if (modalTab === 'assigned') {
      insertData.assignment_id = modalAssignment;
    } else {
      // إنشاء إسناد جديد بدون أستاذ إن وُجد selectedEmptySlot
      if (selectedEmptySlot) {
        const { data: newAsgn } = await supabase.from('assignments').insert({
          module_id: selectedEmptySlot.module_id,
          professor_id: null,
          teaching_type: selectedEmptySlot._type,
          section_number: selectedEmptySlot._section,
          group_number: selectedEmptySlot._group,
          weekly_hours: selectedEmptySlot._type === 'محاضرة' ? 4.5 : 1.5,
          academic_year: ctx.year,
          semester: ctx.sem,
          status: 'مؤقت',
          wish_order_satisfied: 0,
        }).select().single();
        if (newAsgn) insertData.assignment_id = newAsgn.id;
        else { insertData.assignment_id = null; insertData.custom_module = customModule; insertData.custom_professor = '-'; }
      } else {
        insertData.assignment_id = null;
        insertData.custom_module = customModule;
        insertData.custom_professor = customProfessor || '-';
      }
    }

    const { error } = await supabase.from('schedules').insert(insertData).select().single();
    if (error) { setMessage({ type: 'error', text: error.message }); }
    else {
      await audit('add_schedule', {
        assignment_ids: modalTab === 'assigned' ? [modalAssignment] : [],
        room: rooms.find(r => r.id === modalRoom)?.name || '—',
        day: modal.day, time: modal.slotLabel, joint: false,
        module_name: modalTab === 'assigned' ? (assignments.find(x => x.id === modalAssignment)?.module_name || '—') : customModule,
      });
      setMessage({ type: 'success', text: 'تمت إضافة الحصة' });
      setModal(null); setModalAssignment(''); setModalRoom(''); setCustomModuleId(''); setSelectedEmptySlot(null);
      await loadData();
    }
    setSaving(false);
  }

  const levelObj = levels.find(l => l.id === selectedLevel);
  const sectionGroups = selectedLevel ? getGroupsForSection(selectedLevel, selectedSection) : [];

  if (loading) return <div className="flex justify-center py-10"><div className="w-6 h-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="space-y-4 animate-fade-in" dir="rtl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900 font-display">التوقيت الأسبوعي — السداسي {semName(ctx.sem)}</h2>
          <p className="text-gray-500 text-sm">{toArabicNum(schedule.length)} حصة مجدولة</p>
        </div>
        <div className="flex gap-2">
          {!user?.admin?.readOnly && <button onClick={loadData} className="flex items-center gap-2 bg-gray-100 text-gray-600 px-3 py-2 rounded-xl text-sm hover:bg-gray-200">
            <RefreshCw className="w-4 h-4" /> تحديث
          </button>}
          <button onClick={runAlgo} disabled={running}
            className="flex items-center gap-2 bg-[#c9a227] hover:bg-[#b8911f] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50 transition-colors">
            <Zap className="w-4 h-4" />
            {running ? 'جارٍ التوليد...' : 'توليد تلقائي'}
          </button>
          {selectedLevel && (
            <button onClick={handlePrint}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors">
              <Printer className="w-4 h-4" />
              طباعة
            </button>
          )}
        </div>
      </div>

      {algoResult && (
        <div className={`rounded-xl p-4 text-sm border ${algoResult.skipped === 0 ? 'bg-green-50 border-green-200 text-green-700' : 'bg-amber-50 border-amber-200 text-amber-700'}`}>
          <p className="font-bold">✓ تم توليد التوقيت — {algoResult.added} حصة أُضيفت{algoResult.skipped > 0 ? ` · ${algoResult.skipped} لم تُجدَّل` : ''}</p>
          {algoResult.conflicts.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs">
              {algoResult.conflicts.map((c, i) => <li key={i}>⚠ {c}</li>)}
            </ul>
          )}
        </div>
      )}
      {message && (
        <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm ${message.type === 'success' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {message.text}
          <button onClick={() => setMessage(null)} className="mr-auto opacity-50 hover:opacity-100"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* فلاتر */}
      <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <select value={selectedLevel} onChange={e => { setSelectedLevel(e.target.value); setSelectedSection(1); setSelectedGroup(1); }}
            className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#1a3a6b] bg-white">
            <option value="">— اختر المستوى —</option>
            {levels.map(l => <option key={l.id} value={l.id}>{l.name_ar}</option>)}
          </select>
          {selectedLevel && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500">المجموعة:</span>
              {Array.from({length: levelSemesters.find(l => l.level_id === selectedLevel)?.num_sections || 1}, (_,i) => i+1).map(s => (
                <button key={s} onClick={() => { setSelectedSection(s); setSelectedGroup(1); }}
                  className={`w-8 h-8 rounded-lg text-xs font-bold transition-all ${selectedSection===s?'bg-[#1a3a6b] text-white':'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
                  {toArabicNum(s)}
                </button>
              ))}
            </div>
          )}
        </div>

        {selectedLevel && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-gray-500">عرض:</span>
            {([{v:'all',l:'الكل'},{v:'lec',l:'محاضرات'},{v:'td',l:'أعمال موجهة'}] as const).map(f => (
              <button key={f.v} onClick={() => { setDisplayFilter(f.v); setSelectedGroup(0); }}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${displayFilter===f.v?'bg-[#1a3a6b] text-white':'bg-gray-100 text-gray-500'}`}>
                {f.l}
              </button>
            ))}
            {(displayFilter === 'td' || displayFilter === 'all') && sectionGroups.length > 0 && (
              <div className="flex items-center gap-1 mr-1">
                <span className="text-xs text-gray-400">|  الفوج:</span>
                <button onClick={() => setSelectedGroup(0)}
                  className={`px-2 py-1 rounded-lg text-xs font-medium ${selectedGroup===0?'bg-[#c9a227] text-white':'bg-gray-100 text-gray-500'}`}>
                  الكل
                </button>
                {sectionGroups.map(g => (
                  <button key={g} onClick={() => setSelectedGroup(g)}
                    className={`w-7 h-7 rounded-lg text-xs font-bold transition-all ${selectedGroup===g?'bg-[#c9a227] text-white':'bg-gray-100 text-gray-500'}`}>
                    {toArabicNum(g)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {!selectedLevel && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center">
          <p className="text-amber-700 font-medium">اختر المستوى والمجموعة لعرض الجدول</p>
        </div>
      )}

      {selectedLevel && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden" ref={printRef}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse" style={{minWidth:900}}>
              <thead>
                <tr className="bg-[#1a3a6b] text-white">
                  <th className="px-4 py-3 text-right font-semibold w-20 border-l border-white/10">اليوم</th>
                  {SLOT_NUMBERS.map(n => (
                    <th key={n} className="px-2 py-3 text-center font-semibold border-l border-white/10" style={{minWidth:165}}>
                      {getSlotLabel(n)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DAYS.map((day, di) => (
                  <tr key={day} className={di%2===0?'bg-gray-50/40':'bg-white'}>
                    <td className="px-3 py-2 font-bold text-[#1a3a6b] text-xs border border-gray-100 whitespace-nowrap align-middle">{day}</td>
                    {SLOT_NUMBERS.map(slotNum => {
                      const slotId = getSlotId(day, slotNum);
                      const entries = getCellEntries(day, slotNum);
                      return (
                        <td key={slotNum}
                          onClick={() => { if (slotId && entries.length === 0) openAdd(day, slotId, getSlotLabel(slotNum)); }}
                          className="border border-gray-100 p-1 align-top hover:bg-blue-50/30 transition-colors"
                          style={{minWidth:165, minHeight:90}}>
                          <div className="space-y-1 min-h-[80px]">
                            {entries.slice(0,3).map(entry => {
                              const a = assignments.find(x => x.id === entry.assignment_id);
                              const room = rooms.find(r => r.id === entry.room_id);
                              const isCustom = !entry.assignment_id;
                              const isLec = a?.teaching_type === 'محاضرة';
                              return (
                                <div key={entry.id}
                                  onClick={e => { e.stopPropagation(); if (slotId) setViewCell({day, slotId, slotLabel: getSlotLabel(slotNum)}); }}
                                  className={`cursor-pointer rounded-lg p-1.5 relative group text-white ${isCustom?'bg-amber-500':isLec?'bg-[#1a3a6b]':'bg-teal-600'}`}>
                                  {!user?.admin?.readOnly && <button onClick={e=>{e.stopPropagation();removeEntry(entry.id);}}
                                    className="absolute top-0.5 left-0.5 opacity-0 group-hover:opacity-100 bg-red-500 rounded-full w-4 h-4 flex items-center justify-center">
                                    <X className="w-2.5 h-2.5"/>
                                  </button>}
                                  <p className="font-bold text-[11px] leading-tight ml-4 truncate">{isCustom?entry.custom_module:a?.module_name}</p>
                                  <p className="text-white/75 text-[10px] truncate">{isCustom?(entry.custom_professor||'-'):a?.professor_name}</p>
                                  <div className="flex gap-1 mt-0.5 flex-wrap">
                                    {!isCustom && <span className="bg-white/20 px-1 rounded text-[9px]">{isLec?`م${a?.section_number}`:`ف${a?.group_number}`}</span>}
                                    {room && <span className="bg-white/20 px-1 rounded text-[9px]">{room.name}</span>}
                                    {isCustom && <span className="bg-white/20 px-1 rounded text-[9px]">مقترح</span>}
                                    {entry.joint_id && <span className="bg-amber-300 text-amber-900 px-1 rounded text-[9px] font-bold">مشتركة</span>}
                                  </div>
                                </div>
                              );
                            })}
                            {entries.length > 3 && (
                              <div className="text-center text-[10px] text-gray-400 bg-gray-100 rounded py-0.5">+{toArabicNum(entries.length-3)} أخرى</div>
                            )}
                            {entries.length === 0 && !user?.admin?.readOnly && (
                            <button
                              onClick={e => { e.stopPropagation(); if (slotId) openAdd(day, slotId, getSlotLabel(slotNum)); }}
                              className="w-full mt-1 flex items-center justify-center h-7 border-2 border-dashed border-gray-200 rounded-lg text-gray-300 hover:border-[#1a3a6b] hover:text-[#1a3a6b] transition-all text-lg">
                              +
                            </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedLevel && (() => {
        const remote = schedule.filter(e => isRemoteEntry(e) && e.assignment_id).map(e => ({ e, a: assignments.find(x => x.id === e.assignment_id) }))
          .filter(x => x.a && x.a.level_id === selectedLevel && x.a.section_number === selectedSection);
        if (remote.length === 0) return null;
        return (
          <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 space-y-2">
            <h3 className="font-bold text-purple-800 text-sm">حصص عن بعد</h3>
            {remote.map(({ e, a }) => (
              <div key={e.id} className="bg-white rounded-xl px-3 py-2 border border-purple-100">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-gray-800 truncate">{a!.module_name}</p>
                    <p className="text-xs text-gray-500 truncate">{a!.professor_name} — محاضرة م{a!.section_number} — عن بعد</p>
                  </div>
                  {!user?.admin?.readOnly && <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={() => setOpenRemote(openRemote === e.id ? null : e.id)}
                      className="bg-purple-600 hover:bg-purple-700 text-white rounded-lg px-2.5 h-7 text-[11px] font-bold">
                      {openRemote === e.id ? 'إخفاء' : 'برمجة حصة عن بعد'}
                    </button>
                    <button onClick={() => removeEntry(e.id)} className="bg-red-50 hover:bg-red-100 text-red-600 rounded-lg w-7 h-7 flex items-center justify-center">
                      <X className="w-4 h-4" />
                    </button>
                  </div>}
                </div>
                {!user?.admin?.readOnly && openRemote === e.id && <RemoteSessionsPanel assignmentId={a!.id} />}
              </div>
            ))}
          </div>
        );
      })()}

      {/* View Cell Modal */}
      {viewCell && (() => {
        const cellEntries = getCellEntries(viewCell.day, SLOT_NUMBERS.find(n => getSlotId(viewCell.day, n) === viewCell.slotId) || 1);
        return (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setViewCell(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-3 max-h-[80vh] overflow-y-auto"
              onClick={e => e.stopPropagation()} dir="rtl">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-gray-900 text-lg font-display">خيارات الحصة</h3>
                  <p className="text-gray-400 text-sm">{viewCell.day} — {viewCell.slotLabel}</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setViewCell(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5"/></button>
                </div>
              </div>
              {cellEntries.length === 0 ? (
                <p className="text-center text-gray-400 py-4">لا توجد حصص</p>
              ) : (
                <div className="space-y-2">
                  {cellEntries.map(entry => {
                    const a = assignments.find(x => x.id === entry.assignment_id);
                    const room = rooms.find(r => r.id === entry.room_id);
                    const isCustom = !entry.assignment_id;
                    return (
                      <div key={entry.id} className={`rounded-xl p-3 text-white relative ${isCustom?'bg-amber-500':a?.teaching_type==='محاضرة'?'bg-[#1a3a6b]':'bg-teal-600'}`}>
                        <button onClick={() => removeEntry(entry.id)}
                          className="absolute top-2 left-2 bg-red-500 rounded-full w-5 h-5 flex items-center justify-center opacity-70 hover:opacity-100">
                          <X className="w-3 h-3"/>
                        </button>
                        <p className="font-bold text-sm ml-6">{isCustom ? entry.custom_module : a?.module_name}</p>
                        <p className="text-white/75 text-xs">{isCustom ? entry.custom_professor : a?.professor_name}</p>
                        <div className="flex gap-1 mt-1 flex-wrap">
                          {!isCustom && <span className="bg-white/20 px-1.5 rounded text-[10px]">{a?.teaching_type==='محاضرة'?`م${a.section_number}`:`ف${a?.group_number}`}</span>}
                          {room && <span className="bg-white/20 px-1.5 rounded text-[10px]">{room.name}</span>}
                          {isCustom && <span className="bg-white/20 px-1.5 rounded text-[10px]">مقترح</span>}
                          {entry.joint_id && <span className="bg-amber-300 text-amber-900 px-1.5 rounded text-[10px] font-bold">مشتركة مع {partnerLabels(entry).join('، ')}</span>}
                        </div>
                        <button onClick={() => setRoomEditId(roomEditId === entry.id ? null : entry.id)}
                          className="mt-2 bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg text-[11px] font-bold">
                          {roomEditId === entry.id ? 'إلغاء' : 'تغيير القاعة'}
                        </button>
                        {roomEditId === entry.id && (
                          <div className="mt-2 bg-white rounded-lg p-2">
                            <p className="text-[11px] text-gray-500 mb-1.5">
                              القاعات الشاغرة في هذا الوقت{entry.joint_id ? ' (تتغير قاعة الحصص المشتركة معاً)' : ''}:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {getAvailableRooms(viewCell.slotId).map(r => (
                                <button key={r.id} onClick={() => changeRoom(entry, r.id)}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-gray-200 text-gray-700 hover:bg-[#c9a227] hover:text-white hover:border-[#c9a227]">
                                  {r.name} <span className="text-[10px] opacity-60">{r.type} · {r.capacity}</span>
                                </button>
                              ))}
                              {getAvailableRooms(viewCell.slotId).length === 0 && <span className="text-[11px] text-red-500">كل القاعات محجوزة في هذا الوقت</span>}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* تأكيد حذف حصة */}
      {delConfirm && (() => {
        const d = describeEntry(delConfirm);
        return (
          <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4" onClick={() => setDelConfirm(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3" onClick={e => e.stopPropagation()} dir="rtl">
              <h3 className="font-bold text-gray-900">حذف الحصة؟</h3>
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm text-gray-700 leading-6">
                <p className="font-bold">{d.module_name}</p>
                <p>{d.prof_name}</p>
                <p className="text-gray-500 text-xs">{d.level} {d.teaching_type === 'محاضرة' ? `م${d.section}` : d.group ? `ف${d.group}` : ''} — {d.day} {d.time} — {d.room_name}</p>
              </div>
              <button onClick={() => confirmDelete(delConfirm)}
                className="w-full bg-red-500 hover:bg-red-600 text-white py-2.5 rounded-xl text-sm font-bold">نعم، احذف</button>
              <button onClick={() => setDelConfirm(null)}
                className="w-full bg-gray-100 text-gray-600 py-2.5 rounded-xl text-sm">إلغاء</button>
            </div>
          </div>
        );
      })()}

      {/* حذف حصة مشتركة */}
      {delAsk && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4" onClick={() => setDelAsk(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3" onClick={e => e.stopPropagation()} dir="rtl">
            <h3 className="font-bold text-gray-900">حصة مشتركة</h3>
            <p className="text-sm text-gray-600 leading-6">هذه الحصة مشتركة مع {partnerLabels(delAsk).join('، ')}. ماذا تريد؟</p>
            <button onClick={() => removeJoint(delAsk, false)}
              className="w-full bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl text-sm font-bold">حذف هذه الحصة فقط</button>
            <button onClick={() => removeJoint(delAsk, true)}
              className="w-full bg-red-500 hover:bg-red-600 text-white py-2.5 rounded-xl text-sm font-bold">حذف الحصص المشتركة كلها</button>
            <button onClick={() => setDelAsk(null)}
              className="w-full bg-gray-100 text-gray-600 py-2.5 rounded-xl text-sm">إلغاء</button>
          </div>
        </div>
      )}

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={()=>setModal(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={e=>e.stopPropagation()} dir="rtl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900 text-lg font-display">إضافة حصة</h3>
                <p className="text-gray-400 text-sm">{modal.day} — {modal.slotLabel} — {levelObj?.name_ar} م{selectedSection}</p>
              </div>
              <button onClick={()=>setModal(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5"/></button>
            </div>

            <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
              <button onClick={()=>setModalTab('assigned')}
                className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${modalTab==='assigned'?'bg-white text-[#1a3a6b] shadow-sm':'text-gray-500'}`}>
                من الإسناد
              </button>
              <button onClick={()=>{ setModalTab('merge'); setMergeAssignment(''); }}
                className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${modalTab==='merge'?'bg-white text-amber-700 shadow-sm':'text-gray-500'}`}>
                دمج حصتين
              </button>
            </div>

            {modalTab === 'merge' && (() => {
              const cands = getMergeCandidates(modal.slotId);
              const sel = cands.find(c => c.a.id === mergeAssignment && !c.blocked) || null;
              const room = sel?.host ? rooms.find(r => r.id === sel.host!.room_id) : null;
              const unit = sel?.a.teaching_type === 'محاضرة' ? 'مجموعتين' : 'فوجين';
              const lbl = (x: Assignment | null) => x ? `${x.level_name} ${x.teaching_type === 'محاضرة' ? 'م' + x.section_number : 'ف' + x.group_number}` : '';
              return (
                <>
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-5">
                    حالة استثنائية: تظهر هنا إسنادات هذا المستوى غير المبرمجة التي أستاذها يدرّس فعلاً في هذا الوقت، فتُسجَّل حصتها في وقته وقاعته نفسيهما.
                  </p>
                  <div className="flex gap-1">
                    {([{v:'all',l:'الكل'},{v:'lec',l:'محاضرات'},{v:'td',l:'TD'}] as const).map(f => (
                      <button key={f.v} onClick={()=>setModalTypeFilter(f.v)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-all ${modalTypeFilter===f.v?'bg-amber-500 text-white':'bg-gray-100 text-gray-500'}`}>
                        {f.l}
                      </button>
                    ))}
                  </div>
                  <div className="border border-gray-200 rounded-xl overflow-hidden max-h-52 overflow-y-auto">
                    {cands.length === 0 ? (
                      <p className="text-center text-gray-400 py-6 text-sm">لا يوجد إسناد قابل للدمج في هذا الوقت</p>
                    ) : (
                      <div className="divide-y divide-gray-50">
                        {cands.map(c => {
                          const on = mergeAssignment === c.a.id && !c.blocked;
                          return (
                            <button key={c.a.id} disabled={c.blocked}
                              onClick={() => setMergeAssignment(c.a.id)}
                              className={`w-full text-right px-4 py-3 text-sm transition-all ${c.blocked ? 'opacity-50 cursor-not-allowed text-gray-400' : on ? 'bg-amber-500 text-white' : 'hover:bg-gray-50 text-gray-700'}`}>
                              <div className="font-medium">{c.a.module_name}</div>
                              <div className={`text-xs mt-0.5 ${on ? 'text-white/80' : 'text-gray-400'}`}>
                                {c.a.professor_name} — {c.a.teaching_type === 'محاضرة' ? `م${c.a.section_number}` : `ف${c.a.group_number}`}
                              </div>
                              {c.blocked && <div className="text-[11px] text-red-500 mt-0.5">هذه الحصة مدمجة فعلاً مع حصتين</div>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {sel && sel.host && (
                    <div className="border border-amber-300 bg-amber-50 rounded-xl p-3 space-y-2">
                      <p className="text-sm text-amber-900 leading-6">
                        الأستاذ <b>{sel.a.professor_name}</b> يدرّس فعلاً في هذا الوقت
                        {' '}<b>{sel.hostA?.module_name}</b> ({lbl(sel.hostA)}) في القاعة <b>{room?.name || '—'}</b>.
                        <br />هل تسمح له بتدريس {unit} في الوقت نفسه والقاعة <b>{room?.name || '—'}</b>؟
                      </p>
                      <p className="text-[11px] text-amber-700">المقياس الذي ستبرمجه: {sel.a.module_name} ({lbl(sel.a)})</p>
                      <div className="flex gap-2">
                        <button onClick={() => doMerge(sel)} disabled={mergeSaving}
                          className="flex-1 bg-amber-500 hover:bg-amber-600 text-white py-2 rounded-xl text-sm font-bold disabled:opacity-50">
                          {mergeSaving ? 'جارٍ الدمج...' : 'نعم، ادمج'}
                        </button>
                        <button onClick={() => setMergeAssignment('')}
                          className="flex-1 bg-white border border-gray-200 text-gray-600 py-2 rounded-xl text-sm">إلغاء</button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}

            {modalTab === 'assigned' && (
              <>
                <div className="flex gap-1">
                  {([{v:'all',l:'الكل'},{v:'lec',l:'محاضرات'},{v:'td',l:'TD'}] as const).map(f => (
                    <button key={f.v} onClick={()=>setModalTypeFilter(f.v)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-all ${modalTypeFilter===f.v?'bg-[#1a3a6b] text-white':'bg-gray-100 text-gray-500'}`}>
                      {f.l}
                    </button>
                  ))}
                </div>
                <input type="text" placeholder="ابحث..." value={modalSearch} onChange={e=>setModalSearch(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-[#1a3a6b]"/>
                <div className="border border-gray-200 rounded-xl overflow-hidden max-h-52 overflow-y-auto">
                  {getAvailableAssignments(modal.slotId).length === 0 ? (
                    <p className="text-center text-gray-400 py-6 text-sm">لا توجد إسنادات متاحة</p>
                  ) : (
                    <div className="divide-y divide-gray-50">
                      {getAvailableAssignments(modal.slotId).map(a => {
                        const done = scheduledCount(a.id);
                        const total = a.teaching_type === 'محاضرة' ? a.weekly_sessions : 1;
                        const isLec = a.teaching_type === 'محاضرة';
                        const sel = modalAssignment === a.id;
                        return (
                          <button key={a.id} onClick={()=>setModalAssignment(a.id)}
                            className={`w-full text-right px-4 py-3 text-sm transition-all ${sel?(isLec?'bg-[#1a3a6b] text-white':'bg-teal-600 text-white'):'hover:bg-gray-50 text-gray-700'}`}>
                            <div className="flex items-center justify-between">
                              <span className="font-medium">{a.module_name}</span>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${sel?'bg-white/20 text-white':done===0?'bg-green-100 text-green-700':'bg-amber-100 text-amber-700'}`}>
                                {done}/{total}
                              </span>
                            </div>
                            <div className={`text-xs mt-0.5 ${sel?'text-white/70':'text-gray-400'}`}>
                              {a.professor_id ? a.professor_name : <span className="text-orange-400 font-bold">— بدون أستاذ —</span>}
                              {' '}{isLec?`م${a.section_number}`:`ف${a.group_number}`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            {modalTab === 'assigned' && (() => {
              const sel = assignments.find(x => x.id === modalAssignment);
              if (!sel || sel.teaching_type !== 'محاضرة') return null;
              return (
                <button onClick={addRemote} disabled={saving}
                  className="w-full flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white py-2.5 rounded-xl text-sm font-bold disabled:opacity-40">
                  تسجيل هذه المحاضرة «عن بعد» (بلا وقت ولا قاعة)
                </button>
              );
            })()}

            {/* القاعات المتاحة فقط */}
            {modalTab !== 'merge' && (<>
            <div>
              <label className="text-xs text-gray-500 mb-2 block font-medium">
                القاعة المتاحة <span className="text-gray-300">({toArabicNum(getAvailableRooms(modal.slotId).length)} متاحة)</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {getAvailableRooms(modal.slotId).map(r => (
                  <button key={r.id} onClick={()=>setModalRoom(r.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border-2 transition-all ${modalRoom===r.id?'bg-[#c9a227] text-white border-[#c9a227]':'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
                    {r.name}
                    <span className={`mr-1 text-[10px] ${modalRoom===r.id?'text-white/70':'text-gray-400'}`}>
                      {r.type} · {r.capacity}
                    </span>
                  </button>
                ))}
                {getAvailableRooms(modal.slotId).length === 0 && (
                  <p className="text-xs text-red-500">كل القاعات محجوزة في هذا الوقت</p>
                )}
              </div>
            </div>

            <button onClick={addEntry} disabled={saving}
              className={`w-full flex items-center justify-center gap-2 text-white py-3 rounded-xl font-bold transition-colors disabled:opacity-40 ${'bg-[#1a3a6b] hover:bg-[#0d2040]'}`}>
              <Save className="w-4 h-4"/>
              {saving?'جارٍ الحفظ...':'إضافة الحصة'}
            </button>
            </>)}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// خوارزمية الجدولة التلقائية — منطق التوقيت الحقيقي
// ============================================================

const LEVELS_NEED_AMPHITHEATER = [
  'أولى ليسانس', 'ثانية ليسانس',
  'ثالثة ليسانس قانون عام', 'ثالثة ليسانس قانون خاص',
  'ماستر 1 قانون جنائي', 'ماستر 2 قانون جنائي',
  'ماستر 1 قانون أعمال', 'ماستر 2 قانون أعمال'
];

// يوم الأعمال الموجهة لكل مستوى
const TD_DAYS: Record<string, string> = {
  'أولى ليسانس': 'الأربعاء',
  'ثانية ليسانس': 'الثلاثاء',
  'ثالثة ليسانس قانون خاص': 'الاثنين',
  'ثالثة ليسانس قانون عام': 'الاثنين',
  'ماستر 1 قانون جنائي': 'الأحد',
  'ماستر 2 قانون جنائي': 'الأحد',
  'ماستر 1 قانون أعمال': 'الأحد',
  'ماستر 2 قانون أعمال': 'الأحد',
  'ماستر 1 قانون عقاري': 'الأحد',
  'ماستر 2 قانون التهيئة والتعمير': 'الأحد',
  'ماستر 1 قانون الصحة': 'الأحد',
  'ماستر 2 قانون الصحة': 'الأحد',
  'ماستر 1 قانون الإعلام الآلي والإنترنت': 'الأحد',
  'ماستر 2 قانون الإعلام الآلي والإنترنت': 'الأحد',
};

// أيام المحاضرات لكل مستوى (من التوقيت الحقيقي)
const LEC_DAYS: Record<string, string[]> = {
  'أولى ليسانس': ['الأحد', 'الاثنين', 'الثلاثاء', 'الخميس'],
  'ثانية ليسانس': ['الأحد', 'الاثنين', 'الأربعاء', 'الخميس'],
  'ثالثة ليسانس قانون خاص': ['الأحد', 'الثلاثاء', 'الأربعاء', 'الخميس'],
  'ثالثة ليسانس قانون عام': ['الأحد', 'الثلاثاء', 'الأربعاء', 'الخميس'],
};

export async function runSchedulingAlgorithm(
  assignments: Assignment[],
  rooms: Room[],
  timeSlots: TimeSlot[],
  existingSchedule: ScheduleEntry[],
  levelSemesters: LevelSemester[],
  academicYear: string
): Promise<{ added: number; skipped: number; conflicts: string[] }> {

  const amphitheaters = rooms.filter(r => r.type === 'مدرج');
  const lectureRooms = rooms.filter(r => r.type === 'قاعة محاضرات');
  const regularRooms = rooms.filter(r => r.type === 'قاعة');
  const days = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];

  // تتبع الحجوزات: slotId → {rooms, profs, groups}
  type Occ = { roomIds: Set<string>; profIds: Set<string>; groups: Set<string> };
  const occupied: Record<string, Occ> = {};

  function ensureOcc(slotId: string) {
    if (!occupied[slotId]) occupied[slotId] = { roomIds: new Set(), profIds: new Set(), groups: new Set() };
  }

  // تهيئة من الجدول الموجود
  existingSchedule.forEach(s => {
    if (!s.time_slot_id || !s.room_id) return; // محاضرة عن بعد: لا تحجز وقتاً ولا قاعة
    ensureOcc(s.time_slot_id);
    occupied[s.time_slot_id].roomIds.add(s.room_id);
    if (s.assignment_id) {
      const a = assignments.find(x => x.id === s.assignment_id);
      if (a) {
        if (a.professor_id) occupied[s.time_slot_id].profIds.add(a.professor_id);
        const gk = a.teaching_type === 'محاضرة'
          ? `${a.level_id}_${a.section_number}_lec`
          : `${a.level_id}_${a.section_number}_${a.group_number}`;
        occupied[s.time_slot_id].groups.add(gk);
      }
    }
  });

  // الإسنادات غير المكتملة
  const unscheduled = assignments.filter(a => {
    if (existingSchedule.some(s => s.assignment_id === a.id && !s.time_slot_id)) return false; // عن بعد
    const required = a.teaching_type === 'محاضرة' ? a.weekly_sessions : 1;
    const done = existingSchedule.filter(s => s.assignment_id === a.id).length;
    return done < required;
  });

  const toInsert: any[] = [];
  const conflicts: string[] = [];

  function getSlotId(day: string, slotNum: number): string | null {
    return timeSlots.find(ts => ts.day === day && ts.slot_number === slotNum)?.id || null;
  }

  function isFree(slotId: string, profId: string, roomId: string, groupKey: string): boolean {
    const occ = occupied[slotId];
    if (!occ) return true;
    if (occ.roomIds.has(roomId)) return false;
    if (occ.profIds.has(profId)) return false;
    if (occ.groups.has(groupKey)) return false;
    // تحقق أيضاً: محاضرة لنفس المجموعة تمنع TD في نفس الوقت
    const [levelId, secNum] = groupKey.split('_');
    if (occ.groups.has(`${levelId}_${secNum}_lec`)) return false;
    return true;
  }

  function markOcc(slotId: string, profId: string, roomId: string, groupKey: string) {
    ensureOcc(slotId);
    occupied[slotId].roomIds.add(roomId);
    occupied[slotId].profIds.add(profId);
    occupied[slotId].groups.add(groupKey);
  }

  function getFreeRoom(candidates: Room[], slotId: string): Room | null {
    return candidates.find(r => !occupied[slotId]?.roomIds.has(r.id)) || null;
  }

  function selectRoom(a: Assignment, slotId: string): Room | null {
    if (a.teaching_type === 'أعمال موجهة') {
      return getFreeRoom(regularRooms, slotId) || getFreeRoom(lectureRooms, slotId) || null;
    }
    if (LEVELS_NEED_AMPHITHEATER.includes(a.level_name)) {
      return getFreeRoom(amphitheaters, slotId) || getFreeRoom(lectureRooms, slotId) || null;
    }
    return getFreeRoom(lectureRooms, slotId) || getFreeRoom(regularRooms, slotId) || null;
  }

  // أيام الأستاذ المستخدمة
  const profDays: Record<string, Set<string>> = {};
  existingSchedule.forEach(s => {
    if (!s.assignment_id) return;
    const a = assignments.find(x => x.id === s.assignment_id);
    if (!a) return;
    const slot = timeSlots.find(ts => ts.id === s.time_slot_id);
    if (!slot) return;
    if (!profDays[a.professor_id]) profDays[a.professor_id] = new Set();
    profDays[a.professor_id].add(slot.day);
  });

  // ترتيب الفترات — توزيع ذكي يبدأ من منتصف اليوم
  const SLOT_ORDER = [2, 3, 4, 1, 5];

  function tryPlace(a: Assignment, targetDays: string[]): boolean {
    const groupKey = a.teaching_type === 'محاضرة'
      ? `${a.level_id}_${a.section_number}_lec`
      : `${a.level_id}_${a.section_number}_${a.group_number}`;

    const required = a.teaching_type === 'محاضرة' ? a.weekly_sessions : 1;
    const alreadyDone = existingSchedule.filter(s => s.assignment_id === a.id).length
      + toInsert.filter(t => t.assignment_id === a.id).length;
    const need = required - alreadyDone;
    if (need <= 0) return true;

    let placed = 0;
    const usedDays = new Set<string>();

    for (const day of targetDays) {
      if (placed >= need) break;
      if (need > 1 && usedDays.has(day)) continue; // محاضرة ×2 في يومين مختلفين
      for (const slotNum of SLOT_ORDER) {
        const slotId = getSlotId(day, slotNum);
        if (!slotId) continue;
        const room = selectRoom(a, slotId);
        if (!room) continue;
        if (isFree(slotId, a.professor_id, room.id, groupKey)) {
          toInsert.push({
            assignment_id: a.id,
            room_id: room.id,
            time_slot_id: slotId,
            academic_year: academicYear,
            semester: ctx.sem,
            status: 'مسودة',
          });
          markOcc(slotId, a.professor_id || '', room.id, groupKey);
          if (a.professor_id && !profDays[a.professor_id]) profDays[a.professor_id] = new Set();
          profDays[a.professor_id].add(day);
          usedDays.add(day);
          placed++;
          break;
        }
      }
    }
    return placed >= need;
  }

  // تجميع حسب الأستاذ
  const byProf: Record<string, Assignment[]> = {};
  unscheduled.forEach(a => {
    if (!byProf[a.professor_id]) byProf[a.professor_id] = [];
    byProf[a.professor_id].push(a);
  });

  for (const [profId, profAssignments] of Object.entries(byProf)) {
    // افصل بين TD والمحاضرات
    const lectures = profAssignments.filter(a => a.teaching_type === 'محاضرة');
    const tds = profAssignments.filter(a => a.teaching_type === 'أعمال موجهة');

    // اختر يومين للمحاضرات
    const existingLecDays = profDays[profId] ? [...profDays[profId]] : [];
    let lecDays = [...new Set(existingLecDays)];
    if (lecDays.length < 2) {
      // اختر من أيام المستوى المناسبة
      const levelName = lectures[0]?.level_name || tds[0]?.level_name || '';
      const preferred = LEC_DAYS[levelName] || days;
      const avail = preferred.filter(d => !lecDays.includes(d) && !Object.values(TD_DAYS).includes(d));
      // اختر يومين متباعدَين
      const shuffled = avail.sort(() => Math.random() - 0.5);
      while (lecDays.length < 2 && shuffled.length > 0) {
        lecDays.push(shuffled.shift()!);
      }
    }

    // جدولة المحاضرات في اليومين
    for (const a of lectures) {
      const success = tryPlace(a, lecDays);
      if (!success) {
        // جرب يوماً ثالثاً
        const extra = days.filter(d => !lecDays.includes(d) && d !== TD_DAYS[a.level_name]);
        const success2 = tryPlace(a, extra);
        if (!success2) conflicts.push(`${a.professor_name} — ${a.module_name} (محاضرة)`);
      }
    }

    // جدولة TD في اليوم المخصص
    for (const a of tds) {
      const tdDay = TD_DAYS[a.level_name];
      const tdDays = tdDay ? [tdDay] : days.filter(d => !lecDays.includes(d));
      const success = tryPlace(a, tdDays);
      if (!success) {
        // جرب أي يوم آخر
        const extra = days.filter(d => d !== tdDay && !lecDays.includes(d));
        const success2 = tryPlace(a, extra);
        if (!success2) conflicts.push(`${a.professor_name} — ${a.module_name} (أعمال موجهة)`);
      }
    }
  }

  // إدخال في DB على دفعات
  const BATCH = 50;
  for (let i = 0; i < toInsert.length; i += BATCH) {
    await supabase.from('schedules').insert(toInsert.slice(i, i + BATCH));
  }

  return { added: toInsert.length, skipped: conflicts.length, conflicts };
}
