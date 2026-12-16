-- Disposable, empty PostgreSQL only. Synthetic identities and simplified application dependencies.
begin;
create role authenticated;
create role anon;
create role service_role;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.user_id',true),'')::uuid$$;
create table profiles(user_id uuid primary key,organization_id uuid,blocked_at timestamptz,archived_at timestamptz);
create table user_roles(user_id uuid primary key,role text);
create table courses(id uuid primary key,organization_id uuid,source_course_id uuid,title text,is_published boolean default true);
create table marketplace_courses(id uuid default gen_random_uuid(),course_id uuid,organization_id uuid,is_validated boolean default true,is_active boolean default true);
create table lessons(id uuid primary key, course_id uuid, is_locked boolean default false, title text default 'Урок', type text default 'text', order_index int default 1);
create table enrollments(id uuid primary key,user_id uuid,course_id uuid,status text default 'active',withdrawn boolean default false, progress integer default 37);
create table test_attempt_sessions(id uuid primary key, questions_snapshot jsonb);
create table test_attempts(id uuid primary key, score integer);
create table notification_preferences(user_id uuid,notification_type text,channel text,enabled boolean,unique(user_id,notification_type,channel));
create table student_notifications(id uuid primary key default gen_random_uuid(),user_id uuid,type text,related_id uuid,title text,message text,is_read boolean default false);
create function account_deletion_access_allowed() returns boolean language sql as $$select true$$;
create function pcr_v2_actor(boolean) returns uuid language plpgsql as $$begin
 if not exists(select from user_roles where user_id=auth.uid() and role='admin') then raise exception 'moderator' using errcode='42501';end if;
 return auth.uid(); end$$;
create function pcr_v2_manifest(uuid,uuid) returns jsonb language sql as $$select jsonb_build_array($1,$2)$$;
create function pcr_v2_sha(jsonb) returns text language sql as $$select md5($1::text)$$;
create function uc_enrollment_is_withdrawn(uuid) returns boolean language sql as $$select withdrawn from enrollments where id=$1$$;
create function can_access_course_as_learner(uuid) returns boolean language sql as $$select exists(select from enrollments where user_id=auth.uid() and course_id=$1 and not withdrawn)$$;
create function pcc_v1_learner_lesson_ready(uuid,uuid,uuid) returns boolean language sql as $$select exists(select from lessons where id=$2 and course_id=$1 and not is_locked)$$;
grant usage on schema auth to authenticated;
commit;
