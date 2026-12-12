import {afterEach,expect,it,vi} from 'vitest';
import {readCourseMaterial} from '../readCourseMaterial';

afterEach(()=>{vi.useRealTimers();});

it.each([401,403,404,429])('never retries HTTP %i', async status=>{
  const read = vi.fn(async()=>({status, error:{message:'unavailable'}}));
  expect((await readCourseMaterial(read,()=>true)).status).toBe(status);
  expect(read).toHaveBeenCalledTimes(1);
});

it("discards the retry when the course or actor has changed",async()=>{
  vi.useFakeTimers();
  let current=true;
  const read = vi.fn(async()=>({status:0, error:{message:'Failed to fetch'}}));
  const response = readCourseMaterial(read,()=>current);
  await vi.advanceTimersByTimeAsync(20);
  current=false;
  await vi.runAllTimersAsync();
  await response;
  expect(read).toHaveBeenCalledTimes(1);
});

it('limits retries and accepts a confirmed empty result', async()=>{
  vi.useFakeTimers();
  const read = vi.fn().mockResolvedValueOnce({status:0,error:{}}).mockResolvedValueOnce({status:502,error:{}})
    .mockResolvedValue({status:200,error:null,data:[]});
  const response = readCourseMaterial(read,()=>true);
  await vi.runAllTimersAsync();
  expect(await response).toEqual({status:200,error:null,data:[]});
  expect(read).toHaveBeenCalledTimes(3);
});
