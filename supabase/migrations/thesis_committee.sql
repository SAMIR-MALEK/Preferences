-- ═══════════════════════════════════════════════════════════════════════════
-- عناوين المذكرات: العرض على اللجنة العلمية + القرار النهائي + الترقيم 001…999
-- يُنفَّذ مرة واحدة في Supabase SQL Editor. لا يغيّر أي عنوان قائم.
--   • لوحة تحكم المذكرات عند رئيس القسم (والإدارة):
--       العرض: مغلق / بأسماء الأساتذة مع الموافقة (بالعنوان أو القائمة كاملة) / دون أسماء للاطلاع
--   • أعضاء اللجنة العلمية (رئيسها وأعضاؤها من الهيكل البيداغوجي) يطّلعون ويصوّتون من حساباتهم
--   • القرار النهائي: قبول العناوين مع استثناءات (مرفوض)
--   • الترقيم: رقم رسمي واحد للكلية 001…999 مرتب حسب الأستاذ (الإدارة فقط)
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.thesis_committee (
  department    text not null,                                -- 'عام' | 'خاص'
  academic_year text not null default '2026-2027',
  mode          text not null default 'closed' check (mode in ('closed', 'named', 'anonymous')),
  vote_mode     text not null default 'title'  check (vote_mode in ('title', 'list')),
  updated_by    uuid,
  updated_at    timestamptz not null default now(),
  primary key (department, academic_year)
);

create table if not exists public.thesis_committee_votes (
  proposal_id uuid not null,
  member_id   uuid not null,                                   -- professors.id
  vote        text not null check (vote in ('موافق', 'مرفوض')),
  note        text,
  updated_at  timestamptz not null default now(),
  primary key (proposal_id, member_id)
);

create table if not exists public.thesis_committee_list_votes (
  department    text not null,
  academic_year text not null default '2026-2027',
  member_id     uuid not null,
  vote          text not null check (vote in ('موافق', 'مرفوض')),
  note          text,
  updated_at    timestamptz not null default now(),
  primary key (department, academic_year, member_id)
);

alter table public.thesis_proposals
  add column if not exists official_no int,
  add column if not exists decided_at  timestamptz,
  add column if not exists decided_by  uuid;

alter table public.thesis_committee enable row level security;
alter table public.thesis_committee_votes enable row level security;
alter table public.thesis_committee_list_votes enable row level security;
revoke all on public.thesis_committee, public.thesis_committee_votes, public.thesis_committee_list_votes from anon, authenticated;

-- ── أدوات ───────────────────────────────────────────────────────────────────
create or replace function public.tc_year() returns text language sql immutable as $$ select '2026-2027'::text $$;

