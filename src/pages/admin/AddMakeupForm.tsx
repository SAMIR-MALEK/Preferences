import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Loader2, AlertCircle } from 'lucide-react';

// رئيس القسم يضيف حصة تعويضية مقبولة مباشرة (مقاييس قسمه فقط)

const YEAR = '2026-2027';
const pad = (n: any) => (n == null ? '' : String(n).padStart(2, '0'));
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export default function AddMakeupForm({ department, onCancel, onSaved }: {
  department: string | null;   // null = كل الأقسام (المشرف العام)
  onCancel: () => void;
  onSaved: (id: string, publish: boolean) => void;
}) {
  const [levels, setLevels] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [levelId, setLevelId] = useState('');
  const [ass, setAss] = useState<any[]>([]);
  const [profNames, setProfNames] = useState<Record<string, string>>({});
  const [slots, setSlots] = useState<any[]>([]);
  const [assId, setAssId] = useState('');
  const [date, setDate] = useState('');
  const [slotId, setSlotId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [freeRooms, setFreeRooms] = useState<any[]>([]);
  const [checking, setChecking] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      let q = supabase.from('levels').select('id, name_ar, department, display_order').eq('is_active', true).order('display_order');
      if (department) q = q.eq('department', department);
      const { data: lv } = await q;
      setLevels(lv || []);
      const { data: rm } = await supabase.from('rooms').select('id, name, code, capacity').eq('is_active', true).order('name');
      setRooms(rm || []);
    })();
  }, [department]);

  // مقاييس المستوى وأوقاته
  useEffect(() => {
    setAss([]); setAssId(''); setSlots([]); setSlotId('');
    if (!levelId) return;
    (async () => {
      const { data: a } = await supabase.from('assignments')
        .select('id, teaching_type, section_number, group_number, professor_id, module:modules ( name_ar )')
        .eq('academic_year', YEAR).eq('level_id', levelId).in('status', ['مؤقت', 'نهائي'])
        .not('professor_id', 'is', null);
      const list = (a || []).map((x: any) => ({ ...x, module: Array.isArray(x.module) ? x.module[0] : x.module }));
      setAss(list);
      const ids = [...new Set(list.map((x: any) => x.professor_id))];
      if (ids.length) {
        const { data: pr } = await supabase.from('professors').select('id, last_name, first_name').in('id', ids);
        setProfNames(Object.fromEntries((pr || []).map((p: any) => [p.id, `${p.last_name} ${p.first_name}`])));
      }
      const { data: ts } = await supabase.from('time_slots').select('id, day, start_time, end_time, slot_number, level_id')
        .eq('academic_year', YEAR).eq('is_active', true).eq('level_id', levelId).order('start_time');
      setSlots(ts || []);
    })();
  }, [levelId]);

  // ترتيب المقاييس: المقياس ثم النوع ثم المجموعة والفوج
  const assSorted = useMemo(() => [...ass].sort((x, y) =>
    (x.module?.name_ar || '').localeCompare(y.module?.name_ar || '', 'ar') || String(x.teaching_type).localeCompare(String(y.teaching_type))
    || (x.section_number - y.section_number) || ((x.group_number ?? 0) - (y.group_number ?? 0))), [ass]);

  // الأوقات: أوقات المستوى في يوم التاريخ المختار (الأيام محفوظة بالعربية أو بالإنجليزية)
  const slotOpts = useMemo(() => {
    if (!date) return [];
    const i = new Date(date + 'T12:00:00').getDay();
    const names = [['الأحد', 'sunday'], ['الاثنين', 'monday'], ['الثلاثاء', 'tuesday'], ['الأربعاء', 'wednesday'],
      ['الخميس', 'thursday'], ['الجمعة', 'friday'], ['السبت', 'saturday']][i];
    return slots.filter(s => names.includes(String(s.day || '').replace('إ', 'ا').toLowerCase()));
  }, [slots, date]);
  useEffect(() => { setSlotId(''); }, [date]);

  // القاعات الشاغرة
  useEffect(() => {
    setRoomId(''); setFreeRooms([]);
    if (!date || !slotId) return;
    (async () => {
      setChecking(true);
      const { data: busy1 } = await supabase.from('makeup_requests').select('room_id')
        .eq('time_slot_id', slotId).eq('requested_date', date).in('status', ['pending', 'approved']);
      const { data: busy2 } = await supabase.from('schedules').select('room_id')
        .eq('time_slot_id', slotId).eq('academic_year', YEAR);
      const taken = new Set([...(busy1 || []), ...(busy2 || [])].map((b: any) => b.room_id));
      setFreeRooms(rooms.filter(r => !taken.has(r.id)));
      setChecking(false);
    })();
  }, [date, slotId, rooms]);

  async function save(publish: boolean) {
    if (!assId || !date || !slotId || !roomId) { setErr('أكمل كل الخانات'); return; }
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('mk_admin_add', {
      p_assignment: assId, p_date: date, p_slot: slotId, p_room: roomId, p_notes: notes,
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onSaved(data as string, publish);
  }

  const sel = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white disabled:opacity-40';
  const lbl = 'block text-xs font-semibold text-gray-600 space-y-1';

  return (
    <div className="bg-white rounded-2xl border-2 border-[#1a3a6b]/20 shadow-sm p-5 space-y-3">
      <p className="font-bold text-gray-800 text-sm">إضافة حصة تعويضية</p>
      <p className="text-xs text-gray-500">تُسجَّل مقبولة مباشرة، ويراها الأستاذ في قائمة حصصه التعويضية.</p>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className={lbl}><span>المستوى</span>
          <select value={levelId} onChange={e => setLevelId(e.target.value)} className={sel}>
            <option value="">اختر المستوى</option>
            {levels.map(l => <option key={l.id} value={l.id}>{l.name_ar}</option>)}
          </select>
        </label>
        <label className={lbl}><span>المقياس والفوج</span>
          <select value={assId} onChange={e => setAssId(e.target.value)} disabled={!levelId} className={sel}>
            <option value="">اختر</option>
            {assSorted.map(a => {
              const lecture = a.teaching_type === 'محاضرة' || a.teaching_type === 'lecture';
              return <option key={a.id} value={a.id}>
                {a.module?.name_ar} — {lecture ? `محاضرة م${pad(a.section_number)}` : `أ.م م${pad(a.section_number)} ف${pad(a.group_number)}`} — {profNames[a.professor_id] || ''}
              </option>;
            })}
          </select>
        </label>
        <label className={lbl}><span>التاريخ</span>
          <input type="date" value={date} min={todayStr()} onChange={e => setDate(e.target.value)} className={sel} />
        </label>
        <label className={lbl}><span>الساعة</span>
          <select value={slotId} onChange={e => setSlotId(e.target.value)} disabled={!levelId || !date} className={sel}>
            <option value="">{!date ? 'اختر التاريخ أولا' : slotOpts.length ? 'اختر' : 'لا توجد أوقات في هذا اليوم'}</option>
            {slotOpts.map(s => <option key={s.id} value={s.id}>{s.start_time?.slice(0, 5)} – {s.end_time?.slice(0, 5)}</option>)}
          </select>
        </label>
        <label className={`${lbl} sm:col-span-2`}><span>القاعة (الشاغرة فقط)</span>
          <select value={roomId} onChange={e => setRoomId(e.target.value)} disabled={!date || !slotId || checking} className={sel}>
            <option value="">{checking ? 'جارٍ التحقق...' : !date || !slotId ? 'اختر التاريخ والساعة أولا' : `اختر (${freeRooms.length} شاغرة)`}</option>
            {freeRooms.map(r => <option key={r.id} value={r.id}>{r.name}{r.capacity ? ` — ${r.capacity} مقعد` : ''}</option>)}
          </select>
        </label>
        <label className={`${lbl} sm:col-span-2`}><span>ملاحظة (اختيارية، تظهر للأستاذ)</span>
          <input value={notes} onChange={e => setNotes(e.target.value)} maxLength={300} className={sel} />
        </label>
      </div>

      {err && <p className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{err}</p>}

      <div className="flex gap-2 flex-wrap">
        <button onClick={() => save(false)} disabled={busy}
          className="flex items-center gap-1.5 bg-green-600 text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} حفظ
        </button>
        <button onClick={() => save(true)} disabled={busy}
          className="flex items-center gap-1.5 bg-[#1877F2] text-white px-5 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
          حفظ ونشر في فيسبوك
        </button>
        <button onClick={onCancel} disabled={busy} className="px-4 py-2 rounded-xl text-sm text-gray-500">إلغاء</button>
      </div>
    </div>
  );
}
