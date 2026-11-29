import type {GroundingBundle} from '../_shared/rtn-answers/types.ts';
import {GROUNDING_GZIP_BASE64,GROUNDING_GZIP_MAX_BYTES,GROUNDING_JSON_BYTES,GROUNDING_JSON_SHA256} from './grounding-data.ts';

const failure=(code:string)=>new Error(`RTN_ANSWERS_GROUNDING_${code}`);
const encodedLimit=Math.ceil(GROUNDING_GZIP_MAX_BYTES/3)*4;
function compressedBytes(encoded:string):Uint8Array {
 if(typeof encoded!=='string'||encoded.length===0||encoded.length>encodedLimit
  ||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw failure('BASE64_INVALID');
 let binary:string;
 try{binary=atob(encoded);}catch{throw failure('BASE64_INVALID');}
 if(binary.length===0||binary.length>GROUNDING_GZIP_MAX_BYTES||btoa(binary)!==encoded)throw failure('BASE64_INVALID');
 return Uint8Array.from(binary,c=>c.charCodeAt(0));
}

/** Function-local data only. No URLs, caller payloads, remote storage or fallback. */
export async function decodeGroundingGzip(compressed:Uint8Array):Promise<GroundingBundle> {
 if(!(compressed instanceof Uint8Array)||compressed.byteLength===0||compressed.byteLength>GROUNDING_GZIP_MAX_BYTES)throw failure('GZIP_BYTES_INVALID');
 let reader:ReadableStreamDefaultReader<Uint8Array>;
 try{reader=new Blob([new Uint8Array(compressed)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();}
 catch{throw failure('GZIP_INVALID');}
 const parts:Uint8Array[]=[];let size=0;
 try{
  while(true){
   const part=await reader.read();
   if(part.done)break;
   if(!(part.value instanceof Uint8Array)||part.value.byteLength>GROUNDING_JSON_BYTES-size)throw failure('RAW_TOO_LARGE');
   size+=part.value.byteLength;parts.push(part.value.slice());
  }
 }catch(error){
  if(error instanceof Error&&error.message==='RTN_ANSWERS_GROUNDING_RAW_TOO_LARGE')throw error;
  throw failure('GZIP_INVALID');
 }finally{
  try{await reader.cancel();}catch{/* Keep the fixed safe error above. */}
  try{reader.releaseLock();}catch{/* A rejected stream may already release. */}
 }
 if(size!==GROUNDING_JSON_BYTES)throw failure('RAW_SIZE_MISMATCH');
 const raw=new Uint8Array(size);let at=0;
 for(const part of parts){raw.set(part,at);at+=part.byteLength;}
 parts.length=0;
 const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!==GROUNDING_JSON_SHA256)throw failure('HASH_MISMATCH');
 // Hash and byte bound are verified BEFORE decoding or parsing the original.
 let parsed:unknown;
 try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{throw failure('JSON_INVALID');}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw failure('JSON_INVALID');
 return parsed as GroundingBundle;
}

let coldIsolate:Promise<GroundingBundle>|undefined;
export function loadGroundingBundle():Promise<GroundingBundle> {
 // Both success and failure are cached; no retry loop or fallback HTTP request.
 return coldIsolate??=Promise.resolve().then(()=>decodeGroundingGzip(compressedBytes(GROUNDING_GZIP_BASE64)));
}
