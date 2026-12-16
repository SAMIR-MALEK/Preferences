import { FileText, Shield, HeartHandshake, CheckCircle, CalendarPlus, Gavel, GraduationCap } from 'lucide-react';

interface Props {
  proposalsOpen: boolean;
  nominationOpen: boolean;
  onOpenProposals: () => void;
  onOpenNomination: () => void;
  tutoratOpen?: boolean;
  onOpenTutorat?: () => void;
  absencesOpen?: boolean;
  onOpenAbsences?: () => void;
  makeupOpen?: boolean;
  onOpenMakeup?: () => void;
  committeeOpen?: boolean;
  onOpenCommittee?: () => void;
  amirAkOpen?: boolean;
  onOpenAmirAk?: () => void;
}

export default function ProfessorNotices({
  proposalsOpen, nominationOpen, onOpenProposals, onOpenNomination, tutoratOpen, onOpenTutorat,
  absencesOpen, onOpenAbsences, makeupOpen, onOpenMakeup, committeeOpen, onOpenCommittee,
  amirAkOpen, onOpenAmirAk,
}: Props) {
  if (!proposalsOpen && !nominationOpen && !tutoratOpen && !absencesOpen && !makeupOpen && !committeeOpen && !amirAkOpen) return null;
  // اللجنة العلمية: المصادقة يوم الأربعاء 09/12/2026 ابتداء من 10:00، والغلق يدوي من لوحة التحكم
  const committeeText = Date.now() < new Date('2026-12-09T10:00:00+01:00').getTime()
    ? 'العناوين معروضة للاطلاع. المصادقة عليها يوم الأربعاء 09 ديسمبر أثناء انعقاد اللجنة العلمية.' : '';

  const cardCls =
    'flex items-center gap-4 rounded-2xl px-5 py-4 bg-white border border-gray-200 shadow-sm text-right w-full hover:shadow-md transition-shadow';

  return (
    <div className="flex flex-col gap-3 mb-4" dir="rtl">
      {committeeOpen && onOpenCommittee && (
        <button onClick={onOpenCommittee} className={cardCls}
                style={{ borderRightWidth: 4, borderRightColor: '#1a3a6b' }}>
          <Gavel className="w-6 h-6 flex-shrink-0 text-[#1a3a6b]" />
          <div className="flex-1">
            <p className="font-bold text-sm text-gray-800">اللجنة العلمية — العناوين</p>
            {committeeText && <p className="text-xs text-gray-500 mt-0.5">{committeeText}</p>}
          </div>
        </button>
      )}

      {absencesOpen && onOpenAbsences && (
        <button onClick={onOpenAbsences} className={cardCls}
                style={{ borderRightWidth: 4, borderRightColor: '#dc2626' }}>
          <CheckCircle className="w-6 h-6 flex-shrink-0 text-red-600" />
          <div className="flex-1">
            <p className="font-bold text-sm text-gray-800">تسجيل الغيابات</p>
            <p className="text-xs text-gray-500 mt-0.5">سجّل غيابات أفواجك في الأعمال الموجهة مباشرة.</p>
          </div>
        </button>
      )}

      {makeupOpen && onOpenMakeup && (
        <button onClick={onOpenMakeup} className={cardCls}
                style={{ borderRightWidth: 4, borderRightColor: '#7c3aed' }}>
          <CalendarPlus className="w-6 h-6 flex-shrink-0 text-violet-600" />
          <div className="flex-1">
            <p className="font-bold text-sm text-gray-800">برمج حصة</p>
            <p className="text-xs text-gray-500 mt-0.5">تعويضية، إضافية، تجمع، أو عن بعد. تُعتمد بعد موافقة رئيس القسم.</p>
          </div>
        </button>
      )}

      {amirAkOpen && onOpenAmirAk && (
        <button onClick={onOpenAmirAk} className={cardCls}
                style={{ borderRightWidth: 4, borderRightColor: '#c9a227' }}>
          <GraduationCap className="w-6 h-6 flex-shrink-0 text-[#c9a227]" />
          <div className="flex-1">
            <p className="font-bold text-sm text-gray-800">مشروع دكتوراه الأمير عبد القادر</p>
            <p className="text-xs text-gray-500 mt-0.5">أرسل موضوعك المقترح للمشاركة قبل الأجل.</p>
          </div>
        </button>
      )}

      {proposalsOpen && (
        <button onClick={onOpenProposals} className={cardCls}
                style={{ borderRightWidth: 4, borderRightColor: '#1a3a6b' }}>
          <FileText className="w-6 h-6 flex-shrink-0 text-[#1a3a6b]" />
          <div className="flex-1">
            <p className="font-bold text-sm text-gray-800">فُتح مجال إرسال اقتراحات المذكرات</p>
            <p className="text-xs text-gray-500 mt-0.5">يمكنك الآن إرسال اقتراحاتك لعناوين مذكرات الماستر.</p>
          </div>
        </button>
      )}

      {tutoratOpen && onOpenTutorat && (
        <button onClick={onOpenTutorat} className={cardCls}
                style={{ borderRightWidth: 4, borderRightColor: '#16a34a' }}>
          <HeartHandshake className="w-6 h-6 flex-shrink-0 text-green-600" />
          <div className="flex-1">
            <p className="font-bold text-sm text-gray-800">الترشح للمرافقة البيداغوجية مفتوح</p>
            <p className="text-xs text-gray-500 mt-0.5">مرافقة طلبة السنة الأولى ليسانس.</p>
          </div>
        </button>
      )}

      {nominationOpen && (
        <button onClick={onOpenNomination} className={cardCls}
                style={{ borderRightWidth: 4, borderRightColor: '#c9a227' }}>
          <Shield className="w-6 h-6 flex-shrink-0 text-[#c9a227]" />
          <div className="flex-1">
            <p className="font-bold text-sm text-gray-800">الترشح للمجلس التأديبي مفتوح</p>
            <p className="text-xs text-gray-500 mt-0.5">
              يمكنك الترشح لمجلس الكلية ولمجلس قسم واحد.
            </p>
          </div>
        </button>
      )}
    </div>
  );
}
