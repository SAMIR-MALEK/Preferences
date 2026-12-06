-- ═══════════════════════════════════════════════════════════════════════════
-- اللجنة العلمية: التصويت يوم الاجتماع فقط، والأصل الموافقة
--   • التصويت مفتوح يوم الأربعاء 09/12/2026 من الساعة 10:00 إلى 23:59 (توقيت الجزائر).
--     قبل ذلك وبعده: العناوين للاطلاع فقط.
--   • الأصل الموافقة على كل العناوين: العضو يسجّل الرفض فقط (مع السبب)، ويمكنه التراجع عنه.
-- لا يغيّر أي بيانات.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.tc_vote_from() returns timestamptz language sql immutable as $$
  select '2026-12-09 10:00:00+01'::timestamptz
$$;
create or replace function public.tc_vote_window() returns boolean language sql stable as $$
  select now() >= tc_vote_from() and now() < '2026-12-10 00:00:00+01'::timestamptz
$$;

create or replace function public.tc_member_view() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_dept text := tc_member_dept(); v_me uuid := tc_me(); c record;
begin
  if v_dept is null then return null; end if;
  select * into c from thesis_committee where department = v_dept and academic_year = tc_year();
  if not found or c.mode = 'closed' then
    return jsonb_build_object('department', v_dept, 'mode', 'closed');
  end if;

  return jsonb_build_object(
    'department', v_dept, 'mode', c.mode, 'vote_mode', c.vote_mode,
    'vote_open', tc_vote_window(), 'vote_from', tc_vote_from(),
    'titles', coalesce((select jsonb_agg(
        case when c.mode = 'named' then
          jsonb_build_object('id', t.id, 'spec_id', t.spec_id, 'spec_name', t.spec_name,
            'title_ar', t.title_ar, 'title_fr', t.title_fr, 'description', t.description,
            'prof_name', t.prof_name, 'own', t.professor_id = v_me,
            'my_vote', v.vote, 'my_note', v.note)
        else   -- دون أسماء: لا شيء يدل على الأستاذ
          jsonb_build_object('id', t.id, 'spec_id', t.spec_id, 'spec_name', t.spec_name,
            'title_ar', t.title_ar, 'title_fr', t.title_fr, 'description', t.description)
        end
        order by t.spec_name, case when c.mode = 'named' then t.prof_name else '' end, t.title_ar)
      from tc_titles(v_dept) t
      left join thesis_committee_votes v on v.proposal_id = t.id and v.member_id = v_me
      where t.status = 'مُرسَل'), '[]'::jsonb),
    'my_list_vote', (select jsonb_build_object('vote', lv.vote, 'note', lv.note)
                       from thesis_committee_list_votes lv
                      where lv.department = v_dept and lv.academic_year = tc_year() and lv.member_id = v_me)
  );
end; $$;

create or replace function public.tc_vote(p_proposal uuid, p_vote text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_dept text := tc_member_dept(); v_me uuid := tc_me(); c record;
begin
  if v_dept is null then raise exception 'هذه الخدمة لأعضاء اللجنة العلمية'; end if;
  if not tc_vote_window() then raise exception 'التصويت متاح يوم الأربعاء 09 ديسمبر 2026 ابتداء من الساعة 10:00'; end if;
  if p_vote is not null and p_vote <> 'مرفوض' then raise exception 'الأصل الموافقة: سجّل الرفض فقط'; end if;
  select * into c from thesis_committee where department = v_dept and academic_year = tc_year();
  if not found or c.mode <> 'named' or c.vote_mode <> 'title' then raise exception 'التصويت بالعنوان غير مفتوح'; end if;
  if tc_prop_dept(p_proposal) is distinct from v_dept then raise exception 'العنوان ليس من قسمك'; end if;
  if exists (select 1 from thesis_proposals where id = p_proposal and professor_id = v_me) then
    raise exception 'لا يمكنك التصويت على عناوينك';
  end if;
  if p_vote is null then
    delete from thesis_committee_votes where proposal_id = p_proposal and member_id = v_me; return;
  end if;
  insert into thesis_committee_votes (proposal_id, member_id, vote, note, updated_at)
  values (p_proposal, v_me, p_vote, nullif(trim(p_note), ''), now())
  on conflict (proposal_id, member_id) do update set vote = excluded.vote, note = excluded.note, updated_at = now();
end; $$;

create or replace function public.tc_vote_all() returns int
language plpgsql security definer set search_path = public as $$
declare v_dept text := tc_member_dept(); v_me uuid := tc_me(); c record; v_n int;
begin
  if v_dept is null then raise exception 'هذه الخدمة لأعضاء اللجنة العلمية'; end if;
  if not tc_vote_window() then raise exception 'التصويت متاح يوم الأربعاء 09 ديسمبر 2026 ابتداء من الساعة 10:00'; end if;
  select * into c from thesis_committee where department = v_dept and academic_year = tc_year();
  if not found or c.mode <> 'named' or c.vote_mode <> 'title' then raise exception 'التصويت بالعنوان غير مفتوح'; end if;
  insert into thesis_committee_votes (proposal_id, member_id, vote, updated_at)
  select t.id, v_me, 'موافق', now() from tc_titles(v_dept) t
   where t.status = 'مُرسَل' and t.professor_id is distinct from v_me
  on conflict (proposal_id, member_id) do nothing;   -- ما صوّت عليه العضو (رفضا أو قبولا) يبقى كما هو
  get diagnostics v_n = row_count;
  return v_n;
end; $$;

create or replace function public.tc_list_vote(p_vote text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_dept text := tc_member_dept(); v_me uuid := tc_me(); c record;
begin
  if v_dept is null then raise exception 'هذه الخدمة لأعضاء اللجنة العلمية'; end if;
  if not tc_vote_window() then raise exception 'التصويت متاح يوم الأربعاء 09 ديسمبر 2026 ابتداء من الساعة 10:00'; end if;
  select * into c from thesis_committee where department = v_dept and academic_year = tc_year();
  if not found or c.mode <> 'named' or c.vote_mode <> 'list' then raise exception 'التصويت على القائمة غير مفتوح'; end if;
  if p_vote is null then
    delete from thesis_committee_list_votes where department = v_dept and academic_year = tc_year() and member_id = v_me; return;
  end if;
  insert into thesis_committee_list_votes (department, academic_year, member_id, vote, note, updated_at)
  values (v_dept, tc_year(), v_me, p_vote, nullif(trim(p_note), ''), now())
  on conflict (department, academic_year, member_id) do update set vote = excluded.vote, note = excluded.note, updated_at = now();
end; $$;

select 'thesis_committee_vote_day ok — التصويت ' || case when tc_vote_window() then 'مفتوح الآن' else 'مغلق الآن' end as status;
