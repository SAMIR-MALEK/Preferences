import { useEffect, useMemo, useState } from 'react';
import { supabase, callEdgeFunction } from '../../lib/supabase';
import { Loader2, AlertCircle } from 'lucide-react';
import { ctx } from '../../lib/academicContext';

// رئيس القسم يبرمج حصة مقبولة مباشرة (مقاييس قسمه فقط): تعويضية، إضافية، أو تجمع

type SessKind = 'تعويضية' | 'إضافية' | 'تجمع' | 'عن بعد';
export const SESSION_KINDS: { k: SessKind; label: string; hint: string }[] = [
  { k: 'تعويضية', label: 'حصة تعويضية', hint: 'تعويض حصة لم تتم.' },
  { k: 'إضافية', label: 'حصة إضافية', hint: 'حصة زائدة لمرة واحدة (مراجعة، استدراك...)، لا تعوّض حصة.' },
  { k: 'تجمع', label: 'تجمع', hint: 'لقاء حضوري لمقياس يُدرَّس عن بعد، لفوج واحد أو عدة أفواج (أو مجموعة أو عدة مجموعات).' },
  { k: 'عن بعد', label: 'حصة عن بعد', hint: 'حصة عبر الإنترنت: لا قاعة، بل رابط يظهر للطلبة في فضائهم، ويُكتب في منشور فيسبوك قابلا للضغط.' },
];

