SET ROLE postgres;
DO $precondition$
DECLARE f record;proc oid;BEGIN
 IF to_regnamespace('managed_rtn_course_private')IS NOT NULL THEN RAISE EXCEPTION 'managed_bridge_schema_already_exists' USING ERRCODE='55000';END IF;
 FOR f IN SELECT*FROM jsonb_to_recordset('[{"signature":"public.get_rtn_assignment(uuid)","md5":"e232a464f9829347574a4dcf72008e44","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.start_rtn_attempt(uuid)","md5":"37fe4b7fc4231c532367c5dab793abd4","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.get_rtn_attempt(uuid)","md5":"31ad768d48c58456b734f6f3bedc6f1a","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.get_rtn_student_workspace()","md5":"6af57ee9815f25c379b330c91d558d90","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.record_rtn_material_open(uuid,uuid)","md5":"e8ecc0ce7c54309dbfe5776d1c65542c","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.lpr_submit_test_attempt(uuid,jsonb,text,boolean)","md5":"df49d50498f25ba477eae7fc8ee4e908","acl":"{postgres=X/postgres,service_role=X/postgres,sandbox_exec_atxwvjxbqjgkbjlhsdch=X/postgres}","owner":"postgres"}]')AS x(signature text,md5 text,acl text,owner text)LOOP
 proc:=to_regprocedure(f.signature);
 IF proc IS NULL OR md5(pg_get_functiondef(proc))IS DISTINCT FROM f.md5 OR(SELECT pg_get_userbyid(proowner)FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.owner OR(SELECT proacl::text FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.acl THEN RAISE EXCEPTION 'managed_bridge_preimage_changed: %',f.signature USING ERRCODE='40001';END IF;
 END LOOP;
 IF md5(pg_get_indexdef(to_regclass('rtn_private.rtn_one_active_attempt')))IS DISTINCT FROM 'f90a5e0bcb9497496984eb3321934dbd'THEN RAISE EXCEPTION 'managed_bridge_active_index_changed' USING ERRCODE='40001';END IF;
END;$precondition$;
