import {test}from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync}from 'node:fs';
import {gzipSync}from 'node:zlib';
import {contextDigest}from '../../supabase/functions/_shared/rtn-answers/worker.ts';
import type {GroundingBundle}from '../../supabase/functions/_shared/rtn-answers/types.ts';
import {decodeGroundingGzip,loadGroundingBundle}from '../../supabase/functions/rtn-answer-request/grounding.ts';
import {GROUNDING_GZIP_BASE64,GROUNDING_GZIP_MAX_BYTES,GROUNDING_JSON_BYTES,GROUNDING_JSON_SHA256}from '../../supabase/functions/rtn-answer-request/grounding-data.ts';
const gzip=()=>new Uint8Array(Buffer.from(GROUNDING_GZIP_BASE64,'base64'));

test('gzip layout preserves the exact canonical94e bytes, complete object, context digest and cold-isolate promise',async t=>{
 assert.equal(typeof DecompressionStream,'function');
 const original=readFileSync(new URL('../../data/rtn-answers/b11-grounding.json',import.meta.url));
 assert.equal(original.length,460864);assert.equal(GROUNDING_JSON_BYTES,original.length);
 const rawDigest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',original))].map(x=>x.toString(16).padStart(2,'0')).join('');
 assert.equal(rawDigest,'94e36801d06943d51c8cdcb084e24b1f5901825906ef962b9669fc0111491232');assert.equal(rawDigest,GROUNDING_JSON_SHA256);
 const expected=JSON.parse(original.toString('utf8'))as GroundingBundle;
 const first=loadGroundingBundle(),second=loadGroundingBundle();assert.equal(first,second);
 const actual=await first;assert.deepEqual(actual,expected);
 const actualContext=await contextDigest(actual),expectedContext=await contextDigest(expected);assert.equal(actualContext,expectedContext);
 t.diagnostic(JSON.stringify({raw_sha256:rawDigest,raw_bytes:original.length,gzip_bytes:gzip().length,context_digest:actualContext,cached_proposals:Object.keys(actual.cache).length,held:Object.keys(actual.held).length,fragments:Object.keys(actual.fragments).length}));
});
test('corrupt gzip and different original bytes fail closed before JSON parsing',async()=>{
 const corrupt=gzip();corrupt[corrupt.length-1]^=255;
 await assert.rejects(decodeGroundingGzip(corrupt),/RTN_ANSWERS_GROUNDING_GZIP_INVALID/);
 // Same byte length, valid gzip and invalid JSON. HASH_MISMATCH proves the
 // canonical hash is checked before the JSON parser can consume this payload.
 const wrong=new Uint8Array(gzipSync(Buffer.alloc(GROUNDING_JSON_BYTES,32)));
 assert.ok(wrong.length<GROUNDING_GZIP_MAX_BYTES);
 await assert.rejects(decodeGroundingGzip(wrong),/RTN_ANSWERS_GROUNDING_HASH_MISMATCH/);
});
test('compressed payload over the exact compiled byte budget is rejected before inflate',async()=>{
 await assert.rejects(decodeGroundingGzip(new Uint8Array(GROUNDING_GZIP_MAX_BYTES+1)),/RTN_ANSWERS_GROUNDING_GZIP_BYTES_INVALID/);
});
test('small gzip expanding beyond the exact original byte budget is cancelled and rejected',async()=>{
 const bomb=new Uint8Array(gzipSync(Buffer.alloc(GROUNDING_JSON_BYTES+1,32)));assert.ok(bomb.length<GROUNDING_GZIP_MAX_BYTES);
 await assert.rejects(decodeGroundingGzip(bomb),/RTN_ANSWERS_GROUNDING_RAW_TOO_LARGE/);
});
