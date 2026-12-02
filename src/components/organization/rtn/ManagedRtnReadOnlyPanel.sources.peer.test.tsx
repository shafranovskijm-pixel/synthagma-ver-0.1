import React from 'react';
import {cleanup,render,screen} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('@/api/rostechnadzor',()=>({getRtnWorkspace:h.read}));
vi.mock('@/components/organization/rtn/RtnUpdatesFeed',()=>({RtnUpdatesFeed:()=>null}));
// Real RtnQuestionBankIdentity and its production URL validator are intentionally used.
import {ManagedRtnReadOnlyPanel} from '@/components/organization/rtn/ManagedRtnReadOnlyPanel';
const officialDocument='https://www.gosnadzor.ru/activity/control/questions/official-bank.xlsx';
const officialPage='https://www.gosnadzor.ru/activity/control/';
const bankId='b5772345-904c-4aba-bf73-d6105b29e532';
function workspace(document_url:string|null=officialDocument,source_url:string|null=officialPage){
 return {access:{allowed:true,can_manage:false,can_assign:false,can_view_results:false,pilot:true,reason:null},
 banks:[{id:bankId,code:'A.1-COMPREHENSIVE',title:'Synthetic source-backed bank',domain:'industrial-safety',source_id:'c8b8b3b6-39d7-430b-b198-b5073b0741b2',
 source_revision_id:'31f41b6d-b527-44a7-8a29-8d6f76ddde9b',bank_revision_id:'11111111-1111-4111-8111-111111111111',release_id:'22222222-2222-4222-8222-222222222222',
 approved_on:null,effective_from:null,question_count:207,coverage:{kind:'module',question_count:207,source_question_count:211},key_status:'released',normative_status:'current',normative_cutoff_at:null,
 available_for_training:true,can_manual_check:false,last_success_at:'2026-11-30T00:00:00Z',last_checked_at:'2026-11-30T00:00:00Z',check_status:'success',
 source_acquisition_method:'admin_upload',source_received_at:'2026-11-29T00:00:00Z',document_url,source_url,
 correct_option_ids:['PRIVATE_ANSWER_KEY_SENTINEL']}],settings:{notify_updates:false,show_archived_releases:false},checks:[],assignments:[],results:[],
 students:[{id:'private-profile',user_id:'private-user',full_name:'PRIVATE_LEARNER_SENTINEL'}],groups:[]};
}
function mount(data=workspace()){
 h.read.mockResolvedValue(data);
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 return render(<QueryClientProvider client={client}><ManagedRtnReadOnlyPanel organizationId="11111111-1111-4111-8111-111111111111" actorId="actual-owner" navigation={{workspace:'rtn',view:'sources',bankId,eventId:null,invalidTarget:false}} onNavigate={vi.fn()} onBack={vi.fn()}/></QueryClientProvider>);
}
beforeEach(()=>h.read.mockReset());afterEach(cleanup);
describe('managed RTN real source passport peer checks',()=>{
 it('keeps a clickable official document in the real bank identity',async()=>{
  mount();
  const link=await screen.findByRole('link',{name:'Официальный источник банка'});
  expect(link).toHaveAttribute('href',officialDocument);
  expect(link).toHaveAttribute('rel','noopener noreferrer');
  expect(h.read).toHaveBeenCalledExactlyOnceWith('11111111-1111-4111-8111-111111111111');
  expect(document.body).not.toHaveTextContent('PRIVATE_ANSWER_KEY_SENTINEL');
  expect(document.body).not.toHaveTextContent('PRIVATE_LEARNER_SENTINEL');
 });
 it('falls back to the official page if the document URL is unsafe',async()=>{
  mount(workspace('https://gosnadzor.ru.attacker.invalid/private-bank.xlsx'));
  expect(await screen.findByRole('link',{name:'Официальный источник банка'})).toHaveAttribute('href',officialPage);
  expect(document.querySelector('a[href*="attacker.invalid"]')).toBeNull();
 });
 it('does not turn nonofficial or script URLs into source links',async()=>{
  mount(workspace('javascript:alert(1)','https://other.invalid/source'));
  await screen.findByText('Банки и источники',{selector:'h3'});
  expect(screen.queryByRole('link',{name:'Официальный источник банка'})).not.toBeInTheDocument();
  expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
 });
 it('shows the source check date without inventing an automatic-check origin',async()=>{
  mount();
  const check=await screen.findByText(/Последняя успешная проверка источника/);
  expect(check).toHaveTextContent('30.11.2026');
  expect(screen.queryByText(/успешная автоматическая проверка/i)).not.toBeInTheDocument();
 });
});
