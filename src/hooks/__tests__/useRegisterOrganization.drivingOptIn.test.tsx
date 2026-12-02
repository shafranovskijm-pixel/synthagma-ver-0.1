import {act,cleanup,renderHook} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({navigate:vi.fn(),invoke:vi.fn(),signIn:vi.fn(),refresh:vi.fn()}));
vi.mock('react-router-dom',async()=>({...await vi.importActual<typeof import('react-router-dom')>('react-router-dom'),useNavigate:()=>h.navigate}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:null,userRole:null,loading:false,refreshUserRole:h.refresh})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{functions:{invoke:h.invoke},auth:{signInWithPassword:h.signIn},rpc:vi.fn()}}));
vi.mock('@/utils/referralCookie',()=>({getRefCode:()=>null,clearRefCode:vi.fn(),captureRefFromUrl:vi.fn()}));
vi.mock('@/utils/utmCapture',()=>({getUtmData:()=>({})}));
vi.mock('@/utils/safeInvoke',()=>({safeInvoke:vi.fn()}));
vi.mock('@/utils/handleSupabaseError',()=>({getErrorMessage:()=>''}));
vi.mock('@/lib/yandexMetrika',()=>({reachYandexGoal:vi.fn()}));
vi.mock('sonner',()=>({toast:{success:vi.fn(),error:vi.fn(),info:vi.fn()}}));
import {useRegisterOrganization} from '../useRegisterOrganization';
function setup(path='/register-organization?module=driving-school'){
 const r=renderHook(()=>useRegisterOrganization(),{wrapper:({children})=><MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>});
 act(()=>{r.result.current.setOrgName('Synthetic QA School');r.result.current.setContactName('QA owner');r.result.current.setEmail('synthetic@example.invalid');r.result.current.setPhone('+70000000000');r.result.current.setPassword('qa-only-password');r.result.current.setConfirmPassword('qa-only-password');});
 return r;
}
describe('registration explicit driving-school choice',()=>{
 beforeEach(()=>{h.navigate.mockReset();h.invoke.mockReset().mockImplementation(async(name:string)=>({data:name==='register-organization'?{success:true,organization_id:'org-a',user_id:'new-owner'}:{attempt_id:'attempt-a'},error:null}));h.signIn.mockReset().mockResolvedValue({error:null});h.refresh.mockReset().mockResolvedValue('organization');});afterEach(cleanup);
 it('does not preselect driving school from a campaign URL',()=>{const r=setup();expect(r.result.current.isDrivingSchool).toBe(false);});
 it('sends explicit false and returns an unchecked campaign registration to the ordinary cabinet',async()=>{const r=setup();await act(async()=>r.result.current.handleSubmit({preventDefault:vi.fn()} as any));expect(h.invoke).toHaveBeenCalledWith('register-organization',{body:expect.objectContaining({is_driving_school:false})});expect(h.navigate).toHaveBeenLastCalledWith('/organization',{replace:true});});
 it('persists an explicit true selection and opens the existing school setup',async()=>{const r=setup('/register-organization');act(()=>r.result.current.setIsDrivingSchool(true));await act(async()=>r.result.current.handleSubmit({preventDefault:vi.fn()} as any));expect(h.invoke).toHaveBeenCalledWith('register-organization',{body:expect.objectContaining({is_driving_school:true})});expect(h.navigate).toHaveBeenLastCalledWith('/organization/driving-school',{replace:true});});
 it('preserves the explicit school destination if automatic sign-in fails',async()=>{h.signIn.mockResolvedValue({error:{message:'signin failed'}});const r=setup();act(()=>r.result.current.setIsDrivingSchool(true));await act(async()=>r.result.current.handleSubmit({preventDefault:vi.fn()} as any));expect(h.navigate).toHaveBeenLastCalledWith('/login?next=%2Forganization%2Fdriving-school',{replace:true,state:{email:'synthetic@example.invalid'}});});
});

