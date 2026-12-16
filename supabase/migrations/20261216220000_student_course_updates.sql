-- One immutable full set of lesson supplements per approved course release.
-- No backfill. No insert/update of courses, enrollments, lessons, attempts or results.
begin;
set local lock_timeout='4s';

create table public.student_course_editions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  organization_id uuid not null,
  source_id uuid not null,
  revision integer not null check (revision>0),
  release_key uuid not null unique,
  published_by uuid default auth.uid(),
  summary text not null check (char_length(btrim(summary)) between 1 and 400),
  materials jsonb not null check (jsonb_typeof(materials)='object' and materials<>'{}'::jsonb),
  centre_approval text,
  published_at timestamptz not null default clock_timestamp(),
  unique(course_id,revision)
);
create table public.student_course_choices (
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null,
  automatic boolean not null,
  origin text not null check(origin in ('registration','settings')),
  wording text not null default 'course-materials-v1',
  changed_at timestamptz not null default clock_timestamp(),
  primary key(user_id,organization_id)
);
create table public.student_course_receipts (
  enrollment_id uuid not null references public.enrollments(id) on delete cascade,
  edition_id uuid not null references public.student_course_editions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  received_at timestamptz not null default clock_timestamp(),
  applied_at timestamptz,
  via text check (via in ('manual','automatic')),
  notification_id uuid,
  primary key(enrollment_id,edition_id),
  check ((via is null) = (applied_at is null))
);
create index student_course_receipts_actor on public.student_course_receipts(user_id,enrollment_id,applied_at);
alter table public.student_course_choices enable row level security;
alter table public.student_course_editions enable row level security;
alter table public.student_course_receipts enable row level security;
revoke all on public.student_course_choices,public.student_course_editions,public.student_course_receipts
 from public, anon, authenticated, service_role;

