-- S-06. Additive only. No replacement for the existing getUpdates job.
create schema if not exists support_relay_private;
revoke all on schema support_relay_private from public, anon, authenticated;
create table support_relay_private.sessions (
  id uuid primary key default gen_random_uuid(),
  room text not null check (room ~ '^-[1-9][0-9]{0,15}$'),
  channel text not null check (channel in ('telegram','max')),
  peer text not null check (peer ~ '^[1-9][0-9]{0,18}$'),
  topic bigint check (topic > 1),
  active boolean not null default true,
  started bigint not null check(started>=0),
  changed bigint not null check(changed>=started),
  touched timestamptz not null default now(),
  unique (room,topic)
);
create unique index support_relay_active_peer on support_relay_private.sessions(room,channel,peer) where active;
create index support_relay_last_session on support_relay_private.sessions(room,channel,peer,changed desc);
create table support_relay_private.entries (
  id bigint generated always as identity primary key,
  session_id uuid not null references support_relay_private.sessions(id),
  reference text not null check (length(reference) between 1 and 300),
  kind text not null check(kind in ('in','out','info','closed','settings','notice','stop')),
  content text check(length(content) <= 4000),
  state text not null check(state in ('ready','preparing','sending','done','failed','uncertain','cancelled')),
  attempts integer not null default 0,
  nonce uuid,
  created_at timestamptz not null default now(),
  due timestamptz not null default now(),
  unique(session_id,reference),
  check (state in ('ready','preparing','sending') or content is null)
);
create index support_relay_claim on support_relay_private.entries(due,id) where state in ('ready','preparing','sending');
create index support_relay_fifo on support_relay_private.entries(session_id,id) where state in ('ready','preparing','sending');
create index support_relay_recent on support_relay_private.entries(reference,created_at);
create table support_relay_private.worker (
  id smallint primary key check (id=1), handle uuid, until_at timestamptz, last_tick timestamptz,
  last_read timestamptz, bot_username text, identity_checked timestamptz,
  max_token_set boolean, max_hook_set boolean
);
insert into support_relay_private.worker (id) values (1);
alter table support_relay_private.sessions enable row level security;
alter table support_relay_private.entries enable row level security;
alter table support_relay_private.worker enable row level security;
revoke all on all tables in schema support_relay_private from public, anon, authenticated;
revoke all on all sequences in schema support_relay_private from public, anon, authenticated;

