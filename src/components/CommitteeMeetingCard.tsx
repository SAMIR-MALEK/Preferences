import { CalendarClock } from 'lucide-react';

// تذكير أعضاء اللجنة العلمية (ورئيس القسم، أمانة اللجنة) بموعد اجتماعها.
// يظهر حتى نهاية يوم الاجتماع ثم يختفي وحده.
const MEETING = { date: '2026-12-16', day: 'الأربعاء 16 ديسمبر 2026', extra: true };
const TIME: Record<string, string> = { 'عام': '10:00', 'خاص': '11:30' };   // ساعة كل قسم
const DEPT: Record<string, string> = { 'عام': 'قسم القانون العام', 'خاص': 'قسم القانون الخاص' };

function daysLeft(): number {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = MEETING.date.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86400000);
}

export default function CommitteeMeetingCard({ depts }: { depts: string[] }) {
  const list = [...new Set(depts)].filter(d => DEPT[d]);
  const n = daysLeft();
  if (!list.length || n < 0) return null;
  const when = n === 0 ? 'اليوم' : n === 1 ? 'غدا' : n === 2 ? 'بعد يومين' : n <= 10 ? `بعد ${n} أيام` : `بعد ${n} يوما`;
  return (
    <div className="mb-4 rounded-2xl border-2 border-[#c9a227] bg-[#fffbeb] px-4 py-3.5 flex items-start gap-3">
      <CalendarClock className="w-6 h-6 text-[#b45309] shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-[#7c2d12]">
          تذكير: تنعقد اللجنة العلمية {MEETING.extra ? 'في دورة استثنائية ' : ''}يوم {MEETING.day}: {list.map(d => `${DEPT[d]} على الساعة ${TIME[d]}`).join('، و')}.
        </p>
      </div>
      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${n === 0 ? 'bg-[#b45309] text-white' : 'bg-white border border-[#c9a227] text-[#7c2d12]'}`}>
        {when}
      </span>
    </div>
  );
}
