-- Exact-file transport only. Official tracked migration tool owns the transaction.
-- Restores the already reviewed R3 byte-for-byte; no alternate DDL channel.
DO $rtn_exact_file$
DECLARE r pg_catalog.record; j pg_catalog.jsonb; s pg_catalog.text; n pg_catalog.int8;
BEGIN
 PERFORM pg_catalog.set_config('search_path','pg_catalog,public',true);
 SELECT count(*) INTO n FROM net._http_response WHERE id=__REQUEST_ID__;
 IF n IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'RTN_FILE_RESPONSE_COUNT'; END IF;
 SELECT * INTO STRICT r FROM net._http_response WHERE id=__REQUEST_ID__;
 IF r.status_code IS DISTINCT FROM 200 OR r.timed_out IS DISTINCT FROM false OR r.error_msg IS NOT NULL THEN
  RAISE EXCEPTION 'RTN_FILE_HTTP_NOT_OK';
 END IF;
 j:=r.content::pg_catalog.jsonb;
 IF j->>'sha' IS DISTINCT FROM '05451226e0515aebb2f1932aaf271921efcad4ee'
 OR j->>'encoding' IS DISTINCT FROM 'base64' OR j->>'size' IS DISTINCT FROM '65514' THEN
  RAISE EXCEPTION 'RTN_FILE_BLOB_IDENTITY';
 END IF;
 s:=pg_catalog.convert_from(pg_catalog.decode(j->>'content','base64'),'UTF8');
 IF pg_catalog.octet_length(s) IS DISTINCT FROM 65514 OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(s,'UTF8')),'hex')
 IS DISTINCT FROM 'e1eb84b1f2f8d4269d5517bf918081f4a9134aaf29dc2b48186745841935775d' THEN
  RAISE EXCEPTION 'RTN_FILE_BYTE_HASH_MISMATCH';
 END IF;
 EXECUTE s;
END
$rtn_exact_file$;
