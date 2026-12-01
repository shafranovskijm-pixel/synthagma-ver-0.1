// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {SliderLessonEditor} from '../SliderLessonEditor';
import type {Lesson} from '../LessonTypeConfig';

const mocks=vi.hoisted(()=>({from:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{storage:{from:mocks.from}}}));
vi.mock('../PptxPickerDialog',()=>({PptxPickerDialog:()=>null}));
const api='https://storage.example.test';
const publicPresentation=api+'/storage/v1/object/public/presentations/11111111-1111-4111-8111-111111111111/synthetic.pptx';
const slides=Array.from({length:10},(_,i)=>({id:'synthetic-'+i,title:'Слайд '+(i+1),content:''}));
function lesson(source:string):Lesson{return{id:'synthetic-lesson',type:'slider',title:'Synthetic original',content:JSON.stringify({slides,pptxFileUrl:source})}as Lesson;}
beforeEach(()=>{vi.stubEnv('VITE_SUPABASE_URL',api);mocks.from.mockClear();});
afterEach(()=>{cleanup();vi.unstubAllEnvs();});

describe('Office form sandbox for the approved presentation editor iframe',()=>{
 it.each([
  publicPresentation,
  publicPresentation.replace('/presentations/','/course-files/'),
 ])('permits the form POST required by Office without adding navigation privileges: %s',source=>{
  const onUpdate=vi.fn();render(<SliderLessonEditor lesson={lesson(source)} courseId="synthetic-course" onUpdate={onUpdate}/>);
  expect(document.querySelector('iframe')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Открыть презентацию',exact:true}));
  const frame=screen.getByTitle('Предпросмотр презентации');
  const viewer=new URL(frame.getAttribute('src')!);
  expect(viewer.origin).toBe('https://view.officeapps.live.com');
  expect(viewer.searchParams.get('src')).toBe(source);
  const tokens=frame.getAttribute('sandbox')!.split(/\s+/).sort();
  expect(tokens).toEqual(['allow-forms','allow-popups','allow-same-origin','allow-scripts']);
  expect(tokens.some(token=>token.startsWith('allow-top-navigation'))).toBe(false);
  expect(tokens).not.toContain('allow-popups-to-escape-sandbox');
  expect(frame).toHaveAttribute('referrerpolicy','no-referrer');
  expect(onUpdate).not.toHaveBeenCalled();expect(mocks.from).not.toHaveBeenCalled();
 });

 it.each([
  publicPresentation.replace('/object/public/','/object/sign/')+'?token=SYNTHETIC_PRIVATE_TOKEN',
  publicPresentation.replace('/object/public/','/object/authenticated/'),
  publicPresentation+'?token=SYNTHETIC_PRIVATE_TOKEN',
  publicPresentation.replace(api,'https://other.example.test'),
  publicPresentation.replace('/presentations/','/org-documents/'),
 ])('never adds a form-capable external iframe for an unapproved locator: %s',source=>{
  const onUpdate=vi.fn();render(<SliderLessonEditor lesson={lesson(source)} courseId="synthetic-course" onUpdate={onUpdate}/>);
  expect(document.querySelector('iframe')).toBeNull();
  expect(screen.queryByRole('button',{name:'Открыть презентацию',exact:true})).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Открыть презентацию в новой вкладке'})).not.toBeInTheDocument();
  expect(document.querySelector('[sandbox*="allow-forms"]')).toBeNull();
  expect(document.body.innerHTML).not.toContain('officeapps.live.com');
  expect(document.body.innerHTML).not.toContain('docs.google.com');
  expect(onUpdate).not.toHaveBeenCalled();expect(mocks.from).not.toHaveBeenCalled();
 });
});