-- One typed operation per transaction. Only the Edge service may call it.
create or replace function public.support_relay_step(action text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  room_key text := payload->>'room';
  origin text := payload->>'source';
  who text := payload->>'peer';
  ref text := payload->>'event';
  kind_in text := payload->>'kind';
  body text := payload->>'text';
  event_time bigint := coalesce((payload->>'time')::bigint,0);
  topic_id bigint := (payload->>'topic')::bigint;
  current_session support_relay_private.sessions%rowtype;
  entry support_relay_private.entries%rowtype;
  gate support_relay_private.worker%rowtype;
  tick timestamptz;
  website public.support_conversations%rowtype;
  nonce_in uuid := (payload->>'nonce')::uuid;
  cursor_in bigint;
  target_kind text;
  verdict text;
  prior_change bigint;
  cancelled boolean;
begin
  if room_key is null or room_key !~ '^-[1-9][0-9]{0,15}$' then raise exception 'relay_room'; end if;
  if action in ('poll','checkpoint','release') then
    select * into strict gate from support_relay_private.worker where id=1 for update;
    if action='poll' then
      if gate.until_at>clock_timestamp() then return jsonb_build_object('result','busy'); end if;
      if payload->>'scheduled'='true' then
        tick:=date_trunc('minute',clock_timestamp());
        if gate.last_tick>=tick then return jsonb_build_object('result','busy'); end if;
      end if;
      select update_offset into strict cursor_in from public.support_telegram_state where id=1;
      if cursor_in is null then raise exception 'relay_state'; end if;
      update support_relay_private.worker set handle=gen_random_uuid(),until_at=clock_timestamp()+interval '72 seconds',
        last_tick=coalesce(tick,last_tick)
        where id=1 returning * into gate;
      -- Metadata only after delivery. No new scheduled tasks.
      delete from support_relay_private.entries where id in (
        select id from support_relay_private.entries where state not in ('ready','preparing','sending')
          and created_at<now()-interval '14 days' limit 100);
      return jsonb_build_object('result','ready','offset',cursor_in,'nonce',gate.handle,
        'refresh_identity',gate.identity_checked is null or gate.identity_checked < now()-interval '1 day');
    end if;
    if gate.handle is null or gate.handle is distinct from nonce_in or gate.until_at<=clock_timestamp()
      then raise exception 'relay_lease'; end if;
    if action='checkpoint' then
      cursor_in:=(payload->>'offset')::bigint;
      if cursor_in is null or cursor_in<1 then raise exception 'relay_checkpoint'; end if;
      update public.support_telegram_state set update_offset=cursor_in,updated_at=clock_timestamp()
        where id=1 and update_offset=(payload->>'previous')::bigint and update_offset<=cursor_in;
      if not found then raise exception 'relay_state_changed'; end if;
    else
      -- Health of the existing job, never a message, recipient, ordering cursor or secret.
      update support_relay_private.worker set handle=null,until_at=null,
        last_read=case when payload->>'read'='true' then clock_timestamp() else last_read end,
        bot_username=case when payload->>'bot' ~ '^[A-Za-z0-9_]{5,32}$' then payload->>'bot' else bot_username end,
        identity_checked=case when payload->>'bot' ~ '^[A-Za-z0-9_]{5,32}$' then now() else identity_checked end,
        max_token_set=(payload->>'max_token_set')::boolean,max_hook_set=(payload->>'max_hook_set')::boolean
        where id=1;
    end if;
    return jsonb_build_object('result','ok');
  end if;
  if action in ('route','reply') then
    if topic_id is null or topic_id<=1 then return jsonb_build_object('result','unknown'); end if;
    select * into current_session from support_relay_private.sessions where room=room_key and topic=topic_id for update;
    if (select count(*) from public.support_conversations where telegram_topic_id=topic_id)>1 then
      return jsonb_build_object('result','conflict');
    end if;
    select * into website from public.support_conversations where telegram_topic_id=topic_id for update;
    if current_session.id is not null and website.id is not null then return jsonb_build_object('result','conflict'); end if;
    if payload ? 'web_id' and (website.id is null or website.id::text is distinct from payload->>'web_id')
      then return jsonb_build_object('result','conflict'); end if;
    if current_session.id is null and website.id is null then return jsonb_build_object('result','unknown'); end if;
    if website.status='closed' then return jsonb_build_object('result','closed'); end if;
    if action='route' then
      return jsonb_build_object('result',case when website.id is not null then 'web'
        when not current_session.active then 'closed' else 'direct' end);
    end if;
    if ref is null or ref !~ '^[1-9][0-9]{0,15}$' or kind_in is distinct from 'operator' or origin is distinct from 'telegram'
      then raise exception 'relay_operator'; end if;
    if website.id is not null then
      if payload->>'route' is distinct from 'web' or nullif(btrim(body),'') is null then
        return jsonb_build_object('result','ignored'); end if;
      if exists(select from public.support_messages where conversation_id=website.id and telegram_message_id=ref::bigint and role='operator')
        then return jsonb_build_object('result','duplicate'); end if;
      insert into public.support_messages(conversation_id,role,content,sender_name,telegram_message_id)
        values (website.id,'operator',body,coalesce(nullif(left(payload->>'name',128),''),'Оператор'),ref::bigint);
      if website.status='ai' then
        update public.support_conversations set status='human' where id=website.id and status='ai';
      end if;
      return jsonb_build_object('result','web');
    end if;
    if payload->>'route' is distinct from 'direct' or payload->>'verified' is distinct from 'true'
      or not current_session.active or nullif(btrim(body),'') is null or length(body)>3900 then
      return jsonb_build_object('result','ignored');
    end if;
    target_kind := 'out';
    ref := 'out:'||ref;
  elsif action='receive' then
    if origin is null or origin not in ('telegram','max') or who is null or who !~ '^[1-9][0-9]{0,18}$'
      or ref is null or length(ref) not between 1 and 260 or event_time<0
      or kind_in is null or kind_in not in ('start','stop','silent-stop','hint','input','settings')
      or (kind_in='settings' and origin<>'telegram') then raise exception 'relay_input'; end if;
    if kind_in<>'silent-stop' and (nullif(btrim(body),'') is null or length(body)>3900)
      then raise exception 'relay_text'; end if;
    perform pg_advisory_xact_lock(hashtextextended(room_key||':'||origin||':'||who,0));
    ref := 'in:'||ref;
    if exists(select 1 from support_relay_private.entries e join support_relay_private.sessions s on s.id=e.session_id
              where s.room=room_key and s.channel=origin and s.peer=who and e.reference=ref)
      then return jsonb_build_object('result','duplicate'); end if;
    select max(changed) into prior_change from support_relay_private.sessions
      where room=room_key and channel=origin and peer=who;
    if prior_change is not null and event_time<prior_change and kind_in in ('stop','silent-stop','start','settings') then
      return jsonb_build_object('result','stale'); end if;
    select * into current_session from support_relay_private.sessions
      where room=room_key and channel=origin and peer=who and active for update;
    if current_session.id is null then
      if origin='telegram' and kind_in not in ('start','settings') then return jsonb_build_object('result','ignored'); end if;
      if kind_in not in ('start','stop','silent-stop','settings') and prior_change is not null then
        if event_time<=prior_change then return jsonb_build_object('result','stale'); end if;
        return jsonb_build_object('result','inactive');
      end if;
      insert into support_relay_private.sessions(room,channel,peer,started,changed,active)
        values(room_key,origin,who,event_time,event_time,kind_in not in ('settings','stop','silent-stop'))
        returning * into current_session;
      if current_session.active then
        -- A restart permanently invalidates old exit notices, even if the new session closes again.
        update support_relay_private.entries e set
          state=case when e.state='sending' then 'uncertain' else 'cancelled' end,content=null,nonce=null
          from support_relay_private.sessions s where s.id=e.session_id and s.room=room_key and s.channel=origin
            and s.peer=who and not s.active and e.kind in ('closed','settings') and e.state in ('ready','preparing','sending');
      end if;
    end if;
    -- A repeated /support updates the control clock but not the original session boundary.
    if event_time<current_session.started then return jsonb_build_object('result','stale'); end if;
    if kind_in in ('stop','silent-stop','settings') then
      update support_relay_private.sessions set active=false,changed=event_time,touched=now() where id=current_session.id;
      update support_relay_private.entries set state='cancelled',content=null,nonce=null
        where session_id=current_session.id and state in ('ready','preparing');
      target_kind:=case kind_in when 'stop' then 'closed' when 'settings' then 'settings' else 'stop' end;
    else
      update support_relay_private.sessions set touched=now(),changed=case when kind_in='start' then
        greatest(changed,event_time) else changed end where id=current_session.id;
      target_kind:=case when kind_in='input' then 'in' else 'info' end;
    end if;
  end if;
  if target_kind is not null then
    insert into support_relay_private.entries(session_id,reference,kind,content,state)
      values(current_session.id,ref,target_kind,case when target_kind<>'stop' then body end,
        case when target_kind='stop' then 'done' else 'ready' end)
      on conflict (session_id,reference) do nothing;
    if not found then return jsonb_build_object('result','duplicate'); end if;
    return jsonb_build_object('result','accepted');
  end if;
  if action='claim' then
    -- Lease preparation separately. Only a successful check hands text to the sender.
    select e.* into entry from support_relay_private.entries e
      join support_relay_private.sessions s on s.id=e.session_id
      where s.room=room_key and e.state in ('ready','preparing','sending') and e.due<=clock_timestamp()
      and not exists(select 1 from support_relay_private.entries older
        where older.session_id=e.session_id and older.id<e.id and older.state in ('ready','preparing','sending'))
      order by e.id limit 1 for update of e skip locked;
    if not found then return jsonb_build_object('result','empty'); end if;
    select * into strict current_session from support_relay_private.sessions where id=entry.session_id;
    if (not current_session.active and entry.kind not in ('closed','settings')) or
       (entry.kind in ('closed','settings') and exists(select from support_relay_private.sessions where room=room_key
           and channel=current_session.channel and peer=current_session.peer and active)) then
      update support_relay_private.entries set state='cancelled',content=null,nonce=null where id=entry.id;
      return jsonb_build_object('result','skip');
    end if;
    if entry.state='sending' or entry.created_at<now()-interval '24 hours' then
      verdict:=case when entry.state='sending' then 'uncertain' else 'failed' end;
      update support_relay_private.entries set state=verdict,content=null,nonce=null where id=entry.id;
      return jsonb_build_object('result',verdict,'kind',entry.kind,'topic',current_session.topic,
        'peer',current_session.peer,'source',current_session.channel);
    end if;
    update support_relay_private.entries set state='preparing',due=clock_timestamp()+interval '60 seconds',
      attempts=case when state='preparing' then attempts else attempts+1 end,
      nonce=gen_random_uuid() where id=entry.id returning * into entry;
    return jsonb_build_object('result','job','id',entry.id::text,'nonce',entry.nonce,
      'tag',left(current_session.id::text,8),'kind',entry.kind,'text',entry.content,'topic',current_session.topic,
      'source',current_session.channel,'peer',current_session.peer,'attempts',entry.attempts);
  end if;
  if action in ('bind','check','finish') then
    -- Match receive's lock order. In particular a restart must exclude a simultaneous
    -- check or retry for an exit message attached to an older, inactive session.
    perform pg_advisory_xact_lock(hashtextextended(room_key||':'||s.channel||':'||s.peer,0))
      from support_relay_private.sessions s join support_relay_private.entries e on e.session_id=s.id
      where e.id=(payload->>'id')::bigint and s.room=room_key and e.nonce=nonce_in;
    if not found then return jsonb_build_object('result','lost'); end if;
    select s.* into current_session from support_relay_private.sessions s
      join support_relay_private.entries e on e.session_id=s.id
      where e.id=(payload->>'id')::bigint and s.room=room_key for update of s;
    if not found then return jsonb_build_object('result','lost'); end if;
    select * into entry from support_relay_private.entries where id=(payload->>'id')::bigint
      and (state='preparing' or (action='finish' and state='sending'))
      and nonce=nonce_in and due>clock_timestamp() for update;
    if not found then return jsonb_build_object('result','lost'); end if;
    cancelled:=case when entry.kind in ('closed','settings') then
      exists(select from support_relay_private.sessions where room=room_key
        and channel=current_session.channel and peer=current_session.peer and active)
      else not current_session.active end;
    if action='finish' then
      verdict:=payload->>'status';
      if verdict is null or verdict not in ('done','retry','failed','uncertain','cancelled') then raise exception 'relay_completion'; end if;
      -- A timeout while creating the first forum topic can leave an unbound topic.
      if entry.state='preparing' and verdict not in ('retry','failed','cancelled')
        and not (verdict='uncertain' and entry.kind='in' and current_session.topic is null) then
        return jsonb_build_object('result','lost'); end if;
      if verdict='retry' and cancelled then verdict:='cancelled'; end if;
      if verdict='retry' and entry.attempts>=4 then verdict:='failed'; end if;
      update support_relay_private.entries set state=case when verdict='retry' then 'ready' else verdict end,
        nonce=null,content=case when verdict='retry' then content else null end,
        due=clock_timestamp()+make_interval(secs=>greatest(2,least(3600,coalesce((payload->>'delay')::integer,5))))
        where id=entry.id;
      return jsonb_build_object('result',verdict);
    end if;
    if cancelled then return jsonb_build_object('result','cancelled'); end if;
    if action='bind' then
      if entry.kind<>'in' or topic_id is null or topic_id<=1 or current_session.topic is not null or
        exists(select 1 from public.support_conversations where telegram_topic_id=topic_id) or
        exists(select 1 from support_relay_private.sessions where topic=topic_id and room=room_key)
        then return jsonb_build_object('result','conflict'); end if;
      update support_relay_private.sessions set topic=topic_id where id=current_session.id;
      return jsonb_build_object('result','bound');
    end if;
    if entry.kind in ('in','out') and (topic_id is null or current_session.topic is distinct from topic_id or
      exists(select 1 from public.support_conversations where telegram_topic_id=topic_id))
        then return jsonb_build_object('result','conflict'); end if;
    -- Once this transaction commits, the API may have accepted the text.
    -- A missing acknowledgement after this point must never replay it.
    update support_relay_private.entries set state='sending',due=clock_timestamp()+interval '60 seconds'
      where id=entry.id;
    return jsonb_build_object('result','ok');
  end if;
  raise exception 'relay_unknown_action';
end;
$$;
revoke all on function public.support_relay_step(text,jsonb) from public, anon, authenticated;
grant execute on function public.support_relay_step(text,jsonb) to service_role;
