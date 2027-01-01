import RemoteSessionsPanel from '../../components/RemoteSessionsPanel';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import AssignmentResults from './AssignmentResults';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import CommitteeMeetingCard from '../../components/CommitteeMeetingCard';
import { ThesisTitle, isEnglishThesis } from '../../components/ThesisTitle';
import { toArabicNum, toArabicFixed } from '../../lib/utils';
import { Search, Home, User, Clock, FileText, Award, Download, Printer, Lock, Unlock, Shield, GraduationCap, CheckCircle, BookOpen, Users, LogOut, Bell, ChevronRight, ScrollText, Plus, Trash2, Edit2, Send, X, AlertCircle, ChevronDown, ArrowUp, ArrowDown } from 'lucide-react';
import WishesFormPage from './WishesFormPage';
import ProfessorProfilePage from './ProfessorProfilePage';
import DisciplinaryNomination from './DisciplinaryNomination';
import ProfessorNotices from './ProfessorNotices';
import MakeupRequest from './MakeupRequest';
import AttendancePanel from './AttendancePanel';
import AmirAbdelkaderTab from './AmirAbdelkaderTab';
import AmirAbdelkaderReviewTab from './AmirAbdelkaderReviewTab';
import TutoratCandidacy from './TutoratCandidacy';
import ProfChecksMine from './ProfChecksMine';
import TutoratReview, { type TutMode } from './TutoratReview';
import CommitteeTitles from './CommitteeTitles';
import FieldOpinionTab from './FieldOpinionTab';
import FieldOpinionsView, { FO_DEADLINE_LABEL } from '../../components/FieldOpinionsView';
import ThesisRequests from './ThesisRequests';
import ProfSupervisionTab, { type SupItem } from './ProfSupervisionTab';
import VacChoiceTab from './VacChoiceTab';
import ProfAppealsTab from './ProfAppealsTab';
import {
  TUT_TITLE, tutRpc,
} from '../../lib/tutorat';
import { roleTitle } from '../../lib/roles';
import type { Wish } from '../../types';
import { HOURS_LECTURE, HOURS_TD } from '../../types';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import XLSX from 'xlsx-js-style';
import { unzipSync, strToU8, zipSync } from 'fflate';
import { ctx, semName } from '../../lib/academicContext';

type ProfTab = 'home' | 'profile' | 's1' | 's2' | 'card' | 'results' | 'schedule' | 'thesis' | 'disciplinary' | 'makeup' | 'tutorat' | 'tutorat_review' | 'absences' | 'pchecks' | 'committee' | 'thesis_req' | 'amirak' | 'field_opinion' | 'field_opinions_view' | 'supervision' | 'vacchoice' | 'refappeals' | 'asgprep';

function isProfileComplete(p: any): boolean {
  if (!p) return false;
  return Boolean(
    p.degree_speciality?.trim() &&
    p.degree_title?.trim() &&
    p.email?.trim() &&
    p.phone?.trim()
  );
}

