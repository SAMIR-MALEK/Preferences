import { supabase } from './supabase';
import { ctx } from './academicContext';

// محضر دراسة العناوين: ملف PDF واحد ممضى من مسؤول الميدان، في تخزين خاص (thesis-pv)

export const PV_STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'لم تُرسل القرارات', cls: 'bg-gray-100 text-gray-600' },
  submitted: { label: 'أُرسلت — تنتظر محضر الميدان', cls: 'bg-amber-100 text-amber-800' },
  confirmed: { label: 'في المحضر الممضى — على اللجنة العلمية', cls: 'bg-blue-100 text-blue-800' },
  decided: { label: 'اتُّخذ القرار', cls: 'bg-green-100 text-green-800' },
};

export async function openPvPdf(path: string) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase.storage.from('thesis-pv').createSignedUrl(path, 600);
  if (error || !data?.signedUrl) { w?.close(); alert('تعذر فتح المحضر'); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

export async function uploadFieldPv(file: File, specIds: string[]): Promise<number> {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) throw new Error('الملف يجب أن يكون PDF');
  if (file.size > 15 * 1024 * 1024) throw new Error('حجم الملف أكبر من 15 ميغا');
  const path = `field/${Date.now()}.pdf`;
  const { error } = await supabase.storage.from('thesis-pv').upload(path, file, { contentType: 'application/pdf' });
  if (error) throw new Error('تعذر رفع الملف: ' + error.message);
  const { data, error: e2 } = await supabase.rpc('pv_field_sign', { p_path: path, p_specs: specIds });
  if (e2) throw new Error(e2.message);
  return data as number;
}

const esc = (x: any) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);

const opinion = (t: any) => {
  if (t.decision === 'rejected') return `<b>مرفوض</b>${t.reason ? `<br>السبب: ${esc(t.reason)}` : ''}`;
  if (t.decision === 'modified') return `<b>مقبول بتعديل</b><br>الصيغة الجديدة: ${esc(t.new_title)}${t.reason ? `<br>ملاحظة: ${esc(t.reason)}` : ''}`;
  return 'مقبول';
};

// تخصص واحد لكل صفحة. ما لم تُرسل قراراته يُكتب عليه «غير نهائية»
export function printPv(specs: any[]) {
  const w = window.open('', '_blank');
  if (!w) { alert('اسمح بالنوافذ المنبثقة للطباعة'); return; }
  const pages = specs.map((s, i) => {
    const titles: any[] = s.titles || [];
    const rows = titles.map((t, n) =>
      `<tr><td class="n">${n + 1}</td><td>${esc(t.title)}</td><td class="p">${esc(t.prof)}</td><td class="d">${opinion(t)}</td></tr>`).join('');
    return `<section${i > 0 ? ' class="brk"' : ''}>
<h1>محضر دراسة عناوين مذكرات الماستر</h1>
<h2>${esc(s.spec_name)} — الموسم الجامعي ${ctx.year} — ${titles.length} عنوانا</h2>
${s.status === 'draft' ? '<p class="warn">نسخة غير نهائية: لم يرسل مسؤول التخصص قراراته بعد</p>' : ''}
<table><thead><tr><th>#</th><th>العنوان</th><th>الأستاذ</th><th>رأي فريق التكوين</th></tr></thead><tbody>${rows}</tbody></table>
<p class="sig">مسؤول ميدان التكوين</p></section>`;
  }).join('');
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>محضر دراسة العناوين</title>
<style>@page{size:A4;margin:12mm}body{font-family:'Amiri','Traditional Arabic',serif;color:#000}h1{font-size:17px;text-align:center;margin:0 0 4px}
h2{font-size:14px;text-align:center;margin:0 0 14px;font-weight:normal}table{width:100%;border-collapse:collapse;font-size:13px}
th,td{border:1px solid #000;padding:5px 7px;vertical-align:top}th{background:#eee}.n{width:28px;text-align:center}.p{width:18%}.d{width:30%}
thead{display:table-header-group}tr{page-break-inside:avoid}.brk{page-break-before:always}.warn{text-align:center;font-weight:bold;border:2px solid #000;padding:4px}
.sig{text-align:left;font-weight:bold;margin:22px 0 60px 40px;page-break-inside:avoid}</style></head><body>${pages}
<script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
  w.document.close();
}

// موعد جلسة المصادقة (من قاعدة البيانات): «الأربعاء 16 ديسمبر على 10:00»
export function fmtSession(ts?: string | null, withDay = true): string {
  if (!ts) return '';
  const d = new Date(ts);
  const day = d.toLocaleDateString('ar-DZ', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Algiers' });
  const time = d.toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Algiers' });
  return withDay ? `${day} على ${time}` : time;
}

export async function loadPvSession(): Promise<{ approve_from: string; approve_until: string; postponed: boolean } | null> {
  const { data, error } = await supabase.rpc('pv_session');
  return error ? null : (data as any);
}
