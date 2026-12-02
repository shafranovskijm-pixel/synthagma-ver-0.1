// @vitest-environment jsdom
import {useState} from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {DocumentBlock} from '../DocumentBlock';
import type {ContentBlock} from '../../../types';

const mocks=vi.hoisted(()=>({from:vi.fn(),upload:vi.fn(),error:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{storage:{from:mocks.from}}}));
vi.mock('sonner',()=>({toast:{error:mocks.error}}));
vi.mock('@/components/course-learning/PublicCoursePdfPreview',()=>({PublicCoursePdfPreview:({sourceUrl,title}:{sourceUrl:string;title:string})=><div data-testid="public-pdf-port" data-source={sourceUrl} aria-label={title}/> }));
const api='https://storage.example.test';
const course='11111111-1111-4111-8111-111111111111';
const empty={id:'synthetic-file',type:'document',content:'',documentUrl:'',documentName:''} as ContentBlock;
function Harness({onUpdate}:{onUpdate:(value:Partial<ContentBlock>)=>void}){
 const[block,setBlock]=useState(empty);
 return <DocumentBlock block={block} courseId={course} onUpdate={updates=>{onUpdate(updates);setBlock(previous=>({...previous,...updates}));}}/>;
}
beforeEach(()=>{vi.stubEnv('VITE_SUPABASE_URL',api);mocks.from.mockReset().mockReturnValue({upload:mocks.upload});mocks.upload.mockReset().mockResolvedValue({error:null});mocks.error.mockReset();});
afterEach(()=>{cleanup();vi.unstubAllEnvs();vi.restoreAllMocks();});

describe('existing File block accepts original PowerPoint files',()=>{
 it.each([
  ['synthetic.ppt','application/vnd.ms-powerpoint','ppt','public_office'],
  ['synthetic.pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation','pptx','public_office'],
  ['synthetic.PPTX','','pptx','public_office'],
  ['synthetic.pdf','application/pdf','pdf','native_pdf'],
  ['synthetic.doc','application/msword','doc','public_office'],
  ['synthetic.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx','public_office'],
 ])('uploads the unconverted original and previews it using the existing renderer: %s',async(name,mime,extension,mode)=>{
  const onUpdate=vi.fn();const view=render(<Harness onUpdate={onUpdate}/>);
  const input=view.container.querySelector('input[type="file"]')!;
  expect(input).toHaveAttribute('accept','.pdf,.doc,.docx,.ppt,.pptx');
  const file=new File(['SYNTHETIC_ORIGINAL_BYTES'],name,{type:mime});
  fireEvent.change(input,{target:{files:[file]}});
  await waitFor(()=>expect(onUpdate).toHaveBeenCalledTimes(1));
  expect(mocks.from).toHaveBeenCalledExactlyOnceWith('course-files');
  const upload=mocks.upload.mock.calls[0];
  expect(upload[0]).toMatch(new RegExp('^'+course+'/documents/doc_.*\\.'+extension+'$'));
  expect(upload[1]).toBe(file);expect(upload[2]).toEqual({upsert:true});
  const update=onUpdate.mock.calls[0][0];
  expect(Object.keys(update).sort()).toEqual(['documentName','documentUrl']);
  expect(update.documentName).toBe(name);
  expect(update.documentUrl).toBe(api+'/storage/v1/object/public/course-files/'+upload[0]);
  expect(screen.getByRole('link',{name:'Скачать'})).toHaveAttribute('href',update.documentUrl);
  expect(document.querySelector('iframe')).toBeNull();
  if(mode==='native_pdf'){
   expect(screen.getByTestId('public-pdf-port')).toHaveAttribute('data-source',update.documentUrl);
   expect(document.querySelector('iframe')).toBeNull();
  }else{
   fireEvent.click(screen.getByRole('button',{name:'Открыть документ'}));
   const frame=screen.getByTitle(name);
   const viewer=new URL(frame.getAttribute('src')!);
   expect(viewer.origin).toBe('https://view.officeapps.live.com');
   expect(viewer.searchParams.get('src')).toBe(update.documentUrl);
  }
  expect(onUpdate).toHaveBeenCalledTimes(1);
 });

 it.each([
  ['synthetic.odp','application/vnd.oasis.opendocument.presentation'],
  ['synthetic.zip','application/octet-stream'],
  ['synthetic.pptx.exe','application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['synthetic','application/vnd.ms-powerpoint'],
 ])('rejects unsupported names without uploading or replacing lesson content: %s',async(name,mime)=>{
  const onUpdate=vi.fn();const view=render(<Harness onUpdate={onUpdate}/>);
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['SYNTHETIC'],name,{type:mime})]}});
  await waitFor(()=>expect(mocks.error).toHaveBeenCalledWith('Поддерживаются PDF, Word и PowerPoint (PPT/PPTX)'));
  expect(mocks.from).not.toHaveBeenCalled();expect(mocks.upload).not.toHaveBeenCalled();expect(onUpdate).not.toHaveBeenCalled();
 });

 it.each(['ppt','pptx'])('keeps an existing private signed %s outside Office and Google',extension=>{
  const source=api+'/sb-storage/object/sign/org-documents/org/synthetic.'+extension+'?token=SYNTHETIC_PRIVATE_TOKEN';
  const onUpdate=vi.fn();render(<DocumentBlock block={{...empty,documentUrl:source,documentName:'synthetic.'+extension}} courseId={course} onUpdate={onUpdate}/>);
  expect(screen.getByRole('link',{name:'Скачать'})).toHaveAttribute('href',source);
  fireEvent.click(screen.getByRole('button',{name:'Открыть документ'}));
  expect(document.querySelector('iframe')).toBeNull();
  expect(document.body.innerHTML).not.toContain('officeapps.live.com');expect(document.body.innerHTML).not.toContain('docs.google.com');
  expect(mocks.from).not.toHaveBeenCalled();expect(onUpdate).not.toHaveBeenCalled();
 });

 it('does not send an unrelated public PPTX origin to an external viewer',()=>{
  render(<DocumentBlock block={{...empty,documentUrl:'https://other.example.test/synthetic.pptx',documentName:'synthetic.pptx'}} onUpdate={vi.fn()} courseId={course}/>);
  fireEvent.click(screen.getByRole('button',{name:'Открыть документ'}));
  expect(document.querySelector('iframe')).toBeNull();
 });

 it('preserves the 50MB limit for the newly accepted formats',async()=>{
  const onUpdate=vi.fn();const view=render(<Harness onUpdate={onUpdate}/>);
  const file=new File(['SYNTHETIC'],'synthetic.ppt');Object.defineProperty(file,'size',{value:50*1024*1024+1});
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[file]}});
  await waitFor(()=>expect(mocks.error).toHaveBeenCalledWith('Максимальный размер файла — 50 МБ'));
  expect(mocks.from).not.toHaveBeenCalled();expect(onUpdate).not.toHaveBeenCalled();
 });

 it('leaves the block unchanged when uploading a PPTX fails',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});mocks.upload.mockResolvedValue({error:{message:'SYNTHETIC_UPLOAD_FAILURE'}});
  const onUpdate=vi.fn();const view=render(<Harness onUpdate={onUpdate}/>);
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['SYNTHETIC'],'synthetic.pptx')]}});
  await waitFor(()=>expect(mocks.error).toHaveBeenCalledWith('Ошибка загрузки документа'));
  expect(onUpdate).not.toHaveBeenCalled();
 });
});