// ─── Navbar Component ────────────────────────────────────────────────
function ProfNavbar({
  tab, setTab, profileComplete, profData, isVacataire, signOut, pendingThesisCount, disciplinaryOpen, amirAkEligible, amirAkReviewer, makeupOpen,
  tutoratVisible, tutoratReview, hasTD, pcVisible, committeeOpen, tmPending, foGiver, foViewer
}: {
  tab: ProfTab;
  setTab: (t: ProfTab) => void;
  profileComplete: boolean;
  profData: any;
  isVacataire: boolean;
  signOut: () => void;
  pendingThesisCount: number;
  disciplinaryOpen: boolean;
  amirAkEligible: boolean;
  amirAkReviewer: boolean;
  makeupOpen: boolean;
  tutoratVisible: boolean;
  tutoratReview: TutMode | null;
  hasTD: boolean;
  pcVisible: boolean;
  committeeOpen: boolean;
  tmPending: number | null;
  foGiver: boolean;
  foViewer: boolean;
}) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement>(null);

  // إغلاق القوائم عند الضغط خارج شريط التنقل
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function toggleMenu(name: string) {
    setOpenMenu(prev => prev === name ? null : name);
  }

  function go(t: ProfTab) {
    setTab(t);
    setOpenMenu(null);
  }

  const scheduleItems = [
    { tab: 'schedule' as ProfTab, label: 'جدول الحصص', desc: 'عرض توقيت حصصك الأسبوعية', icon: '📅', disabled: !profileComplete },
    { tab: 's1' as ProfTab, label: 'الرغبات — السداسي 1', desc: 'تسجيل وتعديل رغباتك', icon: '📝', disabled: !profileComplete },
    // المؤقتون لا يرسلون رغبات السداسي الثاني
    ...(!isVacataire ? [{ tab: 's2' as ProfTab, label: 'الرغبات — السداسي 2', desc: 'تسجيل وتعديل رغباتك', icon: '📝', disabled: !profileComplete }] : []),
    { tab: 'card' as ProfTab, label: 'بطاقة الرغبات', desc: 'طباعة البطاقة الموحدة', icon: '🪪', disabled: !profileComplete },
    ...(makeupOpen
      ? [{ tab: 'makeup' as ProfTab, label: 'برمجة حصة', desc: 'تعويضية، إضافية، تجمع، أو عن بعد', icon: '🔄', disabled: !profileComplete }]
      : []),
  ];

  const thesisItems = [
    { tab: 'thesis' as ProfTab, label: 'اقتراح العناوين', desc: 'المرحلة الأولى — جارٍ', icon: '📋', badge: pendingThesisCount > 0 ? String(pendingThesisCount) : null, disabled: !profileComplete, active: true },
    ...(committeeOpen
      ? [{ tab: 'committee' as ProfTab, label: 'اللجنة العلمية — العناوين', desc: 'عناوين القسم المعروضة على اللجنة', icon: '⚖️', badge: null, disabled: false, active: true }]
      : []),
    ...(foGiver
      ? [{ tab: 'field_opinion' as ProfTab, label: 'دراسة العناوين', desc: 'تحضيرا لمحضر دراسة العناوين', icon: '📝', badge: null, disabled: false, active: true }]
      : []),
    ...(foViewer
      ? [{ tab: 'field_opinions_view' as ProfTab, label: 'آراء مسؤولي التخصصات', desc: 'الميدان، الشعبة، التخصصات', icon: '💬', badge: null, disabled: false, active: true }]
      : []),
    { tab: null, label: 'العناوين المقبولة', desc: 'المرحلة الثانية', icon: '✅', badge: 'قريباً', disabled: true },
    tmPending != null
      ? { tab: 'thesis_req' as ProfTab, label: 'طلبات الطلبة', desc: 'الفرق التي طلبت عناوينك', icon: '🎓', badge: tmPending > 0 ? String(tmPending) : null, disabled: false, active: true }
      : { tab: null, label: 'طلبات الطلبة', desc: 'المرحلة الثالثة', icon: '🎓', badge: 'قريباً', disabled: true },
    { tab: null, label: 'متابعة المذكرات', desc: 'المرحلة الرابعة', icon: '📊', badge: 'قريباً', disabled: true },
  ];

  const profileItems = [
    { tab: 'profile' as ProfTab, label: 'بياناتي الشخصية', desc: 'معلوماتك وملفك الأكاديمي', icon: '👤', disabled: false },
    { tab: 'card' as ProfTab, label: 'بطاقة الرغبات', desc: 'طباعة البطاقة الموحدة', icon: '🪪', disabled: !profileComplete },
    ...(amirAkEligible || amirAkReviewer
      ? [{ tab: 'amirak' as ProfTab, label: 'مشروع الأمير عبد القادر', desc: amirAkReviewer ? 'مواضيع الأساتذة المرسَلة' : 'إرسال موضوعك المقترح', icon: '🎓', disabled: !profileComplete }]
      : []),
    ...(disciplinaryOpen
      ? [{ tab: 'disciplinary' as ProfTab, label: 'الترشح للمجلس التأديبي', desc: 'الكلية وقسم واحد', icon: '🛡️', disabled: !profileComplete }]
      : []),
    ...(tutoratVisible
      ? [{ tab: 'tutorat' as ProfTab, label: `الترشح لـ${TUT_TITLE}`, desc: 'مرافقة طلبة السنة الأولى', icon: '🤝', disabled: !profileComplete }]
      : []),
    ...(pcVisible
      ? [{ tab: 'pchecks' as ProfTab, label: 'متابعة حضوري', desc: 'نتائج المتابعة عبر القاعات', icon: '📋', disabled: false }]
      : []),
    ...(tutoratReview
      ? [{ tab: 'tutorat_review' as ProfTab, label: `${TUT_TITLE} — دراسة الملفات`, desc: 'قائمة المترشحين', icon: '📑', disabled: false }]
      : []),
  ];

  const isScheduleActive = ['schedule','s1','s2','card','makeup'].includes(tab);
  const isThesisActive = tab === 'thesis' || tab === 'committee' || tab === 'thesis_req' || tab === 'field_opinion' || tab === 'field_opinions_view';
  const isProfileActive = ['profile','disciplinary','tutorat','tutorat_review','pchecks','amirak'].includes(tab);

  return (
    <nav ref={navRef} className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] shadow-xl sticky top-0 z-50" dir="rtl">
      <div className="max-w-5xl mx-auto px-4">
        <div className="flex items-center h-14 gap-2">
          {/* Logo */}
          <div className="flex items-center gap-2.5 ml-auto sm:ml-0">
            <div className="w-8 h-8 rounded-lg bg-[#c9a227] flex items-center justify-center flex-shrink-0">
              <GraduationCap className="w-4 h-4 text-white" />
            </div>
            <div className="hidden sm:block">
              <p className="text-white font-bold text-xs">المنصة البيداغوجية</p>
              <p className="text-[#c9a227] text-[10px]">كلية الحقوق — برج بوعريريج</p>
            </div>
          </div>

          {/* Nav items */}
          <div className="flex items-center gap-0.5 flex-1 justify-center">

            {/* التكليف البيداغوجي */}
            <div className="relative">
              <button
                onClick={() => toggleMenu('schedule')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all select-none ${
                  isScheduleActive
                    ? 'bg-white/15 text-white'
                    : 'text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">التكليف البيداغوجي</span>
                <ChevronDown className={`w-3 h-3 transition-transform ${openMenu === 'schedule' ? 'rotate-180' : ''}`} />
              </button>
              {openMenu === 'schedule' && (
                <div className="absolute top-full right-0 mt-1 w-64 bg-white rounded-xl shadow-2xl border border-gray-100 py-1.5 z-50">
                  {scheduleItems.map((item, i) => (
                    <button
                      key={i}
                      onClick={() => !item.disabled && go(item.tab)}
                      disabled={item.disabled}
                      className={`w-full flex items-start gap-3 px-3 py-2.5 transition-colors text-right ${
                        item.disabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-gray-50 cursor-pointer'
                      } ${tab === item.tab ? 'bg-blue-50' : ''}`}
                    >
                      <span className="text-base flex-shrink-0 mt-0.5">{item.icon}</span>
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs font-semibold ${tab === item.tab ? 'text-[#1a3a6b]' : 'text-gray-800'}`}>{item.label}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{item.desc}</p>
                      </div>
                      {tab === item.tab && <div className="w-1.5 h-1.5 rounded-full bg-[#1a3a6b] mt-1.5 flex-shrink-0" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* الغيابات — وصول مباشر */}
            {hasTD && (
              <button onClick={() => go('absences')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all select-none ${
                  tab === 'absences' ? 'bg-[#c9a227] text-white' : 'text-white bg-white/10 hover:bg-white/20'}`}>
                <CheckCircle className="w-3.5 h-3.5" />
                <span>الغيابات</span>
              </button>
            )}

            {/* مذكرات التخرج — للأساتذة الدائمين فقط */}
            {!isVacataire && (
            <div className="relative">
              <button
                onClick={() => toggleMenu('thesis')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all select-none border ${
                  isThesisActive
                    ? 'bg-[#c9a227] text-white border-transparent'
                    : 'text-amber-300 hover:text-white hover:bg-[#c9a227]/20 border-[#c9a227]/30'
                }`}
              >
                <ScrollText className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">مذكرات التخرج</span>
                {pendingThesisCount > 0 && !isThesisActive && (
                  <span className="bg-[#c9a227] text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                    {pendingThesisCount}
                  </span>
                )}
                <ChevronDown className={`w-3 h-3 transition-transform ${openMenu === 'thesis' ? 'rotate-180' : ''}`} />
              </button>
              {openMenu === 'thesis' && (
                <div className="absolute top-full right-0 mt-1 w-64 bg-white rounded-xl shadow-2xl border border-gray-100 py-1.5 z-50">
                  {thesisItems.map((item, i) => (
                    <button
                      key={i}
                      onClick={() => !item.disabled && item.tab && go(item.tab)}
                      disabled={item.disabled}
                      className={`w-full flex items-start gap-3 px-3 py-2.5 transition-colors text-right ${
                        item.disabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-amber-50 cursor-pointer'
                      } ${tab === item.tab ? 'bg-amber-50' : ''}`}
                    >
                      <span className="text-base flex-shrink-0 mt-0.5">{item.icon}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className={`text-xs font-semibold ${tab === item.tab ? 'text-[#c9a227]' : 'text-gray-800'}`}>{item.label}</p>
                          {item.badge && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                              item.badge === 'قريباً'
                                ? 'bg-gray-100 text-gray-400'
                                : 'bg-[#c9a227] text-white'
                            }`}>
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-gray-400 mt-0.5">{item.desc}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* معلوماتي */}
            <div className="relative">
              <button
                onClick={() => toggleMenu('profinfo')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-medium transition-all select-none ${
                  isProfileActive
                    ? 'bg-white/15 text-white'
                    : 'text-white/60 hover:text-white hover:bg-white/10'
                }`}
              >
                <User className="w-3 h-3" />
                <span className="hidden sm:inline">معلوماتي</span>
                <ChevronDown className={`w-3 h-3 transition-transform ${openMenu === 'profinfo' ? 'rotate-180' : ''}`} />
              </button>
              {openMenu === 'profinfo' && (
                <div className="absolute top-full right-0 mt-1 w-56 bg-white rounded-xl shadow-2xl border border-gray-100 py-1.5 z-50">
                  {profileItems.map((item, i) => (
                    <button
                      key={i}
                      onClick={() => !item.disabled && go(item.tab)}
                      disabled={item.disabled}
                      className={`w-full flex items-start gap-3 px-3 py-2.5 transition-colors text-right ${
                        item.disabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-gray-50 cursor-pointer'
                      } ${tab === item.tab ? 'bg-blue-50' : ''}`}
                    >
                      <span className="text-base flex-shrink-0 mt-0.5">{item.icon}</span>
                      <div>
                        <p className={`text-xs font-semibold ${tab === item.tab ? 'text-[#1a3a6b]' : 'text-gray-800'}`}>{item.label}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{item.desc}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* User info + logout */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {isVacataire && (profData as any)?.photo_url ? (
              <a href={(profData as any).photo_url} download={`صورة_${profData?.last_name}`} target="_blank" rel="noopener noreferrer">
                <img src={(profData as any).photo_url} alt="صورة"
                  className="w-8 h-8 rounded-full object-cover border-2 border-[#c9a227] hover:opacity-80 transition-opacity cursor-pointer" />
              </a>
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#c9a227]/20 border border-[#c9a227]/40 flex items-center justify-center flex-shrink-0">
                <span className="text-[#c9a227] font-bold text-xs">
                  {profData?.last_name?.[0] || '؟'}
                </span>
              </div>
            )}
            <div className="hidden sm:block text-right">
              <p className="text-white text-xs font-medium leading-tight">{profData?.last_name} {profData?.first_name}</p>
              <p className="text-[#c9a227] text-[10px] leading-tight">{isVacataire ? 'أستاذ مؤقت' : profData?.rank}</p>
            </div>
            <button onClick={signOut} className="text-gray-400 hover:text-red-400 transition-colors p-1" title="تسجيل الخروج">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
      {/* Active underline indicator */}
      <div className="h-0.5 bg-gradient-to-r from-transparent via-[#c9a227]/40 to-transparent" />
    </nav>
  );
}

// ─────────────────────────────────────────────────────────────────────
export default function ProfessorDashboard() {
  const { user, signOut } = useAuth();
  const prof = user?.professor;
  const isVacataire = ((prof as any)?.username as string || '').startsWith('V');

  const [profData, setProfData] = useState(prof);
  const [hasResults, setHasResults] = useState(false);
  // تنبيه إعلان الإسناد أو تعديله
  const [asgNotice, setAsgNotice] = useState<any>(null);
  useEffect(() => { supabase.rpc('asg_my_notice').then(({ data }) => setAsgNotice(data || null)); }, []);
  const [resultsPublished, setResultsPublished] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [settings, setSettings] = useState<any>(null);
  const [pendingThesisCount, setPendingThesisCount] = useState(0);
  const [thesisUnlocked, setThesisUnlocked] = useState(false);
  const [myRole, setMyRole] = useState<{ role: string; speciality: string | null } | null>(null);
  const [tutCamp, setTutCamp] = useState<any>(null);
  const [tutReview, setTutReview] = useState<TutMode | null>(null);
  const [committeeOpen, setCommitteeOpen] = useState(false);
  const [tmPending, setTmPending] = useState<number | null>(null);
  const [hasTD, setHasTD] = useState(false);
  const [pcVisible, setPcVisible] = useState(false);
  useEffect(() => { setProfData(prof); }, [prof]);

  // منصب الأستاذ (عميد، رئيس قسم، مسؤول تخصص...) — يظهر له أعلى حسابه
  useEffect(() => {
    if (!prof?.id) return;
    supabase.from('professor_roles')
      .select('role, speciality')
      .eq('professor_id', prof.id)
      .limit(1)
      .then(({ data, error }) => { if (!error && data && data[0]) setMyRole(data[0] as any); });
  }, [prof?.id]);

  // أقسام اللجان العلمية التي ينتمي إليها (رئيسها، عضو، أو رئيس القسم بصفته أمانتها) — لتذكير الاجتماع
  const [committeeDepts, setCommitteeDepts] = useState<string[]>([]);
  useEffect(() => {
    if (!prof?.id) return;
    supabase.from('professor_roles')
      .select('role, speciality')
      .eq('professor_id', prof.id)
      .in('role', ['sci_head', 'sci_member', 'dept_head'])
      .then(async ({ data, error }) => {
        if (error || !data) return;
        const specs = data.map((r: any) => String(r.speciality ?? ''));
        const direct = specs.filter(d => d === 'عام' || d === 'خاص');
        const ids = specs.filter(d => d && d !== 'عام' && d !== 'خاص');   // منصب مسجّل على تخصص: قسمه من التخصص
        let viaLevel: string[] = [];
        if (ids.length) {
          const { data: lv } = await supabase.from('levels').select('department').in('id', ids);
          viaLevel = (lv || []).map((l: any) => l.department).filter((d: any) => d === 'عام' || d === 'خاص');
        }
        setCommitteeDepts([...direct, ...viaLevel]);
      });
  }, [prof?.id]);

  // نتائج متابعة الحضور: تظهر للأستاذ فقط إن سمحت الإدارة
  useEffect(() => {
    if (!prof?.id) return;
    supabase.rpc('pc_visibility').then(({ data, error }) => setPcVisible(!error && data === true));
  }, [prof?.id]);

  // هل للأستاذ أفواج أعمال موجهة (لإظهار «الغيابات»)
  useEffect(() => {
    if (!prof?.id) return;
    supabase.from('assignments').select('id', { count: 'exact', head: true })
      .eq('professor_id', prof.id).eq('academic_year', ctx.year).eq('semester', ctx.sem).eq('teaching_type', 'أعمال موجهة')
      .then(({ count }) => setHasTD((count || 0) > 0));
  }, [prof?.id]);

  // اللجنة العلمية: يظهر التبويب حين يفتح رئيس القسم العرض
  useEffect(() => {
    if (!prof?.id) return;
    // اللجنة العلمية: تظهر العناوين بعد تأكيد محضر دراسة عناوين تخصص على الأقل
    supabase.rpc('pv_committee_view').then(({ data }) => setCommitteeOpen(!!data && ((data as any).specs || []).length > 0));
  }, [prof?.id]);

  // رأي مسؤولي الميدان والشعبة والتخصصات في العناوين: من يبدي رأيه، ومن يطّلع على الآراء
  const [fo, setFo] = useState<{ total: number; done: number; open: boolean } | null>(null);
  const [foViewer, setFoViewer] = useState(false);
  async function loadFo() {
    const { data, error } = await supabase.rpc('tfo_my_view');
    const specs: any[] = (!error && (data as any)?.specs) || [];
    setFo(specs.length ? { total: specs.length, done: specs.filter(x => Object.keys(x.opinions || {}).length).length, open: !!(data as any).open } : null);
  }
  useEffect(() => {
    if (!prof?.id) return;
    loadFo();
    supabase.rpc('tfo_admin_view').then(({ error }) => setFoViewer(!error));
  }, [prof?.id]);

  // المرافقة البيداغوجية: حالة الحملة + دور الأستاذ في دراسة الملفات
  useEffect(() => {
    if (!prof?.id) return;
    tutRpc('tut_campaign', { p_year: ctx.year }).then(setTutCamp).catch(() => setTutCamp(null));
    (async () => {
      try {
        if (await tutRpc<boolean>('tut_has_role', { p_role: 'dean' })) return setTutReview('dean');
        if (await tutRpc<boolean>('tut_has_role', { p_role: 'field_head' })) return setTutReview('field');
        if (await tutRpc<boolean>('tut_is_dept_public')) return setTutReview('dept');
      } catch { /* الوحدة غير مثبتة بعد */ }
    })();
  }, [prof?.id]);

  // سماح بتعديل مقترحات المذكرات من رئيس القسم أو نائب العميد → يظهر تنبيه الاقتراح
  useEffect(() => {
    if (!prof?.id) return;
    supabase.from('thesis_edit_unlocks')
      .select('id', { count: 'exact', head: true })
      .eq('professor_id', prof.id)
      .eq('academic_year', ctx.year)
      .is('closed_at', null)
      .then(({ count, error }) => { if (!error) setThesisUnlocked((count || 0) > 0); });
  }, [prof?.id]);

  const profileComplete = isProfileComplete(profData);
  const [tab, setTab] = useState<ProfTab>(profileComplete ? 'schedule' : 'profile');
  // حراساتي: بعد نشر الحراسة من الإدارة
  const [sup, setSup] = useState<SupItem[] | null>(null);
  useEffect(() => {
    supabase.rpc('exam_my_supervision').then(({ data }) => { if (data?.published) setSup(data.items || []); });
    supabase.rpc('exam_vac_choice_get').then(({ data }) => { if (data?.eligible && (data.days || []).length && (data.open || data.submitted_at)) setVacChoice(data); });
  }, []);
  const [vacChoice, setVacChoice] = useState<any>(null);
  // الطعون المحالة إليّ (أستاذ الأعمال الموجهة)
  const [refAppeals, setRefAppeals] = useState<{ total: number; waiting: number }>({ total: 0, waiting: 0 });
  const loadRefAppeals = () => supabase.rpc('exam_my_referred_appeals').then(({ data }) => {
    const rows = (data || []) as any[];
    setRefAppeals({ total: rows.length, waiting: rows.filter(r => !r.answer && r.status === 'pending').length });
  });
  useEffect(() => { loadRefAppeals(); }, []);

  // اختيار المذكرات: يظهر حين يشغّله المشرف العام
  useEffect(() => {
    if (!prof?.id) return;
    supabase.rpc('tm_prof_view').then(({ data }) => setTmPending(data?.enabled
      ? (data.titles || []).reduce((s: number, t: any) => s + (t.team ? 0 : (t.requests || []).length), 0) : null));
  }, [prof?.id, tab]);


  useEffect(() => {
    supabase.from('academic_settings')
      .select('*')
      .eq('academic_year', ctx.year)
      .single()
      .then(({ data }) => { if(data) { setSettings(data); const pub = data.results_published === true; setResultsPublished(pub); setRegistrationOpen(data.registration_s1_open === true); } });

    if (!prof?.id) return;
    supabase.from('assignments')
      .select('id', { count: 'exact', head: true })
      .eq('professor_id', prof.id)
      .eq('academic_year', ctx.year)
      .eq('semester', ctx.prep)
      .eq('status', 'نهائي')
      .then(({ count }) => setHasResults((count || 0) > 0));

    supabase.from('thesis_proposals')
      .select('id', { count: 'exact', head: true })
      .eq('professor_id', prof.id)
      .eq('academic_year', ctx.year)
      .eq('status', 'مقترح')
      .then(({ count }) => setPendingThesisCount(count || 0));
  }, [prof?.id]);

  useEffect(() => {
    if (!profileComplete && tab !== 'profile') {
      setTab('profile');
    }
  }, [profileComplete, tab]);

  async function reloadProf() {
    const { data } = await supabase.from('professors').select('*').eq('id', prof?.id).single();
    if (data) setProfData(data);
  }

  const s1Locked = profData?.wishes_locked_s1 || false;
  const s2Locked = profData?.wishes_locked_s2 || false;
  const s2Unlocked = true;

  // رسالتا الإشعار: اقتراحات المذكرات + الترشح للمجلس التأديبي (للأساتذة الدائمين فقط)
  const proposalsOpen = (settings?.proposals_open === true || thesisUnlocked) && !isVacataire;
  const disciplinaryOpen = settings?.disciplinary_open === true && !isVacataire;
  const amirAkEligible = profData?.rank === 'أستاذ محاضر - أ' || profData?.rank === 'أستاذ التعليم العالي';
  const amirAkReviewer = ['dean', 'vice_dean', 'vice_dean_research'].includes(myRole?.role || '');
  // المرافقة البيداغوجية مؤجلة (قرار نائب العميد): مخفية عن كل الأساتذة. لإرجاعها: TUTORAT_HIDDEN = false
  const TUTORAT_HIDDEN = true;
  const tutoratOpen = !TUTORAT_HIDDEN && tutCamp?.open_now === true && !isVacataire;
  const tutoratVisible = !TUTORAT_HIDDEN && !isVacataire && !!tutCamp?.created_at;
  const tutoratReview = TUTORAT_HIDDEN ? null : tutReview;
  const disciplinaryExpired = settings?.disciplinary_deadline
    ? new Date() > new Date(settings.disciplinary_deadline)
    : false;

  return (
    <div className="min-h-screen bg-[#f1f4f9] font-arabic" dir="rtl">
      <ProfNavbar
        tab={tab}
        setTab={setTab}
        profileComplete={profileComplete}
        profData={profData}
        isVacataire={isVacataire}
        signOut={signOut}
        pendingThesisCount={pendingThesisCount}
        disciplinaryOpen={disciplinaryOpen}
        amirAkEligible={amirAkEligible}
        amirAkReviewer={amirAkReviewer}
        makeupOpen={true}
        tutoratVisible={tutoratVisible}
        tutoratReview={tutoratReview}
        hasTD={hasTD}
        pcVisible={pcVisible}
        committeeOpen={committeeOpen}
        tmPending={tmPending}
        foGiver={!!fo}
        foViewer={foViewer}
      />

      {/* Content */}
      <div className="max-w-5xl mx-auto px-4 py-5">
        {myRole && roleTitle(myRole.role, myRole.speciality) && (
          <div className="mb-4 flex items-center gap-2 bg-[#1a3a6b] text-white rounded-xl px-4 py-2.5 text-sm">
            <Shield className="w-4 h-4 text-[#c9a227] flex-shrink-0" />
            <span className="text-gray-300 text-xs">منصبك:</span>
            <span className="font-bold">{roleTitle(myRole.role, myRole.speciality)}</span>
          </div>
        )}
        <CommitteeMeetingCard depts={committeeDepts} />
        {vacChoice && tab !== 'vacchoice' && (
          <div className={`mb-4 rounded-2xl border-2 bg-white px-4 py-3.5 flex items-center gap-3 flex-wrap ${vacChoice.submitted_at ? 'border-green-200' : 'border-[#c9a227]/60'}`}>
            <span className="text-2xl shrink-0">✍️</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-[#1a3a6b]">اختيار أيام المراقبة — امتحانات السداسي {semName(ctx.exam)}</p>
              <p className="text-xs text-gray-500 mt-0.5">{vacChoice.submitted_at ? `أرسلت اختيارك (${new Set((vacChoice.chosen || []).map((c: any) => c.date)).size} أيام)` : '4 أيام على الأقل، تختارها كما تشاء'}</p>
            </div>
            <button onClick={() => setTab('vacchoice')} className="shrink-0 bg-[#c9a227] text-white rounded-xl px-4 py-2 text-xs font-bold">{vacChoice.submitted_at ? 'عرض / تعديل' : 'اختيار الأيام'}</button>
          </div>
        )}
        {refAppeals.total > 0 && tab !== 'refappeals' && (
          <div className={`mb-4 rounded-2xl border-2 ${refAppeals.waiting ? 'border-red-300' : 'border-gray-200'} bg-white px-4 py-3.5 flex items-center gap-3 flex-wrap`}>
            <span className="text-2xl shrink-0">⚖️</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-[#1a3a6b]">طعون في الإقصاء محالة إليكم</p>
              <p className="text-xs text-gray-500 mt-0.5">{refAppeals.waiting ? `لديكم ${refAppeals.waiting} طعن ينتظر رأيكم` : `أجبتم عن كل الطعون المحالة (${refAppeals.total})`}</p>
            </div>
            <button onClick={() => setTab('refappeals')} className={`shrink-0 ${refAppeals.waiting ? 'bg-red-700' : 'bg-[#1a3a6b]'} text-white rounded-xl px-4 py-2 text-xs font-bold`}>الطعون المحالة</button>
          </div>
        )}
        {!isVacataire && !s2Locked && settings?.registration_deadline && tab !== 's2' && (() => {
          const dl = new Date(String(settings.registration_deadline).replace(' ', 'T'));
          const left = Math.ceil((dl.getTime() - Date.now()) / 86400000);
          return (
            <div className="mb-4 rounded-2xl border-2 border-red-300 bg-white px-4 py-3.5 flex items-center gap-3 flex-wrap">
              <span className="text-2xl shrink-0">⏰</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-red-700">رغبات السداسي الثاني: لم تُرسلوا رغباتكم بعد</p>
                <p className="text-xs text-gray-600 mt-0.5">آخر أجل: {dl.toLocaleString('ar-DZ', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  {left > 0 ? ` — بقي ${left} ${left === 1 ? 'يوم' : 'أيام'}` : ' — انقضى الأجل'}</p>
              </div>
              <button onClick={() => setTab('s2')} className="shrink-0 bg-red-700 text-white rounded-xl px-4 py-2 text-xs font-bold">رغبات السداسي الثاني</button>
            </div>
          );
        })()}
        {sup && tab !== 'supervision' && (
          <div className="mb-4 rounded-2xl border-2 border-[#c9a227]/40 bg-white px-4 py-3.5 flex items-center gap-3 flex-wrap">
            <span className="text-2xl shrink-0">🗓️</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-[#1a3a6b]">التكليف بمراقبة امتحانات السداسي {semName(ctx.exam)} منشور</p>
              <p className="text-xs text-gray-500 mt-0.5">{sup.length ? `لديك ${new Set(sup.map(i => i.date)).size} يوم مسند` : 'لا مراقبة مسندة إليك'}</p>
            </div>
            <button onClick={() => setTab('supervision')} className="shrink-0 bg-[#c9a227] text-white rounded-xl px-4 py-2 text-xs font-bold">التكليف بالمراقبة</button>
          </div>
        )}
        {fo && fo.open && tab !== 'field_opinion' && (
          <div className="mb-4 rounded-2xl border-2 border-[#1a3a6b]/30 bg-white px-4 py-3.5 flex items-center gap-3 flex-wrap">
            <span className="text-2xl shrink-0">📝</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-[#1a3a6b]">عناوين مذكرات الماستر معروضة عليك تحضيرا لإعداد محضر دراسة العناوين</p>
              <p className="text-xs text-gray-500 mt-0.5">آخر أجل: {FO_DEADLINE_LABEL}</p>
            </div>
            <button onClick={() => setTab('field_opinion')} className="shrink-0 bg-[#1a3a6b] text-white rounded-xl px-4 py-2 text-xs font-bold">
              عرض العناوين
            </button>
          </div>
        )}
        {!resultsPublished && profileComplete && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-4 flex items-start gap-3">
            <span className="text-2xl flex-shrink-0">⏳</span>
            <div>
              <p className="font-bold text-amber-800 text-sm">النتائج النهائية قيد التدقيق</p>
              <p className="text-amber-600 text-xs mt-0.5">سيتم نشر نتائج الإسناد النهائية للسداسي الأول بعد التدقيق.</p>
            </div>
          </div>
        )}
        {profileComplete && (tab === 'schedule' || tab === 'home') && (
          <ProfessorNotices
            proposalsOpen={false}
            nominationOpen={false}
            committeeOpen={committeeOpen}
            onOpenCommittee={() => setTab('committee')}
            onOpenProposals={() => setTab('thesis')}
            onOpenNomination={() => setTab('disciplinary')}
            tutoratOpen={tutoratOpen}
            onOpenTutorat={() => setTab('tutorat')}
            absencesOpen={hasTD}
            onOpenAbsences={() => setTab('absences')}
            makeupOpen={true}
            onOpenMakeup={() => setTab('makeup')}
            amirAkOpen={amirAkEligible || amirAkReviewer}
            onOpenAmirAk={() => setTab('amirak')}
          />
        )}
        {tab === 'home' && (hasResults || asgNotice) && (
          <div
            onClick={() => { setTab('asgprep'); if (asgNotice) { supabase.rpc('asg_notice_seen').then(() => setAsgNotice(null)); } }}
            className="cursor-pointer bg-gradient-to-l from-[#1a3a6b] to-[#0d2040] text-white rounded-2xl p-5 flex items-center gap-4 shadow-lg hover:shadow-xl transition-all mb-2 animate-fade-in">
            <div className="w-12 h-12 bg-[#c9a227] rounded-xl flex items-center justify-center flex-shrink-0">
              <Award className="w-6 h-6 text-white" />
            </div>
            <div className="flex-1">
              <p className="font-bold text-lg">{asgNotice?.kind === 'changed'
                ? `عُدّل إسنادك للسداسي ${semName(asgNotice.semester)} — الإسناد النهائي`
                : `صدر إسنادك للسداسي ${semName(asgNotice?.semester || ctx.prep)}`}</p>
              <p className="text-white/70 text-sm mt-0.5">اضغط هنا للاطلاع على المقاييس المُسنَدة إليك{asgNotice ? '' : ' وتقديم طعن إن كان مفتوحا'}</p>
            </div>
            {asgNotice && <span className="bg-[#c9a227] text-[#3b2a00] text-[11px] font-bold rounded-full px-2 py-0.5">جديد</span>}
            <div className="text-white/50 text-2xl">←</div>
          </div>
        )}
        {tab === 'home' && (
          <ProfHome
            prof={profData}
            registrationOpen={registrationOpen}
            s1Locked={s1Locked}
            s2Locked={s2Locked}
            s2Unlocked={s2Unlocked}
            profileComplete={profileComplete}
            setTab={setTab}
            isVacataire={isVacataire}
          />
        )}
        {tab === 'profile' && (
          <ProfessorProfilePage
            forceComplete={!profileComplete}
            onSaved={async () => { await reloadProf(); }}
            onGoToWishes={!isVacataire ? () => setTab('s1') : undefined}
          />
        )}
        {tab === 's1' && (
          <WishesFormPage
            semester={1}
            onConfirmed={async () => { await reloadProf(); setTab(isVacataire ? 'card' : 's2'); }}
          />
        )}
        {tab === 's2' && !isVacataire && (
          <WishesFormPage
            semester={2}
            onConfirmed={async () => { await reloadProf(); setTab('card'); }}
          />
        )}
        {tab === 'card' && <WishCard prof={profData} />}
        {tab === 'results' && profData && resultsPublished && <AssignmentCard prof={profData} />}
        {tab === 'asgprep' && profData && <AssignmentResults prof={profData} />}
        {tab === 'schedule' && profData && <ProfScheduleTab prof={profData} />}
        {tab === 'vacchoice' && vacChoice && <VacChoiceTab onDone={() => { supabase.rpc('exam_vac_choice_get').then(({ data }) => setVacChoice(data)); }} />}
        {tab === 'refappeals' && <ProfAppealsTab onChanged={loadRefAppeals} />}
        {tab === 'supervision' && sup && <ProfSupervisionTab items={sup} name={profData ? `${profData.last_name || ''} ${profData.first_name || ''}`.trim() : ''} />}
        {tab === 'absences' && profData && <AbsencesHub prof={profData} />}
        {tab === 'pchecks' && pcVisible && <ProfChecksMine />}
        {tab === 'thesis' && profData && !isVacataire && <ThesisProposalsTab prof={profData} />}
        {tab === 'disciplinary' && profData && disciplinaryOpen && <DisciplinaryNomination />}
        {tab === 'makeup' && profData && <MakeupRequest />}
        {tab === 'amirak' && profData && amirAkReviewer && <AmirAbdelkaderReviewTab />}
        {tab === 'amirak' && profData && !amirAkReviewer && amirAkEligible && <AmirAbdelkaderTab prof={profData} />}
        {tab === 'tutorat' && profData && tutoratVisible && <TutoratCandidacy prof={profData} />}
        {tab === 'tutorat_review' && tutoratReview && <TutoratReview mode={tutoratReview} />}
        {tab === 'committee' && committeeOpen && <CommitteeTitles />}
        {tab === 'thesis_req' && tmPending != null && <ThesisRequests />}
        {tab === 'field_opinion' && fo && <FieldOpinionTab onChanged={loadFo} />}
        {tab === 'field_opinions_view' && foViewer && <FieldOpinionsView />}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
function ProfHome({ prof, s1Locked, s2Locked, s2Unlocked, profileComplete, setTab, registrationOpen, isVacataire }: any) {
  const [totalHours, setTotalHours] = useState<number | null>(null);
  useEffect(() => {
    if (!prof?.id) return;
    supabase.from('assignments').select('weekly_hours').eq('professor_id', prof.id)
      .eq('academic_year', ctx.year).eq('semester', ctx.sem)
      .then(({ data }) => setTotalHours((data || []).reduce((s: number, a: any) => s + (a.weekly_hours || 0), 0)));
  }, [prof?.id]);
  const allSteps = [
    { n: '1', t: 'أكمل معلوماتك الشخصية', done: profileComplete, c: '#dbeafe', tc: '#1d4ed8', tab: 'profile' },
    { n: '2', t: 'سجّل رغبات السداسي الأول', done: s1Locked, c: 'rgba(26,58,107,.1)', tc: '#1a3a6b', tab: 's1' },
    { n: '3', t: 'سجّل رغبات السداسي الثاني (متاح في أي وقت)', done: s2Locked, c: 'rgba(201,162,39,.15)', tc: '#92400e', tab: 's2' },
    { n: '4', t: 'تأكيد واحد يُقفل السداسيين معاً', done: s2Locked, c: '#dcfce7', tc: '#15803d' },
    { n: '5', t: 'اطبع بطاقتك الموحّدة', done: false, c: '#fee2e2', tc: '#991b1b', tab: 'card', locked: !s1Locked },
  ];
  const steps = isVacataire ? allSteps.filter(x => x.n !== '3' && x.n !== '4') : allSteps;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] rounded-2xl p-5 text-white relative overflow-hidden">
        <div className="absolute inset-0 opacity-[0.04]"
          style={{ backgroundImage: 'radial-gradient(#c9a227 1px,transparent 1px)', backgroundSize: '18px 18px' }} />
        <div className="relative flex items-start justify-between gap-4">
          <div>
            <p className="text-[#c9a227] text-xs mb-1">أهلاً وسهلاً</p>
            <h2 className="font-display text-xl font-bold mb-2">{prof?.last_name} {prof?.first_name}</h2>
            <div className="flex items-center gap-2 text-gray-300 text-sm">
              <Award className="w-4 h-4 text-[#c9a227]" />
              {prof?.rank}
            </div>
          </div>
          <div className="w-12 h-12 rounded-xl bg-[#c9a227]/20 border border-[#c9a227]/30 flex items-center justify-center flex-shrink-0">
            <GraduationCap className="w-6 h-6 text-[#c9a227]" />
          </div>
        </div>
        <div className="relative mt-4 pt-4 border-t border-white/10 flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#c9a227]" />
          <span className="text-xs text-gray-300">
            باب التسجيل <span className={registrationOpen ? "text-green-400 font-bold" : "text-red-400 font-bold"}>{registrationOpen ? 'مفتوح' : 'مغلق'}</span> — الموسم الجامعي {ctx.label}
          </span>
        </div>
      </div>

      {totalHours != null && totalHours > 0 && (
        <div className="bg-[#1a3a6b] text-white rounded-2xl p-4 flex items-center justify-between">
          <p className="text-sm font-bold">الحجم الساعي الإجمالي</p>
          <p className="text-[#c9a227] font-bold text-lg">{totalHours.toFixed(2)} س/أسبوع</p>
        </div>
      )}
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs text-amber-700 flex items-center gap-2">
        <span>⚠</span> في حالة أي ملاحظة حول البرنامج يرجى الاتصال برئيسي القسمين
      </div>

      <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
        <h3 className="font-display font-bold text-gray-800 text-sm mb-4 flex items-center gap-2">
          <span className="w-5 h-5 rounded-full bg-[#1a3a6b] text-white text-[10px] flex items-center justify-center">!</span>
          مسار التسجيل
        </h3>
        <div className="relative">
          <div className="absolute right-3 top-3 bottom-3 w-0.5 bg-gray-100 z-0" />
          {steps.map((s, i) => (
            <div key={i} className="flex items-start gap-3 mb-3 relative z-10">
              <div className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold"
                style={{
                  background: s.done ? '#1a3a6b' : s.c,
                  border: `2px solid ${s.done ? '#1a3a6b' : s.tc}`,
                  color: s.done ? 'white' : s.tc,
                }}>
                {s.done ? '✓' : s.n}
              </div>
              <div className="flex-1 pt-0.5">
                <span className="text-sm" style={{ color: s.done ? '#15803d' : (s as any).locked ? '#94a3b8' : '#475569' }}>
                  {s.t}
                  {s.done && <span className="text-green-500 text-xs mr-2">✓ مكتمل</span>}
                  {(s as any).locked && <span className="text-gray-400 text-xs mr-2">🔒 مقفل</span>}
                </span>
              </div>
              {(s as any).tab && !(s as any).locked && !s.done && (
                <button onClick={() => setTab((s as any).tab)}
                  className="flex items-center gap-1 text-xs font-medium transition-colors flex-shrink-0"
                  style={{ color: s.tc }}>
                  ابدأ <ChevronRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {[
          { sem: 1, tab: 's1', color: '#1a3a6b', bg: 'rgba(26,58,107,.07)', locked: s1Locked },
          ...(!isVacataire ? [{ sem: 2, tab: 's2', color: '#c9a227', bg: 'rgba(201,162,39,.1)', locked: s2Locked }] : []),
        ].map(s => (
          <div key={s.sem}
            className="bg-white rounded-2xl p-4 border-2 shadow-sm transition-all"
            style={{ borderColor: s.locked ? '#bbf7d0' : `${s.color}33` }}>
            <div className="flex justify-between items-start mb-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: s.bg }}>
                <Clock className="w-5 h-5" style={{ color: s.color }} />
              </div>
              {s.locked
                ? <span className="text-xs bg-green-50 text-green-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <CheckCircle className="w-3 h-3" /> مكتمل
                  </span>
                : <span className="text-xs bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full animate-pulse">● جارٍ</span>
              }
            </div>
            <h3 className="font-display font-bold text-gray-800 text-sm mb-1">السداسي {s.sem === 1 ? 'الأول' : 'الثاني'}</h3>
            <p className="text-gray-400 text-xs mb-3">خمس رغبات إجبارية — متاح في أي وقت</p>
            <button
              onClick={() => setTab(s.tab as ProfTab)}
              className="w-full py-2 rounded-xl text-xs font-medium transition-all"
              style={{
                background: s.locked ? 'rgba(26,58,107,.08)' : `linear-gradient(135deg,${s.color},${s.sem === 1 ? '#0d2040' : '#a07820'})`,
                color: s.locked ? s.color : 'white',
              }}>
              {s.locked ? 'مراجعة' : 'ابدأ التسجيل'}
            </button>
          </div>
        ))}
      </div>

      {s1Locked && !s2Locked && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2 text-xs text-amber-800">
          <Bell className="w-4 h-4 flex-shrink-0 mt-0.5" />
          التأكيد في السداسي الثاني سيُقفل <strong>السداسيين معاً</strong> نهائياً بقفلة واحدة.
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
function WishCard({ prof }: any) {
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase.from('wishes')
      .select('*, module:modules(*, level:levels(*))')
      .eq('professor_id', prof?.id)
      .eq('academic_year', ctx.year)
      .order('semester').order('wish_order')
      .then(({ data }) => { if (data) setWishes(data); setLoading(false); });
  }, []);

  async function downloadPDF() {
    if (!cardRef.current) return;
    setGenerating(true);
    const canvas = await html2canvas(cardRef.current, { scale: 2, backgroundColor: '#fff', logging: false });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const w = pdf.internal.pageSize.getWidth() - 20;
    const h = (canvas.height * w) / canvas.width;
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 10, 10, w, Math.min(h, 270));
    pdf.save(`بطاقة_الرغبات_${prof?.last_name}_${ctx.year}.pdf`);
    setGenerating(false);
  }

  if (loading) return <div className="flex justify-center p-10"><div className="animate-spin h-6 w-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full" /></div>;

  const s1Wishes = wishes.filter(w => w.semester === 1);
  const s2Wishes = wishes.filter(w => w.semester === 2);
  const wLabels = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة'];

  const SemSection = ({ sem, list, color }: { sem: number; list: Wish[]; color: string }) => (
    <div className="mb-5">
      <div className="flex items-center gap-2 mb-3 pb-2 border-b border-gray-100">
        <div className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: `${color}1a` }}>
          <Clock className="w-3.5 h-3.5" style={{ color }} />
        </div>
        <span className="font-display font-bold text-sm text-gray-800">السداسي {sem === 1 ? 'الأول' : 'الثاني'}</span>
        <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: `${color}1a`, color }}>
          {toArabicNum(list.length)} رغبات
        </span>
      </div>
      {list.map((w, i) => (
        <div key={w.id}
          className="flex gap-3 items-center p-3 rounded-xl mb-2"
          style={{
            border: `1.5px solid ${i === 0 ? color + '55' : i === 1 ? color + '30' : '#e5e7eb'}`,
            background: i === 0 ? `${color}06` : '#fafafa'
          }}>
          <div className="w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 font-display"
            style={{ background: i < 2 ? color : '#e5e7eb', color: i < 2 ? 'white' : '#475569' }}>
            {w.wish_order}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-gray-800 text-sm">الرغبة {wLabels[i]}</span>
              <span className="text-xs px-2 py-0.5 rounded-full"
                style={{
                  background: w.teaching_type === 'محاضرة' ? 'rgba(26,58,107,.1)' : 'rgba(201,162,39,.1)',
                  color: w.teaching_type === 'محاضرة' ? '#1a3a6b' : '#92400e'
                }}>
                {w.teaching_type}
              </span>
              <span className="text-xs text-gray-400">
                {w.teaching_type === 'محاضرة' ? `${HOURS_LECTURE}س` : `${HOURS_TD}س`}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {(w as any).module?.level?.name_ar} — {(w as any).module?.name_ar}
            </p>
          </div>
          <div className="text-left flex-shrink-0">
            {w.taught_before
              ? <div><p className="text-xs text-green-600 font-semibold">✓ سابقاً</p>
                  <p className="text-xs text-gray-400">{w.previous_years?.join(' | ')}</p></div>
              : <span className="text-xs text-gray-400">—</span>}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-4 animate-fade-in" dir="rtl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-display font-bold text-gray-900 text-lg">بطاقة الرغبات النهائية</h2>
          <span className="inline-flex items-center gap-1.5 text-xs bg-amber-50 text-amber-700 px-3 py-1 rounded-full border border-amber-200 mt-1">
            <Lock className="w-3 h-3" /> السداسيان مؤكدان ومقفلان
          </span>
        </div>
        <div className="flex gap-2">
          <button onClick={downloadPDF} disabled={generating}
            className="flex items-center gap-2 text-white px-4 py-2 rounded-xl text-sm font-medium transition-all"
            style={{ background: 'linear-gradient(135deg,#c9a227,#a07820)' }}>
            <Download className="w-4 h-4" />
            {generating ? 'جارٍ...' : 'PDF'}
          </button>
          <button onClick={() => window.print()}
            className="flex items-center gap-2 bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-sm transition-colors hover:bg-gray-200">
            <Printer className="w-4 h-4" />
            طباعة
          </button>
        </div>
      </div>

      <div ref={cardRef} className="bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-200">
        <div className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] p-5 text-white">
          <div className="flex justify-between items-start gap-3">
            <div>
              <p className="text-[#c9a227] text-[10px]">الجمهورية الجزائرية الديمقراطية الشعبية — وزارة التعليم العالي</p>
              <p className="font-bold text-sm mt-1">جامعة محمد البشير الإبراهيمي — برج بوعريريج</p>
              <p className="text-[#c9a227] font-bold text-sm">كلية الحقوق والعلوم السياسية</p>
              <p className="text-gray-400 text-xs mt-0.5">نيابة العمادة المكلفة بالبيداغوجيا</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#c9a227]/20 border border-[#c9a227]/30 flex items-center justify-center flex-shrink-0">
              <GraduationCap className="w-6 h-6 text-[#c9a227]" />
            </div>
          </div>
          <div className="text-center mt-4 pt-4 border-t border-white/15">
            <h2 className="font-display font-bold text-base">بطاقة تسجيل الرغبات البيداغوجية</h2>
            <p className="text-[#c9a227] text-xs font-semibold mt-1">الموسم الجامعي {ctx.label}</p>
          </div>
        </div>

        <div className="p-4 border-b border-gray-100 bg-gray-50">
          <div className="grid grid-cols-3 gap-3">
            {[
              ['اللقب والاسم', `${prof?.last_name} ${prof?.first_name}`],
              ['الرتبة', prof?.rank],
              ['الخبرة', `${prof?.professional_experience} سنة`],
              ['آخر شهادة', prof?.highest_degree],
              ['التخصص', prof?.degree_speciality || '—'],
              ['تاريخ التسجيل', new Date().toLocaleDateString('ar-DZ')],
            ].map(([k, v]) => (
              <div key={k as string}>
                <p className="text-[10px] text-gray-400 mb-0.5">{k}</p>
                <p className="text-xs font-semibold text-gray-800">{v as string}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4">
          <SemSection sem={1} list={s1Wishes} color="#1a3a6b" />
          <SemSection sem={2} list={s2Wishes} color="#c9a227" />
        </div>

        <div className="px-4 pb-5">
          <div className="border border-gray-200 rounded-xl p-4 bg-gray-50">
            <div className="grid grid-cols-2 gap-8 mt-5">
              {['توقيع الأستاذ', 'إمضاء نائب العميد المكلف بالبيداغوجيا'].map(s => (
                <div key={s} className="border-t-2 border-dashed border-gray-300 pt-2 text-center">
                  <p className="text-xs text-gray-400">{s}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AssignmentCard({ prof }: any) {
  const [assigned, setAssigned] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase.from('assignments')
      .select('teaching_type, weekly_hours, section_number, group_number, module:modules(name_ar), level:levels(name_ar)')
      .eq('professor_id', prof?.id)
      .eq('academic_year', ctx.year)
      .eq('semester', ctx.sem)
      .in('status', ['نهائي', 'مؤقت'])
      .then(({ data }) => { if (data) setAssigned(data); setLoading(false); });
  }, []);

  async function downloadPDF() {
    if (!cardRef.current) return;
    setGenerating(true);
    const canvas = await html2canvas(cardRef.current, { scale: 2, backgroundColor: '#fff', logging: false });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const w = pdf.internal.pageSize.getWidth() - 20;
    const h = (canvas.height * w) / canvas.width;
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 10, 10, w, Math.min(h, 270));
    pdf.save(`إسناد_${prof?.last_name}_${ctx.year}.pdf`);
    setGenerating(false);
  }

  if (loading) return <div className="flex justify-center p-10"><div className="animate-spin h-6 w-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full" /></div>;

  const lectures: any[] = [];
  const tds: any[] = [];
  assigned.forEach(a => {
    const modName = (a as any).module?.name_ar || '—';
    const levelName = (a as any).level?.name_ar || '—';
    if (a.teaching_type === 'محاضرة') {
      const ex = lectures.find(l => l.module_name === modName && l.level_name === levelName);
      if (ex) ex.weekly_hours += a.weekly_hours;
      else lectures.push({ module_name: modName, level_name: levelName, weekly_hours: a.weekly_hours });
    } else {
      const ex = tds.find(t => t.module_name === modName && t.level_name === levelName);
      if (ex) { ex.group_count++; ex.weekly_hours += a.weekly_hours; }
      else tds.push({ module_name: modName, level_name: levelName, group_count: 1, weekly_hours: a.weekly_hours });
    }
  });
  const totalHours = assigned.reduce((s, a) => s + a.weekly_hours, 0);

  return (
    <div className="space-y-4 animate-fade-in" dir="rtl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="font-display font-bold text-gray-900 text-lg">بطاقة الإسناد النهائي</h2>
          <span className="inline-flex items-center gap-1.5 text-xs bg-green-50 text-green-700 px-3 py-1 rounded-full border border-green-200 mt-1">
            <CheckCircle className="w-3 h-3" /> الإسناد النهائي للسداسي {semName(ctx.sem)} {ctx.label}
          </span>
        </div>
        <div className="flex gap-2">
          <button onClick={downloadPDF} disabled={generating}
            className="flex items-center gap-2 text-white px-4 py-2 rounded-xl text-sm font-medium transition-all"
            style={{ background: 'linear-gradient(135deg,#c9a227,#a07820)' }}>
            <Download className="w-4 h-4" />
            {generating ? 'جارٍ...' : 'PDF'}
          </button>
          <button onClick={() => window.print()}
            className="flex items-center gap-2 bg-gray-100 text-gray-700 px-4 py-2 rounded-xl text-sm transition-colors hover:bg-gray-200">
            <Printer className="w-4 h-4" />
            طباعة
          </button>
        </div>
      </div>

      <div ref={cardRef} className="bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-200">
        <div className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] p-5 text-white">
          <div className="flex justify-between items-start gap-3">
            <div>
              <p className="text-[#c9a227] text-[10px]">الجمهورية الجزائرية الديمقراطية الشعبية — وزارة التعليم العالي</p>
              <p className="font-bold text-sm mt-1">جامعة محمد البشير الإبراهيمي — برج بوعريريج</p>
              <p className="text-[#c9a227] font-bold text-sm">كلية الحقوق والعلوم السياسية</p>
              <p className="text-gray-400 text-xs mt-0.5">نيابة العمادة المكلفة بالبيداغوجيا</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#c9a227]/20 border border-[#c9a227]/30 flex items-center justify-center flex-shrink-0">
              <Award className="w-6 h-6 text-[#c9a227]" />
            </div>
          </div>
          <div className="text-center mt-4 pt-4 border-t border-white/15">
            <h2 className="font-display font-bold text-base">بطاقة الإسناد البيداغوجي النهائي</h2>
            <p className="text-[#c9a227] text-xs font-semibold mt-1">الموسم الجامعي {ctx.label} — السداسي {semName(ctx.sem)}</p>
          </div>
        </div>

        <div className="p-4 border-b border-gray-100 bg-gray-50">
          <div className="grid grid-cols-3 gap-3">
            {[
              ['اللقب والاسم', `${prof?.last_name} ${prof?.first_name}`],
              ['الرتبة', prof?.rank],
              ['الخبرة', `${prof?.professional_experience} سنة`],
              ['آخر شهادة', prof?.highest_degree],
              ['التخصص', prof?.degree_speciality || '—'],
              ['تاريخ الإصدار', new Date().toLocaleDateString('ar-DZ')],
            ].map(([k, v]) => (
              <div key={k as string}>
                <p className="text-[10px] text-gray-400 mb-0.5">{k}</p>
                <p className="text-xs font-semibold text-gray-800">{v as string}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 space-y-4">
          {lectures.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-gray-100">
                <div className="w-6 h-6 rounded-lg bg-blue-50 flex items-center justify-center">
                  <BookOpen className="w-3.5 h-3.5 text-[#1a3a6b]" />
                </div>
                <span className="font-display font-bold text-sm text-gray-800">المحاضرات</span>
              </div>
              {lectures.map((l, i) => (
                <div key={i} className="flex gap-3 items-center p-3 rounded-xl mb-2 border border-blue-100 bg-blue-50/30">
                  <div className="flex-1">
                    <p className="font-bold text-gray-800 text-sm">{l.module_name}</p>
                    <p className="text-xs text-gray-500">{l.level_name}</p>
                  </div>
                  <span className="text-xs font-bold text-[#1a3a6b]">{l.weekly_hours.toFixed(2)}س/أسبوع</span>
                </div>
              ))}
            </div>
          )}
          {tds.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-gray-100">
                <div className="w-6 h-6 rounded-lg bg-teal-50 flex items-center justify-center">
                  <Users className="w-3.5 h-3.5 text-teal-600" />
                </div>
                <span className="font-display font-bold text-sm text-gray-800">الأعمال الموجهة</span>
              </div>
              {tds.map((t, i) => (
                <div key={i} className="flex gap-3 items-center p-3 rounded-xl mb-2 border border-teal-100 bg-teal-50/30">
                  <div className="flex-1">
                    <p className="font-bold text-gray-800 text-sm">{t.module_name}</p>
                    <p className="text-xs text-gray-500">{t.level_name} — {t.group_count === 1 ? 'فوج واحد' : t.group_count === 2 ? 'فوجان' : t.group_count + ' أفواج'}</p>
                  </div>
                  <span className="text-xs font-bold text-teal-700">{t.weekly_hours.toFixed(2)}س/أسبوع</span>
                </div>
              ))}
            </div>
          )}
          <div className="bg-[#1a3a6b] text-white rounded-xl p-3 text-center">
            <p className="text-xs text-blue-200">الحجم الساعي الأسبوعي الإجمالي</p>
            <p className="font-display font-bold text-lg">{totalHours.toFixed(2)} ساعة</p>
          </div>
        </div>

        <div className="px-4 pb-5">
          <div className="border border-gray-200 rounded-xl p-4 bg-gray-50">
            <div className="grid grid-cols-2 gap-8 mt-5">
              {['توقيع الأستاذ', 'إمضاء نائب العميد المكلف بالبيداغوجيا'].map(s => (
                <div key={s} className="border-t-2 border-dashed border-gray-300 pt-2 text-center">
                  <p className="text-xs text-gray-400">{s}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
// تاريخ YYYY-MM-DD ← DD/MM/YYYY (بدون تحويل مناطق زمنية)
function fmtInsertDate(d?: string | null): string {
  if (!d) return '';
  const [y, m, day] = String(d).slice(0, 10).split('-');
  return y && m && day ? `${day}/${m}/${y}` : String(d);
}

function AttendanceDownloadButton({ prof, assignment, initialView, autoNext, trigger, onClosed }: {
  prof: any; assignment: any;
  initialView?: 'list' | 'attendance';          // فتح النافذة مباشرة على تبويب
  autoNext?: boolean;                           // فتح الحصة التالية مباشرة
  trigger?: (open: () => void) => ReactNode;
  onClosed?: () => void;
}) {
  const [autoNextNow, setAutoNextNow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<any[] | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [onlyInserted, setOnlyInserted] = useState(false);
  const [view, setView] = useState<'list' | 'attendance'>('list');
  const levelName: string = assignment.level_name || '';

  // طلبة الفوج (نفس منطق المطابقة السابق) + تاريخ الإدراج إن وُجد
  async function fetchStudents(): Promise<any[]> {
    // الدالة تتحقق أن التكليف للأستاذ نفسه وتعيد طلبة فوجه فقط
    const { data, error } = await supabase.rpc('prof_students', { p_assignment_id: String(assignment.assignment_id || '') });
    if (error) return [];
    return data || [];
  }

  async function openList(next?: boolean) {
    setOpen(true);
    if (initialView) setView(initialView);
    setAutoNextNow(!!(next ?? autoNext));
    setListLoading(true);
    try { setList(await fetchStudents()); }
    catch { setList([]); }
    setListLoading(false);
  }

  async function download() {
    setLoading(true);
    try {
      const students: any[] = list ?? await fetchStudents();

      const groupStr = String(assignment.group_number).padStart(2, '0');
      const profName = `${prof?.last_name || ''} ${prof?.first_name || ''}`.trim();
      const sessions = 14;
      const totalCols = sessions + 2;

      const ws: any = {};
      const blackBorder = { style: 'thin', color: { rgb: '000000' } };
      const fullBorder  = { top: blackBorder, bottom: blackBorder, left: blackBorder, right: blackBorder };

      const cell = (r: number, c: number, v: string | number, bold: boolean, halign: string, border: any) => {
        const addr = XLSX.utils.encode_cell({ r, c });
        ws[addr] = {
          v, t: typeof v === 'number' ? 'n' : 's',
          s: {
            font:      { name: 'Calibri', sz: 12, bold },
            alignment: { horizontal: halign, vertical: 'center', readingOrder: 2, wrapText: false },
            border,
          },
        };
      };
      const empty = (r: number, c: number, border: any) => cell(r, c, '', false, 'center', border);
      const merge = (r: number, s: number, e: number) => ({ s: { r, c: s }, e: { r, c: e } });

      ws['!merges'] = [];

      cell(0, 0, 'جامعة محمد البشير الإبراهيمي — برج بوعريريج', true, 'center', {});
      for (let c = 1; c < totalCols; c++) empty(0, c, {});
      ws['!merges'].push(merge(0, 0, totalCols - 1));

      cell(1, 0, 'كلية الحقوق والعلوم السياسية', true, 'center', {});
      for (let c = 1; c < totalCols; c++) empty(1, c, {});
      ws['!merges'].push(merge(1, 0, totalCols - 1));

      for (let c = 0; c < totalCols; c++) empty(2, c, {});
      ws['!merges'].push(merge(2, 0, totalCols - 1));

      cell(3, 0, `المستوى: ${levelName}`, false, 'right', {});
      for (let c = 1; c < 5; c++) empty(3, c, {});
      ws['!merges'].push(merge(3, 0, 4));

      cell(3, 5, `الفوج: ${groupStr}`, false, 'center', {});
      for (let c = 6; c < 8; c++) empty(3, c, {});
      ws['!merges'].push(merge(3, 5, 7));

      cell(3, 8, `الأستاذ: ${profName}`, false, 'right', {});
      for (let c = 9; c < totalCols; c++) empty(3, c, {});
      ws['!merges'].push(merge(3, 8, totalCols - 1));

      cell(4, 0, `النوع: ${assignment.teaching_type || ''}`, false, 'right', {});
      for (let c = 1; c < 5; c++) empty(4, c, {});
      ws['!merges'].push(merge(4, 0, 4));

      cell(4, 5, `المقياس: ${assignment.module_name || ''}`, false, 'center', {});
      for (let c = 6; c < totalCols; c++) empty(4, c, {});
      ws['!merges'].push(merge(4, 5, totalCols - 1));

      for (let c = 0; c < totalCols; c++) empty(5, c, {});
      ws['!merges'].push(merge(5, 0, totalCols - 1));

      const headerFill = { fgColor: { rgb: 'D9D9D9' } };
      const hdrCell = (r: number, c: number, v: any, halign: string) => {
        const addr = XLSX.utils.encode_cell({ r, c });
        ws[addr] = { v, t: typeof v === 'number' ? 'n' : 's',
          s: { font: { name: 'Calibri', sz: 12, bold: true },
               alignment: { horizontal: halign, vertical: 'center', readingOrder: 2, wrapText: false },
               fill: headerFill,
               border: fullBorder } };
      };
      hdrCell(6, 0, 'الرقم', 'center');
      hdrCell(6, 1, 'اللقب والاسم', 'center');
      for (let i = 0; i < sessions; i++) {
        hdrCell(6, 2 + i, `ح${i + 1}`, 'center');
      }

      (students || []).forEach((s: any, i: number) => {
        const r = 7 + i;
        const baseName = `${s.last_name || ''} ${s.first_name || ''}`.trim();
        const fullName = s.groupe_since ? `${baseName} (إدراج ${fmtInsertDate(s.groupe_since)})` : baseName;
        cell(r, 0, i + 1,    false, 'center', fullBorder);
        cell(r, 1, fullName, false, 'right',  fullBorder);
        for (let c = 2; c < totalCols; c++) {
          empty(r, c, fullBorder);
        }
      });

      const totalRows = 7 + (students || []).length;
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totalRows - 1, c: totalCols - 1 } });
      const hasInserted = (students || []).some((s: any) => s.groupe_since);
      ws['!cols'] = [{ wch: 5 }, { wch: hasInserted ? 38 : 24 }, ...Array(sessions).fill({ wch: 3 })];
      ws['!rows'] = [
        { hpt: 22 }, { hpt: 22 }, { hpt: 8 }, { hpt: 20 }, { hpt: 20 }, { hpt: 8 }, { hpt: 20 },
        ...Array((students || []).length).fill({ hpt: 18 }),
      ];
      ws['!rightToLeft'] = true;
      (ws as any)['!sheetViews'] = [{ rightToLeft: true }];
      ws['!pageSetup']   = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
      ws['!margins']     = { left: 0.2, right: 0.2, top: 0.2, bottom: 0.2, header: 0.1, footer: 0.1 };

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `ف${groupStr}`);
      const fname = `كشف_ف${groupStr}_${levelName.replace(/\s+/g, '_')}_${(assignment.module_name || '').replace(/\s+/g, '_')}.xlsx`;
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });

      const unzipped = unzipSync(new Uint8Array(wbout));
      const sheetKey = 'xl/worksheets/sheet1.xml';
      if (unzipped[sheetKey]) {
        let xml = new TextDecoder().decode(unzipped[sheetKey]);
        xml = xml.replace(/<sheetView /g, '<sheetView rightToLeft="1" ');
        if (!xml.includes('<sheetViews>')) {
          xml = xml.replace('<sheetData>', '<sheetViews><sheetView rightToLeft="1" tabSelected="1" workbookViewId="0"/></sheetViews><sheetData>');
        }
        unzipped[sheetKey] = strToU8(xml);
      }
      const fixedOut = zipSync(unzipped);
      const blob = new Blob([fixedOut], { type: 'application/octet-stream' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href = url; a.download = fname;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a); URL.revokeObjectURL(url);
    } catch (err) {
      console.error('AttendanceDownload error:', err);
      alert('خطأ: ' + String(err));
    } finally {
      setLoading(false);
    }
  }

  const inserted = (list || []).filter((s: any) => s.groupe_since);
  const groupLabel = String(assignment.group_number ?? '').padStart(2, '0');
  const sectionLabel = assignment.section ? String(assignment.section).padStart(2, '0') : '';
  const profName = `${prof?.last_name || ''} ${prof?.first_name || ''}`.trim();
  const timeLabel = assignment.day
    ? `${assignment.day}${assignment.start_time ? ` ${assignment.start_time}` : ''}${assignment.end_time ? ` — ${assignment.end_time}` : ''}`
    : '';

  const q = query.trim();
  const shown = (list || [])
    .map((s: any, i: number) => ({ ...s, _n: i + 1 }))
    .filter((s: any) => !onlyInserted || s.groupe_since)
    .filter((s: any) => !q || `${s.last_name || ''} ${s.first_name || ''} ${s.mat_etudiant || ''}`.includes(q));

  function closeList() { setOpen(false); setQuery(''); setOnlyInserted(false); setView('list'); setAutoNextNow(false); onClosed?.(); }

  function printList() {
    if (!list || list.length === 0) return;
    const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const w = window.open('', '_blank');
    if (!w) { alert('المتصفح منع فتح نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع'); return; }
    const rows = list.map((s: any, i: number) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td>${esc(s.last_name)}</td>
        <td>${esc(s.first_name)}</td>
        <td class="c" dir="ltr">${esc(s.mat_etudiant)}</td>
        <td class="c">${s.groupe_since ? esc(fmtInsertDate(s.groupe_since)) : ''}</td>
      </tr>`).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>قائمة طلبة الفوج ${esc(groupLabel)}</title>
    <style>
      @page{size:A4 portrait;margin:14mm 12mm}
      body{font-family:Arial,sans-serif;direction:rtl;color:#000;font-size:12px}
      .header{text-align:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:12px;line-height:1.6;font-weight:bold;font-size:14px}
      h1{text-align:center;font-size:17px;margin:0 0 10px}
      .info{display:flex;flex-wrap:wrap;gap:6px 22px;margin-bottom:12px;font-size:12px}
      .info b{font-weight:bold}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #000;padding:5px 7px;text-align:right}
      th{background:#e5e5e5}
      .c{text-align:center}
    </style></head><body>
      <div class="header">
        <div>جامعة محمد البشير الإبراهيمي — برج بوعريريج</div>
        <div>كلية الحقوق والعلوم السياسية</div>
      </div>
      <h1>قائمة طلبة الفوج ${esc(groupLabel)}</h1>
      <div class="info">
        <span><b>المقياس:</b> ${esc(assignment.module_name || '')}</span>
        <span><b>المستوى:</b> ${esc(levelName)}</span>
        ${sectionLabel ? `<span><b>المجموعة:</b> ${esc(sectionLabel)}</span>` : ''}
        <span><b>الأستاذ:</b> ${esc(profName)}</span>
        ${timeLabel ? `<span><b>التوقيت:</b> ${esc(timeLabel)}</span>` : ''}
        <span><b>عدد الطلبة:</b> ${list.length}</span>
      </div>
      <table>
        <thead><tr><th class="c" style="width:34px">الرقم</th><th>اللقب</th><th>الاسم</th><th class="c">رقم التسجيل</th><th class="c" style="width:95px">تاريخ الإدراج</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <script>window.onload=function(){window.print();}<\/script>
    </body></html>`);
    w.document.close();
  }

  return (
    <div>
      {trigger ? trigger(() => openList()) : (
      <button
        onClick={() => openList(false)}
        className="flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-1.5 rounded-lg transition-all"
        style={{ background: 'rgba(201,162,39,0.12)', color: '#92400e', border: '1px solid rgba(201,162,39,0.3)' }}
      >
        <Users className="w-3 h-3" />
        قائمة الطلبة
      </button>
      )}

      {open && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4" dir="rtl" onClick={closeList}>
          <div className="bg-[#f1f4f9] rounded-2xl w-full max-w-4xl shadow-2xl flex flex-col overflow-hidden" style={{ height: '94vh' }} onClick={e => e.stopPropagation()}>

            {/* ── الرأس ── */}
            <div className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] text-white px-5 py-4 flex-shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[#c9a227] text-xs font-semibold mb-1">قائمة طلبة الفوج</p>
                  <h3 className="font-bold text-lg leading-snug">{assignment.module_name}</h3>
                </div>
                <button onClick={closeList}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center flex-shrink-0 transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex flex-wrap gap-2 mt-3 text-xs">
                <span className="bg-white/10 rounded-lg px-3 py-1.5">{levelName}</span>
                {sectionLabel && <span className="bg-white/10 rounded-lg px-3 py-1.5">المجموعة {sectionLabel}</span>}
                <span className="bg-[#c9a227] rounded-lg px-3 py-1.5 font-bold">الفوج {groupLabel}</span>
                {timeLabel && <span className="bg-white/10 rounded-lg px-3 py-1.5">{timeLabel}</span>}
                {assignment.room && assignment.room !== '—' && <span className="bg-white/10 rounded-lg px-3 py-1.5">القاعة: {assignment.room}</span>}
              </div>

              <div className={`${view === 'attendance' ? 'hidden sm:grid' : 'grid'} grid-cols-2 gap-3 mt-4 max-w-md`}>
                <div className="bg-white/10 rounded-xl px-4 py-3 text-center">
                  <p className="text-2xl font-bold">{listLoading || !list ? '…' : list.length}</p>
                  <p className="text-[11px] text-gray-300 mt-0.5">عدد الطلبة</p>
                </div>
                <div className="bg-white/10 rounded-xl px-4 py-3 text-center">
                  <p className="text-2xl font-bold text-amber-300">{listLoading || !list ? '…' : inserted.length}</p>
                  <p className="text-[11px] text-amber-200 mt-0.5">مُدرجون بتاريخ</p>
                </div>
              </div>
            </div>

            {/* ── التبويبان ── */}
            <div className="bg-white border-b border-gray-200 px-5 flex gap-1 flex-shrink-0">
              {([['list', 'قائمة الطلبة'], ['attendance', 'الغيابات']] as const).map(([key, label]) => (
                <button key={key} onClick={() => setView(key)}
                  className={`px-4 py-3 text-sm font-bold border-b-2 transition-colors ${
                    view === key ? 'border-[#c9a227] text-[#1a3a6b]' : 'border-transparent text-gray-400 hover:text-gray-600'
                  }`}>
                  {label}
                </button>
              ))}
            </div>

            {view === 'attendance' && (
              <div className="overflow-y-auto flex-1 px-3 sm:px-5 py-4">
                {listLoading || !list
                  ? <p className="text-center text-gray-400 text-sm py-16">جارٍ تحميل القائمة...</p>
                  : <AttendancePanel prof={prof} assignment={assignment} students={list} autoNext={autoNextNow} />}
              </div>
            )}

            {/* ── شريط الأدوات ── */}
            {view === 'list' && (
            <div className="bg-white border-b border-gray-200 px-5 py-3 flex flex-wrap items-center gap-2 flex-shrink-0">
              <div className="relative flex-1 min-w-[170px]">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input value={query} onChange={e => setQuery(e.target.value)}
                  placeholder="بحث بالاسم أو رقم التسجيل..."
                  className="w-full border border-gray-200 rounded-xl pr-9 pl-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30" />
              </div>
              {inserted.length > 0 && (
                <button onClick={() => setOnlyInserted(v => !v)}
                  className={`px-3 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                    onlyInserted ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-amber-700 border-amber-300 hover:bg-amber-50'
                  }`}>
                  المُدرجون فقط
                </button>
              )}
              <button onClick={download}
                disabled={loading || listLoading || !list || list.length === 0}
                className="flex items-center gap-2 bg-[#1a3a6b] hover:bg-[#0a1628] text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-40">
                <Download className="w-4 h-4" />
                {loading ? 'جارٍ التحميل...' : 'ورقة الحضور'}
              </button>
              <button onClick={printList}
                disabled={listLoading || !list || list.length === 0}
                className="flex items-center gap-2 bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-40">
                <Printer className="w-4 h-4" />
                طباعة القائمة
              </button>
            </div>
            )}

            {/* ── القائمة ── */}
            {view === 'list' && (
            <div className="overflow-y-auto flex-1 px-3 sm:px-5 py-4">
              {listLoading ? (
                <p className="text-center text-gray-400 text-sm py-16">جارٍ تحميل القائمة...</p>
              ) : !list || list.length === 0 ? (
                <p className="text-center text-gray-400 text-sm py-16">لا يوجد طلبة مسجّلون في هذا الفوج</p>
              ) : shown.length === 0 ? (
                <p className="text-center text-gray-400 text-sm py-16">لا توجد نتائج مطابقة</p>
              ) : (
                <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-[#1a3a6b] text-white text-xs">
                          <th className="px-3 py-3 text-center font-bold w-12">الرقم</th>
                          <th className="px-3 py-3 text-right font-bold">اللقب</th>
                          <th className="px-3 py-3 text-right font-bold">الاسم</th>
                          <th className="px-3 py-3 text-center font-bold hidden sm:table-cell">رقم التسجيل</th>
                          <th className="px-3 py-3 text-center font-bold whitespace-nowrap">تاريخ الإدراج</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((s: any) => (
                          <tr key={s._n} className={`border-b border-gray-100 last:border-b-0 ${s.groupe_since ? 'bg-amber-50' : s._n % 2 === 0 ? 'bg-gray-50/60' : 'bg-white'}`}>
                            <td className="px-3 py-3 text-center text-gray-400 font-bold">{s._n}</td>
                            <td className="px-3 py-3 font-bold text-gray-800">
                              {s.last_name}
                              <span className="block sm:hidden text-[10px] font-normal text-gray-400 font-mono mt-0.5" dir="ltr" style={{ textAlign: 'right' }}>{s.mat_etudiant}</span>
                            </td>
                            <td className="px-3 py-3 text-gray-700">{s.first_name}</td>
                            <td className="px-3 py-3 text-center text-gray-500 font-mono text-xs hidden sm:table-cell" dir="ltr">{s.mat_etudiant}</td>
                            <td className="px-3 py-3 text-center whitespace-nowrap">
                              {s.groupe_since
                                ? <span className="inline-block bg-amber-500 text-white text-xs font-bold px-2.5 py-1 rounded-full">{fmtInsertDate(s.groupe_since)}</span>
                                : <span className="text-gray-300">—</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ═══ قائمة طلبة المحاضرة: كل طلبة المجموعة مرتبين أبجدياً مع رقم الفوج ═══
function LectureListButton({ prof, assignment }: { prof: any; assignment: any }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<any[] | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const levelName: string = assignment.level_name || '';
  const section = assignment.section;
  const sectionLabel = section != null ? String(section).padStart(2, '0') : '';
  const profName = `${prof?.last_name || ''} ${prof?.first_name || ''}`.trim();
  const g2 = (g: any) => (g == null || g === '' ? '—' : String(g).padStart(2, '0'));

  async function fetchStudents(): Promise<any[]> {
    if (section == null) return [];
    const { data, error } = await supabase.rpc('prof_students', { p_assignment_id: String(assignment.assignment_id || '') });
    if (error) return [];
    return (data || []).sort((a: any, b: any) =>
      `${a.last_name || ''} ${a.first_name || ''}`.localeCompare(`${b.last_name || ''} ${b.first_name || ''}`, 'ar'));
  }

  async function openList() {
    setOpen(true);
    setListLoading(true);
    try { setList(await fetchStudents()); } catch { setList([]); }
    setListLoading(false);
  }
  function closeList() { setOpen(false); setQuery(''); }

  const q = query.trim();
  const shown = (list || [])
    .map((s: any, i: number) => ({ ...s, _n: i + 1 }))
    .filter((s: any) => !q || `${s.last_name || ''} ${s.first_name || ''} ${s.mat_etudiant || ''}`.includes(q));

  function printList() {
    if (!list || list.length === 0) return;
    const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const w = window.open('', '_blank');
    if (!w) { alert('المتصفح منع فتح نافذة الطباعة — اسمح بالنوافذ المنبثقة لهذا الموقع'); return; }
    const rows = list.map((s: any, i: number) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td>${esc(s.last_name)}</td>
        <td>${esc(s.first_name)}</td>
        <td class="c" dir="ltr">${esc(s.mat_etudiant)}</td>
        <td class="c">${esc(g2(s.groupe))}</td>
      </tr>`).join('');
    w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><title>قائمة طلبة المجموعة ${esc(sectionLabel)}</title>
    <style>
      @page{size:A4 portrait;margin:14mm 12mm}
      body{font-family:Arial,sans-serif;direction:rtl;color:#000;font-size:12px}
      .header{text-align:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:12px;line-height:1.6;font-weight:bold;font-size:14px}
      h1{text-align:center;font-size:17px;margin:0 0 10px}
      .info{display:flex;flex-wrap:wrap;gap:6px 22px;margin-bottom:12px;font-size:12px}
      table{width:100%;border-collapse:collapse}
      thead{display:table-header-group}
      tr{page-break-inside:avoid}
      th,td{border:1px solid #000;padding:4px 7px;text-align:right}
      th{background:#e5e5e5}
      .c{text-align:center}
    </style></head><body>
      <div class="header">
        <div>جامعة محمد البشير الإبراهيمي — برج بوعريريج</div>
        <div>كلية الحقوق والعلوم السياسية</div>
      </div>
      <h1>قائمة طلبة المجموعة ${esc(sectionLabel)}</h1>
      <div class="info">
        <span><b>المقياس:</b> ${esc(assignment.module_name || '')}</span>
        <span><b>المستوى:</b> ${esc(levelName)}</span>
        <span><b>الأستاذ:</b> ${esc(profName)}</span>
        <span><b>عدد الطلبة:</b> ${list.length}</span>
      </div>
      <table>
        <thead><tr><th class="c" style="width:38px">الرقم</th><th>اللقب</th><th>الاسم</th><th class="c">رقم التسجيل</th><th class="c" style="width:50px">الفوج</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <script>window.onload=function(){window.print();}<\/script>
    </body></html>`);
    w.document.close();
  }

  function downloadExcel() {
    if (!list || list.length === 0) return;
    setBusy(true);
    try {
      const border = { style: 'thin', color: { rgb: '000000' } };
      const full = { top: border, bottom: border, left: border, right: border };
      const ws: any = {};
      const put = (r: number, c: number, v: any, o: { bold?: boolean; h?: string; b?: any; fill?: boolean } = {}) => {
        ws[XLSX.utils.encode_cell({ r, c })] = {
          v, t: typeof v === 'number' ? 'n' : 's',
          s: {
            font: { name: 'Calibri', sz: 12, bold: !!o.bold },
            alignment: { horizontal: o.h || 'right', vertical: 'center', readingOrder: 2 },
            border: o.b || {},
            ...(o.fill ? { fill: { fgColor: { rgb: 'D9D9D9' } } } : {}),
          },
        };
      };
      const COLS = 5;
      const line = (r: number, text: string, bold = false, h = 'center') => {
        put(r, 0, text, { bold, h });
        for (let c = 1; c < COLS; c++) put(r, c, '');
        ws['!merges'].push({ s: { r, c: 0 }, e: { r, c: COLS - 1 } });
      };
      ws['!merges'] = [];
      line(0, 'جامعة محمد البشير الإبراهيمي — برج بوعريريج', true);
      line(1, 'كلية الحقوق والعلوم السياسية', true);
      line(2, `قائمة طلبة المجموعة ${sectionLabel} — ${levelName}`, true);
      line(3, `المقياس: ${assignment.module_name || ''} — الأستاذ: ${profName} — عدد الطلبة: ${list.length}`, false);
      ['الرقم', 'اللقب', 'الاسم', 'رقم التسجيل', 'الفوج'].forEach((h, c) => put(5, c, h, { bold: true, h: 'center', b: full, fill: true }));
      list.forEach((s: any, i: number) => {
        const r = 6 + i;
        put(r, 0, i + 1, { h: 'center', b: full });
        put(r, 1, s.last_name || '', { b: full });
        put(r, 2, s.first_name || '', { b: full });
        put(r, 3, String(s.mat_etudiant || ''), { h: 'center', b: full });
        put(r, 4, g2(s.groupe), { h: 'center', b: full });
      });
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 5 + list.length, c: COLS - 1 } });
      ws['!cols'] = [{ wch: 7 }, { wch: 22 }, { wch: 22 }, { wch: 18 }, { wch: 8 }];
      ws['!pageSetup'] = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `م${sectionLabel}`);
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
      const unzipped = unzipSync(new Uint8Array(wbout));
      const key = 'xl/worksheets/sheet1.xml';
      if (unzipped[key]) {
        let xml = new TextDecoder().decode(unzipped[key]);
        xml = xml.replace(/<sheetView /g, '<sheetView rightToLeft="1" ');
        if (!xml.includes('<sheetViews>')) {
          xml = xml.replace('<sheetData>', '<sheetViews><sheetView rightToLeft="1" tabSelected="1" workbookViewId="0"/></sheetViews><sheetData>');
        }
        unzipped[key] = strToU8(xml);
      }
      const blob = new Blob([zipSync(unzipped)], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `قائمة_م${sectionLabel}_${levelName.replace(/\s+/g, '_')}_${(assignment.module_name || '').replace(/\s+/g, '_')}.xlsx`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert('خطأ: ' + String(err));
    } finally {
      setBusy(false);
    }
  }

  // ملف موودل للمجموعة: بريد الطالب;الفوج — بدون كلمات السر
  const [mdlBusy, setMdlBusy] = useState(false);
  const [mdlMsg, setMdlMsg] = useState('');
  async function downloadMoodleFile() {
    setMdlBusy(true); setMdlMsg('');
    try {
      const students = await fetchStudents();
      if (students.length === 0) { setMdlMsg('لا يوجد طلبة في هذه المجموعة'); return; }
      const { data, error } = await supabase.rpc('moodle_group_file', { p_student_ids: students.map((x: any) => x.id) });
      if (error || !data) { setMdlMsg('تعذّر إنشاء الملف، حاول لاحقاً'); return; }
      const rows: { email: string; groupe: string }[] = data.rows || [];
      if (rows.length === 0) { setMdlMsg('لا يوجد طالب جاهز لهذا الملف'); return; }
      const lines = rows.map(r => `${r.email};الفوج ${String(r.groupe).padStart(2, '0')}`);
      const text = '\r\n\r\n' + lines.join('\r\n') + '\r\n';
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `موودل_م${sectionLabel}_${(assignment.module_name || '').replace(/\s+/g, '_')}.txt`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      const skipped: string[] = [];
      if (data.no_account) skipped.push(`${data.no_account} بلا حساب موودل`);
      if (data.no_group) skipped.push(`${data.no_group} بلا فوج`);
      if (data.not_valid) skipped.push(`${data.not_valid} غير مسجَّلين نهائياً`);
      setMdlMsg(`تم: ${rows.length} طالباً` + (skipped.length ? ` — غير مدرجين: ${skipped.join('، ')}` : ''));
    } catch {
      setMdlMsg('حدث خطأ، حاول لاحقاً');
    } finally {
      setMdlBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
      <button onClick={openList}
        className="flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-1.5 rounded-lg transition-all"
        style={{ background: 'rgba(37,99,235,0.08)', color: '#1e40af', border: '1px solid rgba(37,99,235,0.25)' }}>
        <Users className="w-3 h-3" />
        قائمة الطلبة
      </button>
      <button onClick={downloadMoodleFile} disabled={mdlBusy}
        className="flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-1.5 rounded-lg transition-all disabled:opacity-50"
        style={{ background: 'rgba(201,162,39,0.12)', color: '#7a5c00', border: '1px solid rgba(201,162,39,0.4)' }}>
        <FileText className="w-3 h-3" />
        {mdlBusy ? 'جارٍ الإنشاء...' : 'ملف موودل'}
      </button>
      </div>
      {mdlMsg && <p className="text-[10px] text-gray-500 max-w-[180px] text-right leading-4">{mdlMsg}</p>}

      {open && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4" dir="rtl" onClick={closeList}>
          <div className="bg-[#f1f4f9] rounded-2xl w-full max-w-4xl shadow-2xl flex flex-col overflow-hidden" style={{ height: '94vh' }} onClick={e => e.stopPropagation()}>
            <div className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] text-white px-5 py-4 flex-shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[#c9a227] text-xs font-semibold mb-1">قائمة طلبة المحاضرة</p>
                  <h3 className="font-bold text-lg leading-snug">{assignment.module_name}</h3>
                </div>
                <button onClick={closeList}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center flex-shrink-0 transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-3 text-xs">
                <span className="bg-white/10 rounded-lg px-3 py-1.5">{levelName}</span>
                {sectionLabel && <span className="bg-[#c9a227] rounded-lg px-3 py-1.5 font-bold">المجموعة {sectionLabel}</span>}
                <span className="bg-white/10 rounded-lg px-3 py-1.5">عدد الطلبة: <b>{listLoading || !list ? '…' : list.length}</b></span>
              </div>
            </div>

            <div className="bg-white border-b border-gray-200 px-5 py-3 flex flex-wrap items-center gap-2 flex-shrink-0">
              <div className="relative flex-1 min-w-[170px]">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input value={query} onChange={e => setQuery(e.target.value)}
                  placeholder="بحث بالاسم أو رقم التسجيل..."
                  className="w-full border border-gray-200 rounded-xl pr-9 pl-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30" />
              </div>
              <button onClick={downloadExcel} disabled={busy || listLoading || !list || list.length === 0}
                className="flex items-center gap-2 bg-[#1a3a6b] hover:bg-[#0a1628] text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-40">
                <Download className="w-4 h-4" />
                {busy ? 'جارٍ التحميل...' : 'Excel'}
              </button>
              <button onClick={printList} disabled={listLoading || !list || list.length === 0}
                className="flex items-center gap-2 bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-40">
                <Printer className="w-4 h-4" />
                طباعة
              </button>
            </div>

            <div className="overflow-y-auto flex-1 px-3 sm:px-5 py-4">
              {listLoading ? (
                <p className="text-center text-gray-400 text-sm py-16">جارٍ تحميل القائمة...</p>
              ) : !list || list.length === 0 ? (
                <p className="text-center text-gray-400 text-sm py-16">لا يوجد طلبة مسجّلون في هذه المجموعة</p>
              ) : shown.length === 0 ? (
                <p className="text-center text-gray-400 text-sm py-16">لا توجد نتائج مطابقة</p>
              ) : (
                <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-[#1a3a6b] text-white text-xs">
                          <th className="px-3 py-3 text-center font-bold w-12">الرقم</th>
                          <th className="px-3 py-3 text-right font-bold">اللقب</th>
                          <th className="px-3 py-3 text-right font-bold">الاسم</th>
                          <th className="px-3 py-3 text-center font-bold hidden sm:table-cell">رقم التسجيل</th>
                          <th className="px-3 py-3 text-center font-bold w-16">الفوج</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((s: any) => (
                          <tr key={s.id} className={`border-b border-gray-100 last:border-b-0 ${s._n % 2 === 0 ? 'bg-gray-50/60' : 'bg-white'}`}>
                            <td className="px-3 py-2.5 text-center text-gray-400 font-bold">{s._n}</td>
                            <td className="px-3 py-2.5 font-bold text-gray-800">
                              {s.last_name}
                              <span className="block sm:hidden text-[10px] font-normal text-gray-400 font-mono mt-0.5" dir="ltr" style={{ textAlign: 'right' }}>{s.mat_etudiant}</span>
                            </td>
                            <td className="px-3 py-2.5 text-gray-700">{s.first_name}</td>
                            <td className="px-3 py-2.5 text-center text-gray-500 font-mono text-xs hidden sm:table-cell" dir="ltr">{s.mat_etudiant}</td>
                            <td className="px-3 py-2.5 text-center font-bold text-[#1a3a6b]">{g2(s.groupe)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ألوان افتراضية للتخصصات (تُطبَّق بالترتيب)
const SPEC_COLORS = ['#1a3a6b', '#7c3aed', '#0891b2', '#16a34a', '#ea580c', '#db2777', '#d97706'];

// صلاحية عنوان المذكرة: 3 كلمات حقيقية على الأقل و15 حرفاً (القاعدة نفسها مفروضة في قاعدة البيانات)
const titleLetters = (t: any) => (String(t ?? '').match(/[ء-يA-Za-zÀ-ÿ]/g) || []).length;
const titleWords = (t: any) => String(t ?? '').trim().split(/\s+/).filter(w => titleLetters(w) >= 2).length;
const isValidTitle = (t: any) => titleLetters(t) >= 15 && titleWords(t) >= 3;
const normTitle = (t: any) => String(t ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// مذكرات التخرج — المرحلة 1: اقتراح العناوين بتخصصات ديناميكية
function ThesisProposalsTab({ prof }: any) {
  const [specialities, setSpecialities] = useState<any[]>([]);
  const [proposals, setProposals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeForm, setActiveForm] = useState<string | null>(null); // speciality id
  const [editItem, setEditItem] = useState<any>(null);
  const [form, setForm] = useState({ title_ar: '', title_fr: '', description: '', en: false });
  const [error, setError] = useState('');
  // تخصصات فتح فيها رئيس القسم أو نائب العميد التعديل لهذا الأستاذ
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(new Set());
  const [deadlineOver, setDeadlineOver] = useState(false);


  async function load() {
    setLoading(true);
    // جلب الموعد النهائي من academic_settings
    const { data: settingsRow } = await supabase
      .from('academic_settings')
      .select('thesis_deadline')
      .eq('academic_year', ctx.year)
      .single();
    const deadline = settingsRow?.thesis_deadline;
    const deadlinePassed = deadline ? new Date(deadline) < new Date() : false;

    // السماحات بالتعديل النشطة لهذا الأستاذ (إن لم يكن الجدول موجوداً: لا شيء)
    let unlocked = new Set<string>();
    if (prof?.id) {
      const { data: ul, error: ulErr } = await supabase
        .from('thesis_edit_unlocks')
        .select('level_id')
        .eq('professor_id', prof.id)
        .eq('academic_year', ctx.year)
        .is('closed_at', null);
      if (!ulErr) unlocked = new Set((ul || []).map((u: any) => String(u.level_id)));
    }
    setUnlockedIds(unlocked);

    // تخصصات فيها عناوين لهذا الأستاذ: تبقى ظاهرة للاطلاع بعد الموعد
    const { data: mineRows } = await supabase.from('thesis_proposals').select('speciality')
      .eq('professor_id', prof?.id).eq('academic_year', ctx.year);
    const mine = new Set((mineRows || []).map((r: any) => String(r.speciality)));

    // جلب كل ماستر 2 المفعّل — الأستاذ يرى كل التخصصات المفتوحة
    const { data: levelsData } = await supabase
      .from('levels')
      .select('id, name_ar, thesis_min, thesis_max, thesis_enabled')
      .order('name_ar', { ascending: true });

    // فلترة ماستر 2 فقط + مفعّل + الموعد لم ينته
    const specs = (levelsData || [])
      .filter((l: any) => {
        const name = (l.name_ar || '').trim();
        const isMaster2 = name.includes('ماستر 2') || name.includes('Master 2') || name.includes('master 2');
        // مفتوح للجميع، أو مفتوح لهذا الأستاذ بالذات بسماح من الإدارة (ولو بعد الموعد)
        return isMaster2 && ((l.thesis_enabled === true && !deadlinePassed) || unlocked.has(String(l.id)) || mine.has(String(l.id)));
      })
      .map((l: any) => ({
        id: l.id,
        // بعد الموعد (أو تخصص غير مفعّل): للاطلاع فقط، إلا بسماح من الإدارة
        readOnly: !((l.thesis_enabled === true && !deadlinePassed) || unlocked.has(String(l.id))),
        label: l.name_ar,
        min: l.thesis_min ?? 1,
        max: l.thesis_max,   // null = لا حد أقصى
        color: '#1a3a6b',    // لون موحّد للمنصة
      }));
    setSpecialities(specs);
    setDeadlineOver(deadlinePassed);

    // جلب المقترحات
    const { data } = await supabase
      .from('thesis_proposals')
      .select('*')
      .eq('professor_id', prof?.id)
      .eq('academic_year', ctx.year)
      .order('proposal_order', { ascending: true });
    setProposals(data || []);
    setLoading(false);
  }

  useEffect(() => { load(); }, []); // نجلب levels بمجرد فتح التبويب بغض النظر عن prof

  function bySpec(specId: string | number) {
    return proposals
      .filter(p => String(p.speciality) === String(specId))
      .sort((a, b) => a.proposal_order - b.proposal_order);
  }

  function openAdd(specId: string) {
    setEditItem(null);
    setForm({ title_ar: '', title_fr: '', description: '', en: false });
    setError('');
    setActiveForm(specId);
  }

  function openEdit(item: any) {
    setEditItem(item);
    setForm({
      title_ar: item.title_ar || '',
      title_fr: item.title_fr || '',
      description: item.description || '',
      en: isEnglishThesis(item.title_ar),
    });
    setError('');
    setActiveForm(item.speciality);
  }

  function cancelForm() {
    setActiveForm(null);
    setEditItem(null);
    setError('');
  }

  async function save(specId: string) {
    if (!form.title_ar.trim()) { setError('العنوان إلزامي'); return; }
    if (form.en && !isEnglishThesis(form.title_ar)) { setError('المذكرة باللغة الإنجليزية: اكتب العنوان بالإنجليزية فقط، دون حروف عربية.'); return; }
    if (!form.en && !/[\u0600-\u06FF]/.test(form.title_ar)) { setError('اكتب العنوان بالعربية. إن كانت المذكرة تُنجز بالإنجليزية فاختر «المذكرة باللغة الإنجليزية».'); return; }
    if (!isValidTitle(form.title_ar)) {
      setError('العنوان غير صالح: اكتب عنواناً حقيقياً (3 كلمات على الأقل و15 حرفاً، دون نقاط أو رموز).');
      return;
    }
    const dupe = bySpec(specId).some(p => (!editItem || p.id !== editItem.id) && normTitle(p.title_ar) === normTitle(form.title_ar));
    if (dupe) { setError('هذا العنوان مودَع من قبل في هذا التخصص.'); return; }
    setSaving(true);
    setError('');

    if (editItem) {
      const { error: err } = await supabase.from('thesis_proposals').update({
        title_ar: form.title_ar.trim(),
        title_fr: form.en ? null : (form.title_fr.trim() || null),
        description: form.description.trim() || null,
      }).eq('id', editItem.id);
      setSaving(false);
      if (err) { setError(err.message?.includes('العنوان') ? err.message : 'حدث خطأ، حاول مجدداً'); return; }
    } else {
      const existing = bySpec(specId);
      const spec = specialities.find((s: any) => String(s.id) === String(specId))!;
      // spec.max = null تعني لا حد أقصى
      if (spec.max !== null && existing.length >= spec.max) {
        setError(`الحد الأقصى لهذا التخصص ${spec.max} عناوين`);
        setSaving(false);
        return;
      }
      const { error: err } = await supabase.from('thesis_proposals').insert({
        professor_id: prof?.id,
        academic_year: ctx.year,
        title_ar: form.title_ar.trim(),
        title_fr: form.en ? null : (form.title_fr.trim() || null),
        level_id: String(specId),
        speciality: String(specId),
        description: form.description.trim() || null,
        status: 'مقترح',
        proposal_order: existing.length + 1,
      });
      setSaving(false);
      if (err) { setError(err.message?.includes('العنوان') ? err.message : 'حدث خطأ، حاول مجدداً'); return; }
    }

    setActiveForm(null);
    setEditItem(null);
    load();
  }

  async function remove(item: any) {
    await supabase.from('thesis_proposals').delete().eq('id', item.id);
    // إعادة ترقيم الترتيب في هذا التخصص
    const remaining = bySpec(item.speciality).filter(p => p.id !== item.id);
    for (let i = 0; i < remaining.length; i++) {
      await supabase.from('thesis_proposals').update({ proposal_order: i + 1 }).eq('id', remaining[i].id);
    }
    load();
  }

  async function moveUp(item: any) {
    const list = bySpec(item.speciality);
    const idx = list.findIndex(p => p.id === item.id);
    if (idx <= 0) return;
    const prev = list[idx - 1];
    await supabase.from('thesis_proposals').update({ proposal_order: idx }).eq('id', item.id);
    await supabase.from('thesis_proposals').update({ proposal_order: idx + 1 }).eq('id', prev.id);
    load();
  }

  async function moveDown(item: any) {
    const list = bySpec(item.speciality);
    const idx = list.findIndex(p => p.id === item.id);
    if (idx >= list.length - 1) return;
    const next = list[idx + 1];
    await supabase.from('thesis_proposals').update({ proposal_order: idx + 2 }).eq('id', item.id);
    await supabase.from('thesis_proposals').update({ proposal_order: idx + 1 }).eq('id', next.id);
    load();
  }

  // تحقق من اكتمال الحد الأدنى في كل التخصصات
  const editableSpecs = specialities.filter((s: any) => !s.readOnly);
  const closed = specialities.length > 0 && editableSpecs.length === 0;   // انتهى الأجل: للاطلاع فقط
  const allMinMet = editableSpecs.length > 0 && editableSpecs.every(spec => {
    const l = bySpec(spec.id);
    // الحد الأدنى من العناوين الصالحة، ولا يبقى أي عنوان غير صالح قبل الإرسال
    return l.filter(p => isValidTitle(p.title_ar)).length >= spec.min && l.every(p => isValidTitle(p.title_ar));
  });
  // العداد: كل العناوين (مقترح + مُرسَل)
  const totalProposals = proposals.length;
  // هل أُرسلت بالفعل: لا يبقى أي عنوان «مقترح» (المقبول والمرفوض مُرسَل أصلاً)
  const alreadySubmitted = proposals.length > 0 && !proposals.some(p => p.status === 'مقترح');

  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);

  async function submitAll() {
    if (!allMinMet) return;
    setSubmitting(true);
    // العناوين «المقترحة» فقط تصبح مُرسَلة — المقبول والمرفوض يبقى على حاله
    await supabase.from('thesis_proposals')
      .update({ status: 'مُرسَل' })
      .eq('professor_id', prof?.id)
      .eq('academic_year', ctx.year)
      .eq('status', 'مقترح');
    // إعادة الإرسال تُغلق أي سماح بالتعديل كان مفتوحاً
    if (unlockedIds.size > 0) {
      await supabase.from('thesis_edit_unlocks')
        .update({ closed_at: new Date().toISOString(), closed_reason: 'أعاد الأستاذ الإرسال' })
        .eq('professor_id', prof?.id)
        .eq('academic_year', ctx.year)
        .is('closed_at', null);
    }
    setSubmitting(false);
    setShowSubmitConfirm(false);
    load();
  }

  if (loading) return (
    <div className="flex justify-center p-10">
      <div className="animate-spin h-6 w-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full" />
    </div>
  );

  return (
    <div className="space-y-4 animate-fade-in" dir="rtl">
      {/* Header */}
      <div className="bg-gradient-to-l from-[#0a1628] to-[#1a3a6b] rounded-2xl p-5 text-white relative overflow-hidden">
        <div className="absolute inset-0 opacity-[0.04]"
          style={{ backgroundImage: 'radial-gradient(#c9a227 1px,transparent 1px)', backgroundSize: '18px 18px' }} />
        <div className="relative">
          <div className="flex items-center gap-2 mb-1">
            <div className="w-6 h-6 rounded-lg bg-[#c9a227]/20 border border-[#c9a227]/30 flex items-center justify-center">
              <ScrollText className="w-3.5 h-3.5 text-[#c9a227]" />
            </div>
            <span className="text-[#c9a227] text-xs font-semibold">مذكرات التخرج — ماستر 2</span>
          </div>
          <h2 className="font-display font-bold text-base mt-1">اقتراح عناوين المذكرات</h2>
          <p className="text-gray-300 text-xs mt-1">الموسم الجامعي {ctx.year} — يُرجى تعبئة جميع التخصصات بالحد الأدنى المطلوب</p>
        </div>
        <div className="relative mt-3 pt-3 border-t border-white/10">
          <div className="flex items-center justify-between text-xs text-gray-300">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-400 inline-block" /> مقترح</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-purple-400 inline-block" /> مُرسَل</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-400 inline-block" /> مقبول</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400 inline-block" /> مرفوض</span>
            </div>
            <span className="font-bold text-white">{totalProposals} عنوان</span>
          </div>
        </div>
      </div>

      {/* Speciality sections — فصل واضح بين التخصصات */}

      {specialities.length === 0 && !loading && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-center text-amber-700 text-sm">
          {deadlineOver ? 'انتهى أجل اقتراح العناوين.' : 'لم يتم تفعيل أي تخصص بعد — يرجى مراجعة الإدارة'}
        </div>
      )}
      {closed && (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-center text-gray-600 text-sm">
          انتهى أجل اقتراح العناوين. عناوينك معروضة للاطلاع فقط.
        </div>
      )}

      <div className="flex flex-col gap-8">
        {specialities.map((spec, specIdx) => {
          const list = bySpec(spec.id);
          const count = list.filter(p => isValidTitle(p.title_ar)).length;   // الصالحة فقط
          const invalidCount = list.length - count;
          const metMin = count >= spec.min;
          const atMax = spec.max !== null && list.length >= spec.max;
          // canAdd: لا يمكن الإضافة إذا أُرسلت العناوين أو اكتمل العدد الأقصى — إلا بسماح من الإدارة
          const specUnlocked = unlockedIds.has(String(spec.id));
          const specSubmitted = list.length > 0 && !list.some(p => p.status === 'مقترح');
          const canAdd = !spec.readOnly && (!specSubmitted || specUnlocked) && !atMax;

          return (
            <div key={spec.id} className="rounded-2xl overflow-hidden border border-[#1a3a6b]/20 shadow-sm">

              {specUnlocked && (
                <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 text-amber-800 text-sm flex items-start gap-2">
                  <Unlock className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>سُمح لك بتعديل مقترحاتك في هذا التخصص. بعد الانتهاء، أعد الإرسال من الأسفل.</span>
                </div>
              )}

              {/* ═══ رأس التخصص ═══ */}
              <div className="px-6 py-5 bg-[#1a3a6b]/5 border-b border-[#1a3a6b]/15">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    {/* رقم + اسم التخصص */}
                    <div className="flex items-center gap-3 mb-4">
                      <span className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold flex-shrink-0 bg-[#1a3a6b]">
                        {specIdx + 1}
                      </span>
                      <h3 className="font-bold text-[#1a3a6b] text-base leading-snug">{spec.label}</h3>
                    </div>

                    {/* الحد الأدنى / الأقصى بشكل واضح */}
                    <div className="mr-12 flex flex-col gap-2">
                      <div className="flex items-center gap-6 flex-wrap text-sm">
                        <span className="text-gray-600">
                          الحد الأدنى المطلوب:
                          <span className="font-bold text-[#1a3a6b] mr-1">{spec.min} عناوين</span>
                        </span>
                        {spec.max !== null && (
                          <span className="text-gray-600">
                            الحد الأقصى المسموح:
                            <span className="font-bold text-[#1a3a6b] mr-1">{spec.max} عناوين</span>
                          </span>
                        )}
                      </div>

                      {/* عداد + شريط التقدم */}
                      <div className="flex items-center gap-3">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                          metMin ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                        }`}>
                          {metMin ? `✓ ${count} عناوين — الحد الأدنى مكتمل` : `${count} من ${spec.min} عناوين مطلوبة`}
                        </span>
                        {invalidCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-red-100 text-red-700 font-bold">
                            ⚠ {invalidCount} عنوان غير صالح لا يُحتسب
                          </span>
                        )}
                        {spec.max !== null && list.length >= spec.max && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-blue-100 text-blue-700 font-bold">
                            ✓ وصلت للحد الأقصى
                          </span>
                        )}
                      </div>

                      {spec.max !== null && (
                        <div className="h-2 bg-white rounded-full overflow-hidden border border-[#1a3a6b]/10 max-w-xs">
                          <div className="h-full rounded-full transition-all duration-700 bg-[#1a3a6b]"
                            style={{ width: `${Math.min(100, Math.round((count / spec.max) * 100))}%` }} />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* زر إضافة */}
                  {canAdd ? (
                    <button
                      onClick={() => openAdd(spec.id)}
                      className="flex-shrink-0 flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all bg-[#1a3a6b] text-white hover:bg-[#0f2347] shadow-sm">
                      <Plus className="w-4 h-4" />
                      <span>إضافة عنوان</span>
                    </button>
                  ) : spec.readOnly ? (
                    <span className="flex-shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium bg-gray-100 text-gray-500">
                      <Lock className="w-3.5 h-3.5" /> للاطلاع فقط
                    </span>
                  ) : specSubmitted && !specUnlocked ? (
                    <span className="flex-shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium bg-green-50 text-green-700 border border-green-200">
                      <Lock className="w-3.5 h-3.5" /> تم الإرسال
                    </span>
                  ) : (
                    <span className="flex-shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium bg-gray-100 text-gray-400">
                      اكتمل العدد الأقصى
                    </span>
                  )}
                </div>
              </div>

              {/* ═══ قائمة العناوين المقترحة ═══ */}
              {list.length > 0 ? (
                <div className="bg-white divide-y divide-gray-100">
                  {list.map((p, i) => {
                    const canEdit = p.status === 'مقترح' && !spec.readOnly;
                    return (
                      <div key={p.id} className="px-6 py-5">
                        {/* سطر أول: الرقم + الحالة + أزرار */}
                        <div className="flex items-center justify-between gap-3 mb-3">
                          <div className="flex items-center gap-3">
                            <span className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm flex-shrink-0 bg-[#1a3a6b]/10 text-[#1a3a6b]">
                              {p.proposal_order}
                            </span>
                            <StatusBadge status={p.status} />
                            {!isValidTitle(p.title_ar) && (
                              <span className="text-[11px] bg-red-100 text-red-700 font-bold rounded-full px-2 py-0.5">عنوان غير صالح — يجب تعويضه</span>
                            )}
                          </div>
                          {canEdit && (
                            <div className="flex items-center gap-1">
                              <button onClick={() => moveUp(p)} disabled={i === 0} title="رفع الأولوية"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-300 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-20 transition-all">
                                <ArrowUp className="w-4 h-4" />
                              </button>
                              <button onClick={() => moveDown(p)} disabled={i === list.length - 1} title="خفض الأولوية"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-300 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-20 transition-all">
                                <ArrowDown className="w-4 h-4" />
                              </button>
                              <button onClick={() => openEdit(p)} title="تعديل"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-300 hover:text-[#1a3a6b] hover:bg-blue-50 transition-all">
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button onClick={() => remove(p)} title="حذف"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-300 hover:text-red-500 hover:bg-red-50 transition-all">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* عنوان المذكرة */}
                        <div className="mr-11">
                          <ThesisTitle t={p.title_ar} className="font-semibold text-gray-800 text-base leading-relaxed" />
                          {p.title_fr && !isEnglishThesis(p.title_ar) && (
                            <p className="text-gray-400 text-sm mt-1 leading-relaxed" dir="ltr">{p.title_fr}</p>
                          )}
                          {p.description && (
                            <p className="text-gray-500 text-sm mt-2 leading-relaxed border-r-2 border-gray-100 pr-3">{p.description}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white px-6 py-10 text-center">
                  <ScrollText className="w-10 h-10 mx-auto mb-3 text-[#1a3a6b]/20" />
                  <p className="text-gray-500 text-sm font-medium">لم تُضف أي عناوين بعد لهذا التخصص</p>
                  <p className="text-gray-400 text-xs mt-1">اضغط على "إضافة عنوان" للبدء</p>
                </div>
              )}

            </div>
          );
        })}
      </div>

      {/* Modal الإضافة/التعديل — خارج حلقة التخصصات */}
      {activeForm && (
        <ThesisModal
          form={form}
          setForm={setForm}
          error={error}
          saving={saving}
          onSave={() => save(activeForm)}
          onCancel={cancelForm}
          color={specialities.find(s => s.id === activeForm)?.color ?? '#1a3a6b'}
          specLabel={specialities.find(s => s.id === activeForm)?.label ?? ''}
          isEdit={!!editItem}
        />
      )}

      {/* Modal تأكيد الإرسال */}
      {showSubmitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowSubmitConfirm(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center flex-shrink-0">
                <Send className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <h3 className="font-bold text-gray-800 text-sm mb-1">تأكيد الإرسال النهائي</h3>
                <p className="text-gray-500 text-sm leading-relaxed">
                  بعد الإرسال لن تتمكن من تعديل أو حذف العناوين المُرسَلة. هل أنت متأكد؟
                </p>
                <p className="text-amber-600 text-xs mt-2 font-medium">
                  ⚠ سيتم إرسال {totalProposals} عنوان إلى رئيس القسم للمراجعة
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={submitAll} disabled={submitting}
                className="flex-1 flex items-center justify-center gap-2 bg-[#1a3a6b] hover:bg-[#0d2040] text-white py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50">
                <Send className="w-4 h-4" />
                {submitting ? 'جارٍ الإرسال...' : 'إرسال الآن'}
              </button>
              <button onClick={() => setShowSubmitConfirm(false)}
                className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-medium transition-colors">
                مراجعة أولاً
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit button */}
      {!closed && <div className={`rounded-2xl border shadow-sm p-4 ${
        alreadySubmitted
          ? 'bg-green-50 border-green-200'
          : 'bg-white border-gray-100'
      }`}>
        {alreadySubmitted ? (
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0">
              <CheckCircle className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="font-bold text-green-800 text-sm">تم الإرسال بنجاح</p>
              <p className="text-green-600 text-xs mt-0.5">لقد تم إرسال عناوينك المقترحة وسيتم مراجعتها</p>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <p className="font-bold text-gray-800 text-sm mb-1">الإرسال النهائي لرئيس القسم</p>
              {allMinMet ? (
                <p className="text-green-600 text-xs">✓ جميع التخصصات استوفت الحد الأدنى — جاهز للإرسال</p>
              ) : (
                <>
                  <p className="text-amber-600 text-xs mb-2">يجب استيفاء الحد الأدنى في كل تخصص قبل الإرسال</p>
                  <div className="flex flex-wrap gap-1">
                    {specialities.filter(s => bySpec(s.id).length < s.min).map(s => (
                      <span key={s.id} className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full">
                        {s.label}: {bySpec(s.id).length}/{s.min}
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>
            <button
              onClick={() => allMinMet && setShowSubmitConfirm(true)}
              disabled={!allMinMet}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all flex-shrink-0"
              style={{
                background: allMinMet ? 'linear-gradient(135deg,#1a3a6b,#0d2040)' : 'rgba(148,163,184,0.15)',
                color: allMinMet ? 'white' : '#94a3b8',
                cursor: allMinMet ? 'pointer' : 'not-allowed',
              }}>
              <Send className="w-4 h-4" />
              إرسال
            </button>
          </div>
        )}
      </div>}

      {/* Info */}
      {!alreadySubmitted && !closed && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2 text-xs text-amber-800">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-500" />
          <span>الترتيب مهم — سيؤخذ بعين الاعتبار عند الانتقاء. رتّب عناوينك حسب الأولوية قبل الإرسال النهائي.</span>
        </div>
      )}
    </div>
  );
}

// ─── Modal Form ───────────────────────────────────────────────────
function ThesisModal({ form, setForm, error, saving, onSave, onCancel, color, specLabel, isEdit = false }: any) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" dir="rtl">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onCancel} />
      {/* Modal */}
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-fade-in">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between"
          style={{ borderTopColor: color, borderTopWidth: 3 }}>
          <div>
            <p className="text-[10px] text-gray-400 font-medium">{specLabel}</p>
            <h3 className="font-bold text-gray-800 text-sm mt-0.5">
              {isEdit ? 'تعديل العنوان' : 'إضافة عنوان مذكرة'}
            </h3>
          </div>
          <button onClick={onCancel}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-gray-400 hover:bg-gray-100 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          <label className="flex items-start gap-2.5 border border-gray-200 rounded-xl px-3 py-2.5 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={!!form.en}
              onChange={e => setForm((f: any) => ({ ...f, en: e.target.checked }))} />
            <span className="text-sm">
              <b>المذكرة باللغة الإنجليزية</b>
              <span className="block text-xs text-gray-500">الإشراف والإنجاز بالإنجليزية، ويُكتب العنوان بالإنجليزية. يظهر للطلبة أنها مذكرة باللغة الإنجليزية.</span>
            </span>
          </label>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-2">
              {form.en ? 'عنوان المذكرة بالإنجليزية' : 'عنوان المذكرة بالعربية'} <span className="text-red-500">*</span>
            </label>
            <textarea
              value={form.title_ar}
              onChange={e => setForm((f: any) => ({ ...f, title_ar: e.target.value }))}
              rows={3}
              placeholder={form.en ? 'Thesis title in English...' : 'مثال: دور القاضي الإداري في حماية الحقوق الأساسية...'}
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-gray-400 resize-none leading-relaxed"
              dir={form.en ? 'ltr' : 'rtl'}
              autoFocus
            />
          </div>

          {!form.en && <div>
            <label className="block text-xs font-semibold text-gray-700 mb-2">
              ترجمة العنوان إلى الإنجليزية
              <span className="text-gray-400 font-normal mr-1">(اختياري — المذكرة تبقى بالعربية)</span>
            </label>
            <input
              value={form.title_fr}
              onChange={e => setForm((f: any) => ({ ...f, title_fr: e.target.value }))}
              placeholder="Title in English (optional)..."
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-gray-400"
              dir="ltr"
            />
          </div>}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-2">
              الإشكالية أو ملاحظات
              <span className="text-gray-400 font-normal mr-1">(اختياري)</span>
            </label>
            <textarea
              value={form.description}
              onChange={e => setForm((f: any) => ({ ...f, description: e.target.value }))}
              rows={2}
              placeholder="وصف مختصر للموضوع أو الإشكالية البحثية..."
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-gray-400 resize-none"
              dir="rtl"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 text-red-600 text-sm bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-gray-100 flex gap-3">
          <button
            onClick={onSave}
            disabled={saving || !form.title_ar.trim()}
            className="flex-1 flex items-center justify-center gap-2 text-white py-3 rounded-xl text-sm font-bold transition-all disabled:opacity-40"
            style={{ background: saving || !form.title_ar.trim() ? '#94a3b8' : color }}>
            {saving
              ? <><div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />جارٍ الحفظ...</>
              : <><CheckCircle className="w-4 h-4" />{isEdit ? 'حفظ التعديل' : 'إضافة العنوان'}</>}
          </button>
          <button onClick={onCancel}
            className="px-5 py-3 rounded-xl text-sm text-gray-500 hover:bg-gray-100 transition-colors font-medium">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Status Badge ──────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { bg: string; text: string; border: string }> = {
    'مقترح':  { bg: 'rgba(59,130,246,0.08)',  text: '#1d4ed8', border: 'rgba(59,130,246,0.2)' },
    'مُرسَل': { bg: 'rgba(139,92,246,0.08)',  text: '#6d28d9', border: 'rgba(139,92,246,0.2)' },
    'مقبول':  { bg: 'rgba(34,197,94,0.08)',   text: '#15803d', border: 'rgba(34,197,94,0.2)' },
    'مرفوض':  { bg: 'rgba(239,68,68,0.08)',   text: '#b91c1c', border: 'rgba(239,68,68,0.2)' },
    'معلّق':  { bg: 'rgba(245,158,11,0.08)',  text: '#92400e', border: 'rgba(245,158,11,0.2)' },
  };
  const sc = map[status] || map['مقترح'];
  return (
    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border"
      style={{ background: sc.bg, color: sc.text, borderColor: sc.border }}>
      {status}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────
// ── «الغيابات»: وصول مباشر لأفواج الأعمال الموجهة ──────────────────────
const ABS_DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
function AbsencesHub({ prof }: any) {
  const [items, setItems] = useState<any[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});

  async function loadCounts(list: any[]) {
    const c: Record<string, number> = {};
    await Promise.all(list.map(async (a: any) => {
      const { count } = await supabase.from('attendance_sessions').select('id', { count: 'exact', head: true })
        .eq('module_id', a.module_id).eq('group_number', a.group_number).eq('academic_year', ctx.year);
      c[a.assignment_id] = count || 0;
    }));
    setCounts(c);
  }

  useEffect(() => {
    (async () => {
      const { data: asg } = await supabase.from('assignments')
        .select('id, module_id, section_number, group_number, level_id')
        .eq('professor_id', prof?.id).eq('academic_year', ctx.year).eq('semester', ctx.sem).eq('teaching_type', 'أعمال موجهة');
      if (!asg || asg.length === 0) { setItems([]); return; }
      const [{ data: mods }, { data: lvls }, { data: sch }] = await Promise.all([
        supabase.from('modules').select('id, name_ar').in('id', [...new Set(asg.map((a: any) => a.module_id))]),
        supabase.from('levels').select('id, name_ar').in('id', [...new Set(asg.map((a: any) => a.level_id).filter(Boolean))]),
        supabase.from('schedules').select('assignment_id, room:rooms(name), time_slot:time_slots(day, start_time, end_time, slot_number)')
          .in('assignment_id', asg.map((a: any) => a.id)).eq('academic_year', ctx.year),
      ]);
      const mMap = new Map((mods || []).map((m: any) => [m.id, m.name_ar]));
      const lMap = new Map((lvls || []).map((l: any) => [l.id, l.name_ar]));
      const sMap = new Map((sch || []).map((x: any) => [x.assignment_id, x]));
      const today = ABS_DAYS[(new Date().getDay() + 1) % 7];   // getDay: الأحد = 0 ← السبت = 0 هنا
      const dayIdx = (d: string) => { const i = ABS_DAYS.indexOf(d); return i < 0 ? 99 : i; };
      const list = asg.map((a: any) => {
        const sc: any = sMap.get(a.id);
        return {
          assignment_id: a.id, module_id: a.module_id, level_id: a.level_id,
          section: a.section_number, group: a.group_number, group_number: a.group_number,
          module_name: mMap.get(a.module_id) || '—', level_name: lMap.get(a.level_id) || '—',
          teaching_type: 'أعمال موجهة',
          room: sc?.room?.name || '—',
          day: sc?.time_slot?.day || '', slot: sc?.time_slot?.slot_number ?? 99,
          start_time: sc?.time_slot?.start_time?.slice(0, 5), end_time: sc?.time_slot?.end_time?.slice(0, 5),
          isToday: !!sc?.time_slot?.day && sc.time_slot.day === today,
        };
      }).sort((x: any, y: any) => (Number(y.isToday) - Number(x.isToday)) || (dayIdx(x.day) - dayIdx(y.day)) || (x.slot - y.slot));
      setItems(list);
      loadCounts(list);
    })();
    /* eslint-disable-next-line */
  }, [prof?.id]);

  if (!items) return <div className="flex justify-center p-10"><div className="animate-spin h-6 w-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full" /></div>;
  if (items.length === 0) return <p className="text-center text-gray-400 text-sm py-16">لا توجد لديك أفواج أعمال موجهة</p>;

  return (
    <div className="space-y-3 animate-fade-in" dir="rtl">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-gray-900">تسجيل الغيابات</h2>
        <p className="text-xs text-gray-500">{items.length} فوج</p>
      </div>
      {items.map((a: any) => {
        const n = counts[a.assignment_id];
        const done = n !== undefined && n >= 14;
        return (
          <div key={a.assignment_id} className={`bg-white rounded-2xl border p-4 ${a.isToday ? 'border-[#c9a227] shadow-md' : 'border-gray-200'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-sm text-gray-900">{a.module_name}</p>
                <p className="text-xs text-gray-500 mt-0.5">{a.level_name} — الفوج {String(a.group).padStart(2, '0')}</p>
                {a.day && <p className="text-[11px] text-gray-400 mt-0.5">{a.day} {a.start_time}–{a.end_time} — {a.room}</p>}
              </div>
              <div className="text-left flex-shrink-0">
                {a.isToday && <span className="block text-[10px] font-bold text-[#c9a227] mb-1">اليوم</span>}
                <span className="text-xs font-bold text-[#1a3a6b]">{n === undefined ? '…' : `${n} / 14`}</span>
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <div className="flex-1">
                <AttendanceDownloadButton prof={prof} assignment={a} initialView="attendance" autoNext
                  onClosed={() => loadCounts(items)}
                  trigger={open => (
                    <button onClick={open} disabled={done || n === undefined}
                      className="w-full bg-[#c9a227] hover:bg-[#b08d1f] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-50">
                      {done ? 'سُجّلت الحصص الـ14' : `سجّل الحصة ${n === undefined ? '' : n + 1}`}
                    </button>
                  )} />
              </div>
              <AttendanceDownloadButton prof={prof} assignment={a} initialView="attendance"
                onClosed={() => loadCounts(items)}
                trigger={open => (
                  <button onClick={open}
                    className="px-4 border border-gray-300 text-gray-700 rounded-xl py-2.5 text-sm font-semibold hover:bg-gray-50">
                    الحصص
                  </button>
                )} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ProfScheduleTab({ prof }: any) {
  const [scheduled, setScheduled] = useState<any[]>([]);
  const [unscheduled, setUnscheduled] = useState<any[]>([]);
  const [remoteItems, setRemoteItems] = useState<any[]>([]);
  const [openRemote, setOpenRemote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [totalHours, setTotalHours] = useState(0);

  useEffect(() => {
    async function load() {
      const { data: assignments } = await supabase.from('assignments')
        .select('id, module_id, teaching_type, section_number, group_number, weekly_hours, level_id')
        .eq('professor_id', prof?.id)
        .eq('academic_year', ctx.year)
        .eq('semester', ctx.sem);

      if (!assignments || assignments.length === 0) { setLoading(false); return; }

      const total = assignments.reduce((s: number, a: any) => s + (a.weekly_hours || 0), 0);
      setTotalHours(total);

      const moduleIds = [...new Set(assignments.map((a: any) => a.module_id))];
      const levelIds = [...new Set(assignments.map((a: any) => a.level_id).filter(Boolean))];
      const [{ data: mods }, { data: lvls }] = await Promise.all([
        supabase.from('modules').select('id, name_ar, weekly_sessions').in('id', moduleIds),
        supabase.from('levels').select('id, name_ar').in('id', levelIds),
      ]);
      const modMap = new Map((mods || []).map((m: any) => [m.id, m]));
      const lvlMap = new Map((lvls || []).map((l: any) => [l.id, l.name_ar]));

      const allIds = assignments.map((a: any) => a.id);
      const { data: sch } = await supabase.from('schedules')
        .select('id, assignment_id, room_id, time_slot_id, time_slot:time_slots(day, start_time, end_time, slot_number)')
        .in('assignment_id', allIds)
        .eq('academic_year', ctx.year)
        .eq('semester', ctx.sem);

      const roomIds = [...new Set((sch || []).map((s: any) => s.room_id).filter(Boolean))];
      const { data: rooms } = roomIds.length > 0
        ? await supabase.from('rooms').select('id, name').in('id', roomIds)
        : { data: [] };
      const rMap = new Map((rooms || []).map((r: any) => [r.id, r.name]));
      const aMap = new Map(assignments.map((a: any) => [a.id, a]));

      const scheduledItems = (sch || []).map((s: any) => {
        const a = aMap.get(s.assignment_id) as any;
        const mod = modMap.get(a?.module_id);
        return {
          id: s.id,
          assignment_id: s.assignment_id,
          module_name: mod?.name_ar || '—',
          level_name: lvlMap.get(a?.level_id) || '—',
          teaching_type: a?.teaching_type || 'محاضرة',
          section: a?.section_number,
          group: a?.group_number,
          group_number: a?.group_number,
          module_id: a?.module_id,
          level_id: a?.level_id,
          weekly_hours: a?.teaching_type === 'محاضرة' ? 2.25 : 1.5,
          room: rMap.get(s.room_id) || '—',
          day: s.time_slot?.day,
          start_time: s.time_slot?.start_time?.slice(0, 5),
          end_time: s.time_slot?.end_time?.slice(0, 5),
          slot_number: s.time_slot?.slot_number,
        };
      });
      // محاضرات عن بعد: حصة بلا وقت ولا قاعة
      const remoteList = scheduledItems.filter((s: any) => !s.day);
      setRemoteItems(remoteList);
      scheduledItems.splice(0, scheduledItems.length, ...scheduledItems.filter((s: any) => s.day));

      const dayOrder = Object.fromEntries(['السبت','الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس'].map((d,i) => [d,i]));
      scheduledItems.sort((a: any, b: any) => {
        const di = (dayOrder[a.day]??99) - (dayOrder[b.day]??99);
        return di !== 0 ? di : a.slot_number - b.slot_number;
      });
      setScheduled(scheduledItems);

      const scheduledIds = new Set([...scheduledItems, ...remoteList].map((s: any) => s.assignment_id));
      const unsch: any[] = [];
      const tdSeen = new Set<string>();
      assignments.filter((a: any) => !scheduledIds.has(a.id)).forEach((a: any) => {
        const mod = modMap.get(a.module_id);
        const level = lvlMap.get(a.level_id) || '—';
        if (a.teaching_type === 'أعمال موجهة') {
          const key = `${a.module_id}_${a.level_id}`;
          if (tdSeen.has(key)) return;
          tdSeen.add(key);
        }
        unsch.push({
          module_name: mod?.name_ar || '—',
          level_name: level,
          teaching_type: a.teaching_type,
          section: a.section_number,
          group: a.group_number,
          weekly_hours: (a.weekly_hours || 0) / (mod?.weekly_sessions || 1),
        });
      });
      setUnscheduled(unsch);
      setLoading(false);
    }
    load();
  }, [prof?.id]);

  if (loading) return <div className="flex justify-center p-10"><div className="animate-spin h-6 w-6 border-2 border-[#1a3a6b] border-t-transparent rounded-full" /></div>;

  const byDay = ['السبت','الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس'].map(day => ({
    day,
    slots: scheduled.filter((s: any) => s.day === day),
  })).filter(d => d.slots.length > 0);

  return (
    <div className="space-y-4 animate-fade-in" dir="rtl">
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs text-amber-700 flex items-center gap-2">
        <span>⚠</span> في حالة أي ملاحظة حول البرنامج يرجى الاتصال برئيسي القسمين
      </div>

      <div className="bg-[#1a3a6b] text-white rounded-2xl p-4 flex items-center justify-between">
        <p className="text-sm font-bold">الحجم الساعي الإجمالي</p>
        <p className="text-[#c9a227] font-bold text-lg">{totalHours.toFixed(2)} س/أسبوع</p>
      </div>

      {byDay.length > 0 && (
        <div>
          <h3 className="font-bold text-gray-800 text-sm mb-3">📋 الحصص المبرمجة</h3>
          <div className="space-y-3">
            {byDay.map(({ day, slots }) => (
              <div key={day} className="bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-sm">
                <div className="bg-[#1a3a6b] px-4 py-2">
                  <p className="text-white font-bold text-xs">{day}</p>
                </div>
                {slots.map((s: any) => (
                  <div key={s.id} className="flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0">
                    <div className="min-w-[110px]">
                      <p className="text-[#1a3a6b] font-bold text-xs">{s.start_time} — {s.end_time}</p>
                    </div>
                    <div className="w-px h-8 bg-gray-200" />
                    <div className="flex-1">
                      <p className="font-bold text-gray-800 text-xs">{s.module_name}</p>
                      <p className="text-gray-400 text-[10px] mt-0.5">
                        {s.level_name} —
                        {s.teaching_type === 'محاضرة' ? ` م${String(s.section).padStart(2,'0')}` : ` ف${String(s.group).padStart(2,'0')}`} —
                        {s.room}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${s.teaching_type === 'محاضرة' ? 'bg-blue-50 text-blue-600' : 'bg-teal-50 text-teal-600'}`}>
                        {s.teaching_type}
                      </span>
                      <span className="text-[10px] text-gray-400">{s.weekly_hours?.toFixed(2)}س</span>
                      {s.teaching_type === 'محاضرة'
                        ? <LectureListButton prof={prof} assignment={s} />
                        : <AttendanceDownloadButton prof={prof} assignment={s} />}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {remoteItems.length > 0 && (
        <div>
          <h3 className="font-bold text-gray-800 text-sm mb-3">💻 حصص عن بعد</h3>
          <div className="bg-purple-50 border border-purple-200 rounded-2xl overflow-hidden">
            {remoteItems.map((s: any) => (
              <div key={s.id} className="px-4 py-3 border-b border-purple-100 last:border-0">
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <p className="font-bold text-gray-800 text-xs">{s.module_name}</p>
                  <p className="text-gray-500 text-[10px] mt-0.5">
                    {s.level_name} — {` م${String(s.section).padStart(2,'0')}`} — عن بعد
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-purple-100 text-purple-700">عن بعد</span>
                  <span className="text-[10px] text-gray-400">{s.weekly_hours?.toFixed(2)}س</span>
                  <LectureListButton prof={prof} assignment={s} />
                </div>
              </div>
              <button onClick={() => setOpenRemote(openRemote === s.id ? null : s.id)}
                className="mt-2 w-full bg-purple-600 hover:bg-purple-700 text-white rounded-lg py-1.5 text-xs font-bold">
                {openRemote === s.id ? 'إخفاء' : 'برمجة جلسة / رابط'}
              </button>
              {openRemote === s.id && <RemoteSessionsPanel assignmentId={s.assignment_id} />}
              </div>
            ))}
          </div>
        </div>
      )}

      {unscheduled.length > 0 && (
        <div>
          <h3 className="font-bold text-gray-800 text-sm mb-3">⏳ سيُبرمج توقيتها لاحقاً</h3>
          <div className="bg-white rounded-2xl border border-dashed border-gray-200 overflow-hidden">
            {unscheduled.map((s: any, i: number) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0">
                <div className="flex-1">
                  <p className="font-bold text-gray-600 text-xs">{s.module_name}</p>
                  <p className="text-gray-300 text-[10px] mt-0.5">
                    {s.level_name} —
                    {s.teaching_type === 'محاضرة' ? ` م${String(s.section).padStart(2,'0')}` : ` ف${String(s.group).padStart(2,'0')}`}
                  </p>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full ${s.teaching_type === 'محاضرة' ? 'bg-blue-50 text-blue-400' : 'bg-teal-50 text-teal-400'}`}>
                  {s.teaching_type}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {scheduled.length === 0 && unscheduled.length === 0 && remoteItems.length === 0 && (
        <p className="text-center text-gray-400 text-sm py-8">لا توجد إسنادات بعد</p>
      )}
    </div>
  );
}
