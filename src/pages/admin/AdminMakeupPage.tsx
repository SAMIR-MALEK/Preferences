import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { CalendarDays, MapPin, CheckCircle, XCircle, Clock, ChevronDown, ChevronUp, Plus } from 'lucide-react';
import MakeupFbModal from './MakeupFbModal';
import AddMakeupForm from './AddMakeupForm';
import RemoteFbList from './RemoteFbList';

const ACADEMIC_YEAR = '2026-2027';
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

export default function AdminMakeupPage() {
  const { user } = useAuth();
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  // المراجعة: القاعة (يختارها رئيس القسم أو يغيّرها) والتأكيد قبل القرار
  const [rvRoom, setRvRoom] = useState('');
  const [rvFree, setRvFree] = useState<any[]>([]);
  const [rvBusy, setRvBusy] = useState<{ room: any; why: string }[]>([]);
  const [rvForce, setRvForce] = useState(false);
  const [rvClash, setRvClash] = useState<{ start: string; end: string; why: string } | null>(null);
  const [rvClashOk, setRvClashOk] = useState(false);
  const [rvChecking, setRvChecking] = useState(false);
  const [rvAsk, setRvAsk] = useState<{ action: 'approved' | 'rejected'; publish: boolean } | null>(null);
  const [rvErr, setRvErr] = useState('');

  const isDeptHead = user?.admin?.role === 'dept_head';
  const department = user?.admin?.department; // 'عام' | 'خاص'
  // النشر في فيسبوك والإضافة المباشرة: رئيسا القسمين (والمشرف العام)
  const canFb = !user?.admin?.readOnly && ((isDeptHead && (department === 'عام' || department === 'خاص')) || user?.admin?.role === 'super_admin');
  const [fbReq, setFbReq] = useState<any>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [remoteKey, setRemoteKey] = useState(0);
  const [remoteOpen, setRemoteOpen] = useState<{ startsAt: string; module: string } | null>(null);

  useEffect(() => { load(); }, []);

  async function load(): Promise<any[]> {
    setLoading(true);

    // جلب الطلبات مع العلاقات المباشرة فقط
    const { data: raw } = await supabase
      .from('makeup_requests')
      .select(`
        id, status, requested_date, notes, created_at, reviewed_at,
        assignment_id, fb_post_id, created_by_admin, kind, group_list, room_id, time_slot_id,
        time_slot:time_slots ( day, start_time, end_time ),
        room:rooms ( name, code, capacity ),
        professor:professors ( last_name, first_name )
      `)
      .eq('academic_year', ACADEMIC_YEAR)
      .order('created_at', { ascending: false });

    if (!raw || raw.length === 0) { setRequests([]); setLoading(false); return []; }

    // جلب بيانات الـ assignments بشكل منفصل لتجنب خطأ TypeScript
    const assignmentIds = [...new Set(raw.map((r: any) => r.assignment_id).filter(Boolean))];
    const { data: assignmentsRaw } = await supabase
      .from('assignments')
      .select(`
        id, teaching_type, section_number, group_number,
        module:modules ( name_ar ),
        level:levels ( name_ar, code, department )
      `)
      .in('id', assignmentIds);

    const assignMap: Record<string, any> = {};
    for (const a of (assignmentsRaw as any[]) || []) {
      assignMap[a.id] = {
        ...a,
        module: Array.isArray(a.module) ? a.module[0] : a.module,
        level:  Array.isArray(a.level)  ? a.level[0]  : a.level,
      };
    }

    let list: any[] = (raw as any[]).map(r => ({
      ...r,
      time_slot:  Array.isArray(r.time_slot)  ? r.time_slot[0]  : r.time_slot,
      room:       Array.isArray(r.room)        ? r.room[0]       : r.room,
      professor:  Array.isArray(r.professor)   ? r.professor[0]  : r.professor,
      assignment: assignMap[r.assignment_id] || null,
    }));

    // رئيس القسم يرى فقط مقاييس قسمه
    if (isDeptHead && department) {
      list = list.filter(r => r.assignment?.level?.department === department);
    }

    setRequests(list);
    setLoading(false);
    return list;
  }

  // فتح المراجعة: القاعات الشاغرة والمشغولة في تاريخ الحصة وساعتها
  async function openReview(req: any) {
    setOpenNoteId(req.id); setNotes(''); setRvAsk(null); setRvErr(''); setRvForce(false);
    setRvRoom(''); setRvFree([]); setRvBusy([]); setRvChecking(true); setRvClash(null); setRvClashOk(false);
    // تعارض مع وقت الطلبة أو الأستاذ
    const { data: bt } = await supabase.rpc('sess_busy', {
      p_assignment: req.assignment_id, p_groups: req.kind === 'تجمع' ? req.group_list : null,
      p_date: req.requested_date, p_exclude: req.id,
    });
    const st = String(req.time_slot?.start_time || '').slice(0, 5), en = String(req.time_slot?.end_time || '').slice(0, 5);
    setRvClash(((bt as any[]) || []).find(b => st && en && b.start < en && st < b.end) || null);
    const { data: rooms } = await supabase.from('rooms').select('id, name, code, capacity').eq('is_active', true).order('name');
    const { data: ts } = await supabase.from('time_slots').select('id, day, start_time, end_time');
    const norm = (d: any) => String(d || '').trim().replace('إ', 'ا').toLowerCase();
    const cur = (ts || []).find((x: any) => x.id === req.time_slot_id);
    const sameIds = cur ? (ts || []).filter((x: any) => norm(x.day) === norm(cur.day) && x.start_time === cur.start_time && x.end_time === cur.end_time).map((x: any) => x.id) : [req.time_slot_id];
    const { data: b1 } = await supabase.from('makeup_requests')
      .select('id, room_id, status, assignment:assignments ( module:modules ( name_ar ) )')
      .in('time_slot_id', sameIds).eq('requested_date', req.requested_date).in('status', ['pending', 'approved']).neq('id', req.id);
    const { data: b2 } = await supabase.from('schedules')
      .select('room_id, custom_module, assignment:assignments ( module:modules ( name_ar ) )')
      .in('time_slot_id', sameIds).eq('academic_year', ACADEMIC_YEAR);
    const one = (x: any) => (Array.isArray(x) ? x[0] : x);
    const why = new Map<string, string>();
    for (const b of (b2 as any[]) || []) {
      const m = b.custom_module || one(one(b.assignment)?.module)?.name_ar || '';
      why.set(b.room_id, `حصة في التوقيت${m ? `: ${m}` : ''}`);
    }
    for (const b of (b1 as any[]) || []) {
      const m = one(one(b.assignment)?.module)?.name_ar || '';
      why.set(b.room_id, `${b.status === 'pending' ? 'طلب آخر قيد المراجعة' : 'حصة مبرمجة'}${m ? `: ${m}` : ''}`);
    }
    const all = (rooms as any[]) || [];
    setRvFree(all.filter(r => !why.has(r.id)));
    setRvBusy(all.filter(r => why.has(r.id)).map(r => ({ room: r, why: why.get(r.id)! })));
    setRvRoom(req.room_id || '');
    setRvChecking(false);
  }

  async function review(req: any, action: 'approved' | 'rejected', publish = false) {
    const id = req.id;
    setReviewingId(id); setRvErr('');
    const roomBusy = rvBusy.some(b => b.room.id === rvRoom);
    const { error } = await supabase.rpc('mk_review', {
      p_id: id, p_ok: action === 'approved', p_room: action === 'approved' ? rvRoom || null : null,
      p_note: notes.trim() || null, p_force: action === 'approved' && roomBusy && rvForce,
    });
    setReviewingId(null); setRvAsk(null);
    if (error) { setRvErr(error.message); return; }
    setNotes('');
    setOpenNoteId(null);
    const list = await load();
    if (publish) setFbReq(list.find((r: any) => r.id === id) || null);
  }

  function askReview(action: 'approved' | 'rejected', publish = false) {
    setRvErr('');
    if (action === 'approved') {
      if (!rvRoom) { setRvErr('اختر القاعة قبل الموافقة'); return; }
      if (rvClash && !rvClashOk) { setRvErr('الوقت متعارض مع حصة أخرى: أكّد أنها لن تُقدَّم، أو ارفض الطلب'); return; }
      if (rvBusy.some(b => b.room.id === rvRoom) && !rvForce) { setRvErr('القاعة مشغولة: اختر قاعة شاغرة أو أكّد أنها متاحة فعلا'); return; }
    }
    setRvAsk({ action, publish });
  }

  const filtered = filter === 'all' ? requests : requests.filter(r => r.status === filter);
  const counts = {
    pending:  requests.filter(r => r.status === 'pending').length,
    approved: requests.filter(r => r.status === 'approved').length,
    rejected: requests.filter(r => r.status === 'rejected').length,
    all:      requests.length,
  };

  if (loading) return (
    <div className="flex items-center justify-center min-h-[300px]" dir="rtl">
      <div className="w-8 h-8 border-4 border-[#1a3a6b] border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="space-y-5 animate-fade-in" dir="rtl">

      {/* هيدر */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display font-bold text-gray-900 text-xl">برمجة الحصص</h2>
          <p className="text-gray-500 text-sm">
            {isDeptHead ? `قسم القانون ${department}` : 'جميع الأقسام'} — {ACADEMIC_YEAR}
          </p>
        </div>
        {canFb && !showAdd && (
          <button onClick={() => setShowAdd(true)}
            className="flex items-center gap-1.5 bg-[#1a3a6b] text-white px-4 py-2 rounded-xl text-sm font-bold">
            <Plus className="w-4 h-4" /> برمجة حصة
          </button>
        )}
      </div>

      {showAdd && (
        <AddMakeupForm department={isDeptHead ? (department ?? null) : null} onCancel={() => setShowAdd(false)}
          onSaved={async (id, publish) => {
            setShowAdd(false); setFilter('approved');
            const list = await load();
            if (publish) setFbReq(list.find((r: any) => r.id === id) || null);
          }}
          onSavedRemote={(match, publish) => {
            setShowAdd(false);
            setRemoteOpen(publish ? match : null);
            setRemoteKey(k => k + 1);
          }} />
      )}

      {fbReq && <MakeupFbModal req={fbReq} onClose={() => setFbReq(null)} onDone={async () => { setFbReq(null); await load(); }} />}

      {/* بانر */}
      <div className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] rounded-2xl p-5 text-white">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {(['pending', 'approved', 'rejected', 'all'] as const).map(s => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`text-center rounded-xl p-3 transition-all ${
                filter === s ? 'bg-white/20 ring-2 ring-white/40' : 'bg-white/5 hover:bg-white/10'
              }`}>
              <p className="text-2xl font-display font-bold">{counts[s]}</p>
              <p className="text-xs text-gray-300 mt-0.5">
                {s === 'pending' ? 'قيد المراجعة'
                  : s === 'approved' ? 'مقبولة'
                  : s === 'rejected' ? 'مرفوضة'
                  : 'الكل'}
              </p>
            </button>
          ))}
        </div>
      </div>

      {/* القائمة */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-5 py-10 text-center text-gray-400 text-sm">
          لا توجد طلبات
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(req => {
            const st = STATUS_AR[req.status] || { label: req.status, color: 'bg-gray-100 text-gray-500' };
            const isOpen = openNoteId === req.id;
            return (
              <div key={req.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      {/* رأس البطاقة */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${st.color}`}>{st.label}</span>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${req.kind === 'تجمع' ? 'bg-purple-100 text-purple-700' : req.kind === 'إضافية' ? 'bg-teal-100 text-teal-700' : 'bg-amber-50 text-amber-700'}`}>
                          {req.kind === 'تجمع' ? 'تجمع' : req.kind === 'إضافية' ? 'حصة إضافية' : 'حصة تعويضية'}
                        </span>
                        <span className="text-xs text-gray-400">{new Date(req.created_at).toLocaleDateString('ar-DZ')}</span>
                        <span className="text-xs text-gray-300">|</span>
                        <span className="text-xs font-semibold text-[#1a3a6b]">
                          {req.professor?.last_name} {req.professor?.first_name}
                        </span>
                        {req.created_by_admin && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">أضافها رئيس القسم</span>}
                        {req.fb_post_id && (
                          <a href={`https://www.facebook.com/${req.fb_post_id}`} target="_blank" rel="noreferrer"
                            className="text-[11px] px-2 py-0.5 rounded-full bg-[#1877F2]/10 text-[#1877F2] font-bold">منشور على فيسبوك ✓</a>
                        )}
                      </div>

                      {/* المقياس */}
                      <p className="font-semibold text-gray-800 text-sm">
                        {req.assignment?.level?.name_ar} — {req.assignment?.module?.name_ar}
                        <span className="text-gray-400 font-normal mr-1 text-xs">
                          ({req.assignment?.teaching_type})
                          {req.kind === 'تجمع' && Array.isArray(req.group_list)
                            ? ' ' + req.group_list.map((g: any) => g.group != null ? `ف${g.group}` : `م${g.section}`).join('، ')
                            : req.assignment?.teaching_type === 'أعمال موجهة'
                              ? ` ف${req.assignment?.group_number}`
                              : ` م${req.assignment?.section_number}`}
                        </span>
                      </p>

                      {/* التفاصيل */}
                      <div className="flex items-center gap-4 text-xs text-gray-500 flex-wrap">
                        <span className="flex items-center gap-1">
                          <CalendarDays className="w-3 h-3" />
                          {req.requested_date} — {DAYS_AR[req.time_slot?.day] || req.time_slot?.day}
                          {' '}{req.time_slot?.start_time?.slice(0,5)}–{req.time_slot?.end_time?.slice(0,5)}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {req.room
                            ? `${req.room.name}${req.room.code ? ` (${req.room.code})` : ''}${req.room.capacity ? ` — ${req.room.capacity} مقعد` : ''}${req.status === 'pending' ? ' (اقتراح الأستاذ)' : ''}`
                            : 'لم يقترح الأستاذ قاعة'}
                        </span>
                      </div>

                      {/* ملاحظة موجودة */}
                      {req.notes && (
                        <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2 whitespace-pre-line">
                          ملاحظة: {req.notes}
                        </p>
                      )}
                    </div>

                    {/* أزرار */}
                    {req.status === 'approved' && !req.fb_post_id && canFb && (
                      <button onClick={() => setFbReq(req)}
                        className="flex items-center gap-1.5 text-xs font-bold text-white bg-[#1877F2] hover:opacity-90 px-3 py-1.5 rounded-lg flex-shrink-0">
                        <span className="font-black">f</span> نشر في فيسبوك
                      </button>
                    )}
                    {req.status === 'pending' && (
                      <button
                        onClick={() => (isOpen ? setOpenNoteId(null) : openReview(req))}
                        className="flex items-center gap-1 text-xs text-[#1a3a6b] bg-[#1a3a6b]/10 hover:bg-[#1a3a6b]/20 px-3 py-1.5 rounded-lg transition-colors flex-shrink-0">
                        {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        مراجعة
                      </button>
                    )}
                  </div>

                  {/* منطقة المراجعة */}
                  {req.status === 'pending' && isOpen && (
                    <div className="mt-4 border-t border-gray-100 pt-4 space-y-3">
                        <label className="block text-xs font-semibold text-gray-600 space-y-1">
                          <span>القاعة {req.room_id ? '(اقترحها الأستاذ، ويمكنك تغييرها)' : '(لم يقترح الأستاذ قاعة: اخترها)'}</span>
                          <select value={rvRoom} onChange={e => { setRvRoom(e.target.value); setRvForce(false); setRvAsk(null); }} disabled={rvChecking}
                            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white disabled:opacity-40">
                            <option value="">{rvChecking ? 'جارٍ التحقق...' : `اختر (${rvFree.length} شاغرة)`}</option>
                            {rvFree.length > 0 && (
                              <optgroup label="شاغرة">
                                {rvFree.map(r => <option key={r.id} value={r.id}>{r.name}{r.capacity ? ` — ${r.capacity} مقعد` : ''}{r.id === req.room_id ? ' ← اقتراح الأستاذ' : ''}</option>)}
                              </optgroup>
                            )}
                            {rvBusy.length > 0 && (
                              <optgroup label="مشغولة (للتأكد يدويا)">
                                {rvBusy.map(b => <option key={b.room.id} value={b.room.id}>⚠ {b.room.name} — {b.why}</option>)}
                              </optgroup>
                            )}
                          </select>
                        </label>
                      {rvBusy.find(b => b.room.id === rvRoom) && (
                        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
                          <p className="text-sm text-amber-900"><b>تنبيه:</b> القاعة مشغولة في هذا الوقت ({rvBusy.find(b => b.room.id === rvRoom)?.why}).</p>
                          <label className="flex items-center gap-2 text-sm text-amber-900 font-semibold">
                            <input type="checkbox" checked={rvForce} onChange={e => { setRvForce(e.target.checked); setRvAsk(null); }} />
                            تأكدت أن القاعة متاحة فعلا في هذا التاريخ
                          </label>
                        </div>
                      )}
                      {rvClash && (
                        <div className="bg-red-50 border border-red-300 rounded-xl p-3 space-y-2">
                          <p className="text-sm text-red-800"><b>تعارض:</b> {rvClash.why} ({rvClash.start}–{rvClash.end}).</p>
                          <label className="flex items-center gap-2 text-sm text-red-800 font-semibold">
                            <input type="checkbox" checked={rvClashOk} onChange={e => { setRvClashOk(e.target.checked); setRvAsk(null); }} />
                            تأكدت أن الحصة الأخرى لن تُقدَّم في هذا التاريخ
                          </label>
                        </div>
                      )}
                      <textarea
                        value={notes}
                        onChange={e => setNotes(e.target.value)}
                        placeholder="ملاحظة اختيارية (ستظهر للأستاذ)"
                        rows={2}
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm resize-none focus:outline-none focus:border-[#1a3a6b]"
                      />
                      {rvErr && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{rvErr}</p>}
                      {rvAsk ? (
                        <div className={`rounded-xl p-3 space-y-2 border ${rvAsk.action === 'approved' ? 'bg-green-50 border-green-300' : 'bg-red-50 border-red-300'}`}>
                          <p className="text-sm font-semibold text-gray-800">
                            {rvAsk.action === 'approved'
                              ? `تأكيد الموافقة${rvAsk.publish ? ' والنشر في فيسبوك' : ''}؟ الحصة في ${[...rvFree, ...rvBusy.map(b => b.room)].find(r => r.id === rvRoom)?.name || ''}، وتظهر للطلبة في التوقيت.`
                              : 'تأكيد رفض الطلب؟ يراه الأستاذ مرفوضا في قائمة طلباته.'}
                          </p>
                          <div className="flex gap-2">
                            <button onClick={() => review(req, rvAsk.action, rvAsk.publish)} disabled={reviewingId === req.id}
                              className={`text-white px-5 py-2 rounded-xl text-xs font-bold disabled:opacity-50 ${rvAsk.action === 'approved' ? 'bg-green-600' : 'bg-red-500'}`}>
                              تأكيد
                            </button>
                            <button onClick={() => setRvAsk(null)} className="text-xs text-gray-500 px-3 py-2">تراجع</button>
                          </div>
                        </div>
                      ) : (
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          onClick={() => askReview('approved')}
                          disabled={reviewingId === req.id || rvChecking}
                          className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors">
                          <CheckCircle className="w-3.5 h-3.5" />
                          موافقة
                        </button>
                        {canFb && (
                          <button
                            onClick={() => askReview('approved', true)}
                            disabled={reviewingId === req.id || rvChecking}
                            className="flex items-center gap-1.5 bg-[#1877F2] hover:opacity-90 disabled:opacity-50 text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors">
                            <CheckCircle className="w-3.5 h-3.5" />
                            موافقة ونشر في فيسبوك
                          </button>
                        )}
                        <button
                          onClick={() => askReview('rejected')}
                          disabled={reviewingId === req.id}
                          className="flex items-center gap-1.5 bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors">
                          <XCircle className="w-3.5 h-3.5" />
                          رفض
                        </button>
                        <button
                          onClick={() => { setOpenNoteId(null); setNotes(''); }}
                          className="text-xs text-gray-400 hover:text-gray-600 px-3 py-2 transition-colors">
                          إلغاء
                        </button>
                      </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!user?.admin?.readOnly && <RemoteFbList key={remoteKey} canFb={canFb} openMatch={remoteOpen} />}
    </div>
  );
}
