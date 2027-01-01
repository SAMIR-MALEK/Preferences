import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import AddMakeupForm from '../admin/AddMakeupForm';
import {
  BookOpen, Clock, MapPin, CalendarDays, CheckCircle,
  AlertCircle, XCircle, Trash2, ChevronDown, ChevronUp
} from 'lucide-react';
import { ctx } from '../../lib/academicContext';

const DAYS_AR: Record<string, string> = {
  sunday: 'الأحد', monday: 'الاثنين', tuesday: 'الثلاثاء',
  wednesday: 'الأربعاء', thursday: 'الخميس', friday: 'الجمعة', saturday: 'السبت',
};
const TYPE_AR: Record<string, string> = { lecture: 'محاضرة', td: 'أعمال موجهة' };
const STATUS_AR: Record<string, { label: string; color: string }> = {
  pending:   { label: 'قيد المراجعة', color: 'bg-amber-100 text-amber-700' },
  approved:  { label: 'مقبول',        color: 'bg-green-100 text-green-700' },
  rejected:  { label: 'مرفوض',        color: 'bg-red-100 text-red-700'   },
  cancelled: { label: 'ملغى',         color: 'bg-gray-100 text-gray-500'  },
};

export default function MakeupRequest() {
  const { user } = useAuth();
  const [professor, setProfessor] = useState<any>(null);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [timeSlots, setTimeSlots] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [myRequests, setMyRequests] = useState<any[]>([]);

  // form state
  const [assignmentId, setAssignmentId] = useState('');
  const [date, setDate] = useState('');
  const [slotId, setSlotId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [freeRooms, setFreeRooms] = useState<any[]>([]);
  const [checkingRooms, setCheckingRooms] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [remotes, setRemotes] = useState<any[]>([]);
  const [rmConfirm, setRmConfirm] = useState<string | null>(null);
  const [mkConfirm, setMkConfirm] = useState<string | null>(null);
  async function loadRemotes() {
    const { data } = await supabase.rpc('rs_prof_list');
    setRemotes((data as any[]) || []);
  }
  async function cancelRemote(id: string) {
    await supabase.rpc('remote_session_status', { p_id: id, p_status: 'cancelled' });
    setRmConfirm(null);
    await loadRemotes();
  }

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    // بيانات الأستاذ
    const { data: prof } = await supabase
      .from('professors')
      .select('id, last_name, first_name')
      .eq('user_id', user?.id)
      .maybeSingle();
    setProfessor(prof);

    if (!prof?.id) { setLoading(false); return; }

    // مقاييس الأستاذ هذا الموسم
    const { data: ass } = await supabase
      .from('assignments')
      .select(`
        id, teaching_type, section_number, group_number, semester,
        module:modules ( id, name_ar, has_lectures, has_td ),
        level:levels ( id, name_ar, code )
      `)
      .eq('professor_id', prof.id)
      .eq('academic_year', ctx.year).eq('semester', ctx.sem)
      .in('status', ['مؤقت', 'نهائي']);
    setAssignments(ass || []);

    // time_slots النشطة
    const { data: ts } = await supabase
      .from('time_slots')
      .select('id, day, start_time, end_time, slot_number, level_id')
      .eq('is_active', true)
      .order('day').order('start_time');
    setTimeSlots(ts || []);

    // القاعات النشطة
    const { data: rm } = await supabase
      .from('rooms')
      .select('id, name, code, capacity, type')
      .eq('is_active', true)
      .order('name');
    setRooms(rm || []);

    // طلبات الأستاذ
    await loadMyRequests(prof.id);
    await loadRemotes();
    setLoading(false);
  }

  async function loadMyRequests(profId: string) {
    const { data } = await supabase
      .from('makeup_requests')
      .select(`
        id, status, requested_date, notes, created_at, created_by_admin, kind,
        time_slot:time_slots ( day, start_time, end_time ),
        room:rooms ( name, code ),
        assignment:assignments (
          teaching_type, section_number, group_number,
          module:modules ( name_ar ),
          level:levels ( name_ar, code )
        )
      `)
      .eq('professor_id', profId)
      .eq('academic_year', ctx.year)
      .order('created_at', { ascending: false });
    setMyRequests(data || []);
  }

  // حساب أدنى تاريخ مسموح (48 ساعة من الآن)
  const minDate = (() => {
    const d = new Date();
    d.setHours(d.getHours() + 48);
    return d.toISOString().slice(0, 10);
  })();

  // جلب القاعات الفارغة عند تغيير التاريخ أو الـ slot
  useEffect(() => {
    if (!date || !slotId) { setFreeRooms([]); setRoomId(''); return; }
    fetchFreeRooms();
  }, [date, slotId]);

  async function fetchFreeRooms() {
    setCheckingRooms(true);
    setRoomId('');
    // القاعات المشغولة في هذا الـ slot وهذا التاريخ
    const { data: busy } = await supabase
      .from('makeup_requests')
      .select('room_id')
      .eq('time_slot_id', slotId)
      .eq('requested_date', date)
      .in('status', ['pending', 'approved']);

    // أيضاً القاعات في schedules الرسمي لهذا الـ slot
    const { data: scheduled } = await supabase
      .from('schedules')
      .select('room_id')
      .eq('time_slot_id', slotId)
      .eq('academic_year', ctx.year);

    const busyIds = new Set([
      ...(busy || []).map((b: any) => b.room_id),
      ...(scheduled || []).map((s: any) => s.room_id),
    ]);

    setFreeRooms(rooms.filter(r => !busyIds.has(r.id)));
    setCheckingRooms(false);
  }

  async function handleSubmit() {
    if (!assignmentId || !date || !slotId || !roomId) {
      setError('يرجى تعبئة جميع الحقول.');
      return;
    }
    setSubmitting(true);
    setError(null);

    const { error: err } = await supabase.from('makeup_requests').insert({
      professor_id: professor.id,
      assignment_id: assignmentId,
      time_slot_id: slotId,
      room_id: roomId,
      requested_date: date,
      academic_year: ctx.year,
    });

    if (err) {
      setError('حدث خطأ أثناء الإرسال، يرجى المحاولة مجدداً.');
    } else {
      setSuccess(true);
      setAssignmentId(''); setDate(''); setSlotId(''); setRoomId('');
      setFreeRooms([]);
      setShowForm(false);
      await loadMyRequests(professor.id);
      setTimeout(() => setSuccess(false), 4000);
    }
    setSubmitting(false);
  }

  async function cancelRequest(id: string) {
    await supabase
      .from('makeup_requests')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('status', 'pending');
    await loadMyRequests(professor.id);
  }

  // time_slots — مصفاة حسب يوم الأسبوع المطابق للتاريخ المختار
  const selectedAss = assignments.find(a => a.id === assignmentId);
  const DAYS_EN = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  const selectedDayAr = date ? DAYS_EN[new Date(date).getDay()] : null;
  const filteredSlots = selectedAss && selectedDayAr
    ? timeSlots.filter(ts => ts.day === selectedDayAr)
    : [];

  if (loading) return (
    <div className="flex items-center justify-center min-h-[300px]" dir="rtl">
      <div className="w-8 h-8 border-4 border-[#1a3a6b] border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-5" dir="rtl">

      {/* هيدر */}
      <div className="bg-[#1a3a6b] rounded-2xl px-6 py-5 text-white">
        <div className="flex items-center gap-3 mb-1">
          <CalendarDays className="w-5 h-5 text-blue-200" />
          <h1 className="text-base font-bold">برمجة حصة</h1>
        </div>
        <p className="text-xs text-gray-300">السنة الجامعية {ctx.year}</p>
      </div>

      {/* نجاح */}
      {success && (
        <div className="bg-green-50 border border-green-200 rounded-xl px-5 py-3 text-green-700 text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4 flex-shrink-0" />
          تم إرسال طلبك بنجاح، في انتظار موافقة رئيس القسم.
        </div>
      )}

      {/* زر فتح النموذج */}
      <button
        onClick={() => setShowForm(v => !v)}
        className="w-full flex items-center justify-between bg-white border-2 border-[#1a3a6b]/20 hover:border-[#1a3a6b] rounded-xl px-5 py-4 text-sm font-bold text-[#1a3a6b] transition-all">
        <span>+ برمجة حصة: تعويضية، إضافية، تجمع، أو عن بعد</span>
        {showForm ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>

      {/* النموذج: الأنواع الأربعة على مقاييس الأستاذ، وكلها تنتظر موافقة رئيس القسم */}
      {showForm && professor?.id && (
        <AddMakeupForm department={null} profId={professor.id}
          onCancel={() => setShowForm(false)}
          onSaved={async () => { setShowForm(false); setSuccess(true); await loadMyRequests(professor.id); setTimeout(() => setSuccess(false), 4000); }}
          onSavedRemote={async () => { setShowForm(false); setSuccess(true); await loadRemotes(); setTimeout(() => setSuccess(false), 4000); }} />
      )}

      {/* حصصي عن بعد */}
      {remotes.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100"><h2 className="font-bold text-gray-800 text-sm">حصصي عن بعد</h2></div>
          <div className="divide-y divide-gray-50">
            {remotes.map(r => {
              const st: Record<string, [string, string]> = {
                pending: ['قيد المراجعة', 'bg-amber-100 text-amber-700'], scheduled: ['مقبولة', 'bg-green-100 text-green-700'],
                rejected: ['مرفوضة', 'bg-red-100 text-red-700'], cancelled: ['ملغاة', 'bg-gray-100 text-gray-500'], done: ['تمّت', 'bg-blue-100 text-blue-700'],
              };
              const [lab, col] = st[r.status] || [r.status, 'bg-gray-100 text-gray-500'];
              const lec = r.teaching_type === 'محاضرة' || r.teaching_type === 'lecture';
              return (
                <div key={r.id} className="px-5 py-3 flex items-start gap-3 flex-wrap">
                  <div className="flex-1 min-w-0 space-y-1">
                    <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${col}`}>{lab}</span>
                    <p className="font-medium text-gray-800 text-sm">{r.level} — {r.module} <span className="text-gray-400 text-xs">{lec ? `م${r.section_number}` : `ف${r.group_number}`}</span></p>
                    <p className="text-xs text-gray-500">{new Date(r.starts_at).toLocaleString('ar-DZ', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</p>
                    <a href={r.link} target="_blank" rel="noopener noreferrer" dir="ltr" className="block text-xs text-blue-600 underline break-all text-left">{r.link}</a>
                  </div>
                  {r.status === 'pending' && (rmConfirm === r.id
                    ? <span className="flex items-center gap-2 text-xs"><button onClick={() => cancelRemote(r.id)} className="text-red-600 font-bold">تأكيد الإلغاء</button><button onClick={() => setRmConfirm(null)} className="text-gray-500">لا</button></span>
                    : <button onClick={() => setRmConfirm(r.id)} className="flex items-center gap-1 text-xs text-red-500 bg-red-50 px-3 py-1.5 rounded-lg"><Trash2 className="w-3 h-3" />إلغاء</button>)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* طلباتي السابقة */}
      {myRequests.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="font-bold text-gray-800 text-sm">طلباتي</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {myRequests.map(req => {
              const st = STATUS_AR[req.status] || { label: req.status, color: 'bg-gray-100 text-gray-500' };
              return (
                <div key={req.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${st.color}`}>{st.label}</span>
                        <span className="text-xs text-gray-400">{new Date(req.created_at).toLocaleDateString('ar-DZ')}</span>
                        {req.created_by_admin && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">أضافتها الإدارة</span>}
                        {req.kind && req.kind !== 'تعويضية' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-bold">{req.kind === 'تجمع' ? 'تجمع' : 'حصة إضافية'}</span>}
                      </div>
                      <p className="font-medium text-gray-800 text-sm">
                        {req.assignment?.level?.name_ar} — {req.assignment?.module?.name_ar}
                        <span className="text-gray-400 font-normal mr-1 text-xs">
                          ({req.assignment?.teaching_type})
                          {req.assignment?.teaching_type === 'أعمال موجهة'
                            ? ` ف${req.assignment?.group_number}`
                            : ` م${req.assignment?.section_number}`}
                        </span>
                      </p>
                      <div className="flex items-center gap-3 text-xs text-gray-500 flex-wrap">
                        <span className="flex items-center gap-1">
                          <CalendarDays className="w-3 h-3" />
                          {req.requested_date} — {DAYS_AR[req.time_slot?.day] || req.time_slot?.day}
                          {' '}{req.time_slot?.start_time?.slice(0,5)}–{req.time_slot?.end_time?.slice(0,5)}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {req.room ? `${req.room.name}${req.room.code ? ` (${req.room.code})` : ''}` : 'القاعة يحددها رئيس القسم'}
                        </span>
                      </div>
                      {req.notes && (
                        <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2 mt-1 whitespace-pre-line">
                          ملاحظات: {req.notes}
                        </p>
                      )}
                    </div>
                    {req.status === 'pending' && (mkConfirm === req.id
                      ? <span className="flex items-center gap-2 text-xs"><button onClick={() => { setMkConfirm(null); cancelRequest(req.id); }} className="text-red-600 font-bold">تأكيد إلغاء الطلب</button><button onClick={() => setMkConfirm(null)} className="text-gray-500">لا</button></span>
                      : <button
                        onClick={() => setMkConfirm(req.id)}
                        className="flex items-center gap-1 text-xs text-red-500 hover:text-red-700 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg transition-colors flex-shrink-0">
                        <Trash2 className="w-3 h-3" />
                        إلغاء
                      </button>)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

    </div>
  );
}