-- قسم العنوان (التخصص = مستوى ماستر 2)
create or replace function public.tc_prop_dept(p_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select l.department from thesis_proposals p
    join levels l on l.id::text = coalesce(p.level_id::text, p.speciality::text)
   where p.id = p_id;
$$;

-- الأستاذ الحالي
create or replace function public.tc_me() returns uuid
language sql stable security definer set search_path = public as $$
  select id from professors where user_id = auth.uid() limit 1;
$$;

-- من يدير القسم: الإدارة، أو رئيس القسم (حساب إداري أو صفة أستاذ)
create or replace function public.tc_can_manage(p_dept text) returns boolean
language sql stable security definer set search_path = public as $$
  select pc_is_admin()
      or exists (select 1 from admins where user_id = auth.uid() and coalesce(is_active, true)
                   and role = 'dept_head' and department = p_dept)
      or exists (select 1 from professor_roles r
                   left join levels l on l.id::text = r.speciality
                  where r.professor_id = tc_me() and r.role = 'dept_head'
                    and (r.speciality = p_dept or l.department = p_dept));
$$;

-- قسم لجنة العضو الحالي (رئيس اللجنة العلمية أو عضو فيها)
create or replace function public.tc_member_dept() returns text
language sql stable security definer set search_path = public as $$
  select r.speciality from professor_roles r
   where r.professor_id = tc_me() and r.role in ('sci_head', 'sci_member') and r.speciality in ('عام', 'خاص')
   limit 1;
$$;

-- العناوين المرسلة (وما بعدها) لقسم
create or replace function public.tc_titles(p_dept text)
returns table (id uuid, spec_id text, spec_name text, title_ar text, title_fr text, description text,
               professor_id uuid, prof_name text, status text, proposal_order int, official_no int)
language sql stable security definer set search_path = public as $$
  select p.id, l.id::text, l.name_ar, p.title_ar, p.title_fr, p.description,
         p.professor_id, trim(coalesce(pr.last_name, '') || ' ' || coalesce(pr.first_name, '')),
         p.status, p.proposal_order, p.official_no
    from thesis_proposals p
    join levels l on l.id::text = coalesce(p.level_id::text, p.speciality::text)
    left join professors pr on pr.id = p.professor_id
   where l.department = p_dept
     and (p.academic_year = tc_year() or p.academic_year is null)
     and p.status in ('مُرسَل', 'مقبول', 'مرفوض');
$$;

-- ═══ جهة رئيس القسم والإدارة ═══════════════════════════════════════════════

create or replace function public.tc_admin_get(p_dept text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'settings', coalesce((select to_jsonb(c) - 'updated_by' from thesis_committee c
                          where c.department = p_dept and c.academic_year = tc_year()),
                         jsonb_build_object('mode', 'closed', 'vote_mode', 'title')),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id,
                  'name', trim(coalesce(pr.last_name, '') || ' ' || coalesce(pr.first_name, '')),
                  'role', r.role) order by r.role, pr.last_name)
                from professor_roles r join professors pr on pr.id = r.professor_id
               where r.role in ('sci_head', 'sci_member') and r.speciality = p_dept), '[]'::jsonb),
    'votes', coalesce((select jsonb_agg(jsonb_build_object('proposal_id', v.proposal_id, 'member_id', v.member_id,
                  'vote', v.vote, 'note', v.note))
                from thesis_committee_votes v
               where tc_prop_dept(v.proposal_id) = p_dept), '[]'::jsonb),
    'list_votes', coalesce((select jsonb_agg(jsonb_build_object('member_id', lv.member_id, 'vote', lv.vote, 'note', lv.note))
                from thesis_committee_list_votes lv
               where lv.department = p_dept and lv.academic_year = tc_year()), '[]'::jsonb)
  );
end; $$;

