import { supabase } from './supabase';

// محاضر دراسة العناوين: ملفات PDF في تخزين خاص (thesis-pv)، تُفتح برابط مؤقت

export const PV_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'لم يُرسل المحضر', cls: 'bg-gray-100 text-gray-600' },
  submitted: { label: 'أُرسل — ينتظر التأكيد', cls: 'bg-amber-100 text-amber-800' },
  confirmed: { label: 'مؤكَّد — معروض على اللجنة العلمية', cls: 'bg-blue-100 text-blue-800' },
  decided: { label: 'اتُّخذ القرار', cls: 'bg-green-100 text-green-800' },
};

export const PV_ROLE: Record<string, string> = { branch_head: 'مسؤول الشعبة', field_head: 'مسؤول الميدان' };

export async function openPvPdf(path: string) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase.storage.from('thesis-pv').createSignedUrl(path, 600);
  if (error || !data?.signedUrl) { w?.close(); alert('تعذر فتح المحضر'); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

export async function uploadPvPdf(spec: string, file: File): Promise<string> {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) throw new Error('الملف يجب أن يكون PDF');
  if (file.size > 15 * 1024 * 1024) throw new Error('حجم الملف أكبر من 15 ميغا');
  const path = `${spec}/${Date.now()}.pdf`;
  const { error } = await supabase.storage.from('thesis-pv').upload(path, file, { contentType: 'application/pdf' });
  if (error) throw new Error('تعذر رفع الملف: ' + error.message);
  const { error: e2 } = await supabase.rpc('pv_set_pdf', { p_spec: spec, p_path: path });
  if (e2) throw new Error(e2.message);
  return path;
}