const pad = (n: any) => (n == null ? '' : String(n).padStart(2, '0'));
// الأستاذ: بعد 48 ساعة على الأقل
const minProfDate = () => { const d = new Date(); d.setDate(d.getDate() + 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export default function AddMakeupForm({ department, onCancel, onSaved, onSavedRemote, profId }: {
  department: string | null;   // null = كل الأقسام (المشرف العام)
  profId?: string;             // الأستاذ: مقاييسه فقط، وكل ما يبرمجه طلب ينتظر موافقة رئيس القسم
  onCancel: () => void;
  onSaved: (id: string, publish: boolean) => void;
  onSavedRemote?: (match: { startsAt: string; module: string }, publish: boolean) => void;
}) {
  const [levels, setLevels] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [levelId, setLevelId] = useState('');
  const [ass, setAss] = useState<any[]>([]);
  const [profNames, setProfNames] = useState<Record<string, string>>({});
  const [slots, setSlots] = useState<any[]>([]);
  const [assId, setAssId] = useState('');
  const [sessKind, setSessKind] = useState<SessKind>('تعويضية');
  const [rTime, setRTime] = useState('');   // الحصة عن بعد: الساعة
  const [rLink, setRLink] = useState('');   // الحصة عن بعد: الرابط
  const remote = sessKind === 'عن بعد';
  const [gatherMod, setGatherMod] = useState('');           // التجمع: «المقياس|الأستاذ»
  const [gatherSel, setGatherSel] = useState<string[]>([]);  // التجمع: «المجموعة|الفوج» المختارة
  const [kind, setKind] = useState<'' | 'lecture' | 'td'>('');
  const [sec, setSec] = useState('');
  const [grp, setGrp] = useState('');
  const [date, setDate] = useState('');
  const [slotId, setSlotId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [freeRooms, setFreeRooms] = useState<any[]>([]);
  // القاعات المشغولة: تظهر أيضا مع سبب الانشغال (قد يكون الأستاذ غائبا...)
  const [busyRooms, setBusyRooms] = useState<{ room: any; why: string }[]>([]);
  const [forceOk, setForceOk] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState<{ publish: boolean } | null>(null);   // تأكيد قبل الحفظ/الإرسال
  // أوقات الطلبة والأستاذ المشغولة في التاريخ المختار (التوقيت + الحصص المبرمجة + عن بعد)
  const [busyTimes, setBusyTimes] = useState<{ start: string; end: string; why: string }[]>([]);
  const [busyLoaded, setBusyLoaded] = useState(false);
  const [clashOk, setClashOk] = useState(false);

  useEffect(() => {
    (async () => {
      let q = supabase.from('levels').select('id, name_ar, department, display_order').eq('is_active', true).order('display_order');
      if (department) q = q.eq('department', department);
      if (profId) {
        const { data: mine } = await supabase.from('assignments').select('level_id')
          .eq('academic_year', ctx.year).eq('semester', ctx.sem).eq('professor_id', profId).in('status', ['مؤقت', 'نهائي']);
        q = q.in('id', [...new Set((mine || []).map((x: any) => x.level_id))].filter(Boolean) as string[]);
      }
      const { data: lv } = await q;
      setLevels(lv || []);
      const { data: rm } = await supabase.from('rooms').select('id, name, code, capacity').eq('is_active', true).order('name');
      setRooms(rm || []);
    })();
  }, [department, profId]);

  // مقاييس المستوى وأوقاته
  useEffect(() => {
    setAss([]); setAssId(''); setSlots([]); setSlotId(''); setKind(''); setSec(''); setGrp('');
    if (!levelId) return;
    (async () => {
      let qa = supabase.from('assignments')
        .select('id, teaching_type, section_number, group_number, professor_id, module:modules ( name_ar )')
        .eq('academic_year', ctx.year).eq('semester', ctx.sem).eq('level_id', levelId).in('status', ['مؤقت', 'نهائي'])
        .not('professor_id', 'is', null);
      if (profId) qa = qa.eq('professor_id', profId);
      const { data: a } = await qa;
      const list = (a || []).map((x: any) => ({ ...x, module: Array.isArray(x.module) ? x.module[0] : x.module }));
      setAss(list);
      const ids = [...new Set(list.map((x: any) => x.professor_id))];
      if (ids.length) {
        const { data: pr } = await supabase.from('professors').select('id, last_name, first_name').in('id', ids);
        setProfNames(Object.fromEntries((pr || []).map((p: any) => [p.id, `${p.last_name} ${p.first_name}`])));
      }
      // الأوقات كما تقرؤها صفحة التوقيت: كل الأوقات، ثم تُختار حسب يوم التاريخ
      const { data: ts } = await supabase.from('time_slots').select('id, day, start_time, end_time, slot_number').order('slot_number');
      setSlots(ts || []);
    })();
  }, [levelId, profId]);

  // التسلسل: المستوى ← نوع الحصة ← المجموعة (والفوج في الأعمال الموجهة) ← المقياس
  const isLec = (a: any) => a.teaching_type === 'محاضرة' || a.teaching_type === 'lecture';
  const ofKind = useMemo(() => ass.filter(a => kind && (kind === 'lecture' ? isLec(a) : !isLec(a))), [ass, kind]);
  const secOpts = useMemo(() => [...new Set(ofKind.map(a => a.section_number))].filter(x => x != null).sort((a, b) => a - b), [ofKind]);
  const grpOpts = useMemo(() => [...new Set(ofKind.filter(a => String(a.section_number) === sec).map(a => a.group_number))]
    .filter(x => x != null).sort((a, b) => a - b), [ofKind, sec]);
  const modOpts = useMemo(() => ofKind
    .filter(a => String(a.section_number) === sec && (kind === 'lecture' || String(a.group_number) === grp))
    .sort((x, y) => (x.module?.name_ar || '').localeCompare(y.module?.name_ar || '', 'ar')), [ofKind, sec, grp, kind]);
  useEffect(() => { setSec(''); setGrp(''); setAssId(''); setGatherMod(''); setGatherSel([]); }, [kind, sessKind]);

  // التجمع: المقاييس (مع الأستاذ) ثم الأفواج أو المجموعات التي يدرّسها فيها
  const gatherMods = useMemo(() => {
    const m = new Map<string, string>();
    ofKind.forEach(a => m.set(`${a.module?.name_ar || ''}|${a.professor_id}`, `${a.module?.name_ar || ''} — ${profNames[a.professor_id] || ''}`));
    return [...m.entries()].sort((x, y) => x[1].localeCompare(y[1], 'ar'));
  }, [ofKind, profNames]);
  const gatherUnits = useMemo(() => {
    if (!gatherMod) return [];
    const [mn, pid] = gatherMod.split('|');
    const seen = new Map<string, any>();
    ofKind.filter(a => (a.module?.name_ar || '') === mn && a.professor_id === pid).forEach(a => {
      const key = kind === 'lecture' ? `${a.section_number}|` : `${a.section_number}|${a.group_number}`;
      if (!seen.has(key)) seen.set(key, { key, a, label: kind === 'lecture' ? `المجموعة ${pad(a.section_number)}` : `الفوج ${pad(a.group_number)}` });
    });
    return [...seen.values()].sort((x, y) => x.a.section_number - y.a.section_number || (x.a.group_number ?? 0) - (y.a.group_number ?? 0));
  }, [gatherMod, ofKind, kind]);
  useEffect(() => { setGatherSel([]); }, [gatherMod]);
  useEffect(() => {
    if (sessKind !== 'تجمع') return;
    const first = gatherUnits.find(u => gatherSel.includes(u.key));
    setAssId(first ? first.a.id : '');
  }, [gatherSel, gatherUnits, sessKind]);
  // الأعمال الموجهة: قائمة الأفواج مباشرة (دون المرور بالمجموعة)
  const tdGroups = useMemo(() => {
    const m = new Map<string, { sec: number; grp: number }>();
    ofKind.forEach(a => { if (a.group_number != null) m.set(`${a.section_number}|${a.group_number}`, { sec: a.section_number, grp: a.group_number }); });
    const list = [...m.values()].sort((x, y) => x.grp - y.grp || x.sec - y.sec);
    const dup = new Set(list.filter((x, i) => list.findIndex(y => y.grp === x.grp) !== i).map(x => x.grp));
    return list.map(x => ({ ...x, label: `الفوج ${pad(x.grp)}${dup.has(x.grp) ? ` (المجموعة ${pad(x.sec)})` : ''}` }));
  }, [ofKind]);
  void secOpts; void grpOpts;
  const groupReady = kind === 'lecture' ? !!sec : !!sec && !!grp;

  // الطلبة المعنيون بالتجمع
  const groupsPayload = sessKind === 'تجمع'
    ? gatherUnits.filter(u => gatherSel.includes(u.key)).map(u => kind === 'lecture'
      ? { section: u.a.section_number } : { section: u.a.section_number, group: u.a.group_number })
    : null;
  const groupsKey = JSON.stringify(groupsPayload);
  useEffect(() => {
    setBusyTimes([]); setBusyLoaded(false); setClashOk(false);
    if (!assId || !date) return;
    let live = true;
    supabase.rpc('sess_busy', { p_assignment: assId, p_groups: groupsPayload, p_date: date, p_exclude: null })
      .then(({ data }) => { if (live) { setBusyTimes((data as any[]) || []); setBusyLoaded(true); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assId, date, groupsKey]);
  const clashOf = (st?: string, en?: string) =>
    st && en ? busyTimes.find(b => b.start < en.slice(0, 5) && st.slice(0, 5) < b.end) : undefined;
  const addMin = (t: string, m: number) => { const [h, mi] = t.split(':').map(Number); const x = h * 60 + mi + m; return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

  // الأوقات: أوقات المستوى في يوم التاريخ المختار (الأيام محفوظة بالعربية أو بالإنجليزية)
  const slotOpts = useMemo(() => {
    if (!date) return [];
    const i = new Date(date + 'T12:00:00').getDay();
    const names = [['الأحد', 'sunday'], ['الاثنين', 'monday'], ['الثلاثاء', 'tuesday'], ['الأربعاء', 'wednesday'],
      ['الخميس', 'thursday'], ['الجمعة', 'friday'], ['السبت', 'saturday']][i];
    const seen = new Set<string>();
    return slots
      .filter(s => names.includes(String(s.day || '').trim().replace('إ', 'ا').toLowerCase()))
      .filter(s => { const k = `${s.start_time}|${s.end_time}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
  }, [slots, date]);
  useEffect(() => { setSlotId(''); }, [date]);

  // القاعات الشاغرة
  useEffect(() => {
    setRoomId(''); setFreeRooms([]); setBusyRooms([]); setForceOk(false);
    if (!date || !slotId) return;
    (async () => {
      setChecking(true);
      // كل الأوقات التي لها نفس اليوم ونفس الساعة (قد تتعدد حسب المستوى)
      const cur = slots.find(x => x.id === slotId);
      const norm = (d: any) => String(d || '').trim().replace('إ', 'ا').toLowerCase();
      const sameIds = cur ? slots.filter(x => norm(x.day) === norm(cur.day) && x.start_time === cur.start_time && x.end_time === cur.end_time).map(x => x.id) : [slotId];
      const { data: busy1 } = await supabase.from('makeup_requests')
        .select('room_id, assignment:assignments ( module:modules ( name_ar ) )')
        .in('time_slot_id', sameIds).eq('requested_date', date).in('status', ['pending', 'approved']);
      const { data: busy2 } = await supabase.from('schedules')
        .select('room_id, custom_module, assignment:assignments ( module:modules ( name_ar ) )')
        .in('time_slot_id', sameIds).eq('academic_year', ctx.year);
      const one = (x: any) => (Array.isArray(x) ? x[0] : x);
      const why = new Map<string, string>();
      for (const b of busy2 || []) {
        const m = (b as any).custom_module || one(one((b as any).assignment)?.module)?.name_ar || '';
        why.set((b as any).room_id, `حصة في التوقيت${m ? `: ${m}` : ''}`);
      }
      for (const b of busy1 || []) {
        const m = one(one((b as any).assignment)?.module)?.name_ar || '';
        why.set((b as any).room_id, `حصة مبرمجة${m ? `: ${m}` : ''}`);
      }
      setFreeRooms(rooms.filter(r => !why.has(r.id)));
      setBusyRooms(rooms.filter(r => why.has(r.id)).map(r => ({ room: r, why: why.get(r.id)! })));
      setChecking(false);
    })();
  }, [date, slotId, rooms, slots]);

  const roomBusy = busyRooms.find(b => b.room.id === roomId);
  // التعارض مع وقت الطلبة أو الأستاذ
  const curSlot = slots.find(x => x.id === slotId);
  const clash = remote ? (rTime ? clashOf(rTime, addMin(rTime, 90)) : undefined) : clashOf(curSlot?.start_time, curSlot?.end_time);
  const slotChoices = slotOpts.map(s => ({ s, c: clashOf(s.start_time, s.end_time) })).filter(x => !profId || !x.c);
  useEffect(() => { setClashOk(false); }, [slotId, rTime]);
  useEffect(() => { setAsk(null); }, [assId, date, slotId, roomId, rTime, rLink, sessKind, gatherSel, forceOk, clashOk]);

  // ما الذي ينقص بالضبط
  function missing(): string {
    if (!levelId) return 'اختر المستوى';
    if (!kind) return 'اختر: محاضرة أم أعمال موجهة';
    if (sessKind === 'تجمع') {
      if (!gatherMod) return 'اختر المقياس';
      if (!gatherSel.length) return kind === 'lecture' ? 'اختر مجموعة واحدة على الأقل' : 'اختر فوجا واحدا على الأقل';
    } else {
      if (!sec || (kind === 'td' && !grp)) return kind === 'lecture' ? 'اختر المجموعة' : 'اختر الفوج';
      if (!assId) return 'اختر المقياس';
    }
    if (!date) return 'اختر التاريخ';
    if (profId && date < minProfDate()) return 'التاريخ يجب أن يكون بعد 48 ساعة على الأقل';
    if (!busyLoaded) return 'جارٍ التحقق من توقيت الطلبة...';
    if (remote) {
      if (!rTime) return 'اختر الساعة';
      if (clash && (profId || !clashOk)) return profId ? `لا يمكن برمجة الحصة في هذا الوقت. ${clash.why}` : 'الوقت متعارض: أكّد أن الحصة الأخرى لن تُقدَّم';
      if (!rLink.trim()) return 'أدخل رابط الحصة';
      if (!/^https?:\/\/\S+$/i.test(rLink.trim())) return 'الرابط غير صحيح: يجب أن يبدأ بـ https://';
    } else {
      if (!slotId) return 'اختر الساعة';
      if (clash && (profId || !clashOk)) return profId ? `لا يمكن برمجة الحصة في هذا الوقت. ${clash.why}` : 'الوقت متعارض: أكّد أن الحصة الأخرى لن تُقدَّم';
      if (!roomId && !profId) return 'اختر القاعة';
      if (roomBusy && (profId || !forceOk)) return profId ? 'القاعة مشغولة في هذا التوقيت، اختر قاعة شاغرة أو اتركها لرئيس القسم' : 'القاعة مشغولة: أكّد أنها متاحة فعلا في هذا التاريخ';
    }
    return '';
  }

  function askSave(publish: boolean) {
    const m = missing();
    if (m) { setErr(m); return; }
    setErr(''); setAsk({ publish });
  }

  // ملخص الحصة في رسالة التأكيد
  function summary(): string {
    const a = ass.find(x => x.id === assId);
    const kindLbl = SESSION_KINDS.find(x => x.k === sessKind)?.label || '';
    const who = sessKind === 'تجمع'
      ? gatherUnits.filter(u => gatherSel.includes(u.key)).map(u => u.label).join('، ')
      : kind === 'lecture' ? `المجموعة ${pad(sec)}` : `الفوج ${pad(grp)}`;
    const s = slots.find(x => x.id === slotId);
    const time = remote ? rTime : s ? `${s.start_time?.slice(0, 5)}–${s.end_time?.slice(0, 5)}` : '';
    const room = remote ? 'عن بعد' : rooms.find(r => r.id === roomId)?.name || 'القاعة يحددها رئيس القسم';
    return `${kindLbl}: ${a?.module?.name_ar || ''} (${who})، ${date} على ${time}، ${room}`;
  }

  async function saveRemote(publish: boolean) {
    const startsAt = new Date(`${date}T${rTime}`).toISOString();
    setBusy(true); setErr('');
    const { data: rid, error } = await supabase.rpc('remote_session_save', {
      p_id: null, p_assignment_id: assId, p_starts_at: startsAt, p_link: rLink.trim(),
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    // الأستاذ: بريد إلى رئيس القسم ونيابة العمادة (لا يعطّل الطلب إن فشل)
    if (profId && rid) callEdgeFunction('notify-session-request', { kind: 'remote', id: rid }).catch(() => {});
    const a = ass.find(x => x.id === assId);
    onSavedRemote?.({ startsAt, module: a?.module?.name_ar || '' }, publish);
  }

  async function save(publish: boolean) {
    setAsk(null);
    const m = missing();
    if (m) { setErr(m); return; }
    if (remote) return saveRemote(publish);
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc(profId ? 'mk_prof_request' : 'mk_admin_add', {
      p_assignment: assId, p_date: date, p_slot: slotId, p_room: roomId || null, p_notes: notes,
      ...(profId ? {} : { p_force: !!roomBusy }),
      p_kind: sessKind,
      p_groups: groupsPayload,
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    if (profId && data) callEdgeFunction('notify-session-request', { kind: 'makeup', id: data }).catch(() => {});
    onSaved(data as string, publish);
  }

  const sel = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white disabled:opacity-40';
  const lbl = 'block text-xs font-semibold text-gray-600 space-y-1';

  return (
    <div className="bg-white rounded-2xl border-2 border-[#1a3a6b]/20 shadow-sm p-5 space-y-3">
      <p className="font-bold text-gray-800 text-sm">برمجة حصة</p>
      <p className="text-xs text-gray-500">{profId ? 'يُرسل طلبك إلى رئيس القسم، ولا تُعتمد الحصة ولا يراها الطلبة قبل موافقته.' : 'تُسجَّل مقبولة مباشرة، ويراها الأستاذ في قائمة حصصه.'}</p>

      <div>
        <p className="text-xs font-semibold text-gray-600 mb-1.5">نوع الحصة المبرمجة</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {SESSION_KINDS.map(x => (
            <button key={x.k} type="button" onClick={() => setSessKind(x.k)}
              className={`rounded-xl py-2.5 text-sm font-bold border ${sessKind === x.k ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200'}`}>
              {x.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-[#1a3a6b] bg-[#1a3a6b]/5 rounded-lg px-3 py-2 mt-2">{SESSION_KINDS.find(x => x.k === sessKind)?.hint}</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className={lbl}><span>المستوى</span>
          <select value={levelId} onChange={e => setLevelId(e.target.value)} className={sel}>
            <option value="">اختر المستوى</option>
            {levels.map(l => <option key={l.id} value={l.id}>{l.name_ar}</option>)}
          </select>
        </label>
        <label className={lbl}><span>محاضرة أم أعمال موجهة</span>
          <select value={kind} onChange={e => setKind(e.target.value as any)} disabled={!levelId} className={sel}>
            <option value="">اختر</option>
            <option value="lecture">محاضرة</option>
            <option value="td">أعمال موجهة</option>
          </select>
        </label>
        {sessKind === 'تجمع' ? (
          <>
            <label className={`${lbl} sm:col-span-2`}><span>المقياس</span>
              <select value={gatherMod} onChange={e => setGatherMod(e.target.value)} disabled={!kind} className={sel}>
                <option value="">اختر</option>
                {gatherMods.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            {gatherMod && (
              <div className="sm:col-span-2">
                <p className="text-xs font-semibold text-gray-600 mb-1.5">{kind === 'lecture' ? 'المجموعات المعنية' : 'الأفواج المعنية'}</p>
                <div className="flex flex-wrap gap-2">
                  {gatherUnits.map(u => {
                    const on = gatherSel.includes(u.key);
                    return (
                      <button key={u.key} type="button"
                        onClick={() => setGatherSel(on ? gatherSel.filter(x => x !== u.key) : [...gatherSel, u.key])}
                        className={`px-3 py-2 rounded-xl text-sm font-semibold border ${on ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200'}`}>
                        {on ? '✓ ' : ''}{u.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
        {kind === 'td' ? (
          <label className={lbl}><span>الفوج</span>
            <select value={sec && grp ? `${sec}|${grp}` : ''} disabled={!kind} className={sel}
              onChange={e => { const [a, b] = e.target.value.split('|'); setSec(a || ''); setGrp(b || ''); setAssId(''); }}>
              <option value="">اختر</option>
              {tdGroups.map(x => <option key={`${x.sec}|${x.grp}`} value={`${x.sec}|${x.grp}`}>{x.label}</option>)}
            </select>
          </label>
        ) : (
          <label className={lbl}><span>المجموعة</span>
            <select value={sec} onChange={e => { setSec(e.target.value); setGrp(''); setAssId(''); }} disabled={!kind} className={sel}>
              <option value="">اختر</option>
              {secOpts.map(x => <option key={x} value={String(x)}>المجموعة {pad(x)}</option>)}
            </select>
          </label>
        )}
        <label className={`${lbl} sm:col-span-2`}><span>المقياس</span>
          <select value={assId} onChange={e => setAssId(e.target.value)} disabled={!groupReady} className={sel}>
            <option value="">{groupReady && !modOpts.length ? 'لا توجد مقاييس مسندة' : 'اختر'}</option>
            {modOpts.map(a => <option key={a.id} value={a.id}>{a.module?.name_ar}{profId ? '' : ` — ${profNames[a.professor_id] || ''}`}</option>)}
          </select>
        </label>
          </>
        )}
        <label className={lbl}><span>التاريخ</span>
          <input type="date" value={date} min={profId ? minProfDate() : todayStr()} onChange={e => setDate(e.target.value)} className={sel} />
        </label>
        {remote ? (
          <>
            <label className={lbl}><span>الساعة</span>
              <input type="time" value={rTime} onChange={e => setRTime(e.target.value)} className={sel} />
            </label>
            <label className={`${lbl} sm:col-span-2`}><span>رابط الحصة</span>
              <input type="url" dir="ltr" placeholder="https://..." value={rLink} onChange={e => setRLink(e.target.value)} className={sel} />
            </label>
          </>
        ) : (
          <>
        <label className={lbl}><span>الساعة</span>
          <select value={slotId} onChange={e => setSlotId(e.target.value)} disabled={!assId || !date || !busyLoaded} className={sel}>
            <option value="">{!assId ? 'اختر المقياس أولا' : !date ? 'اختر التاريخ أولا' : !busyLoaded ? 'جارٍ التحقق...'
              : slotChoices.length ? 'اختر' : profId && slotOpts.length ? 'لا يوجد وقت متاح في هذا اليوم: اختر يوما آخر' : 'لا توجد أوقات في هذا اليوم'}</option>
            {slotChoices.map(({ s, c }) => <option key={s.id} value={s.id}>{c ? '⚠ ' : ''}{s.start_time?.slice(0, 5)} – {s.end_time?.slice(0, 5)}{c ? ' — متعارض' : ''}</option>)}
          </select>
        </label>
        {profId && date && busyLoaded && slotOpts.length > slotChoices.length && slotChoices.length > 0 && (
          <p className="text-xs text-gray-500 self-end pb-2">تظهر فقط الأوقات التي لا يدرس فيها الطلبة ولا تدرّس فيها.</p>
        )}
        <label className={`${lbl} sm:col-span-2`}><span>{profId ? 'القاعة المقترحة (اختيارية)' : 'القاعة'}</span>
          <select value={roomId} onChange={e => { setRoomId(e.target.value); setForceOk(false); }} disabled={!date || !slotId || checking} className={sel}>
            <option value="">{checking ? 'جارٍ التحقق...' : !date || !slotId ? 'اختر التاريخ والساعة أولا'
              : profId ? `بلا قاعة: يحددها رئيس القسم (${freeRooms.length} شاغرة)` : `اختر (${freeRooms.length} شاغرة، ${busyRooms.length} مشغولة)`}</option>
            {freeRooms.length > 0 && (
              <optgroup label="شاغرة">
                {freeRooms.map(r => <option key={r.id} value={r.id}>{r.name}{r.capacity ? ` — ${r.capacity} مقعد` : ''}</option>)}
              </optgroup>
            )}
            {!profId && busyRooms.length > 0 && (
              <optgroup label="مشغولة (للتأكد يدويا)">
                {busyRooms.map(b => <option key={b.room.id} value={b.room.id}>⚠ {b.room.name} — {b.why}</option>)}
              </optgroup>
            )}
          </select>
        </label>
        {profId && date && slotId && !checking && (
          <p className="sm:col-span-2 text-xs text-[#1a3a6b] bg-[#1a3a6b]/5 rounded-lg px-3 py-2">
            {freeRooms.length ? 'القاعة التي تختارها اقتراح، وقد يغيّرها رئيس القسم عند الموافقة. يمكنك أيضا تركها له.' : 'لا توجد قاعة شاغرة في هذا التوقيت: أرسل الطلب دون قاعة، ويحددها رئيس القسم، أو اختر ساعة أخرى.'}
          </p>
        )}
        {roomBusy && !profId && (
          <div className="sm:col-span-2 bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
            <p className="text-sm text-amber-900"><b>تنبيه:</b> {roomBusy.room.name} مشغولة في هذا الوقت ({roomBusy.why}).</p>
            <label className="flex items-center gap-2 text-sm text-amber-900 font-semibold">
              <input type="checkbox" checked={forceOk} onChange={e => setForceOk(e.target.checked)} />
              تأكدت أن القاعة متاحة فعلا في هذا التاريخ (غياب الأستاذ، إلغاء الحصة...)
            </label>
          </div>
        )}
          </>
        )}
        {clash && (
          <div className="sm:col-span-2 bg-red-50 border border-red-300 rounded-xl p-3 space-y-2">
            <p className="text-sm text-red-800"><b>تعارض:</b> {clash.why} ({clash.start}–{clash.end}).</p>
            {profId
              ? <p className="text-xs text-red-700">اختر وقتا آخر.</p>
              : <label className="flex items-center gap-2 text-sm text-red-800 font-semibold">
                  <input type="checkbox" checked={clashOk} onChange={e => setClashOk(e.target.checked)} />
                  تأكدت أن الحصة الأخرى لن تُقدَّم في هذا التاريخ (غياب الأستاذ...)
                </label>}
          </div>
        )}
        {!remote && (
          <label className={`${lbl} sm:col-span-2`}><span>{profId ? 'ملاحظة لرئيس القسم (اختيارية)' : 'ملاحظة (اختيارية، تظهر للأستاذ)'}</span>
            <input value={notes} onChange={e => setNotes(e.target.value)} maxLength={300} className={sel} />
          </label>
        )}
      </div>

      {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}

      {ask ? (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
          <p className="text-sm text-amber-900 font-semibold">{profId ? 'تأكيد إرسال الطلب إلى رئيس القسم؟' : ask.publish ? 'تأكيد الحفظ والنشر في فيسبوك؟' : 'تأكيد الحفظ؟ تُعتمد الحصة مباشرة.'}</p>
          <p className="text-xs text-amber-900">{summary()}</p>
          <div className="flex gap-2">
            <button onClick={() => save(ask.publish)} disabled={busy}
              className="flex items-center gap-1.5 bg-green-600 text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} تأكيد
            </button>
            <button onClick={() => setAsk(null)} disabled={busy} className="px-4 py-2 rounded-xl text-sm text-gray-600">تعديل</button>
          </div>
        </div>
      ) : (
      <div className="flex gap-2 flex-wrap">
        <button onClick={() => askSave(false)} disabled={busy}
          className="flex items-center gap-1.5 bg-green-600 text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} {profId ? 'إرسال الطلب' : 'حفظ'}
        </button>
        {!profId && <button onClick={() => askSave(true)} disabled={busy}
          className="flex items-center gap-1.5 bg-[#1877F2] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
          حفظ ونشر في فيسبوك
        </button>}
        <button onClick={onCancel} disabled={busy} className="px-4 py-2 rounded-xl text-sm text-gray-500">إلغاء</button>
      </div>
      )}
    </div>
  );
}
