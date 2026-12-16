-- Run only against student-course-updates.fixture.sql followed by the migration.
do $test$
declare
  org uuid:='4ac2c05a-d8b5-4e72-ba31-f2c743091d95'; other uuid:=gen_random_uuid();
  u uuid:=gen_random_uuid(); second_user uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  l uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); k uuid:=gen_random_uuid();
  lesson_copy uuid:=gen_random_uuid(); course_copy uuid:=gen_random_uuid();
  v1 uuid; v2 uuid; v3 uuid; payload jsonb:=jsonb_build_object(l::text,'Один');
  response jsonb; pref jsonb; initial text; i int;
begin
  insert into auth.users values(u),(second_user);
  insert into profiles(user_id,organization_id) values(u,org),(second_user,org);
  insert into user_roles values(u,'student'),(second_user,'student');
  insert into courses(id,organization_id,title) values(c,org,'Пример');
  insert into courses(id,organization_id,title,source_course_id) values(course_copy,other,'Копия',c);
  insert into marketplace_courses(course_id,organization_id) values(c,org);
  insert into lessons(id,course_id) values(l,c),(lesson_copy,course_copy);
  insert into enrollments(id,user_id,course_id) values(e,u,c),(gen_random_uuid(),second_user,c);
  insert into test_attempt_sessions values(gen_random_uuid(),'["immutable"]');
  insert into test_attempts values(gen_random_uuid(),90);
  initial:=(select string_agg(to_jsonb(a)::text,',' order by a.id) from enrollments a);
  perform set_config('fixture.user_id',u::text,true);
  assert not has_function_privilege('authenticated','publish_student_course_edition(uuid,uuid,uuid,integer,text,jsonb,text)','execute');
  assert not has_table_privilege('authenticated','student_course_editions','select');
  assert not has_table_privilege('authenticated','student_course_receipts','update');
  assert not has_function_privilege('anon','student_course_updates(uuid,uuid[])','execute');
  assert has_function_privilege('authenticated','student_course_updates(uuid,uuid[])','execute');
  assert (student_course_updates(u)->'courses')='[]'::jsonb;
  begin
    perform student_course_updates(second_user);
    raise exception 'foreign actor accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform publish_student_course_edition(course_copy,c,k,0,'Центр',jsonb_build_object(lesson_copy::text,'Сведения'));
    raise exception 'no approval';
  exception when raise_exception then assert sqlerrm='COURSE_RELEASE_REQUIRES_CENTRE_APPROVAL'; end;
  begin
    perform publish_student_course_edition(c,c,k,0,'Уточнение',jsonb_build_object(lesson_copy::text,'Сведения'));
    raise exception 'foreign lesson';
  exception when raise_exception then assert sqlerrm='INVALID_LESSON_OR_TEXT'; end;
  v1:=publish_student_course_edition(c,c,k,0,'Уточнение',payload);
  assert v1=publish_student_course_edition(c,c,k,0,'Уточнение',payload);
  assert (select count(*)=0 from student_notifications);
  response:=student_course_updates(u);
  assert not (response->>'automatic')::boolean;
  assert response#>>'{courses,0,current}'='0';
  assert student_course_material(u,c,e,l) is null;
  perform student_course_updates(u);
  assert (select count(*)=1 from student_notifications);
  assert (select user_id=u and related_id=c and type='course_updates' from student_notifications);
  begin
    perform student_course_updates(u,array[v1,gen_random_uuid()]);
    raise exception 'stale target';
  exception when serialization_failure then null;end;
  assert student_course_material(u,c,e,l) is null;
  response:=student_course_updates(u,array[v1]);
  assert response#>>'{courses,0,via}'='manual';
  assert student_course_material(u,c,e,l)->>'body'='Один';
  assert (select is_read from student_notifications);
  pref:=set_student_course_updates(u,true,'settings',null);
  begin
    perform set_student_course_updates(u,false,'registration',null);
    raise exception 'registration overwrote saved settings';
  exception when raise_exception then assert sqlerrm='PREFERENCE_ALREADY_SET';end;
  insert into notification_preferences values(u,'course_updates','platform',false);
  v2:=publish_student_course_edition(c,c,gen_random_uuid(),1,'Вторая версия',jsonb_build_object(l::text,'Два'));
  assert student_course_material(u,c,e,l)->>'body'='Два';
  assert student_course_updates(u)#>>'{courses,0,via}'='automatic';
  assert (select count(*)=1 from student_notifications);
  perform set_student_course_updates(u,false,'settings',(pref->>'changedAt')::timestamptz);
  v3:=publish_student_course_edition(c,c,gen_random_uuid(),2,'Третья версия',jsonb_build_object(l::text,'Три'));
  assert student_course_material(u,c,e,l)->>'body'='Два';
  assert (select count(*)=1 from student_notifications);
  update lessons set is_locked=true where id=l;
  assert student_course_material(u,c,e,l) is null;
  update lessons set is_locked=false where id=l;
  update enrollments set withdrawn=true where id=e;
  assert student_course_material(u,c,e,l) is null;
  assert student_course_updates(u)->'courses'='[]'::jsonb;
  update enrollments set withdrawn=false where id=e;
  update profiles set blocked_at=clock_timestamp() where user_id=u;
  begin
    perform student_course_updates(u);
    raise exception 'blocked';
  exception when insufficient_privilege then null;end;
  perform set_config('fixture.user_id',second_user::text,true);
  perform set_student_course_updates(second_user,true,'registration',null);
  assert student_course_updates(second_user)#>>'{courses,0,current}'='0';
  assert student_course_material(second_user,c,e,l) is null;
  assert initial=(select string_agg(to_jsonb(a)::text,',' order by a.id) from enrollments a);
  assert (select score=90 from test_attempts);
  assert (select questions_snapshot='["immutable"]'::jsonb from test_attempt_sessions);
  begin
    perform admin_student_edition_context((select id from marketplace_courses));
    raise exception 'learner became publisher';
  exception when insufficient_privilege then null;end;
  update user_roles set role='admin' where user_id=second_user;
  response:=admin_student_edition_context((select id from marketplace_courses));
  assert response->>'revision'='3' and response->'materials'->>l::text='Три';
  begin
    perform admin_release_student_materials((select id from marketplace_courses),c,'stale',gen_random_uuid(),3,'Новая',payload);
    raise exception 'stale source';
  exception when serialization_failure then null;end;
  perform admin_release_student_materials((select id from marketplace_courses),c,response->>'fingerprint',gen_random_uuid(),3,'Новая',payload);
  assert (select count(*)=1 from student_course_editions where revision=4 and published_by=second_user);
end;$test$;