create or replace function public.tc_admin_set(p_dept text, p_mode text, p_vote_mode text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  if p_dept not in ('عام', 'خاص') then raise exception 'قسم غير صحيح'; end if;
  insert into thesis_committee (department, academic_year, mode, vote_mode, updated_by, updated_at)
  values (p_dept, tc_year(), p_mode, coalesce(p_vote_mode, 'title'), auth.uid(), now())
  on conflict (department, academic_year) do update
    set mode = excluded.mode, vote_mode = excluded.vote_mode, updated_by = excluded.updated_by, updated_at = now();
end; $$;

-- القرار النهائي: كل العناوين المرسلة لقسم تصبح «مقبول» إلا المستثناة «مرفوض». قابل للإعادة.
create or replace function public.tc_finalize(p_dept text, p_rejected uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_acc int; v_rej int;
begin
  if not tc_can_manage(p_dept) then raise exception 'غير مصرح'; end if;
  update thesis_proposals p
     set status = case when p.id = any(coalesce(p_rejected, '{}')) then 'مرفوض' else 'مقبول' end,
         decided_at = now(), decided_by = auth.uid(),
         official_no = case when p.id = any(coalesce(p_rejected, '{}')) then null else p.official_no end
   where p.id in (select t.id from tc_titles(p_dept) t);
  select count(*) filter (where status = 'مقبول'), count(*) filter (where status = 'مرفوض')
    into v_acc, v_rej from tc_titles(p_dept);
  -- يُغلق العرض على اللجنة بعد القرار
  update thesis_committee set mode = 'closed', updated_at = now()
   where department = p_dept and academic_year = tc_year();
  return jsonb_build_object('accepted', v_acc, 'rejected', v_rej);
end; $$;

-- الترقيم الرسمي للكلية: 001… مرتبا حسب الأستاذ (اللقب ثم الاسم)، ثم التخصص، ثم ترتيب الاقتراح. الإدارة فقط. قابل للإعادة.
create or replace function public.tc_number() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not pc_is_admin() then raise exception 'الترقيم من صلاحية الإدارة'; end if;
  update thesis_proposals set official_no = null
   where (academic_year = tc_year() or academic_year is null) and status <> 'مقبول' and official_no is not null;
  with ordered as (
    select p.id, row_number() over (order by pr.last_name, pr.first_name, pr.id, l.name_ar, p.proposal_order, p.title_ar) as n
      from thesis_proposals p
      join levels l on l.id::text = coalesce(p.level_id::text, p.speciality::text)
      left join professors pr on pr.id = p.professor_id
     where (p.academic_year = tc_year() or p.academic_year is null) and p.status = 'مقبول'
  )
  update thesis_proposals p set official_no = o.n from ordered o where p.id = o.id;
  get diagnostics v_n = row_count;
  return v_n;
end; $$;

-- ═══ جهة عضو اللجنة العلمية ════════════════════════════════════════════════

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

-- التصويت على عنوان (p_vote = null للإلغاء)
create or replace function public.tc_vote(p_proposal uuid, p_vote text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_dept text := tc_member_dept(); v_me uuid := tc_me(); c record;
begin
  if v_dept is null then raise exception 'هذه الخدمة لأعضاء اللجنة العلمية'; end if;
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

-- «موافق على كل العناوين» في التصويت بالعنوان (عدا عناوينه)
create or replace function public.tc_vote_all() returns int
language plpgsql security definer set search_path = public as $$
declare v_dept text := tc_member_dept(); v_me uuid := tc_me(); c record; v_n int;
begin
  if v_dept is null then raise exception 'هذه الخدمة لأعضاء اللجنة العلمية'; end if;
  select * into c from thesis_committee where department = v_dept and academic_year = tc_year();
  if not found or c.mode <> 'named' or c.vote_mode <> 'title' then raise exception 'التصويت بالعنوان غير مفتوح'; end if;
  insert into thesis_committee_votes (proposal_id, member_id, vote, updated_at)
  select t.id, v_me, 'موافق', now() from tc_titles(v_dept) t
   where t.status = 'مُرسَل' and t.professor_id is distinct from v_me
  on conflict (proposal_id, member_id) do nothing;   -- ما صوّت عليه العضو (رفضا أو قبولا) يبقى كما هو
  get diagnostics v_n = row_count;
  return v_n;
end; $$;

-- التصويت على القائمة كاملة
create or replace function public.tc_list_vote(p_vote text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_dept text := tc_member_dept(); v_me uuid := tc_me(); c record;
begin
  if v_dept is null then raise exception 'هذه الخدمة لأعضاء اللجنة العلمية'; end if;
  select * into c from thesis_committee where department = v_dept and academic_year = tc_year();
  if not found or c.mode <> 'named' or c.vote_mode <> 'list' then raise exception 'التصويت على القائمة غير مفتوح'; end if;
  if p_vote is null then
    delete from thesis_committee_list_votes where department = v_dept and academic_year = tc_year() and member_id = v_me; return;
  end if;
  insert into thesis_committee_list_votes (department, academic_year, member_id, vote, note, updated_at)
  values (v_dept, tc_year(), v_me, p_vote, nullif(trim(p_note), ''), now())
  on conflict (department, academic_year, member_id) do update set vote = excluded.vote, note = excluded.note, updated_at = now();
end; $$;

-- ── الصلاحيات ──────────────────────────────────────────────────────────────
do $$ declare f text; begin
  foreach f in array array['tc_prop_dept(uuid)', 'tc_me()', 'tc_can_manage(text)', 'tc_member_dept()', 'tc_titles(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['tc_admin_get(text)', 'tc_admin_set(text,text,text)', 'tc_finalize(text,uuid[])', 'tc_number()',
                           'tc_member_view()', 'tc_vote(uuid,text,text)', 'tc_vote_all()', 'tc_list_vote(text,text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

select 'thesis_committee ok' as status,
  (select count(*) from professor_roles where role in ('sci_head', 'sci_member')) as committee_members;
