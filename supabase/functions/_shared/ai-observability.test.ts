// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logAiOperation, readAiResponseJson, readAiResponseText, parseAiToolJson, fetchAiResponse } from './ai-observability';
vi.mock('./russian-ca.ts',()=>({createSberHttpClient:()=>null}));
const secret='SYNTHETIC_PRIVATE_TEXT_24_at_example.invalid';
const privateUrl='https://private.invalid/object/sign/a?token=SYNTHETIC_PRIVATE_TOKEN';
const prompt=[{role:'user',content:secret+' '+privateUrl}];
let output:string[]=[];
let env:Record<string,string|undefined>={};
function logged(){return output.join('\n');}
function privateFree(value:unknown){expect(String(value)).not.toContain(secret);expect(String(value)).not.toContain(privateUrl);expect(String(value)).not.toContain('SYNTHETIC_PRIVATE_TOKEN');expect(logged()).not.toContain(secret);expect(logged()).not.toContain(privateUrl);expect(logged()).not.toContain('SYNTHETIC_PRIVATE_TOKEN');}
async function client(){return await import('./gigachat-client');}
async function settle<T>(promise:Promise<T>){const result=promise.catch(error=>error);await vi.runAllTimersAsync();return await result;}
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();output=[];env={GIGACHAT_AUTH_KEY:'SYNTHETIC_BASIC_KEY',LOVABLE_API_KEY:'SYNTHETIC_GATEWAY_KEY'};vi.stubGlobal('Deno',{env:{get:(key:string)=>env[key]}});for(const level of ['log','warn','error']as const)vi.spyOn(console,level).mockImplementation((...args)=>{output.push(args.map(value=>value instanceof Error?String(value):JSON.stringify(value)).join(' '));});});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('UC027 actual shared AI boundary synthetic sentinel trace',()=>{
 it('uses the OAuth gateway only for tokens and v1 on api.giga.chat for all GigaChat slots', async () => {
   env.GIGACHAT_AUTH_KEY_2 = 'SECOND_SYNTHETIC_KEY';
   env.GIGACHAT_AUTH_KEY_3 = 'THIRD_SYNTHETIC_KEY';
   const oauth = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth';
   const chat = 'https://api.giga.chat/v1/chat/completions';
   const transport = vi.fn(async (url: string, init: RequestInit) => {
     expect(init.method).toBe('POST');
     if (url === oauth) {
       expect(init.body).toBe('scope=GIGACHAT_API_PERS');
       return Response.json({ access_token: 'SYNTHETIC_OAUTH_TOKEN', expires_at: Date.now() + 3600000 });
     }
     expect(url).toBe(chat);
     expect(new Headers(init.headers).get('Authorization')).toBe('Bearer SYNTHETIC_OAUTH_TOKEN');
     return Response.json({ choices: [{ message: { content: 'Synthetic reply' } }] });
   });
   vi.stubGlobal('fetch', transport);
   const api = await client();
   for (const index of [0, 1, 2]) {
     expect(await api.callGigaChatOnSlot(index, prompt)).toBe('Synthetic reply');
     expect(await api.callGigaChatOnSlot(index, prompt)).toBe('Synthetic reply');
   }
   expect(transport.mock.calls.map(([url]) => url)).toEqual([oauth,chat,chat,oauth,chat,chat,oauth,chat,chat]);
   privateFree(logged());
 });
 it('emits only a closed event and valid HTTP code even for runtime inputs outside declared types',()=>{logAiOperation('error','request_failed',503);logAiOperation('warn',secret as never,secret as never);logAiOperation(secret as never,privateUrl as never,Infinity);expect(output[0]).toContain('503');privateFree(logged());expect(output).toHaveLength(3);});
 it('does not expose response JSON syntax text',async()=>{const error=await readAiResponseJson(new Response(secret,{status:200})).catch(e=>e);expect(error.message).toBe('AI_RESPONSE_INVALID');privateFree(error);});
 it('does not expose tool JSON syntax text',()=>{let error:unknown;try{parseAiToolJson(secret);}catch(e){error=e;}expect(error).toBeInstanceOf(SyntaxError);expect((error as Error).message).toBe('AI_TOOL_RESPONSE_INVALID');privateFree(error);});
 it('closes network and body-read exceptions before a caller can log them',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>{throw new Error(secret+' '+privateUrl);}));const e=await fetchAiResponse('https://synthetic.invalid',{method:'POST'}).catch(e=>e);expect(e.message).toBe('AI_NETWORK_UNAVAILABLE');const response=new Response('');Object.defineProperty(response,'text',{value:async()=>{throw Error(secret);}});const body=await readAiResponseText(response).catch(e=>e);expect(body.message).toBe('AI_RESPONSE_UNAVAILABLE');privateFree(e);privateFree(body);});
 it('retries provider HTTP errors without logging echoed body or original prompts',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>new Response(secret+' '+privateUrl,{status:500})));const api=await client();const error=await settle(api.callLovableAI(prompt));expect(error.message).toBe('AI gateway error: 500');privateFree(error);expect(fetch).toHaveBeenCalledTimes(3);});
 it('retries malformed gateway JSON without logging its preview',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>new Response(secret+' '+privateUrl,{status:200})));const api=await client();const error=await settle(api.callLovableAI(prompt));expect(error.message).toBe('AI gateway returned invalid JSON');privateFree(error);});
 it('exposes only a fixed error after gateway transport failures',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>{throw Error(secret+' '+privateUrl);}));const api=await client();const error=await settle(api.callLovableAI(prompt));expect(error.message).toBe('AI gateway: network error after retries');privateFree(error);});
 it('keeps tool-provider HTTP body and invalid tool JSON out of errors and logs',async()=>{const transport=vi.fn(async()=>new Response(secret,{status:500}));vi.stubGlobal('fetch',transport);const api=await client();privateFree(await api.callLovableAIWithTools(prompt).catch(e=>e));transport.mockImplementation(async()=>new Response(JSON.stringify({choices:[{message:{tool_calls:[{function:{arguments:secret}}]}}]}),{status:200}));const error=await api.callLovableAIWithTools(prompt,{function:{name:'synthetic',parameters:{type:'object'}}}).catch(e=>e);expect(error.message).toBe('AI_TOOL_RESPONSE_INVALID');privateFree(error);});
 it('keeps OAuth error-body echoes private through the actual GigaChat model fallback',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>new Response(secret+' '+privateUrl,{status:401})));const api=await client();const error=await api.callGigaChatOnSlot(0,prompt).catch(e=>e);expect(error.message).toContain('All GigaChat models exhausted');privateFree(error);expect(fetch).toHaveBeenCalledTimes(3);});
 it('does not log a moderated completion containing private sentinel content',async()=>{vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('/oauth')?new Response(JSON.stringify({access_token:'SYNTHETIC_OAUTH_TOKEN',expires_at:Date.now()+3600000}),{status:200}):new Response(JSON.stringify({choices:[{message:{content:'Чувствительная тема, языковая модель '+secret+' '+privateUrl}}]}),{status:200})));const api=await client();const error=await api.callGigaChatOnSlot(0,prompt).catch(e=>e);expect(error.message).toContain('[MODERATION]');privateFree(error);});
 it('closes the former first200characters tool error before actual cross-provider fallback',async()=>{vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('/oauth')?new Response(JSON.stringify({access_token:'SYNTHETIC_OAUTH_TOKEN',expires_at:Date.now()+3600000}),{status:200}):url === 'https://api.giga.chat/v1/chat/completions'?new Response(JSON.stringify({choices:[{message:{content:secret+' '+privateUrl}}]}),{status:200}):new Response(secret,{status:500})));const api=await client();const error=await api.callAIWithTools(prompt,{function:{name:'synthetic',parameters:{type:'object'}}},'GigaChat-Max','google/gemini-2.5-flash','gigachat').catch(e=>e);expect(error.message).toBe('AI error: 500');privateFree(error);});
 it('records the exact fixed synthetic transport destination and minimal field set while preserving successful output',async()=>{const transport=vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:'Synthetic course text'}}]}),{status:200}));vi.stubGlobal('fetch',transport);const api=await client();expect(await api.callLovableAI(prompt)).toBe('Synthetic course text');const [url,init]=transport.mock.calls[0]as unknown as[string,RequestInit];expect(url).toBe('https://ai.gateway.lovable.dev/v1/chat/completions');expect(init.method).toBe('POST');const body=JSON.parse(String(init.body));expect(Object.keys(body).sort()).toEqual(['max_tokens','messages','model','temperature']);expect(body.messages).toEqual(prompt);privateFree(logged());});
});
