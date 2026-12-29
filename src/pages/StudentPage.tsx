import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { studentRpc, setStudentToken, getStudentToken, onStudentSessionExpired } from '../lib/studentRpc';
import StudentAbsences from './StudentAbsences';
import StudentExams from './StudentExams';
import StudentExclusions from './StudentExclusions';
import StudentMoodle from './StudentMoodle';
import StudentRepPanel, { useRep } from './StudentRepPanel';
import StudentThesis, { useThesis } from './StudentThesis';
import StudentDisciplinary, { useDisc } from './StudentDisciplinary';
import {
  BookOpen, Clock, MapPin, User, LogOut, AlertCircle,
  CheckCircle, XCircle, Upload, Send, ChevronDown, ChevronUp,
  Calendar, Users, FileText, Bell, UserX, KeyRound, Megaphone, ScrollText, Eye, EyeOff, Shield
} from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Student {
  id: string;
  mat_bac: string;
  annee_bac: number | null;
  mat_etudiant: string;
  sit_ins: string | null;
  specialite: string;
  phone: string;
  last_name: string;
  first_name: string;
  section: number | null;
  groupe: number | null;
}

interface ScheduleEntry {
  id: string;
  day: string;
  start_time: string;
  end_time: string;
  slot_number: number;
  module_name: string;
  professor_name: string;
  room_name: string;
  teaching_type: string; // 'lecture' | 'td'
  custom_module?: string;
  custom_professor?: string;
  remote?: boolean; // محاضرة عن بعد: بلا وقت ولا قاعة
}

interface GroupChangeRequest {
  id: string;
  current_section: number;
  current_groupe: number;
  requested_groupe: number;
  reason: string;
  status: string;
  created_at: string;
  dept_head_note?: string;
  admin_note?: string;
}

// ─── Day order ────────────────────────────────────────────────────────────────

const DAY_ORDER: Record<string, number> = {
  'السبت': 0, 'الأحد': 1, 'الاثنين': 2, 'الثلاثاء': 3,
  'الأربعاء': 4, 'الخميس': 5, 'الجمعة': 6,
  'saturday': 0, 'sunday': 1, 'monday': 2, 'tuesday': 3,
  'wednesday': 4, 'thursday': 5, 'friday': 6,
};

const TYPE_LABEL: Record<string, string> = {
  'محاضرة': 'محاضرة',
  'أعمال موجهة': 'أعمال موجهة',
  'أعمال تطبيقية': 'أعمال تطبيقية',
};

const TYPE_COLOR: Record<string, string> = {
  'محاضرة': 'bg-blue-50 text-blue-700 border-blue-200',
  'أعمال موجهة': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'أعمال تطبيقية': 'bg-purple-50 text-purple-700 border-purple-200',
};

// ─── Login Screen ─────────────────────────────────────────────────────────────

