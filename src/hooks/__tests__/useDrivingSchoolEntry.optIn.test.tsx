import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({user:'owner-a',read:vi.fn()}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:h.user?{id:h.user}:null})}));
vi.mock('@/lib/driving-school/module-preference',()=>({DRIVING_PREFERENCE_EVENT:'driving-school-preference-updated',readDrivingModulePreference:h.read}));
import {useDrivingSchoolEntry} from '../useDrivingSchoolEntry';
const status=(enabled:boolean,can_manage=true)=>({installed:true,connected:false,enabled,can_manage});
describe('organization menu explicit opt-in',()=>{
 beforeEach(()=>{h.user='owner-a';h.read.mockReset();});
 afterEach(cleanup);
 it('shows an opted-in owner before the module is first connected',async()=>{h.read.mockResolvedValue(status(true));const r=renderHook(()=>useDrivingSchoolEntry('org-a'));await waitFor(()=>expect(r.result.current).toBe(true));});
 it('hides an ordinary organization even when a school remains physically connected',async()=>{h.read.mockResolvedValue({...status(false),connected:true});const r=renderHook(()=>useDrivingSchoolEntry('org-a'));await waitFor(()=>expect(h.read).toHaveBeenCalledOnce());expect(r.result.current).toBe(false);});
 it('never grants an organization management entry to a member-only participant',async()=>{h.read.mockResolvedValue(status(true,false));const r=renderHook(()=>useDrivingSchoolEntry('org-a'));await waitFor(()=>expect(h.read).toHaveBeenCalledOnce());expect(r.result.current).toBe(false);});
 it('keeps a failed status read closed',async()=>{h.read.mockRejectedValue(new Error('denied'));const r=renderHook(()=>useDrivingSchoolEntry('org-a'));await waitFor(()=>expect(h.read).toHaveBeenCalledOnce());expect(r.result.current).toBe(false);});
 it('ignores a stale response after switching organization',async()=>{let finish!:(value:unknown)=>void;h.read.mockImplementation((org:string)=>org==='org-a'?new Promise(resolve=>finish=resolve):Promise.resolve(status(false)));const r=renderHook(({org})=>useDrivingSchoolEntry(org),{initialProps:{org:'org-a'}});r.rerender({org:'org-b'});await act(async()=>{finish(status(true));});expect(r.result.current).toBe(false);});
 it('refreshes immediately for its own saved preference but ignores other organizations',async()=>{h.read.mockResolvedValueOnce(status(true)).mockResolvedValue(status(false));const r=renderHook(()=>useDrivingSchoolEntry('org-a'));await waitFor(()=>expect(r.result.current).toBe(true));act(()=>window.dispatchEvent(new CustomEvent('driving-school-preference-updated',{detail:{organizationId:'org-b'}})));expect(h.read).toHaveBeenCalledOnce();act(()=>window.dispatchEvent(new CustomEvent('driving-school-preference-updated',{detail:{organizationId:'org-a'}})));await waitFor(()=>expect(r.result.current).toBe(false));expect(h.read).toHaveBeenCalledTimes(2);});
 it('does not reuse a previous actor result after sign-out',async()=>{h.read.mockResolvedValue(status(true));const r=renderHook(()=>useDrivingSchoolEntry('org-a'));await waitFor(()=>expect(r.result.current).toBe(true));h.user='';r.rerender();expect(r.result.current).toBe(false);});
});

