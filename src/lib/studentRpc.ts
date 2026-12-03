import { supabase } from './supabase';

// جلسة فضاء الطالب: كل عمليات الطالب تمر عبر student_call برمز الجلسة،
// والخادم يحدد هوية الطالب من الرمز وحده (لا من رقم البكالوريا).

const KEY = 'student_token';
let onExpired: (() => void) | null = null;

export function getStudentToken(): string | null {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}
export function setStudentToken(t: string | null) {
  try { if (t) sessionStorage.setItem(KEY, t); else sessionStorage.removeItem(KEY); } catch { /* */ }
}
export function onStudentSessionExpired(fn: (() => void) | null) { onExpired = fn; }

export async function studentRpc(fn: string, args: Record<string, any> = {}): Promise<{ data: any; error: { message: string } | null }> {
  const { data, error } = await supabase.rpc('student_call', { p_token: getStudentToken(), p_fn: fn, p_args: args });
  if (error && /SESSION_EXPIRED/.test(error.message || '')) {
    onExpired?.();
    return { data: null, error: { message: 'انتهت الجلسة، أعد الدخول.' } };
  }
  return { data, error: error ? { message: error.message } : null };
}
