import {executeAnswerBatch,rpc,validClaim} from './worker.ts';
import type {AnswerModel,GroundingBundle,RpcClient}from './types.ts';
type UserClient=RpcClient&{auth:{getUser():PromiseLike<{data:{user:{id:string}|null};error:unknown}>}};
export interface AnswerDependencies {service:RpcClient;user(authorization:string):UserClient;authenticateCron(request:Request):Response|null|PromiseLike<Response|null>;bundle:GroundingBundle|null;model:AnswerModel;allowedOrigins:ReadonlySet<string>;}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function body(request:Request):Promise<Record<string,unknown>>{
 if(!request.body)throw Error();const reader=request.body.getReader();let n=0;const parts:Uint8Array[]=[];try{while(true){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>2048){await reader.cancel();throw Error();}parts.push(x.value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(n);let i=0;for(const p of parts){bytes.set(p,i);i+=p.length;}const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!x||typeof x!=='object'||Array.isArray(x))throw Error();return x;
}
export function createAnswerHandler(deps:AnswerDependencies){return async(request:Request):Promise<Response>=>{
 const origin=request.headers.get('origin');const cors:Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
 if(origin&&deps.allowedOrigins.has(origin)){cors['Access-Control-Allow-Origin']=origin;cors['Access-Control-Allow-Headers']='authorization,x-client-info,apikey,content-type';cors['Access-Control-Allow-Methods']='POST,OPTIONS';}
 const json=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:cors});
 if(origin&&!deps.allowedOrigins.has(origin))return json({error:'RTN_ANSWERS_ORIGIN_DENIED'},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(request.method!=='POST')return json({error:'RTN_ANSWERS_INVALID_REQUEST'},405);
 let input:Record<string,unknown>;try{input=await body(request);}catch{return json({error:'RTN_ANSWERS_INVALID_REQUEST'},400);}
 let requestId:string|null=null;
 if(Object.keys(input).length===1&&input.task==='rtn-answer-preparation'){
  let denied:Response|null;try{denied=await deps.authenticateCron(request);}catch{return json({error:'RTN_ANSWERS_AUTH_UNAVAILABLE'},503);}if(denied!==null)return json({error:'RTN_ANSWERS_UNAUTHORIZED'},401);
 }else{
  if(Object.keys(input).sort().join(',')!=='bank_id,organization_id,request_id'||![input.bank_id,input.organization_id,input.request_id].every(x=>typeof x==='string'&&uuid.test(x)))return json({error:'RTN_ANSWERS_INVALID_REQUEST'},400);
  const authorization=request.headers.get('authorization');if(!authorization||!/^Bearer [^\s,]+$/.test(authorization))return json({error:'RTN_ANSWERS_UNAUTHORIZED'},401);
  try{const user=deps.user(authorization);const actor=await user.auth.getUser();if(actor.error||!actor.data.user)return json({error:'RTN_ANSWERS_UNAUTHORIZED'},401);const saved=await rpc<{request_id:string|null;bank_id:string;status:string}>(user,'get_rtn_answers_request',{p_organization_id:input.organization_id,p_bank_id:input.bank_id});if(saved.request_id!==input.request_id||saved.bank_id!==input.bank_id)return json({error:'RTN_ANSWERS_REQUEST_MISMATCH'},409);if(!['queued','running'].includes(saved.status))return json({status:saved.status,request_id:saved.request_id});requestId=input.request_id as string;}catch{return json({error:'RTN_ANSWERS_ACCESS_DENIED'},403);}
 }
 try{const claim=await rpc<unknown>(deps.service,'claim_rtn_answer_job',{p_request_id:requestId});if(claim===null)return json({status:'idle'},202);if(!validClaim(claim))return json({error:'RTN_ANSWERS_INVALID_CLAIM'},503);if(requestId&&claim.request_id!==requestId)return json({error:'RTN_ANSWERS_REQUEST_MISMATCH'},503);const result=await executeAnswerBatch(deps.service,claim,deps.bundle,deps.model);return json(result,202);}catch{return json({error:'RTN_ANSWERS_WORKER_UNAVAILABLE'},503);}
};}
