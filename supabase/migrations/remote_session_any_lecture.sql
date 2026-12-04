-- ═══════════════════════════════════════════════════════════════════════════
-- حصة عن بعد لمحاضرة حضورية: السماح ببرمجة حصة عن بعد لأي محاضرة،
-- سواء كانت مسجلة في التوقيت عن بعد أو حضوريا (حصة عرضية برابط).
-- كل ما عدا ذلك كما كان: من يحق له، التاريخ، الرابط، التعديل.
-- ═══════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.remote_session_save(p_id uuid, p_assignment_id uuid, p_starts_at timestamp with time zone, p_link text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_who text; v_new uuid; v_asg_id uuid;
BEGIN
  v_asg_id := p_assignment_id;
  IF p_id IS NOT NULL THEN
    SELECT assignment_id INTO v_asg_id FROM remote_sessions WHERE id = p_id;
    IF v_asg_id IS NULL THEN RAISE EXCEPTION 'الجلسة غير موجودة'; END IF;
  END IF;
  v_who := remote_can_manage(v_asg_id);
  IF v_who IS NULL THEN RAISE EXCEPTION 'غير مسموح'; END IF;
  IF p_starts_at IS NULL THEN RAISE EXCEPTION 'حدّد التاريخ والساعة'; END IF;
  IF p_link IS NULL OR trim(p_link) !~* '^https?://\S+$' THEN RAISE EXCEPTION 'الرابط غير صحيح: يجب أن يبدأ بـ https://'; END IF;
  -- كان: محاضرة مسجّلة عن بعد فقط. صار: أي محاضرة
  IF NOT EXISTS (SELECT 1 FROM assignments a WHERE a.id = v_asg_id AND a.teaching_type = 'محاضرة') THEN
    RAISE EXCEPTION 'الحصة عن بعد للمحاضرات فقط';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO remote_sessions (assignment_id, starts_at, link, created_by_name)
    VALUES (v_asg_id, p_starts_at, trim(p_link), v_who) RETURNING id INTO v_new;
    RETURN v_new;
  END IF;
  UPDATE remote_sessions SET starts_at = p_starts_at, link = trim(p_link), updated_at = now()
   WHERE id = p_id AND status = 'scheduled';
  IF NOT FOUND THEN RAISE EXCEPTION 'لا يمكن تعديل جلسة تمّت أو أُلغيت'; END IF;
  RETURN p_id;
END $function$;

select 'remote_session_any_lecture ok' as status;
