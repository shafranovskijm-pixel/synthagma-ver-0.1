import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({rpc:vi.fn(),role:'organization',navigate:vi.fn()}));
vi.mock('react-router-dom',async()=>({...await vi.importActual<typeof import('react-router-dom')>('react-router-dom'),useNavigate:()=>h.navigate}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'actor-a'},userRole:h.role})}));
vi.mock('@/components/driving-school/DrivingApp',()=>({default:()=> <div>Existing school workspace</div>}));
vi.mock('@/lib/driving-school/cloud-adapter',()=>({drivingRpc:h.rpc,createCloudAdapter:vi.fn(),DrivingFailure:class extends Error{}}));
import DrivingSchoolPage from '../DrivingSchoolPage';
const base={installed:true,organization_id:'org-a',connected:false,can_manage:true,enabled:false,preference_explicit:true,can_configure:true};
const show=(organizationId?:string)=>render(<MemoryRouter><DrivingSchoolPage organizationId={organizationId}/></MemoryRouter>);
describe('organization opt-in without removing participant access',()=>{
 beforeEach(()=>{h.role='organization';h.rpc.mockReset();h.navigate.mockReset();});afterEach(cleanup);
 it('blocks the ordinary organization route and offers the exact profile setting',async()=>{h.rpc.mockResolvedValue(base);show('org-a');await screen.findByText('Контур автошколы не включён');expect(screen.queryByText('Existing school workspace')).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Открыть профиль организации'}));expect(h.navigate).toHaveBeenCalledWith('/organization?tab=profile&section=profile');});
 it('still hides a connected organization when its explicit choice is false',async()=>{h.rpc.mockResolvedValue({...base,connected:true});show('org-a');await screen.findByText('Контур автошколы не включён');expect(screen.queryByText('Existing school workspace')).not.toBeInTheDocument();});
 it('offers the existing timezone connection form after explicit opt-in',async()=>{h.rpc.mockResolvedValue({...base,enabled:true});show('org-a');await screen.findByRole('button',{name:'Подключить модуль'});expect(screen.getByPlaceholderText('Например, Europe/Moscow')).toBeInTheDocument();expect(h.rpc).toHaveBeenCalledOnce();});
 it('preserves a legacy connected school without requiring an opt-in rewrite',async()=>{h.rpc.mockResolvedValue({installed:true,connected:true,can_manage:true});show('org-a');await screen.findByText('Existing school workspace');expect(h.rpc).toHaveBeenCalledExactlyOnceWith('driving_module_status',{_organization_id:'org-a'});});
 it('keeps an existing student membership working even if organization entry is hidden',async()=>{h.role='student';h.rpc.mockImplementation((method:string)=>Promise.resolve(method==='driving_my_schools'?[{organization_id:'org-a',name:'School A',role:'student'}]:{...base,connected:true,can_manage:false,can_configure:false}));show();fireEvent.click(await screen.findByRole('button',{name:'School A · Ученик'}));await screen.findByText('Existing school workspace');expect(h.rpc).not.toHaveBeenCalledWith('driving_set_module_preference',expect.anything());});
 it('does not let an older focus response override a newer disable event',async()=>{let old!:(value:unknown)=>void;h.rpc.mockResolvedValueOnce({...base,connected:true,enabled:true}).mockImplementationOnce(()=>new Promise(resolve=>old=resolve)).mockResolvedValue({...base,connected:true});show('org-a');await screen.findByText('Existing school workspace');act(()=>window.dispatchEvent(new Event('focus')));act(()=>window.dispatchEvent(new CustomEvent('driving-school-preference-updated',{detail:{organizationId:'org-a'}})));await screen.findByText('Контур автошколы не включён');await act(async()=>old({...base,connected:true,enabled:true}));expect(screen.queryByText('Existing school workspace')).not.toBeInTheDocument();});
});

