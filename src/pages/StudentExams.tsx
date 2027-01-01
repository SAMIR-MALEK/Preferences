import { useEffect, useState } from 'react';
import { studentRpc } from '../lib/studentRpc';
import { examDay, examDate, printExamProgram, remoteNote, LISTS_NOTE } from '../components/ExamPublic';
import { periodTime as periodFull } from '../lib/examPeriods';
import { ctx, semName } from '../lib/academicContext';

// فضاء الطالب — امتحاناتي: القاعة، الجدول، الإقصاء، الانقطاع، وطباعة البرنامج التفصيلي A4.
export default function StudentExams({ student }: { student: { last_name: string; first_name: string; mat_etudiant: string; mat_bac: string } }) {
  const [info, setInfo] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    studentRpc('student_exam_info', {}).then(({ data, error }) => { if (error) setErr(error.message); setInfo(data); });
  }, []);

  if (err) return <p className="text-sm text-red-600 text-center py-6">{err}</p>;
  if (!info) return <p className="text-sm text-gray-400 text-center py-8">جارٍ التحميل…</p>;
  if (!info.published) return <p className="text-sm text-gray-400 text-center py-8">لم يُنشر برنامج الامتحانات بعد.</p>;

  if (info.withdrawn) return (
    <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-5 text-center space-y-2">
      <p className="font-bold text-red-800">لا يحق لك اجتياز امتحانات هذا السداسي</p>
      <p className="text-sm text-red-700 leading-relaxed">لم تحضر أي نشاط بيداغوجي طيلة السداسي، فأنت معتبر(ة) متخليا(ة) عن الدراسة. للاستفسار، تقرّب من القسم.</p>
    </div>
  );

  const exams: { date: string; module: string | null; excluded: boolean; professor?: string | null }[] = info.exams || [];
  const nEx = exams.filter(e => e.excluded).length;

  return (
    <div className="space-y-3">
      {info.rooms_published ? (
        <div className="rounded-2xl p-5 text-center text-white" style={{ background: 'linear-gradient(135deg, #0a1628 0%, #1a3a6b 100%)' }}>
          <p className="text-xs text-white/60">قاعة امتحاناتك — {info.level} — المجموعة {info.section}</p>
          <p className="text-3xl font-bold mt-1" style={{ color: '#c9a227' }}>{info.room || '—'}</p>
          {!info.room && <p className="text-xs text-white/70 mt-1">لم توزَّع بعد على قاعة. تقرّب من القسم.</p>}
          {info.room_changed && <p className="mt-2 inline-block bg-amber-400 text-[#0a1628] text-xs font-bold rounded-full px-3 py-1">تنبيه: تغيّرت قاعتك بعد النشر</p>}
        </div>
      ) : (
        <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-2 text-center">لم تُنشر القاعات بعد — البرنامج أدناه.</p>
      )}

      {nEx > 0 && (
        <p className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          أنت مقصى(ة) من {nEx === 1 ? 'مقياس واحد' : `${nEx} مقاييس`}: لا يحق لك اجتياز امتحانه. للاستفسار، تقرّب من القسم.
        </p>
      )}

      <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <p className="text-sm font-bold text-[#1a3a6b]">برنامج امتحانات السداسي {semName(ctx.exam)}{info.period ? ` — ${periodFull(info.period)}` : ''}</p>
          <button onClick={() => printExamProgram({
              title: `برنامج امتحاناتي — السداسي ${semName(ctx.exam)}`,
              lines: [['الاسم واللقب', `${student.last_name} ${student.first_name}`], ['رقم التسجيل', student.mat_etudiant || student.mat_bac],
                      ['المستوى', info.level || ''], ['المجموعة', String(info.section ?? '')],
                      ...(info.rooms_published ? [['القاعة', info.room || '—'] as [string, string]] : [])],
              period: info.period, exams, notes: [remoteNote(info.remote), LISTS_NOTE],
            })}
            className="text-xs font-bold text-white bg-[#c9a227] px-3 py-1.5 rounded-lg">طباعة البرنامج</button>
        </div>
        {!exams.length ? <p className="text-sm text-gray-400 text-center py-6">لا امتحانات مبرمجة بعد.</p> : (
          <div className="divide-y divide-gray-50">
            {exams.map((e, i) => (
              <div key={i} className={`flex items-center gap-3 px-4 py-3 ${e.excluded ? 'bg-red-50' : ''}`}>
                <div className="w-20 shrink-0 text-center">
                  <p className="text-xs text-gray-500">{examDay(e.date)}</p>
                  <p className="text-sm font-bold text-gray-800" dir="ltr">{examDate(e.date).slice(0, 5)}</p>
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-bold ${e.excluded ? 'text-red-700 line-through' : 'text-gray-800'}`}>{e.module || '—'}</p>
                  {e.professor && <p className="text-xs text-gray-500">{e.professor}</p>}
                  {e.excluded && <p className="text-xs font-bold text-red-700">مقصى — لا يحق لك الاجتياز</p>}
                </div>
                <span className="text-xs text-gray-500">{periodFull(info.period)}</span>
              </div>
            ))}
          </div>
        )}
        <div className="border-t border-gray-100 px-4 py-3 bg-amber-50/60 space-y-1">
          <p className="text-xs font-bold text-amber-800">ملاحظات</p>
          {remoteNote(info.remote) && <p className="text-sm text-gray-800">• {remoteNote(info.remote)}</p>}
          <p className="text-sm text-gray-800">• {LISTS_NOTE}</p>
        </div>
      </div>
    </div>
  );
}
