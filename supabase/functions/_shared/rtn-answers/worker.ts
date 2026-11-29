import type {AnswerClaim,AnswerItem,AnswerModel,GroundingBundle,ModelResult,PrimaryFragment,RpcClient,SourceQuestion} from './types.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sha=/^[0-9a-f]{64}$/;
const exactKeys=(a:string[],b:string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const sameSource=(a:SourceQuestion,b:SourceQuestion)=>a.id===b.id&&a.number===b.number&&a.text===b.text;
const normal=(s:string)=>s.replace(/\s+/gu,' ').trim();
export async function rpc<T>(client:RpcClient,name:string,args:Record<string,unknown>={}):Promise<T>{const r=await client.rpc(name,args);if(r.error)throw Error('RTN_ANSWERS_DATABASE_UNAVAILABLE');return r.data as T;}
export async function contextDigest(bundle:GroundingBundle):Promise<string>{const bytes=new TextEncoder().encode(JSON.stringify(bundle));return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export function validClaim(c:unknown):c is AnswerClaim {
 if(!c||typeof c!=='object')return false;const x=c as AnswerClaim;
 return ['request_id','organization_id','bank_id','bank_revision_id','source_revision_id','lease_token'].every(k=>uuid.test(String(x[k as keyof AnswerClaim])))&&sha.test(x.source_sha256)&&sha.test(x.normalized_sha256)&&x.policy_version==='rtn-answers-v1'&&Number.isSafeInteger(x.cursor)&&x.cursor>=0&&Number.isSafeInteger(x.total_questions)&&x.total_questions>0&&x.total_questions<=10000&&Number.isSafeInteger(x.source_generation)&&x.source_generation>0&&Number.isSafeInteger(x.normalization_version)&&x.normalization_version>0&&(x.context_sha256===null||typeof x.context_sha256==='string'&&sha.test(x.context_sha256))&&Number.isFinite(Date.parse(x.lease_expires_at))&&Number.isSafeInteger(x.prepared_questions)&&x.prepared_questions>=0&&Number.isSafeInteger(x.held_questions)&&x.held_questions>=0&&x.prepared_questions+x.held_questions===x.cursor&&Array.isArray(x.questions)&&x.questions.length>0&&x.questions.length<=5&&x.cursor+x.questions.length<=x.total_questions&&x.questions.every(q=>q&&typeof q.id==='string'&&Number.isSafeInteger(q.number)&&q.number>0&&typeof q.text==='string'&&q.text.length>0&&Array.isArray(q.options));
}
export function validAnswer(item:AnswerItem,raw:SourceQuestion):boolean {
 if(!sameSource(item,raw)||!['draft','held'].includes(item.review_status)||typeof item.explanation!=='string'||item.explanation.length>5000||!Array.isArray(item.options)||!Array.isArray(item.correct_option_ids)||!Array.isArray(item.evidence))return false;
 if(item.review_status==='held')return item.correct_option_ids.length===0&&(raw.options.length?JSON.stringify(item.options)===JSON.stringify(raw.options):item.options.length===0);
 if(item.options.length<2||item.options.length>12||new Set(item.options.map(o=>o.id)).size!==item.options.length||new Set(item.options.map(o=>normal(o.text))).size!==item.options.length||item.options.some(o=>!o.id||!o.text||o.text.length>2000))return false;
 if(!item.correct_option_ids.length||new Set(item.correct_option_ids).size!==item.correct_option_ids.length||item.correct_option_ids.some(id=>!item.options.some(o=>o.id===id)))return false;
 if(Number.isInteger(raw.expected_correct_count)&&item.correct_option_ids.length!==raw.expected_correct_count)return false;
 if(raw.options.length){if(item.options_origin!=='official'||JSON.stringify(item.options)!==JSON.stringify(raw.options))return false;}else if(item.options_origin!=='authorial_training')return false;
 return item.evidence.length>0&&item.evidence.length<=8&&item.evidence.every(e=>typeof e.url==='string'&&/^https?:\/\/(?:publication\.pravo\.gov\.ru|pravo\.gov\.ru|(?:www\.)?gosnadzor\.ru)\//.test(e.url)&&typeof e.citation==='string'&&e.citation.trim().length>=4&&e.citation.length<=1800);
}
function held(q:SourceQuestion,explanation:string,evidence:AnswerItem['evidence']=[]):AnswerItem{return {id:q.id,number:q.number,text:q.text,options:q.options.map(o=>({id:o.id,text:o.text})),options_origin:q.options.length?'official':'authorial_training',correct_option_ids:[],evidence,explanation,review_status:'held'};}
function evidence(result:ModelResult,fragments:PrimaryFragment[]):AnswerItem['evidence']|null {
 if(!Array.isArray(result.evidence)||!result.evidence.length||result.evidence.length>5)return null;
 const out:AnswerItem['evidence']=[];
 for(const e of result.evidence){const f=fragments.find(x=>x.id===e.fragment_id);if(!f||typeof e.quote!=='string'||normal(e.quote).length<18||normal(e.quote).length>700||!normal(f.text).includes(normal(e.quote))||typeof e.clause!=='string'||e.clause.length>80)return null;out.push({url:f.url,citation:`${f.citation}; физическая страница ${f.physical_page}. ${normal(e.quote)}`});}
 return out;
}
export async function prepareOne(q:SourceQuestion,bundle:GroundingBundle,model:AnswerModel):Promise<AnswerItem>{
 const cached=bundle.cache[q.id];
 if(cached){if(!sameSource(cached,q))throw Error('RTN_ANSWERS_INVALID_CANDIDATE');const item={...cached,review_status:'draft' as const};if(!validAnswer(item,q))throw Error('RTN_ANSWERS_INVALID_CANDIDATE');return item;}
 const knownHold=bundle.held[q.id];if(knownHold)return held(q,knownHold.explanation,knownHold.evidence);
 const fragments=(bundle.question_fragments[q.id]||[]).map(id=>bundle.fragments[id]).filter(Boolean).slice(0,4);
 if(!fragments.length)return held(q,'Для этого вопроса пока нет достаточного проверяемого нормативного основания. Учебный ключ не сформирован.');
 const first=await model.propose(q,fragments);
 if(first.question_id!==q.id||first.needs_clarification)return held(q,'Формулировка или нормативное основание требуют уточнения. Непроверенный ключ не используется.');
 const options=q.options.length?q.options:(first.options||[]).map((text,i)=>({id:`${q.id}:training-option-${i+1}`,text}));
 const indices=(v:ModelResult)=>Array.isArray(v.correct_indices)&&v.correct_indices.length>0&&v.correct_indices.every(n=>Number.isInteger(n)&&n>=1&&n<=options.length)&&new Set(v.correct_indices).size===v.correct_indices.length;
 if(!indices(first)||!evidence(first,fragments))return held(q,'Предложенный ответ не прошёл проверку ссылки на первичный нормативный текст.');
 // Blind second request sees the original and options, never the proposed key or explanation.
 const second=await model.verify(q,options,fragments);
 if(second.question_id!==q.id||second.needs_clarification||!indices(second)||!exactKeys([...first.correct_indices].sort((a,b)=>a-b).map(String),[...second.correct_indices].sort((a,b)=>a-b).map(String))||!evidence(second,fragments))return held(q,'Результаты независимых проходов не совпали либо основание неоднозначно. Оценочный ключ не назначен.');
 const item:AnswerItem={id:q.id,number:q.number,text:q.text,options,options_origin:q.options.length?'official':'authorial_training',correct_option_ids:first.correct_indices.map(i=>options[i-1].id),evidence:evidence(second,fragments)!,explanation:second.explanation,review_status:'draft'};
 return validAnswer(item,q)?item:held(q,'Ответ не прошёл структурную проверку, в том числе проверку количества правильных вариантов.');
}
export async function executeAnswerBatch(service:RpcClient,claim:AnswerClaim,bundle:GroundingBundle|null,model:AnswerModel,now=new Date()):Promise<unknown>{
 if(!validClaim(claim)||Date.parse(claim.lease_expires_at)<=now.getTime())throw Error('RTN_ANSWERS_INVALID_CLAIM');
 const commit=(items:AnswerItem[],outcome:string,error:string|null,context:string|null)=>rpc(service,'commit_rtn_answer_batch',{p_request_id:claim.request_id,p_lease_token:claim.lease_token,p_expected_cursor:claim.cursor,p_items:items,p_outcome:outcome,p_error_code:error,p_context_sha256:context});
 if(!bundle||bundle.schema!=='rtn-answer-grounding-v1'||bundle.source_sha256!==claim.source_sha256||bundle.normalized_sha256!==claim.normalized_sha256||bundle.normalization_version!==claim.normalization_version||!Number.isFinite(Date.parse(bundle.legal_cutoff_at))||Date.parse(bundle.legal_cutoff_at)<=now.getTime())return commit([],'needs_sources','RTN_ANSWERS_SOURCES_REQUIRED',null);
 const digest=await contextDigest(bundle);
 if(claim.context_sha256&&claim.context_sha256!==digest)return commit([],'stale','RTN_ANSWERS_CONTEXT_CHANGED',digest);
 const items:AnswerItem[]=[];
 try {for(const q of claim.questions){if(Date.now()>Date.parse(claim.lease_expires_at)-2000)throw Error('RTN_ANSWERS_AI_UNAVAILABLE');const usesModel=!bundle.cache[q.id]&&!bundle.held[q.id]&&(bundle.question_fragments[q.id]||[]).length>0;items.push(await prepareOne(q,bundle,model));if(usesModel)break;}}
 catch{return commit([],'failed','RTN_ANSWERS_AI_UNAVAILABLE',digest);}
 // A database failure must remain a failure; never issue a second completion.
 return commit(items,claim.cursor+items.length>=claim.total_questions?'needs_review':'continue',null,digest);
}
