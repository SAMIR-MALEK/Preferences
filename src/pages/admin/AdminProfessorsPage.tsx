import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { supabase, callEdgeFunction } from '../../lib/supabase';
import { toArabicNum } from '../../lib/utils';
import type { Professor, ProfessorRank } from '../../types';
import { PROFESSOR_RANKS, HIGHEST_DEGREES } from '../../types';
import * as XLSX from 'xlsx';
import { ROLE_DEFS, DEPARTMENTS, roleDef, roleTitle, normalizeSpeciality } from '../../lib/roles';
import {
  UserPlus, Search, Lock, Unlock, Pencil,
  CheckCircle, AlertCircle, X, Save, RefreshCw, Download, Trash2, FileText, Shield, UserX
} from 'lucide-react';

// حالات الغياب الطويل: الأستاذ فيها يختفي من كل المنصة ويُمنع من الدخول
const LEAVE_STATUSES = ['استيداع', 'عطلة طويلة المدى'] as const;
interface LeaveRow { id: string; last_name: string; first_name: string; rank: string; username: string; leave_status: string; leave_since: string | null }

// ── منصب الأستاذ (منصب واحد على الأكثر، وكل منصب فريد في نطاقه) ──
interface RolesModalProps {
  prof: Professor;
  specialities: string[];
  onClose: () => void;
  onSaved: () => void;
}