-- Call once from the trusted release transaction, after the reviewed course has been published.
-- p_materials is the entire new edition. Keys are destination lesson IDs. Values are plain text.
create function public.publish_student_course_edition(
  p_course uuid, p_source uuid, p_release_key uuid, p_previous integer, p_summary text,
  p_materials jsonb, p_centre_approval text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $fn$
declare
  platform constant uuid:='4ac2c05a-d8b5-4e72-ba31-f2c743091d95';
  dest public.courses; prior public.student_course_editions; seq integer; result_id uuid;
begin
  select * into dest from public.courses where id=p_course and is_published is true for update;
  if dest.id is null or dest.organization_id is null or not exists(
    select 1 from public.courses c join public.marketplace_courses mc on mc.course_id=c.id
      and (mc.organization_id=c.organization_id or mc.organization_id is null) and mc.is_validated and mc.is_active
    where c.id=p_source and c.organization_id=platform and c.is_published
  ) then raise exception 'COURSE_RELEASE_SOURCE_NOT_READY'; end if;
  if dest.id<>p_source and (dest.source_course_id is distinct from p_source or
    length(btrim(coalesce(p_centre_approval,''))) not between 1 and 200)
    then raise exception 'COURSE_RELEASE_REQUIRES_CENTRE_APPROVAL'; end if;
  if p_materials is null or jsonb_typeof(p_materials)<>'object' or p_materials='{}'::jsonb
      or octet_length(p_materials::text)>1000000
    then raise exception 'INVALID_MATERIALS'; end if;
  if exists(select from jsonb_each(p_materials) item
    left join public.lessons l on l.course_id=p_course and l.id::text=item.key
    where l.id is null or jsonb_typeof(item.value)<>'string'
      or length(btrim(item.value #>> '{}')) not between 1 and 32000)
    then raise exception 'INVALID_LESSON_OR_TEXT'; end if;
  select * into prior from public.student_course_editions where release_key=p_release_key;
  if found then
    if row(prior.course_id,prior.organization_id,prior.source_id,prior.summary,prior.materials,prior.centre_approval)
      is distinct from row(p_course,dest.organization_id,p_source,p_summary,p_materials,p_centre_approval)
      then raise exception 'COURSE_RELEASE_KEY_REUSED'; end if;
    return prior.id;
  end if;
  select coalesce(max(revision),0) into seq from public.student_course_editions where course_id=p_course;
  if seq is distinct from p_previous then raise exception 'STALE_COURSE_EDITION' using errcode='40001';end if;
  if exists(select 1 from public.student_course_editions where course_id=p_course and revision=seq
      and materials=p_materials and organization_id=dest.organization_id and source_id=p_source)
    then raise exception 'UNCHANGED_COURSE_MATERIALS'; end if;
  insert into public.student_course_editions(course_id,organization_id,source_id,revision,release_key,summary,materials,centre_approval)
  values(p_course,dest.organization_id,p_source,seq+1,p_release_key,p_summary,p_materials,p_centre_approval)
  returning id into result_id;
  return result_id;
end;$fn$;
revoke all on function public.publish_student_course_edition(uuid,uuid,uuid,integer,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.publish_student_course_edition(uuid,uuid,uuid,integer,text,jsonb,text) to service_role;

-- Same moderator checks as the catalogue's existing review flow. This entry point
-- never changes the approved template or grants a centre permission to publish.
create function public.admin_student_edition_context(p_listing uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $fn$
declare cid uuid; result jsonb;
begin
  perform public.pcr_v2_actor(false);
  select c.id into cid from public.courses c join public.marketplace_courses mc on mc.course_id=c.id
    where mc.id=p_listing and c.organization_id='4ac2c05a-d8b5-4e72-ba31-f2c743091d95'
    and (mc.organization_id=c.organization_id or mc.organization_id is null) and c.is_published
    and mc.is_validated and mc.is_active for share of c,mc nowait;
  if cid is null then raise exception 'COURSE_RELEASE_SOURCE_NOT_READY';end if;
  select jsonb_build_object('courseId',cid,'lessons',(
    select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'title',l.title) order by l.order_index,l.id),'[]'::jsonb)
    from public.lessons l where l.course_id=cid and l.type in ('text','lesson','practice','test','slider','video','audio')
    ),'revision',coalesce(v.revision,0),'materials',coalesce(v.materials,'{}'::jsonb),
    'fingerprint',public.pcr_v2_sha(public.pcr_v2_manifest(cid,p_listing)))
  into result from (select 1) seed left join lateral (
    select revision,materials from public.student_course_editions
    where course_id=cid and source_id=cid and organization_id='4ac2c05a-d8b5-4e72-ba31-f2c743091d95'
    order by revision desc limit 1) v on true;
  return result;
end;$fn$;
revoke all on function public.admin_student_edition_context(uuid) from public,anon;
grant execute on function public.admin_student_edition_context(uuid) to authenticated;

create function public.admin_release_student_materials(p_listing uuid,p_course uuid,p_fingerprint text,
    p_release_key uuid,p_previous integer,p_summary text,p_materials jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $fn$
declare ctx jsonb;
begin
  ctx:=public.admin_student_edition_context(p_listing);
  if p_course is null or (ctx->>'courseId')::uuid is distinct from p_course
    or p_fingerprint is null or ctx->>'fingerprint' is distinct from p_fingerprint
    or exists(select from jsonb_object_keys(p_materials) k where not exists(
      select from jsonb_array_elements(ctx->'lessons') l where l->>'id'=k))
    then raise exception 'STALE_OR_INELIGIBLE_COURSE' using errcode='40001';end if;
  return public.publish_student_course_edition(p_course,p_course,p_release_key,p_previous,p_summary,p_materials,null);
end;$fn$;
revoke all on function public.admin_release_student_materials(uuid,uuid,text,uuid,integer,text,jsonb) from public,anon;
grant execute on function public.admin_release_student_materials(uuid,uuid,text,uuid,integer,text,jsonb) to authenticated;

-- Validate the expected signed-in account after an in-flight session change.
create function public.scu_actor_org(p_actor uuid) returns uuid language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $fn$
declare org uuid;
begin
  if auth.uid() is null or auth.uid() is distinct from p_actor or public.account_deletion_access_allowed() is not true
    then raise exception 'STUDENT_REQUIRED' using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,42007));
  select p.organization_id into org from public.profiles p where p.user_id=p_actor and p.blocked_at is null
    and p.archived_at is null and exists(select from public.user_roles ur where ur.user_id=p_actor and ur.role='student')
    for share of p;
  if org is null then raise exception 'STUDENT_REQUIRED' using errcode='42501';end if;
  return org;
end;$fn$;
revoke all on function public.scu_actor_org(uuid) from public,anon,authenticated;

create function public.set_student_course_updates(p_actor uuid,p_automatic boolean,p_origin text,p_expected timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $fn$
declare org uuid:=public.scu_actor_org(p_actor); prev public.student_course_choices; saved public.student_course_choices;
begin
  select * into prev from public.student_course_choices where user_id=p_actor and organization_id=org;
  if p_origin='registration' and prev.user_id is not null then raise exception 'PREFERENCE_ALREADY_SET'; end if;
  if prev.changed_at is distinct from p_expected then raise exception 'STALE_CHOICE' using errcode='40001';end if;
  insert into public.student_course_choices(user_id,organization_id,automatic,origin)
  values(p_actor,org,p_automatic,p_origin)
  on conflict(user_id,organization_id) do update set automatic=excluded.automatic,
    changed_at=case when student_course_choices.automatic=excluded.automatic then student_course_choices.changed_at else clock_timestamp() end,
    origin=excluded.origin
  returning * into saved;
  return jsonb_build_object('automatic',saved.automatic,'changedAt',saved.changed_at);
end;$fn$;
revoke all on function public.set_student_course_updates(uuid,boolean,text,timestamptz) from public,anon;
grant execute on function public.set_student_course_updates(uuid,boolean,text,timestamptz) to authenticated;

-- Self-service inbox. Materialize the latest offer only on the learner's authenticated visit.
-- Passing a list of exact edition IDs applies that list atomically. Reading the bell alone
-- never treats a manual offer as accepted.
create function public.student_course_updates(p_actor uuid,p_accept uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $fn$
declare
  org uuid:=public.scu_actor_org(p_actor); pref public.student_course_choices; bell boolean;
  item record; receipt public.student_course_receipts; previously integer; rows_json jsonb:='[]';
  is_auto boolean; apply_now boolean; note uuid; accepted integer:=0;
begin
  if p_accept is null or array_position(p_accept,null) is not null then raise exception 'INVALID_COURSE_SELECTION';end if;
  select * into pref from public.student_course_choices where user_id=p_actor and organization_id=org;
  select coalesce((select enabled from public.notification_preferences
          where user_id=p_actor and notification_type='course_updates' and channel='platform'),true) into bell;
  for item in
    select e.id enrollment,c.id course,c.title,v.id edition,v.summary,v.revision,v.published_at
    from public.enrollments e join public.courses c on e.course_id=c.id and c.organization_id=org
    cross join lateral (select id,source_id,organization_id,summary,revision,published_at from public.student_course_editions
      where course_id=c.id order by revision desc limit 1) v
    where e.user_id=p_actor and c.is_published and v.organization_id=org
      and (v.source_id=c.id or c.source_course_id=v.source_id)
      and e.status in ('active','completed') and not public.uc_enrollment_is_withdrawn(e.id)
      and public.can_access_course_as_learner(c.id)
      and exists(select 1 from public.courses sc where sc.id=v.source_id
        and sc.organization_id='4ac2c05a-d8b5-4e72-ba31-f2c743091d95' and sc.is_published)
    order by c.id,e.id for share of e,c
  loop
    select * into receipt from public.student_course_receipts where enrollment_id=item.enrollment
      and edition_id=item.edition and user_id=p_actor;
    is_auto:=coalesce(pref.automatic and item.published_at>pref.changed_at,false);
    apply_now:=item.edition=any(p_accept);
    if apply_now then
      if receipt.applied_at is not null then raise exception 'STALE_COURSE_EDITION' using errcode='40001';end if;
      accepted:=accepted+1;
    end if;
    if receipt.edition_id is null then
      note:=null;
      if bell and not apply_now then
        insert into public.student_notifications(user_id,type,related_id,title,message)
        values(p_actor,'course_updates',item.course,
          case when is_auto then 'Материалы курса обновлены' else 'Доступно обновление курса' end,
          left(item.title,160)||' · '||case when is_auto then 'Установлено автоматически' else 'Посмотреть изменения и обновить' end)
        returning id into note;
      end if;
      insert into public.student_course_receipts(user_id,enrollment_id,edition_id,notification_id)
        values(p_actor,item.enrollment,item.edition,note) returning * into receipt;
    end if;
    if receipt.applied_at is null and (apply_now or is_auto) then
      update public.student_course_receipts set applied_at=clock_timestamp(),
        via=case when apply_now then 'manual' else 'automatic' end
        where enrollment_id=item.enrollment and edition_id=item.edition and user_id=p_actor
        returning * into receipt;
      update public.student_notifications n set is_read=true from public.student_course_receipts r
        where r.enrollment_id=item.enrollment and r.user_id=p_actor and n.user_id=p_actor
          and n.id=r.notification_id and n.type='course_updates' and not n.is_read
          and (apply_now or r.edition_id<>item.edition);
    end if;
    select coalesce(max(v.revision),0) into previously from public.student_course_receipts r
      join public.student_course_editions v on v.id=r.edition_id
      where r.enrollment_id=item.enrollment and r.user_id=p_actor and r.applied_at is not null
        and v.organization_id=org and v.course_id=item.course;
    rows_json:=rows_json||jsonb_build_array(jsonb_build_object('id',item.edition,'courseId',item.course,
      'title',item.title,'revision',item.revision,'current',previously,'summary',item.summary,
      'date',item.published_at,'via',receipt.via));
  end loop;
  if accepted<>cardinality(p_accept) then raise exception 'STALE_COURSE_EDITION' using errcode='40001';end if;
  return jsonb_build_object('automatic',coalesce(pref.automatic,false),'changedAt',pref.changed_at,'courses',rows_json);
end;$fn$;
revoke all on function public.student_course_updates(uuid,uuid[]) from public,anon;
grant execute on function public.student_course_updates(uuid,uuid[]) to authenticated;

create function public.student_course_material(p_actor uuid,p_course uuid,p_enrollment uuid,p_lesson uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $fn$
declare org uuid:=public.scu_actor_org(p_actor); output jsonb;
begin
  if not exists(select from public.enrollments e join public.courses c on c.id=e.course_id
    where e.id=p_enrollment and e.user_id=p_actor and e.course_id=p_course and c.organization_id=org
    and c.is_published and e.status in ('active','completed') and not public.uc_enrollment_is_withdrawn(e.id))
    or public.can_access_course_as_learner(p_course) is not true then return null; end if;
  if not exists(select from public.student_course_editions where course_id=p_course and organization_id=org)
    then return null;end if;
  if public.pcc_v1_learner_lesson_ready(p_course,p_lesson,p_actor) is not true then return null;end if;
  -- A direct link may bypass the dashboard. Deliver only when a new release is pending.
  if not exists(select from public.student_course_receipts r where r.user_id=p_actor
      and r.enrollment_id=p_enrollment and r.edition_id=(select id from public.student_course_editions
        where course_id=p_course order by revision desc limit 1)) then
    perform public.student_course_updates(p_actor);
  end if;
  select jsonb_build_object('revision',v.revision,'body',v.materials->>p_lesson::text) into output
    from public.student_course_receipts r join public.student_course_editions v on v.id=r.edition_id
    join public.courses c on c.id=v.course_id and c.organization_id=v.organization_id
    join public.courses sc on sc.id=v.source_id and sc.is_published and sc.organization_id='4ac2c05a-d8b5-4e72-ba31-f2c743091d95'
    where r.user_id=p_actor and r.enrollment_id=p_enrollment and r.applied_at is not null and v.course_id=p_course
      and v.organization_id=org and (v.source_id=c.id or v.source_id=c.source_course_id)
    order by v.revision desc limit 1;
  if output->>'body' is null then return null; end if;
  return output;
end;$fn$;
revoke all on function public.student_course_material(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.student_course_material(uuid,uuid,uuid,uuid) to authenticated;
commit;