function LoginScreen({ onLogin }: { onLogin: (s: Student) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('يرجى إدخال اسم المستخدم وكلمة السر');
      return;
    }
    setLoading(true);
    setError('');
    const { data, error: err } = await supabase.rpc('student_login_moodle', {
      p_user: username.trim(), p_pw: password,
    });
    setLoading(false);
    const res: any = data;
    if (err || !res || res.status !== 'ok') {
      setError(res?.status === 'limited' ? 'محاولات كثيرة. أعد المحاولة بعد بضع دقائق.'
        : res?.status === 'not_allowed' ? 'تعذّر فتح فضائك. تواصل مع نيابة العمادة المكلفة بالبيداغوجيا.'
        : 'اسم المستخدم أو كلمة السر غير صحيحة');
      return;
    }
    const st = res.student as Student;
    if (!res.token) { setError('تعذّر فتح فضائك. أعد المحاولة.'); return; }
    setStudentToken(res.token);
    // تسجيل الدخول للإحصاء (لا يعطّل الدخول إن فشل)
    try { studentRpc('log_student_login', { }).then(() => {}, () => {}); } catch {}
    onLogin(st);
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4" dir="rtl"
      style={{ background: 'linear-gradient(135deg, #0a1628 0%, #0f2040 50%, #0a1628 100%)' }}>
      <div className="w-full max-w-sm">
        {/* Logo + Title — same as LoginPage */}
        <div className="text-center mb-8">
          <div className="w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-5"
            style={{ backgroundColor: '#c9a227' }}>
            <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l9-5-9-5-9 5 9 5z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0112 20.055a11.952 11.952 0 01-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-white mb-1">المنصة البيداغوجية</h1>
          <p style={{ color: '#c9a227' }} className="text-sm font-medium">كلية الحقوق والعلوم السياسية</p>
          <p className="text-white/50 text-xs mt-1">جامعة برج بوعريريج — الموسم الجامعي 2026/2027</p>
        </div>

        {/* Card */}
        <div className="rounded-2xl p-7 shadow-2xl" style={{ backgroundColor: 'rgba(255,255,255,0.07)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,0.1)' }}>
          <div className="flex items-center justify-center gap-2 mb-6">
            <BookOpen className="w-5 h-5" style={{ color: '#c9a227' }} />
            <h2 className="text-lg font-bold text-white">فضاء الطالب</h2>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm text-white/70 mb-1.5 text-right">اسم المستخدم (Moodle)</label>
              <input
                value={username}
                onChange={e => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                dir="ltr"
                className="w-full rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2"
                style={{ backgroundColor: 'rgba(255,255,255,0.92)', color: '#1a1a2e' }}
              />
            </div>
            <div>
              <label className="block text-sm text-white/70 mb-1.5 text-right">كلمة السر (Moodle)</label>
              <div className="relative">
                <input
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  dir="ltr"
                  className="w-full rounded-xl pl-12 pr-4 py-3 text-sm focus:outline-none focus:ring-2"
                  style={{ backgroundColor: 'rgba(255,255,255,0.92)', color: '#1a1a2e' }}
                />
                <button type="button" onClick={() => setShowPw(v => !v)}
                  aria-label={showPw ? 'إخفاء كلمة السر' : 'عرض كلمة السر'}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-2 text-gray-500">
                  {showPw ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-center justify-end gap-2 rounded-xl px-4 py-3 text-sm"
                style={{ backgroundColor: 'rgba(239,68,68,0.15)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.3)' }}>
                {error}
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl font-bold text-sm transition-all disabled:opacity-50 mt-2"
              style={{ backgroundColor: '#c9a227', color: '#fff' }}
            >
              {loading ? 'جارٍ التحقق...' : 'دخول'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-white/10 flex items-start justify-end gap-2">
            <p className="text-xs text-white/40 text-right leading-relaxed">
              ادخل باسم المستخدم وكلمة السر نفسيهما في Moodle.
              إن نسيتهما، تواصل مع{' '}
              <span style={{ color: '#c9a227' }}>نيابة العمادة المكلفة بالبيداغوجيا</span>
            </p>
            <BookOpen className="w-4 h-4 text-white/30 flex-shrink-0 mt-0.5" />
          </div>
        </div>

        <p className="text-center text-white/25 text-xs mt-6">
          تحت إشراف عميد الكلية الدكتور زاوي رفيق
        </p>
      </div>
    </div>
  );
}

// ─── Status Banner ────────────────────────────────────────────────────────────

function StatusBanner({ sit_ins }: { sit_ins: string | null }) {
  if (sit_ins === 'Validée') return null;
  if (sit_ins === 'Générée') return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
      <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
      <div>
        <p className="font-bold text-amber-800 text-sm">يرجى دفع حقوق التسجيل</p>
        <p className="text-amber-700 text-xs mt-0.5">لم يتم تفعيل حسابك بعد. توجّه إلى مصلحة المالية لإتمام عملية الدفع.</p>
      </div>
    </div>
  );
  return (
    <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
      <XCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
      <div>
        <p className="font-bold text-red-800 text-sm">يرجى التواصل مع إدارة الكلية</p>
        <p className="text-red-700 text-xs mt-0.5">وضعيتك تستوجب تسوية إدارية قبل تفعيل الحساب. اتصل بالأمانة.</p>
      </div>
    </div>
  );
}

// ─── Schedule Table ───────────────────────────────────────────────────────────

function ScheduleView({ schedule: all }: { schedule: ScheduleEntry[] }) {
  const schedule = all.filter(e => !e.remote);
  const remoteList = all.filter(e => e.remote);
  if (all.length === 0) {
    return (
      <div className="text-center py-12 text-gray-400">
        <Calendar className="w-10 h-10 mx-auto mb-3 opacity-40" />
        <p className="text-sm">لا يوجد توقيت مسجّل حالياً</p>
      </div>
    );
  }

  // Group by day
  const byDay: Record<string, ScheduleEntry[]> = {};
  for (const e of schedule) {
    if (!byDay[e.day]) byDay[e.day] = [];
    byDay[e.day].push(e);
  }
  const days = Object.keys(byDay).sort((a, b) => (DAY_ORDER[a.toLowerCase()] ?? 9) - (DAY_ORDER[b.toLowerCase()] ?? 9));

  return (
    <div className="space-y-4">
      {days.map(day => (
        <div key={day}>
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2 px-1">{day}</h3>
          <div className="space-y-2">
            {byDay[day]
              .sort((a, b) => a.start_time.localeCompare(b.start_time))
              .map(entry => {
                const modName = entry.custom_module || entry.module_name;
                const profName = entry.custom_professor || entry.professor_name;
                const typeKey = entry.teaching_type || '';
                return (
                  <div key={entry.id} className="bg-white border border-gray-100 rounded-xl p-4 flex items-start gap-4 shadow-sm">
                    {/* Time */}
                    <div className="text-center min-w-[60px]">
                      <p className="text-sm font-bold text-[#1a3a6b]">{entry.start_time?.slice(0, 5)}</p>
                      <p className="text-xs text-gray-400">{entry.end_time?.slice(0, 5)}</p>
                    </div>
                    {/* Divider */}
                    <div className="w-px bg-gray-100 self-stretch" />
                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <p className="font-semibold text-gray-800 text-sm">{modName}</p>
                        <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${TYPE_COLOR[typeKey] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                          {TYPE_LABEL[typeKey] || entry.teaching_type}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                        {profName && (
                          <span className="flex items-center gap-1 text-xs text-gray-500">
                            <User className="w-3 h-3" /> {profName}
                          </span>
                        )}
                        {entry.room_name && (
                          <span className="flex items-center gap-1 text-xs text-gray-500">
                            <MapPin className="w-3 h-3" /> {entry.room_name}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      ))}
      {remoteList.length > 0 && (
        <div>
          <h3 className="text-xs font-bold text-purple-700 uppercase tracking-wide mb-2 px-1">حصص عن بعد</h3>
          <div className="space-y-2">
            {remoteList.map(entry => (
              <div key={entry.id} className="bg-purple-50 border border-purple-200 rounded-xl p-4 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-800 text-sm">{entry.module_name}</p>
                  {entry.professor_name && (
                    <span className="flex items-center gap-1 text-xs text-gray-500 mt-1">
                      <User className="w-3 h-3" /> {entry.professor_name}
                    </span>
                  )}
                </div>
                <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium shrink-0">عن بعد</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── إشعار جلسة عن بعد (للطلبة المسجّلين فقط) ─────────────────────────────────

interface LiveSession { id: string; starts_at: string; link: string; module_name: string; professor_name: string; }

function RemoteLiveBanner({ student }: { student: Student }) {
  const [list, setList] = useState<LiveSession[]>([]);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let alive = true;
    async function load() {
      const { data, error } = await studentRpc('student_remote_sessions', { });
      if (alive && !error) setList((data as LiveSession[]) || []);
    }
    load();
    const t1 = setInterval(load, 60000);
    const t2 = setInterval(() => setNow(Date.now()), 30000);
    return () => { alive = false; clearInterval(t1); clearInterval(t2); };
  }, [student.mat_bac, student.annee_bac]);

  const visible = list.filter(s => new Date(s.starts_at).getTime() + 2 * 3600 * 1000 > now);
  if (visible.length === 0) return null;

  return (
    <div className="p-4 border-b border-gray-100 space-y-2">
      {visible.map(s => {
        const start = new Date(s.starts_at);
        const live = start.getTime() <= now;
        const day = start.toLocaleDateString('ar-DZ', { weekday: 'long', day: 'numeric', month: 'long' });
        const time = start.toLocaleTimeString('fr-DZ', { hour: '2-digit', minute: '2-digit', hour12: false });
        return (
          <div key={s.id} className="bg-purple-50 border border-purple-200 rounded-xl p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-purple-700">{live ? '🔴 محاضرة عن بعد جارية الآن' : '💻 محاضرة عن بعد'}</p>
                <p className="font-bold text-gray-800 text-sm mt-0.5">{s.module_name}</p>
                <p className="text-xs text-gray-500 mt-0.5">{s.professor_name ? `${s.professor_name} — ` : ''}{day} — {time}</p>
              </div>
              <a href={s.link} target="_blank" rel="noopener noreferrer"
                className="shrink-0 bg-purple-600 hover:bg-purple-700 text-white rounded-lg px-4 py-2 text-xs font-bold">انضمام</a>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── الحصص المبرمجة القادمة (تعويضية، إضافية، تجمع) — مؤقتا في فضاء الطالب ──────

function UpcomingSessions({ levelId, section, groupe }: { levelId: string; section: number; groupe: number }) {
  const [list, setList] = useState<any[]>([]);
  useEffect(() => {
    const d = new Date(), e = new Date(); e.setDate(e.getDate() + 7);
    const f = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    supabase.rpc('tt_week_sessions', { p_level: levelId, p_section: section, p_group: groupe, p_from: f(d), p_to: f(e) })
      .then(({ data }) => setList(((data as any)?.makeup) || []));
  }, [levelId, section, groupe]);
  if (!list.length) return null;
  const LBL: Record<string, string> = { 'تعويضية': 'حصة تعويضية', 'إضافية': 'حصة إضافية', 'تجمع': 'تجمع' };
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 space-y-2">
      <p className="text-sm font-bold text-amber-900">حصص مبرمجة خلال الأيام القادمة</p>
      {list.map((m: any) => (
        <div key={m.id} className="bg-white rounded-lg px-3 py-2 border border-amber-100">
          <p className="text-[11px] font-black text-amber-700">{LBL[m.kind] || m.kind}</p>
          <p className="font-bold text-gray-800 text-sm">{m.module}</p>
          <p className="text-xs text-gray-500">
            {new Date(m.date + 'T12:00:00').toLocaleDateString('ar-DZ', { weekday: 'long', day: 'numeric', month: 'long' })} — {m.start_time}–{m.end_time}
            {m.room ? ` — ${m.room}` : ''}{m.prof ? ` — أ. ${m.prof}` : ''}
          </p>
        </div>
      ))}
    </div>
  );
}

// ─── Group Change Request ─────────────────────────────────────────────────────

function GroupChangePanel({ student, onSuccess }: { student: Student; onSuccess: () => void }) {
  const [open, setOpen] = useState(false);
  const [requestedGroupe, setRequestedGroupe] = useState('');
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState('');
  const [requests, setRequests] = useState<GroupChangeRequest[]>([]);
  const [availableGroupes, setAvailableGroupes] = useState<number[]>([]);
  const [groupsPerSection, setGroupsPerSection] = useState<number>(5);

  useEffect(() => { loadRequests(); loadAvailableGroupes(); }, []);

  async function loadAvailableGroupes() {
    if (!student.section) return;

    // 1. جلب level_id
    const { data: levelData } = await supabase
      .from('levels')
      .select('id')
      .eq('name_ar', student.specialite)
      .maybeSingle();

    if (levelData) {
      // 2. جلب عدد الأفواج من level_semesters
      const { data: semData } = await supabase
        .from('level_semesters')
        .select('num_sections, num_groups')
        .eq('level_id', levelData.id)
        .limit(1)
        .maybeSingle();

      if (semData?.num_sections && semData?.num_groups) {
        // الأفواج تُرقَّم 1..N عالمياً: 4 مجموعات × 5 أفواج = 20 فوج
        const total = semData.num_sections * semData.num_groups;
        const all = Array.from({ length: total }, (_, i) => i + 1);
        setGroupsPerSection(semData.num_groups);
        setAvailableGroupes(all.filter(g => g !== student.groupe));
        return;
      }
    }

    // fallback: الأفواج الموجودة في جدول students على مستوى التخصص كله
    const { data } = await studentRpc('student_group_list', { });
    if (Array.isArray(data)) {
      const unique = [...new Set((data as number[]))].sort((a, b) => a - b);
      setAvailableGroupes(unique.filter(g => g !== student.groupe));
    }
  }

  async function loadRequests() {
    const { data } = await studentRpc('student_requests_list', { });
    if (Array.isArray(data)) setRequests(data as GroupChangeRequest[]);
  }

  // الطالب قدّم طلباً من قبل (مهما كانت حالته)
  const hasExistingRequest = requests.length > 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!requestedGroupe || !reason.trim()) {
      setMsg('يرجى تحديد الفوج المطلوب وكتابة المبرر');
      return;
    }
    setSubmitting(true);
    setMsg('');

    let attachmentUrl: string | null = null;
    if (file) {
      const ext = file.name.split('.').pop();
      const path = `group-requests/${student.id}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('attachments').upload(path, file);
      if (!upErr) {
        const { data: urlData } = supabase.storage.from('attachments').getPublicUrl(path);
        attachmentUrl = urlData.publicUrl;
      }
    }

    const { error } = await studentRpc('student_request_submit', { p_requested: Number(requestedGroupe),
      p_reason: reason.trim(),
      p_attachment: attachmentUrl,
    });

    setSubmitting(false);
    if (error) {
      setMsg('حدث خطأ أثناء الإرسال: ' + error.message);
    } else {
      setMsg('✓ تم إرسال طلبك بنجاح');
      setRequestedGroupe('');
      setReason('');
      setFile(null);
      setOpen(false);
      loadRequests();
      onSuccess();
    }
  }

  const statusLabel: Record<string, { label: string; color: string }> = {
    pending:  { label: 'قيد المراجعة', color: 'bg-yellow-50 text-yellow-700' },
    approved: { label: 'مقبول',        color: 'bg-green-50 text-green-700' },
    rejected: { label: 'مرفوض',        color: 'bg-red-50 text-red-600' },
  };

  return (
    <div className="space-y-4">
      {/* الطلبات السابقة */}
      {requests.length > 0 && (
        <div className="space-y-3">
          {requests.map(r => {
            const st = statusLabel[r.status] || { label: r.status, color: 'bg-gray-50 text-gray-600' };
            return (
              <div key={r.id} className="bg-white border border-gray-100 rounded-xl p-4 shadow-sm">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-sm font-medium text-gray-700">
                    طلب تغيير من الفوج {r.current_groupe} إلى الفوج {r.requested_groupe}
                  </p>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${st.color}`}>{st.label}</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">{r.reason}</p>
                {r.dept_head_note && <p className="text-xs text-blue-600 mt-1">ملاحظة رئيس القسم: {r.dept_head_note}</p>}
                <p className="text-xs text-gray-400 mt-1">{new Date(r.created_at).toLocaleDateString('ar-DZ')}</p>
              </div>
            );
          })}
        </div>
      )}

      {/* زر الطلب الجديد — يظهر فقط إذا لم يسبق له الطلب */}
      {student.sit_ins === 'Validée' && !hasExistingRequest && (
        <>
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            <span className="text-red-500 text-lg">🔒</span>
            <p className="text-sm text-red-700 font-medium">انتهى أجل تغيير الأفواج</p>
          </div>

        </>
      )}
    </div>
  );
}

// ─── Main Student Page ────────────────────────────────────────────────────────

export default function StudentPage() {
  const [student, setStudent] = useState<Student | null>(() => {
    try {
      const saved = sessionStorage.getItem('student_session');
      return saved && getStudentToken() ? JSON.parse(saved) : null;   // بلا رمز جلسة: دخول جديد
    } catch { return null; }
  });
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [levelId, setLevelId] = useState('');
  const [activeTab, setActiveTab] = useState<'schedule' | 'info' | 'requests' | 'absences' | 'moodle' | 'rep' | 'thesis' | 'disc' | 'exams'>('schedule');
  const [examsPublished, setExamsPublished] = useState(false);
  const rep = useRep(student);
  const thesis = useThesis(student);
  const disc = useDisc(student);

  function handleLogin(s: Student) {
    try { sessionStorage.setItem('student_session', JSON.stringify(s)); } catch {}
    setStudent(s);
  }

  function handleLogout() {
    try { sessionStorage.removeItem('student_session'); } catch {}
    setStudentToken(null);
    setStudent(null);
  }

  // انتهاء الجلسة (12 ساعة) أو رمز غير صالح: رجوع إلى شاشة الدخول
  useEffect(() => {
    onStudentSessionExpired(() => {
      try { sessionStorage.removeItem('student_session'); } catch {}
      setStudentToken(null);
      setStudent(null);
    });
    return () => onStudentSessionExpired(null);
  }, []);

  useEffect(() => {
    if (student) loadSchedule();
  }, [student]);

  // امتحانات السداسي: تظهر البطاقة فقط بعد نشر البرنامج
  useEffect(() => {
    if (!student) return;
    studentRpc('student_exam_info', {}).then(({ data }) => {
      if (data?.published) { setExamsPublished(true); setActiveTab(t => (t === 'schedule' ? 'exams' : t)); }
    }, () => {});
  }, [student]);

  async function loadSchedule() {
    if (!student) return;
    setLoadingSchedule(true);

    // 1. Find level_id from specialite
    const { data: levelData } = await supabase
      .from('levels')
      .select('id')
      .eq('name_ar', student.specialite)
      .maybeSingle();

    console.log('level found:', levelData, 'for specialite:', student.specialite);
    if (!levelData) { setLoadingSchedule(false); return; }
    const levelId = levelData.id;
    setLevelId(levelId);

    // 2. Find assignments for this student's section/group
    const { data: assignmentsData } = await supabase
      .from('assignments')
      .select('id, teaching_type, module_id, professor_id, section_number, group_number')
      .eq('level_id', levelId)
      .in('status', ['نهائي', 'مؤقت'])
      .or(
        `and(teaching_type.eq.محاضرة,section_number.eq.${student.section ?? 0}),` +
        `and(teaching_type.neq.محاضرة,section_number.eq.${student.section ?? 0},group_number.eq.${student.groupe ?? 0})`
      );

    console.log('assignments found:', assignmentsData?.length, assignmentsData);
    if (!assignmentsData || assignmentsData.length === 0) { setLoadingSchedule(false); return; }

    const assignmentIds = assignmentsData.map(a => a.id);

    // 3. Get schedules for these assignments
    const { data: schedData } = await supabase
      .from('schedules')
      .select(`
        id,
        custom_module,
        custom_professor,
        assignment_id,
        time_slots (id, day, start_time, end_time, slot_number),
        rooms (name)
      `)
      .in('assignment_id', assignmentIds)
      .eq('academic_year', '2026-2027')
      .eq('semester', 1);

    console.log('schedules found:', schedData?.length, schedData);
    if (!schedData) { setLoadingSchedule(false); return; }

    // 4. Get modules and professors
    const modIds = [...new Set(assignmentsData.map(a => a.module_id).filter(Boolean))];
    const profIds = [...new Set(assignmentsData.map(a => a.professor_id).filter(Boolean))];

    const [{ data: modsData }, { data: profsData }] = await Promise.all([
      supabase.from('modules').select('id, name_ar').in('id', modIds),
      supabase.from('professors').select('id, last_name, first_name').in('id', profIds),
    ]);

    const modMap = Object.fromEntries((modsData || []).map(m => [m.id, m.name_ar]));
    const profMap = Object.fromEntries((profsData || []).map(p => [p.id, `${p.last_name} ${p.first_name}`]));
    const assignMap = Object.fromEntries(assignmentsData.map(a => [a.id, a]));

    const entries: ScheduleEntry[] = schedData.map((s: any) => {
      const asgn = assignMap[s.assignment_id];
      const ts = Array.isArray(s.time_slots) ? s.time_slots[0] : s.time_slots;
      const room = Array.isArray(s.rooms) ? s.rooms[0] : s.rooms;
      return {
        id: s.id,
        day: ts?.day || '',
        start_time: ts?.start_time || '',
        end_time: ts?.end_time || '',
        slot_number: ts?.slot_number || 0,
        module_name: modMap[asgn?.module_id] || '',
        professor_name: profMap[asgn?.professor_id] || '',
        room_name: room?.name || '',
        teaching_type: asgn?.teaching_type || '',
        custom_module: s.custom_module || '',
        custom_professor: s.custom_professor || '',
        remote: !ts,
      };
    }).filter(e => e.day || e.remote);

    setSchedule(entries);
    setLoadingSchedule(false);
  }

  if (!student) return <LoginScreen onLogin={handleLogin} />;

  const isActive = student.sit_ins === 'Validée';

  const tabs = [
    { key: 'schedule', label: 'التوقيت', icon: Clock },
    { key: 'info', label: 'معلوماتي', icon: User },
    { key: 'requests', label: 'طلباتي', icon: FileText },
    { key: 'absences', label: 'غياباتي', icon: UserX },
    { key: 'moodle', label: 'حساباتي', icon: KeyRound },
  ] as const;

  return (
    <div className="min-h-screen bg-gray-50" dir="rtl">
      {/* Header */}
      <div className="text-white px-4 pt-6 pb-16" style={{ background: 'linear-gradient(135deg, #0a1628 0%, #0f2040 50%, #0a1628 100%)' }}>
        <div className="max-w-2xl mx-auto">
          {/* Platform title */}
          <div className="flex items-center justify-center gap-2 mb-5 pb-4 border-b border-white/10">
            <span className="text-xs text-white/40">فضاء الطالب</span>
            <span className="text-white/20">|</span>
            <span className="text-sm font-bold" style={{ color: '#c9a227' }}>المنصة البيداغوجية</span>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-white/60 text-xs mb-0.5">مرحباً،</p>
              <h1 className="text-xl font-bold">{student.last_name} {student.first_name}</h1>
              <p className="text-white/70 text-sm mt-0.5">{student.specialite}</p>
            </div>
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 px-3 py-2 rounded-xl text-xs transition-colors"
            >
              <LogOut className="w-4 h-4" />
              خروج
            </button>
          </div>

          {/* Info chips */}
          <div className="flex flex-wrap gap-2 mt-4">
            {student.section && (
              <span className="bg-white/15 px-3 py-1 rounded-full text-xs font-medium">
                المجموعة {student.section}
              </span>
            )}
            {student.groupe && (
              <span className="bg-white/15 px-3 py-1 rounded-full text-xs font-medium">
                الفوج {student.groupe}
              </span>
            )}
            {student.sit_ins && (
              <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                student.sit_ins === 'Validée' ? 'bg-green-400/20 text-green-200' :
                student.sit_ins === 'Générée' ? 'bg-amber-400/20 text-amber-200' :
                'bg-red-400/20 text-red-200'
              }`}>
                {student.sit_ins === 'Validée' ? 'مسجّل' : student.sit_ins === 'Générée' ? 'معلّق' : 'غير مسجّل'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Content card */}
      <div className="max-w-2xl mx-auto px-4 -mt-10">
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          {/* Status banner */}
          {student.sit_ins !== 'Validée' && (
            <div className="p-4 border-b border-gray-100">
              <StatusBanner sit_ins={student.sit_ins} />
            </div>
          )}

          {student.sit_ins === 'Validée' && <StudentExclusions student={student} />}

          {student.sit_ins === 'Validée' && <RemoteLiveBanner student={student} />}

          {/* ممثل الفوج */}
          {rep.data && (
            <button onClick={() => setActiveTab(activeTab === 'rep' ? 'schedule' : 'rep')}
              className="w-full flex items-center gap-3 px-4 py-3 border-b border-gray-100 text-right"
              style={{ background: activeTab === 'rep' ? '#fdf8e8' : '#fffdf5' }}>
              <Megaphone className="w-5 h-5 shrink-0" style={{ color: '#c9a227' }} />
              <span className="flex-1 text-sm font-bold text-gray-800">
                {rep.data.role === 'ممثل' ? 'ممثل الفوج' : 'نائب ممثل الفوج'}
                <span className="block text-xs font-normal text-gray-500 mt-0.5">
                  {!rep.data.phone ? 'سجّل رقم هاتفك (إلزامي)' : rep.pending > 0 ? `${rep.pending} حصة تنتظر تأكيدك` : 'لا توجد حصص تنتظر تأكيدك'}
                </span>
              </span>
              {rep.pending > 0 && <span className="min-w-[24px] h-6 px-1.5 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center">{rep.pending}</span>}
              <span className="text-xs font-semibold text-[#1a3a6b]">{activeTab === 'rep' ? 'إغلاق' : 'افتح'}</span>
            </button>
          )}

          {/* الترشح للمجالس التأديبية (يظهر حين تفتحه الإدارة) — بطاقة بارزة في الأعلى */}
          {disc.visible && (() => {
            const done = (disc.data.nominations || []).length > 0;
            const dl = disc.data.deadline ? new Date(disc.data.deadline + 'T12:00:00').toLocaleDateString('ar-DZ', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
            return (
              <div className="p-3 border-b border-gray-100">
                <button onClick={() => setActiveTab(activeTab === 'disc' ? 'schedule' : 'disc')}
                  className="w-full text-right rounded-2xl p-4 flex items-center gap-3 shadow-md"
                  style={{ background: done ? 'linear-gradient(135deg,#166534,#15803d)' : 'linear-gradient(135deg,#0F2942,#1a3a6b)' }}>
                  <span className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0" style={{ background: '#c9a227' }}>
                    <Shield className="w-6 h-6 text-white" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-white font-bold text-base">الترشح لعضوية المجالس التأديبية</span>
                    <span className="block text-white/80 text-xs mt-1">
                      {done ? 'ترشحك مسجّل — اضغط لعرضه' : disc.data.open ? `مفتوح حتى ${dl}` : 'انتهى أجل الترشح'}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold" style={{ background: '#c9a227', color: '#fff' }}>
                    {activeTab === 'disc' ? 'إغلاق' : done ? 'عرض' : 'ترشّح الآن'}
                  </span>
                </button>
              </div>
            );
          })()}

          {/* امتحانات السداسي (تظهر بعد نشر البرنامج من الإدارة) */}
          {examsPublished && (
            <button onClick={() => setActiveTab(activeTab === 'exams' ? 'schedule' : 'exams')}
              className="w-full flex items-center gap-3 px-4 py-3 border-b border-gray-100 text-right"
              style={{ background: activeTab === 'exams' ? '#fdf3f3' : '#fffafa' }}>
              <Calendar className="w-5 h-5 shrink-0 text-red-700" />
              <span className="flex-1 text-sm font-bold text-gray-800">
                امتحاناتي — السداسي الأول
                <span className="block text-xs font-normal text-gray-500 mt-0.5">القاعة وبرنامج الامتحانات</span>
              </span>
              <span className="text-xs font-semibold text-[#1a3a6b]">{activeTab === 'exams' ? 'إغلاق' : 'افتح'}</span>
            </button>
          )}

          {/* مذكرة التخرج (تظهر حين يشغّلها المشرف العام) */}
          {thesis.visible && (
            <button onClick={() => setActiveTab(activeTab === 'thesis' ? 'schedule' : 'thesis')}
              className="w-full flex items-center gap-3 px-4 py-3 border-b border-gray-100 text-right"
              style={{ background: activeTab === 'thesis' ? '#eef3fb' : '#f8fafd' }}>
              <ScrollText className="w-5 h-5 shrink-0 text-[#1a3a6b]" />
              <span className="flex-1 text-sm font-bold text-gray-800">
                مذكرة التخرج
                <span className="block text-xs font-normal text-gray-500 mt-0.5">
                  {thesis.data.project ? `مشروع ${thesis.data.project.code}` : thesis.data.team?.won ? 'تم تسجيل مذكرتك' : thesis.data.team?.sent ? 'تابع طلباتك' : 'كوّن فريقك واختر العناوين'}
                </span>
              </span>
              <span className="text-xs font-semibold text-[#1a3a6b]">{activeTab === 'thesis' ? 'إغلاق' : 'افتح'}</span>
            </button>
          )}

          {/* Tabs */}
          <div className="flex border-b border-gray-100">
            {tabs.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 py-3.5 text-xs sm:text-sm font-medium transition-colors border-b-2 ${
                  activeTab === key
                    ? 'border-[#1a3a6b] text-[#1a3a6b]'
                    : 'border-transparent text-gray-400 hover:text-gray-600'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="p-4">
            {activeTab === 'schedule' && (
              loadingSchedule ? (
                <div className="text-center py-12 text-gray-400">
                  <Clock className="w-8 h-8 mx-auto mb-3 animate-pulse opacity-40" />
                  <p className="text-sm">جارٍ تحميل التوقيت...</p>
                </div>
              ) : (
                <>
                  {levelId && student.section ? <UpcomingSessions levelId={levelId} section={student.section} groupe={student.groupe ?? 0} /> : null}
                  <ScheduleView schedule={schedule} />
                </>
              )
            )}

            {activeTab === 'info' && (
              <div className="space-y-3">
                {/* Name banner */}
                <div className="rounded-2xl overflow-hidden" style={{ background: 'linear-gradient(135deg, #0a1628 0%, #1a3a6b 100%)' }}>
                  <div className="p-5">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-12 h-12 rounded-full flex items-center justify-center text-xl font-bold shrink-0"
                        style={{ background: '#c9a227', color: '#0a1628' }}>
                        {student.last_name?.[0] || '؟'}
                      </div>
                      <div>
                        <p className="text-white font-bold text-lg leading-tight">{student.last_name} {student.first_name}</p>
                        <p className="text-white/50 text-xs mt-0.5">{student.mat_etudiant || student.mat_bac}</p>
                      </div>
                    </div>
                    {/* Specialite + section/groupe */}
                    <div className="bg-white/10 rounded-xl p-3">
                      <p className="text-white/60 text-[10px] uppercase tracking-wider mb-1">التخصص</p>
                      <p className="text-white font-semibold text-sm">{student.specialite}</p>
                      <div className="flex gap-2 mt-2">
                        {student.section && (
                          <span className="bg-white/15 text-white/80 px-2.5 py-0.5 rounded-full text-xs">
                            مجموعة {student.section}
                          </span>
                        )}
                        {student.groupe && (
                          <span className="bg-white/15 text-white/80 px-2.5 py-0.5 rounded-full text-xs">
                            فوج {student.groupe}
                          </span>
                        )}
                        {student.sit_ins && (
                          <span className={`px-2.5 py-0.5 rounded-full text-xs ${
                            student.sit_ins === 'Validée' ? 'bg-green-400/25 text-green-200' :
                            student.sit_ins === 'Générée' ? 'bg-amber-400/25 text-amber-200' :
                            'bg-red-400/25 text-red-200'
                          }`}>{student.sit_ins === 'Validée' ? 'مسجّل' : student.sit_ins === 'Générée' ? 'معلّق' : 'غير مسجّل'}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Info grid — 2 columns */}
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'رقم البكالوريا', value: student.mat_bac },
                    { label: 'سنة البكالوريا', value: student.annee_bac?.toString() ?? '—' },
                    { label: 'رقم التسجيل', value: student.mat_etudiant || '—' },
                    { label: 'الهاتف', value: student.phone || '—' },
                  ].map(({ label, value }) => (
                    <div key={label} className="bg-gray-50 rounded-xl p-3">
                      <p className="text-[10px] text-gray-400 mb-1">{label}</p>
                      <p className="text-sm font-bold text-gray-800 truncate">{value}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'requests' && (
              <GroupChangePanel student={student} onSuccess={loadSchedule} />
            )}

            {activeTab === 'absences' && (
              <StudentAbsences student={student} />
            )}

            {activeTab === 'moodle' && (
              <StudentMoodle student={student} />
            )}

            {activeTab === 'disc' && disc.visible && (
              <StudentDisciplinary student={student} data={disc.data} onChanged={disc.reload} />
            )}

            {activeTab === 'exams' && examsPublished && <StudentExams student={student} />}

            {activeTab === 'thesis' && thesis.visible && (
              <StudentThesis student={student} data={thesis.data} onChanged={thesis.reload} />
            )}

            {activeTab === 'rep' && rep.data && (
              <StudentRepPanel student={student} data={rep.data} onChanged={rep.reload} />
            )}
          </div>
        </div>
      </div>

      <div className="h-8" />
    </div>
  );
}
