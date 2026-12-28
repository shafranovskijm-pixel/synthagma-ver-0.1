import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const pin=p=>{const b=fs.readFileSync(p);return{path:p.replaceAll('\\','/'),bytes:b.length,sha256:sha(b)};};
const [productPath,templatePath]=process.argv.slice(2);
if(!productPath||!templatePath)throw Error('Provide reviewed forward-candidate and standalone-template paths');
if(process.env.RTN_B11_PRINTED_TWO_SYNTHETIC_ONLY!=='1'||process.env.PGHOST!=='127.0.0.1'||process.env.PGPORT!=='5432'||process.env.PGUSER!=='postgres'||process.env.PGDATABASE!=='rtn_b11_printed_two_ci')throw Error('Refusing any non-isolated synthetic localhost test target');
const product=fs.readFileSync(productPath),template=fs.readFileSync(templatePath);
if(product.length!==9894||sha(product)!=='f767f9f87ab96a26ec7af393f38a8ea97f596a83867e797d46a80c93198812ac')throw Error('Frozen product hash/size changed');
if(template.length!==200921||sha(template)!=='ebd6c4644895b920ac4f2b967c471da4eedb3621078f49ce7d25bf606be5b545')throw Error('Frozen fixture template hash/size changed');
const marker='/*__EXACT_B11_PRINTED_TWO_FORWARD_PRODUCT__*/',text=template.toString('utf8');
if(text.split(marker).length!==4)throw Error('Expected exactly3 product slots');
const sql=Buffer.from(text.replaceAll(marker,product.toString('utf8')),'utf8');
if(sql.length!==230468||sha(sql)!=='d45f3e416d9be318bd87fd49dea5cd7055adc483a227be659a4076ff1fc1c088')throw Error('Assembly is not the exact root-reviewed new case');
const out=path.resolve('outputs/b11-printed-two-sql');fs.mkdirSync(out,{recursive:true});
if(fs.existsSync(path.join(out,'ACTUAL_MAIN_CASE.stdout.txt'))||fs.existsSync(path.join(out,'ACTUAL_ONE_NEW_CASE_RECEIPT.json')))throw Error('Existing case evidence; no blind replay in same workspace');
const write=(n,x)=>fs.writeFileSync(path.join(out,n),JSON.stringify(x,null,2)+'\n');
write('ACTUAL_INPUT_PINS.json',{recorded_before_SQL:true,at_utc:new Date().toISOString(),product:pin(productPath),template:pin(templatePath),assembled:{bytes:sql.length,sha256:sha(sql)},target:{host:process.env.PGHOST,database:process.env.PGDATABASE,synthetic_only:true},no_production_or_source_HTTP:true});
const args=['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-P','pager=off'];
const started=new Date().toISOString(),startMs=Date.now();
const r=spawnSync('psql',args,{input:sql,encoding:'utf8',timeout:90000,maxBuffer:32*1024*1024});
fs.writeFileSync(path.join(out,'ACTUAL_MAIN_CASE.stdout.txt'),r.stdout??'');fs.writeFileSync(path.join(out,'ACTUAL_MAIN_CASE.stderr.txt'),r.stderr??'');
let failure=null,proofs=[],assertions=[];
try{
 if(r.status!==0||r.error)throw Error('Exact new case execution failed: '+(r.error?.message??r.stderr??r.status));
 proofs=(r.stdout??'').split(/\r?\n/).filter(x=>x.startsWith('{')).map(JSON.parse);const phases=Object.fromEntries(proofs.filter(x=>x.phase).map(x=>[x.phase,x]));
 const initial=phases.initial,before=phases.before_guard,final=phases.final_before_rollback,rollback=phases.after_outer_rollback;
 if(initial?.database!=='rtn_b11_printed_two_ci'||Number(initial.server_version_num)<170000||Number(initial.server_version_num)>=180000||initial.schema_absent!==true||initial.authenticated_absent!==true)throw Error('Fresh PG17 synthetic context absent');
 if(before?.body_md5!=='e50a7941472043a907059374189b70a3'||final?.body_md5!=='d03d57d6b3db7cf27908f36ed920187c')throw Error('Exact old/new core body mismatch');
 if(!isDeepStrictEqual(before.old_rows,final.old_rows))throw Error('Case-local old complete rows/results changed');
 const source=before.old_rows.parents.find(x=>x.code==='B.1.1');const raw=before.old_rows.rawparents.find(x=>x.bank_id===source?.id);
 if(raw?.questions?.length!==176||raw.questions.reduce((n,q)=>n+Number(q.expected_correct_count===null),0)!==170||!isDeepStrictEqual(raw.questions.filter(q=>q.expected_correct_count===2).map(q=>q.number),[11,54,61,112,145,162]))throw Error('Exact-six/NULL-unknown source fixture mismatch');
 const results=final.new_results;
 if(results?.length!==34||new Set(results.map(x=>x.name)).size!==34||results.some(x=>x.passed!==true))throw Error('34 meaningful new-case assertions not complete');
 for(const n of[11,54,61,112,145,162])for(const count of[2,1,3]){
  const name=`C0${count===2?1:2}_q${String(n).padStart(3,'0')}_count${count}`,item=results.find(x=>x.name===name);
  if(!item||count!==2&&(item.sqlstate!=='22023'||item.message!=='rtn_b11_printed_two_answers_required'))throw Error('Missing six-number count selector assertion '+name);
 }
 if(final.new_reviewed_keys!==12||final.new_policy_rows!==1)throw Error('New-only key/policy count mismatch');
 if(rollback?.schema_absent!==true||rollback?.fixture_absent!==true||rollback?.auth_absent!==true||rollback?.authenticated_absent!==true)throw Error('Outer rollback not proved');
 assertions=results;
}catch(e){failure=String(e?.stack??e);}
// A new read-only cleanup observation is part of this same case, including a
// failed psql connection whose open transaction was rolled back on disconnect.
const cleanupSQL="SELECT jsonb_build_object('rtn_absent',to_regnamespace('rtn_private')IS NULL,'fixture_absent',to_regnamespace('fixture')IS NULL,'auth_absent',to_regnamespace('auth')IS NULL,'billing_absent',to_regnamespace('billing_access_private')IS NULL,'authenticated_absent',NOT EXISTS(SELECT1 FROM pg_roles WHERE rolname='authenticated'));".replace('SELECT1','SELECT 1');
const c=spawnSync('psql',args,{input:cleanupSQL,encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
write('ACTUAL_READONLY_ROLLBACK_OBSERVATION.json',{SQL:cleanupSQL,exit_code:c.status,error:c.error?.message??null,stdout:c.stdout??'',stderr:c.stderr??''});
try{const cp=JSON.parse(c.stdout.trim());if(c.status!==0||Object.values(cp).some(v=>v!==true))throw Error('Local rollback observation incomplete');}catch(e){failure=(failure??'')+'\nCleanup observation: '+String(e?.stack??e);}
const receipt={status:failure?'NEW_PRINTED_TWO_CASE_FAILED_STOP_NO_REPLAY':'NEW_PRINTED_TWO_CASE_PASSED_ALL34_AND_ROLLBACK',started_at_utc:started,completed_at_utc:new Date().toISOString(),elapsed_ms:Date.now()-startMs,main_exit_code:r.status,main_error:r.error?.message??null,product:pin(productPath),template:pin(templatePath),assembled_case:{bytes:sql.length,sha256:sha(sql)},actual_main_SQL_runs:1,assertions,phase_proofs:proofs.filter(x=>x.phase),failure,scope:'Synthetic clean Ubuntu native PG17 only; not production/UI/currentlegalanswer acceptance',operations:{production:0,source_HTTP:0,old_case_reruns:0,old_migration_bootstrap:0,provider_Build:0}};
write('ACTUAL_ONE_NEW_CASE_RECEIPT.json',receipt);console.log(JSON.stringify({status:receipt.status,receipt:pin(path.join(out,'ACTUAL_ONE_NEW_CASE_RECEIPT.json')),failure,elapsed_ms:receipt.elapsed_ms}));if(failure)process.exitCode=1;