function RolesModal({ prof, specialities, onClose, onSaved }: RolesModalProps) {
  const [role, setRole]             = useState('');
  const [scope, setScope]           = useState('');
  const [initial, setInitial]       = useState<{ role: string; scope: string }>({ role: '', scope: '' });
  const [holder, setHolder]         = useState<{ id: string; name: string } | null>(null);
  const [checkingHolder, setCheckingHolder] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [saving, setSaving]         = useState(false);
  const [saveError, setSaveError]   = useState('');
  const [loadingRoles, setLoadingRoles] = useState(true);

  const def = roleDef(role);
  const needsScope = !!def && def.scope !== 'none';

  useEffect(() => {
    async function load() {
      setLoadingRoles(true);
      const { data, error } = await supabase
        .from('professor_roles').select('id, role, speciality').eq('professor_id', prof.id);
      if (error) setSaveError('تعذّر قراءة المنصب الحالي: ' + error.message);
      const row = (data || [])[0];
      const cur = { role: row?.role || '', scope: row?.speciality || '' };
      setInitial(cur);
      setRole(cur.role);
      setScope(cur.scope);
      setLoadingRoles(false);
    }
    load();
  }, [prof.id]);

  // من يشغل المنصب المختار حالياً؟
  useEffect(() => {
    setHolder(null);
    setConfirmReplace(false);
    if (!def || def.multi) return;
    if (needsScope && !scope) return;
    let cancelled = false;
    (async () => {
      setCheckingHolder(true);
      let q = supabase.from('professor_roles')
        .select('id, professor_id, professors(last_name, first_name)')
        .eq('role', role)
        .neq('professor_id', prof.id);
      q = needsScope ? q.eq('speciality', scope) : q.is('speciality', null);
      const { data } = await q;
      if (cancelled) return;
      const h: any = (data || [])[0];
      if (h) {
        const pr = Array.isArray(h.professors) ? h.professors[0] : h.professors;
        setHolder({ id: h.id, name: pr ? `${pr.last_name} ${pr.first_name}` : 'أستاذ آخر' });
      }
      setCheckingHolder(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line
  }, [role, scope]);

  function pick(key: string) {
    setSaveError('');
    if (key !== role) { setRole(key); setScope(''); }
  }

  async function handleSave() {
    setSaveError('');
    if (role && needsScope && !scope) {
      setSaveError(def?.scope === 'department' ? 'اختر القسم' : 'اختر التخصص');
      return;
    }
    if (holder && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    setSaving(true);
    const fail = (e: any) => { setSaveError('تعذّر الحفظ: ' + (e?.message || e)); setSaving(false); };
    try {
      if (holder) {
        const { error } = await supabase.from('professor_roles').delete().eq('id', holder.id);
        if (error) return fail(error);
      }
      const { error: delErr } = await supabase.from('professor_roles').delete().eq('professor_id', prof.id);
      if (delErr) return fail(delErr);
      if (role) {
        const { data, error } = await supabase.from('professor_roles')
          .insert({ professor_id: prof.id, role, speciality: needsScope ? scope : null })
          .select('id');
        if (error) {
          if (/duplicate|unique/i.test(error.message)) return fail('هذا المنصب مشغول — أعد فتح النافذة ثم حاول مجدداً');
          return fail(error);
        }
        if (!data || data.length === 0) return fail('قاعدة البيانات لم تحفظ المنصب');
      }
      onSaved();
      onClose();
    } catch (e: any) {
      return fail(e);
    }
    setSaving(false);
  }

  const changed = role !== initial.role || (role && scope !== initial.scope);
  const groups = [...new Set(ROLE_DEFS.map(r => r.group))];
  const inputCls = "w-full border border-gray-200 rounded-lg px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-[#1a3a6b]/30 bg-white";

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto" dir="rtl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#1a3a6b]/10 flex items-center justify-center">
              <Shield className="w-4 h-4 text-[#1a3a6b]" />
            </div>
            <div>
              <h3 className="font-bold text-gray-900 text-sm">منصب الأستاذ</h3>
              <p className="text-xs text-gray-400">{prof.last_name} {prof.first_name}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {loadingRoles ? (
          <div className="flex justify-center py-8">
            <div className="animate-spin h-5 w-5 border-2 border-[#1a3a6b] border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            {initial.role && (
              <p className="text-xs text-gray-500 mb-3 bg-gray-50 rounded-lg px-3 py-2">
                المنصب الحالي: <span className="font-bold text-[#1a3a6b]">{roleTitle(initial.role, initial.scope)}</span>
              </p>
            )}
            <p className="text-[11px] text-gray-400 mb-3">لكل أستاذ منصب واحد فقط.</p>

            <div className="space-y-3 mb-4">
              <button type="button" onClick={() => pick('')}
                className={`w-full text-right px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                  role === '' ? 'bg-gray-700 text-white border-gray-700' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}>
                بدون منصب
              </button>
              {groups.map(g => (
                <div key={g}>
                  <p className="text-[11px] font-semibold text-gray-500 mb-1.5">{g}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {ROLE_DEFS.filter(r => r.group === g).map(r => (
                      <button key={r.key} type="button" onClick={() => pick(r.key)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          role === r.key ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200 hover:border-[#1a3a6b]'}`}>
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {needsScope && (
              <div className="mb-4">
                <label className="text-xs text-gray-500 mb-1 block">{def?.scope === 'department' ? 'القسم' : 'التخصص'}</label>
                <select value={scope} onChange={e => setScope(e.target.value)} className={inputCls}>
                  <option value="">{def?.scope === 'department' ? '— اختر القسم —' : '— اختر التخصص —'}</option>
                  {def?.scope === 'department'
                    ? DEPARTMENTS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)
                    : specialities.map(sp => <option key={sp} value={sp}>{sp}</option>)}
                </select>
              </div>
            )}

            {checkingHolder && <p className="text-[11px] text-gray-400 mb-3">جارٍ التحقق من شاغل المنصب...</p>}
            {holder && (
              <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2.5 text-xs leading-relaxed">
                هذا المنصب يشغله حالياً <span className="font-bold">{holder.name}</span>.
                {confirmReplace
                  ? <span className="block mt-1 font-bold">اضغط «تأكيد الاستبدال» لنقل المنصب إلى {prof.last_name} {prof.first_name} وإعفاء {holder.name} منه.</span>
                  : <span className="block mt-1">عند الحفظ سيُطلب منك تأكيد الاستبدال.</span>}
              </div>
            )}

            {saveError && (
              <div className="mb-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-3 py-2 text-xs">{saveError}</div>
            )}

            <div className="flex gap-3 pt-1">
              <button onClick={handleSave} disabled={saving || checkingHolder || !changed}
                className={`flex-1 flex items-center justify-center gap-2 text-white py-2.5 rounded-xl text-sm font-medium transition-colors disabled:opacity-40 ${
                  confirmReplace ? 'bg-amber-600 hover:bg-amber-700' : 'bg-[#1a3a6b] hover:bg-[#0d2040]'}`}>
                <Save className="w-4 h-4" />
                {saving ? 'جارٍ الحفظ...' : confirmReplace ? 'تأكيد الاستبدال' : 'حفظ'}
              </button>
              <button onClick={onClose}
                className="flex items-center gap-2 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">
                إلغاء
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const emptyForm = {
  last_name: '',
  first_name: '',
  rank: 'أستاذ مساعد - أ' as ProfessorRank,
  professional_experience: 0,
  highest_degree: 'دكتوراه',
  degree_speciality: '',
  degree_title: '',
  email: '',
  password: '',
};

const emptyVacForm = {
  nin: '',
  last_name_ar: '',
  first_name_ar: '',
  last_name_fr: '',
  first_name_fr: '',
  birth_date: '',
  phone: '',
  email: '',
  speciality: '',
  highest_degree: 'دكتوراه',
};

export default function AdminProfessorsPage() {
  const { user } = useAuth();
  const isDeptHead = user?.admin?.role === 'dept_head' || user?.admin?.readOnly === true;
  const isStaff = user?.admin?.readOnly === true;
  // إعادة تعيين كلمة المرور: المشرف العام فقط (يُفحص أيضا في دالة الخادم)
  const canResetPw = !isStaff && (user?.admin?.role === 'super_admin' || (user?.admin as any)?.is_super === true || (user?.admin as any)?.can_reset_passwords === true);
  const [resetTarget, setResetTarget] = useState<Professor | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetErr, setResetErr] = useState('');
  const [professors, setProfessors] = useState<Professor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [newCredentials, setNewCredentials] = useState<{ username: string; password: string } | null>(null);

  const [form, setForm] = useState(emptyForm);

  // نموذج الأستاذ المؤقت
  const [profType, setProfType] = useState<'permanent' | 'vacataire' | null>(null);
  const [vacForm, setVacForm] = useState(emptyVacForm);
  const [vacSaving, setVacSaving] = useState(false);

  // تحديد متعدد
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ ids: string[]; label: string } | null>(null);

  // مودال الأدوار
  const [rolesProf, setRolesProf] = useState<Professor | null>(null);
  const [specialities, setSpecialities] = useState<string[]>([]);

  useEffect(() => { loadProfessors(); loadSpecialities(); loadRoles(); loadLeave(); }, []);

  // ── الاستيداع والعطلة طويلة المدى ──
  const [leaveList, setLeaveList]     = useState<LeaveRow[]>([]);
  const [showLeave, setShowLeave]     = useState(false);
  const [leaveTarget, setLeaveTarget] = useState<Professor | null>(null);
  const [leaveChoice, setLeaveChoice] = useState('');
  const [leaveEnd, setLeaveEnd]       = useState<LeaveRow | null>(null);
  const [leaveBusy, setLeaveBusy]     = useState(false);
  const [leaveErr, setLeaveErr]       = useState('');

  async function loadLeave() {
    if (isStaff) return;
    const { data, error } = await supabase.rpc('pl_list');
    if (!error) setLeaveList((data || []) as LeaveRow[]);
  }

  async function applyLeave(profId: string, status: string | null, name: string) {
    setLeaveBusy(true); setLeaveErr('');
    const { error } = await supabase.rpc('pl_set_leave', { p_prof: profId, p_status: status });
    setLeaveBusy(false);
    if (error) { setLeaveErr('تعذّر التنفيذ: ' + error.message); return false; }
    setLeaveTarget(null); setLeaveEnd(null); setLeaveChoice('');
    setMessage({ type: 'success', text: status ? `${name}: ${status}` : `${name}: عاد إلى قائمة الأساتذة` });
    await Promise.all([loadProfessors(), loadLeave()]);
    return true;
  }

  // التخصصات من المستويات (ماستر 1 وماستر 2 للتخصص نفسه = تخصص واحد)
  async function loadSpecialities() {
    const { data: lvl } = await supabase
      .from('levels')
      .select('speciality')
      .not('speciality', 'is', null);
    const set = new Set<string>();
    (lvl || []).forEach((r: any) => r.speciality && set.add(normalizeSpeciality(r.speciality)));
    setSpecialities(Array.from(set).sort((a, b) => a.localeCompare(b, 'ar')));
  }

  // منصب كل أستاذ (لعرض الشارة في القائمة)
  const [roleMap, setRoleMap] = useState<Record<string, { role: string; speciality: string | null }>>({});
  async function loadRoles() {
    const { data } = await supabase.from('professor_roles').select('professor_id, role, speciality');
    const m: Record<string, { role: string; speciality: string | null }> = {};
    (data || []).forEach((r: any) => { m[r.professor_id] = { role: r.role, speciality: r.speciality }; });
    setRoleMap(m);
  }

  async function loadProfessors() {
    setLoading(true);
    const { data } = await supabase.from('professors').select('*').order('last_name');
    if (data) setProfessors(data);
    setLoading(false);
  }

  function resetForm() {
    setForm(emptyForm);
    setShowForm(false);
    setEditingId(null);
    setNewCredentials(null);
    setProfType(null);
    setVacForm(emptyVacForm);
  }

  function startAdd() {
    resetForm();
    setNewCredentials(null);
    setShowForm(true);
  }

  async function handleCreateVacataire() {
    const { nin, last_name_ar, first_name_ar, last_name_fr, first_name_fr, birth_date, phone, email, speciality, highest_degree } = vacForm;
    if (!last_name_ar.trim() || !first_name_ar.trim()) { setMessage({ type: 'error', text: 'اللقب والاسم بالعربية مطلوبان' }); return; }
    if (!phone.trim()) { setMessage({ type: 'error', text: 'رقم الهاتف مطلوب' }); return; }
    if (!email.trim()) { setMessage({ type: 'error', text: 'البريد الإلكتروني مطلوب' }); return; }

    setVacSaving(true);
    try {
      // توليد username: V + رقم تسلسلي
      const vacProfs = professors.filter(p => String(p.username || '').startsWith('V'));
      const vacNums = vacProfs.map(p => parseInt(String(p.username).slice(1))).filter(n => !isNaN(n));
      const nextNum = vacNums.length > 0 ? Math.max(...vacNums) + 1 : 1;
      const username = `V${String(nextNum).padStart(3, '0')}`;

      // كلمة مرور 6 أرقام عشوائية
      const password = String(Math.floor(100000 + Math.random() * 900000));

      const result = await callEdgeFunction('create-professor', {
        last_name: last_name_ar.trim(),
        first_name: first_name_ar.trim(),
        last_name_fr: last_name_fr.trim(),
        first_name_fr: first_name_fr.trim(),
        ...(nin.trim() ? { nin: nin.trim() } : {}),
        birth_date,
        phone: phone.trim(),
        email: email.trim(),
        degree_speciality: speciality.trim(),
        highest_degree,
        rank: 'أستاذ مؤقت',
        professional_experience: 0,
        custom_username: username,
        custom_password: password,
      });

      setNewCredentials({ username: result.username ?? username, password: result.password ?? password });
      setMessage({ type: 'success', text: `تم إضافة الأستاذ المؤقت ${last_name_ar} ${first_name_ar} بنجاح` });
      setVacForm(emptyVacForm);
      setProfType(null);
      setShowForm(false);
      await loadProfessors();
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'حدث خطأ أثناء الإضافة' });
    }
    setVacSaving(false);
  }

  function startEdit(prof: Professor) {
    setForm({
      last_name: prof.last_name,
      first_name: prof.first_name,
      rank: prof.rank,
      professional_experience: prof.professional_experience,
      highest_degree: prof.highest_degree,
      degree_speciality: prof.degree_speciality || '',
      degree_title: prof.degree_title || '',
      email: prof.email || '',
      password: '',
    });
    setEditingId(prof.id);
    setNewCredentials(null);
    setShowForm(true);
  }

  async function handleCreate() {
    if (!form.last_name.trim() || !form.first_name.trim()) {
      setMessage({ type: 'error', text: 'اللقب والاسم مطلوبان' });
      return;
    }
    setSaving(true);
    try {
      const existingUsernames = professors.map(p => p.username);
      const numbers = existingUsernames.map(u => parseInt(u)).filter(n => !isNaN(n));
      const maxNum = numbers.length > 0 ? Math.max(...numbers) : 0;

      if (form.password && form.password.length < 6) {
        setMessage({ type: 'error', text: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
        setSaving(false);
        return;
      }
      const result = await callEdgeFunction('create-professor', {
        ...form,
        last_name: form.last_name.trim(),
        first_name: form.first_name.trim(),
        username_index: maxNum + 1,
        ...(form.password ? { custom_password: form.password } : {}),
      });

      setNewCredentials({ username: result.username, password: result.password });
      setMessage({ type: 'success', text: `تم إنشاء حساب الأستاذ ${form.last_name} ${form.first_name} بنجاح` });
      await loadProfessors();
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'حدث خطأ أثناء الإنشاء' });
    }
    setSaving(false);
  }

  async function handleUpdate() {
    if (!editingId) return;
    if (!form.last_name.trim() || !form.first_name.trim()) {
      setMessage({ type: 'error', text: 'اللقب والاسم مطلوبان' });
      return;
    }
    setSaving(true);
    const { error } = await supabase.from('professors').update({
      last_name: form.last_name.trim(),
      first_name: form.first_name.trim(),
      rank: form.rank,
      professional_experience: form.professional_experience,
      highest_degree: form.highest_degree,
      degree_speciality: form.degree_speciality,
      degree_title: form.degree_title,
      email: form.email,
    }).eq('id', editingId);

    if (error) {
      setMessage({ type: 'error', text: 'حدث خطأ أثناء التعديل' });
    } else {
      setMessage({ type: 'success', text: 'تم تعديل بيانات الأستاذ بنجاح' });
      resetForm();
      await loadProfessors();
    }
    setSaving(false);
  }

  async function handleToggleLock(prof: Professor) {
    const newVal = !prof.wishes_locked_s1;
    const { error } = await supabase
      .from('professors')
      .update({ wishes_locked_s1: newVal })
      .eq('id', prof.id);
    if (!error) {
      setMessage({ type: 'success', text: newVal ? 'تم إغلاق رغبات الأستاذ' : 'تم فتح رغبات الأستاذ' });
      await loadProfessors();
    }
  }

  async function handleResetPassword() {
    if (!resetTarget) return;
    const pw = resetPw.trim();
    if (pw && pw.length < 6) { setResetErr('كلمة المرور 6 أحرف على الأقل'); return; }
    setResetBusy(true); setResetErr('');
    try {
      const result = await callEdgeFunction('reset-professor-password',
        { user_id: resetTarget.user_id, ...(pw ? { custom_password: pw } : {}) });
      setNewCredentials({ username: resetTarget.username, password: result.password });
      setMessage({ type: 'success', text: 'تم إعادة تعيين كلمة المرور' });
      setResetTarget(null); setResetPw('');
    } catch (e: any) {
      setResetErr(e.message);
    }
    setResetBusy(false);
  }

  async function handleViewDiploma(diplomaPath: string) {
    const { data } = await supabase.storage.from('diplomas').createSignedUrl(diplomaPath, 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  }

  function exportProfessorsTable() {
    const rows = filtered.map(p => ([
      p.last_name, p.first_name, p.username, p.rank,
      p.highest_degree, p.degree_speciality, p.degree_title,
      p.professional_experience, p.email || '', p.phone || '',
      p.wishes_locked_s1 ? 'مؤكدة' : 'مفتوحة',
      p.wishes_locked_s2 ? 'مؤكدة' : 'مفتوحة',
      p.diploma_url ? 'نعم' : 'لا',
    ]));
    const ws = XLSX.utils.aoa_to_sheet([
      ['اللقب', 'الاسم', 'اسم المستخدم', 'الرتبة', 'آخر شهادة', 'تخصص الشهادة', 'عنوان الشهادة', 'الخبرة (سنوات)', 'البريد', 'الهاتف', 'رغبات س1', 'رغبات س2', 'شهادة مرفوعة'],
      ...rows,
    ]);
    ws['!cols'] = [14, 14, 12, 22, 12, 22, 30, 10, 25, 14, 10, 10, 12].map(w => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'الأساتذة');
    XLSX.writeFile(wb, `الأساتذة_${new Date().toISOString().slice(0,10)}.xlsx`);
  }

  // ── الحذف ──
  function askDeleteOne(prof: Professor) {
    setConfirmDelete({ ids: [prof.id], label: `${prof.last_name} ${prof.first_name}` });
  }

  function askDeleteSelected() {
    if (selected.size === 0) return;
    setConfirmDelete({ ids: Array.from(selected), label: `${toArabicNum(selected.size)} أستاذ محدّد` });
  }

  function askDeleteAll() {
    if (filtered.length === 0) return;
    setConfirmDelete({ ids: filtered.map(p => p.id), label: `جميع الأساتذة المعروضين (${toArabicNum(filtered.length)})` });
  }

  async function confirmDeleteAction() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await callEdgeFunction('delete-professor', { professor_ids: confirmDelete.ids });
      setMessage({ type: 'success', text: `تم حذف ${confirmDelete.label} بنجاح` });
      setSelected(new Set());
      await loadProfessors();
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'حدث خطأ أثناء الحذف' });
    }
    setDeleting(false);
    setConfirmDelete(null);
  }

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selected.size === filtered.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map(p => p.id)));
    }
  }

  const _filtered = professors.filter(p =>
    `${p.last_name} ${p.first_name} ${p.username}`.toLowerCase().includes(search.toLowerCase())
  );
  const filtered = [
    ..._filtered.filter(p => !String(p.username || '').startsWith('V')).sort((a, b) => a.last_name.localeCompare(b.last_name, 'ar')),
    ..._filtered.filter(p => String(p.username || '').startsWith('V')).sort((a, b) => a.last_name.localeCompare(b.last_name, 'ar')),
  ];

  return (
    <div className="space-y-5 animate-fade-in" dir="rtl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900 font-display">إدارة الأساتذة</h2>
          <p className="text-gray-500 text-sm">{toArabicNum(professors.length)} أستاذ مسجّل</p>
        </div>
        <button
            onClick={startAdd}
            className="flex items-center gap-2 bg-[#1a3a6b] text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-[#0d2040] transition-colors">
            <UserPlus className="w-4 h-4" />
            إضافة أستاذ
          </button>

      </div>

      {message && (
        <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm ${
          message.type === 'success' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {message.text}
          <button onClick={() => setMessage(null)} className="mr-auto"><X className="w-4 h-4" /></button>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl" onClick={() => !resetBusy && setResetTarget(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-gray-900">إعادة تعيين كلمة المرور</h3>
            <p className="text-sm text-gray-600">{resetTarget.last_name} {resetTarget.first_name} — <span dir="ltr">{resetTarget.username}</span></p>
            <input type="text" value={resetPw} onChange={e => setResetPw(e.target.value)} autoComplete="off" dir="ltr"
              placeholder="كلمة المرور الجديدة (اختيارية)"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[#1a3a6b]" />
            <p className="text-[11px] text-gray-500">6 أحرف على الأقل. إن تُركت فارغة تُولَّد كلمة عشوائية من 8 أرقام.</p>
            {resetErr && <p className="text-xs text-red-600">{resetErr}</p>}
            <div className="flex gap-2">
              <button onClick={handleResetPassword} disabled={resetBusy}
                className="flex-1 bg-[#1a3a6b] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-50">
                {resetBusy ? 'جارٍ التنفيذ...' : 'تأكيد'}
              </button>
              <button onClick={() => setResetTarget(null)} disabled={resetBusy}
                className="px-5 border border-gray-300 rounded-xl text-sm text-gray-600">إلغاء</button>
            </div>
          </div>
        </div>
      )}

      {newCredentials && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-5">
          <h4 className="font-bold text-amber-800 mb-3">🔑 بيانات الدخول — سلّمها للأستاذ</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { label: 'اسم المستخدم', value: newCredentials.username },
              { label: 'كلمة المرور', value: newCredentials.password },
            ].map((item, i) => (
              <div key={i} className="bg-white rounded-xl p-3 border border-amber-200">
                <p className="text-xs text-gray-500 mb-1">{item.label}</p>
                <p className="font-mono font-bold text-gray-800 text-lg">{item.value}</p>
              </div>
            ))}
          </div>
          <button
            onClick={() => navigator.clipboard.writeText(`اسم المستخدم: ${newCredentials.username}\nكلمة المرور: ${newCredentials.password}`)}
            className="mt-3 flex items-center gap-2 text-amber-700 text-xs hover:text-amber-900">
            <Download className="w-3.5 h-3.5" /> نسخ بيانات الدخول
          </button>
          <button onClick={() => setNewCredentials(null)} className="mt-2 text-xs text-gray-400 hover:text-gray-600 block">إغلاق</button>
        </div>
      )}

      {showForm && (
        <div className={editingId
          ? "fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          : ""}>
        <div className={editingId
          ? "bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl max-h-[90vh] overflow-y-auto"
          : "bg-white rounded-2xl p-6 shadow-sm border-2 border-[#1a3a6b]/20 animate-slide-up"} dir="rtl">
          <h3 className="font-bold text-gray-800 mb-4 font-display flex items-center gap-2">
            {editingId ? <Pencil className="w-5 h-5 text-[#1a3a6b]" /> : <UserPlus className="w-5 h-5 text-[#1a3a6b]" />}
            {editingId ? 'تعديل بيانات أستاذ' : 'إضافة أستاذ جديد'}
          </h3>

          {/* اختيار النوع — يظهر فقط عند الإضافة */}
          {!editingId && !profType && (
            <>
            <div className="grid grid-cols-2 gap-3 mb-2">
              {[
                { key: 'permanent', label: 'أستاذ دائم', desc: 'عضو هيئة التدريس الرسمي', icon: '🎓' },
                { key: 'vacataire', label: 'أستاذ مؤقت', desc: 'متعاقد — يبدأ بـ V', icon: '📋' },
              ].map(({ key, label, desc, icon }) => (
                <button key={key} type="button"
                  onClick={() => setProfType(key as 'permanent' | 'vacataire')}
                  className="border-2 border-gray-200 hover:border-[#1a3a6b] rounded-2xl p-4 text-right transition-colors group">
                  <p className="text-2xl mb-1">{icon}</p>
                  <p className="font-bold text-gray-800 text-sm group-hover:text-[#1a3a6b]">{label}</p>
                  <p className="text-xs text-gray-400">{desc}</p>
                </button>
              ))}
            </div>
            <button onClick={resetForm}
              className="flex items-center gap-2 bg-gray-100 text-gray-700 px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors mt-1">
              <X className="w-4 h-4" /> إلغاء
            </button>
            </>
          )}

          {/* نموذج الأستاذ المؤقت */}
          {!editingId && profType === 'vacataire' && (
            <div className="space-y-4">
              <div>
                <label className="text-sm text-gray-600 mb-1 block">رقم التعريف الوطني (NIN) <span className="text-gray-400 text-xs">18 رقم</span></label>
                <input type="text" inputMode="numeric" maxLength={18} value={vacForm.nin}
                  onChange={e => setVacForm({ ...vacForm, nin: e.target.value.replace(/\D/g, '') })}
                  placeholder="000000000000000000"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50 font-mono" dir="ltr" />
                <p className="text-xs text-gray-400 mt-0.5 text-left">{vacForm.nin.length}/18</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { label: 'اللقب (عربي) *', key: 'last_name_ar',  placeholder: 'بن علي',   dir: 'rtl'  },
                  { label: 'الاسم (عربي) *',  key: 'first_name_ar', placeholder: 'محمد',     dir: 'rtl'  },
                  { label: 'Nom (français)', key: 'last_name_fr',  placeholder: 'Ben Ali',  dir: 'ltr'  },
                  { label: 'Prénom (français)', key: 'first_name_fr', placeholder: 'Mohamed', dir: 'ltr' },
                  { label: 'رقم الهاتف *', key: 'phone', placeholder: '0550000000', dir: 'ltr' },
                  { label: 'البريد الإلكتروني *', key: 'email', placeholder: 'exemple@mail.com', dir: 'ltr' },
                  { label: 'التخصص', key: 'speciality', placeholder: 'قانون جنائي', dir: 'rtl' },
                ].map(f => (
                  <div key={f.key}>
                    <label className="text-sm text-gray-600 mb-1 block">{f.label}</label>
                    <input type="text" value={(vacForm as any)[f.key]}
                      onChange={e => setVacForm({ ...vacForm, [f.key]: e.target.value })}
                      placeholder={f.placeholder} dir={f.dir}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50" />
                  </div>
                ))}
                <div>
                  <label className="text-sm text-gray-600 mb-1 block">تاريخ الميلاد</label>
                  <input type="date" value={vacForm.birth_date}
                    onChange={e => setVacForm({ ...vacForm, birth_date: e.target.value })}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50" dir="ltr" />
                </div>
              </div>
              <div>
                <label className="text-sm text-gray-600 mb-1 block">آخر شهادة</label>
                <select value={vacForm.highest_degree}
                  onChange={e => setVacForm({ ...vacForm, highest_degree: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50">
                  {HIGHEST_DEGREES.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div className="flex gap-3 pt-1">
                <button onClick={handleCreateVacataire} disabled={vacSaving}
                  className="flex items-center gap-2 bg-[#1a3a6b] text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-[#0d2040] transition-colors disabled:opacity-50">
                  <Save className="w-4 h-4" />
                  {vacSaving ? 'جارٍ الحفظ...' : 'إضافة الأستاذ المؤقت'}
                </button>
                <button onClick={() => setProfType(null)}
                  className="flex items-center gap-2 bg-gray-100 text-gray-700 px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">
                  <X className="w-4 h-4" /> رجوع
                </button>
              </div>
            </div>
          )}

          {/* نموذج الأستاذ الدائم — الأصلي */}
          {(editingId || profType === 'permanent') && (
          <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            {[
              { label: 'اللقب *', key: 'last_name', placeholder: 'بن علي' },
              { label: 'الاسم *', key: 'first_name', placeholder: 'محمد' },
              { label: 'البريد الإلكتروني', key: 'email', placeholder: 'exemple@univ-bbm.dz' },
              { label: 'تخصص الشهادة', key: 'degree_speciality', placeholder: 'قانون جنائي' },
            ].map(f => (
              <div key={f.key}>
                <label className="text-sm text-gray-600 mb-1 block">{f.label}</label>
                <input
                  type="text"
                  value={(form as any)[f.key]}
                  onChange={e => setForm({ ...form, [f.key]: e.target.value })}
                  placeholder={f.placeholder}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50" />
              </div>
            ))}
            <div>
              <label className="text-sm text-gray-600 mb-1 block">الرتبة العلمية</label>
              <select value={form.rank} onChange={e => setForm({ ...form, rank: e.target.value as ProfessorRank })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50">
                {PROFESSOR_RANKS.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm text-gray-600 mb-1 block">آخر شهادة</label>
              <select value={form.highest_degree} onChange={e => setForm({ ...form, highest_degree: e.target.value })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50">
                {HIGHEST_DEGREES.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm text-gray-600 mb-1 block">الخبرة (سنوات)</label>
              <input type="number" min="0" value={form.professional_experience}
                onChange={e => setForm({ ...form, professional_experience: parseInt(e.target.value) || 0 })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50" dir="ltr" />
            </div>
          </div>
          {!editingId && (
            <div className="mb-4">
              <label className="text-sm text-gray-600 mb-1 block">كلمة المرور <span className="text-gray-400 text-xs">(6 أحرف على الأقل — اتركها فارغة لتوليد تلقائي)</span></label>
              <input type="text" value={form.password}
                onChange={e => setForm({ ...form, password: e.target.value })}
                placeholder="مثال: 123456"
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50" dir="ltr" />
            </div>
          )}
          <div className="mb-4">
            <label className="text-sm text-gray-600 mb-1 block">عنوان الشهادة</label>
            <textarea value={form.degree_title} onChange={e => setForm({ ...form, degree_title: e.target.value })}
              rows={2} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-gray-50 resize-none" />
          </div>
          <div className="flex gap-3">
            <button onClick={editingId ? handleUpdate : handleCreate} disabled={saving}
              className="flex items-center gap-2 bg-[#1a3a6b] text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-[#0d2040] transition-colors disabled:opacity-50">
              <Save className="w-4 h-4" />
              {saving ? 'جارٍ الحفظ...' : editingId ? 'حفظ التعديلات' : 'إنشاء الحساب'}
            </button>
            <button onClick={editingId ? resetForm : () => setProfType(null)}
              className="flex items-center gap-2 bg-gray-100 text-gray-700 px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">
              <X className="w-4 h-4" /> {editingId ? 'إلغاء' : 'رجوع'}
            </button>
          </div>
          </div>)} {/* end permanent form */}
        </div>
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input type="text" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو اسم المستخدم..."
            className="w-full border border-gray-200 rounded-xl pr-10 pl-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1a3a6b]/30 bg-white" />
        </div>

        {!isStaff && (
          <button onClick={() => setShowLeave(v => !v)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-colors ${showLeave ? 'bg-gray-700 text-white border-gray-700' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
            <UserX className="w-4 h-4" /> استيداع / عطلة طويلة المدى ({toArabicNum(leaveList.length)})
          </button>
        )}

        {filtered.length > 0 && (
          <button onClick={exportProfessorsTable}
            className="flex items-center gap-2 bg-green-50 text-green-700 border border-green-200 px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-green-100 transition-colors">
            <Download className="w-4 h-4" /> تصدير Excel
          </button>
        )}

        {!isDeptHead && selected.size > 0 && (
          <button onClick={askDeleteSelected}
            className="flex items-center gap-2 bg-red-50 text-red-600 border border-red-200 px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-red-100 transition-colors">
            <Trash2 className="w-4 h-4" /> حذف المحدّدين ({toArabicNum(selected.size)})
          </button>
        )}

        {!isDeptHead && filtered.length > 0 && (
          <button onClick={askDeleteAll}
            className="flex items-center gap-2 text-gray-400 border border-gray-200 px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-50 hover:text-red-500 hover:border-red-200 transition-colors">
            <Trash2 className="w-4 h-4" /> حذف الكل
          </button>
        )}
      </div>

      {!isStaff && showLeave && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-2">
          <p className="text-sm font-bold text-gray-800">الأساتذة في حالة استيداع أو عطلة طويلة المدى</p>
          <p className="text-[11px] text-gray-500">لا يظهرون في أي مكان من المنصة ولا يستطيعون تسجيل الدخول. إنهاء الحالة يعيدهم كما كانوا.</p>
          {leaveList.length === 0
            ? <p className="text-center py-4 text-gray-400 text-sm">لا يوجد أحد</p>
            : leaveList.map(r => (
              <div key={r.id} className="flex items-center justify-between gap-2 border border-gray-100 rounded-xl px-3 py-2">
                <div>
                  <p className="text-sm font-semibold text-gray-800">{r.last_name} {r.first_name}</p>
                  <p className="text-[11px] text-gray-500">
                    {r.leave_status}{r.leave_since ? ` — منذ ${new Date(r.leave_since).toLocaleDateString('ar-DZ')}` : ''} — <span dir="ltr">{r.username}</span>
                  </p>
                </div>
                <button onClick={() => { setLeaveEnd(r); setLeaveErr(''); }}
                  className="text-xs bg-green-50 text-green-700 border border-green-200 rounded-lg px-3 py-1.5 font-bold hover:bg-green-100">
                  إنهاء الحالة
                </button>
              </div>
            ))}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center p-10">
            <svg className="animate-spin h-6 w-6 text-[#1a3a6b]" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  {!isDeptHead && (
                    <th className="px-4 py-3 w-10">
                      <input type="checkbox"
                        checked={filtered.length > 0 && selected.size === filtered.length}
                        onChange={toggleSelectAll}
                        className="w-4 h-4 accent-[#1a3a6b]" />
                    </th>
                  )}
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500">الأستاذ</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500">الرتبة</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500">رقم المستخدم</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500">الرغبات</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {filtered.map((prof, i) => {
                  const isFirstVac = String(prof.username||'').startsWith('V') && (i===0 || !String(filtered[i-1].username||'').startsWith('V'));
                  return (<>
                  {isFirstVac && <tr key="sep-vac"><td colSpan={5} className="bg-amber-50 px-4 py-2 text-xs font-bold text-amber-700 border-t-2 border-amber-200">أساتذة مؤقتون</td></tr>}
                  <tr key={prof.id} className={`hover:bg-gray-50/50 transition-colors ${selected.has(prof.id) ? 'bg-[#1a3a6b]/5' : ''}`}>
                    {!isDeptHead && (
                      <td className="px-4 py-3">
                        <input type="checkbox"
                          checked={selected.has(prof.id)}
                          onChange={() => toggleSelect(prof.id)}
                          className="w-4 h-4 accent-[#1a3a6b]" />
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <p className="font-semibold text-gray-800">{prof.last_name} {prof.first_name}</p>
                      <p className="text-gray-400 text-xs">{prof.degree_speciality || '—'}</p>
                      {roleMap[prof.id] && (
                        <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-full">
                          <Shield className="w-3 h-3" /> {roleTitle(roleMap[prof.id].role, roleMap[prof.id].speciality)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs text-gray-600 bg-gray-100 px-2 py-1 rounded-lg">{prof.rank}</span>
                    </td>
                    <td className="px-4 py-3">
                      <code className="text-xs text-[#1a3a6b] bg-[#1a3a6b]/5 px-2 py-1 rounded font-bold">{prof.username}</code>
                    </td>
                    <td className="px-4 py-3">
                      {prof.wishes_locked_s1 ? (
                        <span className="flex items-center gap-1 text-amber-600 text-xs font-medium">
                          <Lock className="w-3 h-3" /> مؤكدة
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-green-600 text-xs font-medium">
                          <CheckCircle className="w-3 h-3" /> مفتوحة
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {!isStaff && prof.diploma_url && (
                          <button onClick={() => handleViewDiploma(prof.diploma_url!)}
                            title="عرض الشهادة المرفوعة"
                            className="p-1.5 text-gray-400 hover:text-green-500 hover:bg-green-50 rounded-lg transition-colors">
                            <FileText className="w-4 h-4" />
                          </button>
                        )}
                        {!isStaff && (
                          <button onClick={() => { setLeaveTarget(prof); setLeaveChoice(''); setLeaveErr(''); }}
                            title="استيداع / عطلة طويلة المدى"
                            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors">
                            <UserX className="w-4 h-4" />
                          </button>
                        )}
                        {!isDeptHead && (
                          <>
                            <button onClick={() => setRolesProf(prof)}
                              title="إدارة الأدوار"
                              className="p-1.5 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-colors">
                              <Shield className="w-4 h-4" />
                            </button>
                            <button onClick={() => startEdit(prof)}
                              title="تعديل البيانات"
                              className="p-1.5 text-gray-400 hover:text-[#1a3a6b] hover:bg-[#1a3a6b]/5 rounded-lg transition-colors">
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button onClick={() => handleToggleLock(prof)}
                              title={prof.wishes_locked_s1 ? 'فتح الرغبات' : 'إغلاق الرغبات'}
                              className="p-1.5 text-gray-400 hover:text-amber-500 hover:bg-amber-50 rounded-lg transition-colors">
                              {prof.wishes_locked_s1 ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                            </button>
                            {canResetPw && prof.user_id && (
                            <button onClick={() => { setResetTarget(prof); setResetPw(''); setResetErr(''); }}
                              title="إعادة تعيين كلمة المرور"
                              className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg transition-colors">
                              <RefreshCw className="w-4 h-4" />
                            </button>
                            )}
                            <button onClick={() => askDeleteOne(prof)}
                              title="حذف الأستاذ"
                              className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  </>);
                })}
              </tbody>
            </table>
            {filtered.length === 0 && <div className="text-center py-10 text-gray-400 text-sm">لا توجد نتائج</div>}
          </div>
        )}
      </div>

      {/* وضع الأستاذ في حالة استيداع / عطلة طويلة المدى */}
      {leaveTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl" onClick={() => !leaveBusy && setLeaveTarget(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-gray-900">{leaveTarget.last_name} {leaveTarget.first_name}</h3>
            <div className="flex gap-2">
              {LEAVE_STATUSES.map(st => (
                <button key={st} onClick={() => setLeaveChoice(st)}
                  className={`flex-1 rounded-xl py-2.5 text-sm font-bold border transition-colors ${leaveChoice === st ? 'bg-[#1a3a6b] text-white border-[#1a3a6b]' : 'bg-white text-gray-600 border-gray-200'}`}>
                  {st}
                </button>
              ))}
            </div>
            {leaveChoice && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                سيختفي هذا الأستاذ من كل المنصة ويُمنع من تسجيل الدخول، إلى أن تُنهى الحالة. لا يُحذف أي شيء.
              </p>
            )}
            {leaveErr && <p className="text-xs text-red-600">{leaveErr}</p>}
            <div className="flex gap-2">
              <button disabled={!leaveChoice || leaveBusy}
                onClick={() => applyLeave(leaveTarget.id, leaveChoice, `${leaveTarget.last_name} ${leaveTarget.first_name}`)}
                className="flex-1 bg-[#1a3a6b] text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
                {leaveBusy ? 'جارٍ التنفيذ...' : 'تأكيد'}
              </button>
              <button onClick={() => setLeaveTarget(null)} disabled={leaveBusy}
                className="px-5 border border-gray-300 rounded-xl text-sm text-gray-600">إلغاء</button>
            </div>
          </div>
        </div>
      )}

      {/* إنهاء الحالة */}
      {leaveEnd && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl" onClick={() => !leaveBusy && setLeaveEnd(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-gray-900">إنهاء حالة «{leaveEnd.leave_status}»</h3>
            <p className="text-sm text-gray-600">
              هل تؤكد عودة <strong>{leaveEnd.last_name} {leaveEnd.first_name}</strong>؟ سيظهر من جديد في كل المنصة ويستطيع تسجيل الدخول.
            </p>
            {leaveErr && <p className="text-xs text-red-600">{leaveErr}</p>}
            <div className="flex gap-2">
              <button disabled={leaveBusy}
                onClick={() => applyLeave(leaveEnd.id, null, `${leaveEnd.last_name} ${leaveEnd.first_name}`)}
                className="flex-1 bg-green-600 text-white rounded-xl py-2.5 text-sm font-bold disabled:opacity-40">
                {leaveBusy ? 'جارٍ التنفيذ...' : 'تأكيد العودة'}
              </button>
              <button onClick={() => setLeaveEnd(null)} disabled={leaveBusy}
                className="px-5 border border-gray-300 rounded-xl text-sm text-gray-600">إلغاء</button>
            </div>
          </div>
        </div>
      )}

      {/* Roles Modal */}
      {rolesProf && (
        <RolesModal
          prof={rolesProf}
          specialities={specialities}
          onClose={() => setRolesProf(null)}
          onSaved={() => { loadProfessors(); loadRoles(); }}
        />
      )}

      {/* Confirm Delete Dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl" dir="rtl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="font-bold text-gray-900 font-display">تأكيد الحذف</h3>
                <p className="text-xs text-gray-500">هذا الإجراء لا يمكن التراجع عنه</p>
              </div>
            </div>
            <p className="text-sm text-gray-600 mb-5">
              هل أنت متأكد من حذف <strong>{confirmDelete.label}</strong>؟ سيُحذف الحساب وكل رغباته وإسناداته نهائياً.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDelete(null)}
                className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors">
                إلغاء
              </button>
              <button
                onClick={confirmDeleteAction}
                disabled={deleting}
                className="flex-1 bg-red-600 text-white py-2.5 rounded-xl text-sm font-bold hover:bg-red-700 transition-colors disabled:opacity-50">
                {deleting ? 'جارٍ الحذف...' : 'حذف نهائياً'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
