// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
// Synthetic two-byte transport fixture only. The separate build-generator test
// uses the REAL immutable index/original and verifies all17 actual asset hashes.
vi.mock('./data/energy-d7ff-private-plan.json', async importOriginal => {
  const actual = await importOriginal<{default:{chunks:Record<string,unknown>[]}}>();
  const hash='4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945';
  return {default:{...actual.default,chunks:actual.default.chunks.map((c,i)=>i ? c : {...c,sha256:hash,rawBytes:2,asset:`00-${hash}.json`})}};
});
import index from './data/energy-d7ff-private-plan.json';
import { compiledPrivatePlan, readCompiledPrivateChunk } from './private-normalization-compiled';

const ids = () => new Map(index.manifest.banks.map((b,i) => [b.code,`${String(i+1).padStart(8,'0')}-1111-4111-8111-111111111111`]));
const first=index.chunks[0], signal=() => new AbortController().signal;
const content=async() => new TextEncoder().encode('[]');
function response(bytes: Uint8Array, headers: Record<string,string>={}) {
  return new Response(bytes, {headers:{'content-type':'application/json','content-length':String(bytes.byteLength),...headers}});
}
describe('reviewed source-only compiled extraction boundary', () => {
  it('pins one exact original and all seven trusted bank identities without materializing questions', () => {
    const plan=compiledPrivatePlan(index.source_sha256,ids());
    expect(plan.manifest.question_count).toBe(3196); expect(plan.manifest.option_count).toBe(11525); expect(plan.chunks).toHaveLength(17);
    expect(plan.manifest.banks.map(b=>b.bank_id)).toEqual([...ids().values()]);
    expect(Buffer.byteLength(JSON.stringify(plan))).toBeLessThan(15000);
    expect(JSON.stringify(index)).not.toMatch(/bank_id|original_path|bucket|correct_option_ids|authored_answer|password|access_token|student_id/);
    expect(()=>compiledPrivatePlan('a'.repeat(64),ids())).toThrow('SOURCE_PLAN_REQUIRED');
    expect(()=>compiledPrivatePlan(index.source_sha256,new Map())).toThrow();
  });
  it('retrieves exactly one allowlisted HTTPS asset without Authorization, cookies or redirect following', async () => {
    const bytes=await content(), fetcher=vi.fn(async()=>response(bytes));
    const text=await readCompiledPrivateChunk(first,fetcher,signal());
    expect(new TextEncoder().encode(text)).toEqual(bytes); expect(fetcher).toHaveBeenCalledTimes(1);
    const [url,options]=fetcher.mock.calls[0] as unknown as [string,RequestInit];
    expect(url).toBe('https://xn--80aaiswd0ak.xn--p1ai'+index.asset_prefix+first.asset);
    expect(options.method).toBe('GET'); expect(options.redirect).toBe('error'); expect(options.credentials).toBe('omit');
    expect(options.headers).toEqual({Accept:'application/json'});
    expect(Object.keys(options)).toEqual(['method','credentials','redirect','headers','signal']);
  });
  it('checks decoded size/hash rather than equating compressed Content-Length to raw bytes',async()=>{
    const bytes=await content();
    await expect(readCompiledPrivateChunk(first,vi.fn(async()=>response(bytes,{'content-length':'1','content-encoding':'gzip'})),signal())).resolves.toBe('[]');
  });
  it('rejects a modified asset path/hash or unregistered ordinal before a fetch', async () => {
    for (const changed of [{asset:'../../elsewhere.json'},{sha256:'a'.repeat(64)},{ordinal:31},{rawBytes:first.rawBytes+1}]) {
      const fetcher=vi.fn(); await expect(readCompiledPrivateChunk({...first,...changed},fetcher,signal())).rejects.toThrow(); expect(fetcher).not.toHaveBeenCalled();
    }
  });
  it('rejects redirect, HTML shell, changed hash and truncated content without accepting text', async () => {
    const bytes=await content();
    const altered=bytes.slice(); altered[0]^=1;
    const responses=[new Response(null,{status:302,headers:{location:'https://elsewhere.test'}}),response(bytes,{'content-type':'text/html'}),response(altered),response(bytes.subarray(0,bytes.length-1))];
    for(const reply of responses) await expect(readCompiledPrivateChunk(first,vi.fn(async()=>reply),signal())).rejects.toThrow();
  });
  it('cancels an overflowing stream at the exact asset byte bound before JSON parsing', async () => {
    let canceled=false, pulls=0;
    const stream=new ReadableStream<Uint8Array>({pull(c){pulls++;c.enqueue(new Uint8Array(first.rawBytes+1));},cancel(){canceled=true;}});
    const reply=new Response(stream,{headers:{'content-type':'application/json'}});
    await expect(readCompiledPrivateChunk(first,vi.fn(async()=>reply),signal())).rejects.toThrow();
    expect(canceled).toBe(true);expect(pulls).toBeLessThanOrEqual(2);
  });
});
