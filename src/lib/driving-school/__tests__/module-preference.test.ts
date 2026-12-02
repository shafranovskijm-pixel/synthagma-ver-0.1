import { beforeEach, describe, expect, it, vi } from 'vitest';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('../cloud-adapter',()=>({drivingRpc:rpc,DrivingFailure:class extends Error{constructor(message:string,public kind:string){super(message);}}}));
import {parseDrivingModulePreference,readDrivingModulePreference,saveDrivingModulePreference} from '../module-preference';
const org='school-a';
const base={installed:true,connected:false,can_manage:true};
describe('driving organization preference boundary',()=>{
 beforeEach(()=>rpc.mockReset());
 it('keeps an unconnected ordinary legacy organization hidden',()=>expect(parseDrivingModulePreference(base,org).enabled).toBe(false));
 it('preserves a previously connected legacy school without inventing an explicit choice',()=>expect(parseDrivingModulePreference({...base,connected:true},org)).toMatchObject({enabled:true,preference_explicit:false,can_configure:false}));
 it('allows an explicitly selected school before first connection',()=>expect(parseDrivingModulePreference({...base,organization_id:org,enabled:true,preference_explicit:true,can_configure:true},org).enabled).toBe(true));
 it('honours explicit false without deleting the physical connection',()=>expect(parseDrivingModulePreference({...base,connected:true,enabled:false},org)).toMatchObject({enabled:false,connected:true}));
 it.each([null,[],{}, {...base,installed:false},{...base,connected:'true'},{...base,can_manage:1},{...base,enabled:'false'},{...base,can_configure:'true'},{...base,preference_explicit:1},{...base,organization_id:'other'}])('rejects malformed or foreign status %#',value=>expect(()=>parseDrivingModulePreference(value,org)).toThrow());
 it('reads only the requested organization through the existing status RPC',async()=>{rpc.mockResolvedValue(base);await readDrivingModulePreference(org);expect(rpc).toHaveBeenCalledExactlyOnceWith('driving_module_status',{_organization_id:org});});
 it('saves only an explicit requested boolean and requires matching readback',async()=>{rpc.mockResolvedValue({...base,organization_id:org,enabled:true,preference_explicit:true,can_configure:true});await expect(saveDrivingModulePreference(org,true)).resolves.toMatchObject({enabled:true});expect(rpc).toHaveBeenCalledExactlyOnceWith('driving_set_module_preference',{_organization_id:org,_enabled:true});});
 it.each([{organization_id:'other',enabled:true,preference_explicit:true,can_configure:true},{organization_id:org,enabled:false,preference_explicit:true,can_configure:true},{organization_id:org,enabled:true,preference_explicit:false,can_configure:true},{organization_id:org,enabled:true,preference_explicit:true,can_configure:false},{}])('does not report success for unconfirmed save %#',async status=>{rpc.mockResolvedValue({...base,...status});await expect(saveDrivingModulePreference(org,true)).rejects.toThrow();});
});

