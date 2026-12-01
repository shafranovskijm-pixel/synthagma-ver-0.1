// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SliderLessonEditor } from '../SliderLessonEditor';
import { SliderLessonViewer } from '../../course-learning/SliderLessonViewer';
import type { Lesson } from '../LessonTypeConfig';

const mocks = vi.hoisted(() => ({ from:vi.fn(), fetch:vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase:{ storage:{ from:mocks.from } } }));
vi.mock('../PptxPickerDialog', () => ({ PptxPickerDialog:() => null }));
const api = 'https://storage.example.test';
const source = api + '/storage/v1/object/public/presentations/11111111-1111-4111-8111-111111111111/synthetic.pptx';
const slides = Array.from({length:10}, (_,i) => ({id:'slide-' + i, title:'Слайд ' + (i + 1), content:''}));
const makeLesson = (content:string):Lesson => ({id:'synthetic-lesson',title:'Синтетическая презентация',type:'slider',content} as Lesson);
const saved = JSON.stringify({slides,pptxFileUrl:source});

beforeEach(() => { vi.stubEnv('VITE_SUPABASE_URL',api); vi.stubGlobal('fetch',mocks.fetch); mocks.from.mockClear();mocks.fetch.mockClear(); });
afterEach(() => { cleanup(); vi.unstubAllEnvs();vi.unstubAllGlobals(); });

describe('legacy saved PPTX in the lesson editor', () => {
  it('offers working original/preview links and activates the existing viewer without rewriting the lesson', () => {
    const onUpdate = vi.fn();
    render(<SliderLessonEditor lesson={makeLesson(saved)} courseId="synthetic-course" onUpdate={onUpdate} />);
    expect(screen.getByText('10 слайдов')).toBeInTheDocument();
    const download = screen.getByRole('link',{name:'Скачать PPTX'});
    expect(download).toHaveAttribute('href',source);
    expect(download).toHaveAttribute('target','_blank');
    const external = screen.getByRole('link',{name:'Открыть презентацию в новой вкладке'});
    expect(new URL(external.getAttribute('href')!).searchParams.get('src')).toBe(source);
    expect(external).toHaveAttribute('target','_blank');
    expect(external).toHaveAttribute('rel','noopener noreferrer');
    expect(document.querySelector('iframe')).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Открыть презентацию'}));
    const frame = screen.getByTitle('Предпросмотр презентации');
    expect(new URL(frame.getAttribute('src')!).searchParams.get('src')).toBe(source);
    expect(frame).toHaveAttribute('referrerpolicy','no-referrer');
    expect(screen.queryByText('Откройте или скачайте презентацию по ссылке выше.')).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('keeps private signed PPTX out of every external viewer', () => {
    const privateUrl = source.replace('/object/public/','/object/sign/') + '?token=SYNTHETIC_PRIVATE_TOKEN';
    const onUpdate = vi.fn();
    render(<SliderLessonEditor lesson={makeLesson(JSON.stringify({slides,pptxFileUrl:privateUrl}))} courseId="synthetic-course" onUpdate={onUpdate} />);
    expect(screen.getByRole('link',{name:'Скачать PPTX'})).toHaveAttribute('href',privateUrl);
    expect(screen.queryByRole('link',{name:'Открыть презентацию в новой вкладке'})).not.toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
    expect(document.body.innerHTML).not.toContain('officeapps.live.com');
    expect(document.body.innerHTML).not.toContain('docs.google.com');
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('does not turn an unsafe source into an open/download link', () => {
    render(<SliderLessonEditor lesson={makeLesson(JSON.stringify({slides,pptxFileUrl:'javascript:alert(1)'}))} courseId="synthetic-course" onUpdate={vi.fn()} />);
    expect(screen.queryByRole('link',{name:'Скачать PPTX'})).not.toBeInTheDocument();
    expect(screen.queryByRole('link',{name:'Открыть презентацию в новой вкладке'})).not.toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('preserves existing native image/text slides and their navigation', () => {
    const onUpdate=vi.fn();
    render(<SliderLessonEditor lesson={makeLesson(JSON.stringify([{id:'one',title:'First original',content:'Original first'},{id:'two',title:'Second original',content:'Original second'}]))} courseId="synthetic-course" onUpdate={onUpdate} />);
    expect(screen.getByText('Original first')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Далее'}));
    expect(screen.getByText('Original second')).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('shows three short steps for an empty presentation', () => {
    render(<SliderLessonEditor lesson={makeLesson('[]')} courseId="synthetic-course" onUpdate={vi.fn()} />);
    expect(screen.getByText('Загрузить презентацию PPTX')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('1. Выберите файл .pptx или ранее загруженную презентацию.')).toBeInTheDocument();
    expect(screen.getByText('2. Откройте предпросмотр и проверьте слайды.')).toBeInTheDocument();
    expect(screen.getByText('3. Нажмите «Сохранить курс».')).toBeInTheDocument();
    expect(screen.getByText('PDF, PPT и Word: «Текст» → «Добавить блок» → «Файл». ODP сохраните как PPTX или PDF.')).toBeInTheDocument();
  });

  it.each(['synthetic.ppt','synthetic.odp','synthetic.pdf','synthetic.docx','synthetic'])(
    'clearly rejects another format without upload or lesson changes: %s', (name) => {
      const onUpdate=vi.fn();
      const view=render(<SliderLessonEditor lesson={makeLesson('[]')} courseId="synthetic-course" onUpdate={onUpdate} />);
      const input=view.container.querySelector('input[type="file"]')!;
      fireEvent.change(input,{target:{files:[new File(['synthetic'],name)]}});
      expect(screen.getByRole('alert')).toHaveTextContent('Поддерживается PPTX (.pptx). PDF, PPT и Word: «Текст» → «Добавить блок» → «Файл». ODP сохраните как PPTX или PDF.');
      expect(mocks.from).not.toHaveBeenCalled();
      expect(onUpdate).not.toHaveBeenCalled();
    },
  );

  it('keeps the existing save-course prerequisite before a new PPTX upload', () => {
    const onUpdate=vi.fn();
    const view=render(<SliderLessonEditor lesson={makeLesson('[]')} courseId={undefined} onUpdate={onUpdate} />);
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['synthetic'],'synthetic.pptx')]}});
    expect(screen.getByRole('alert')).toHaveTextContent('Сначала сохраните курс');
    expect(mocks.from).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('also restores the original public PPTX viewer for the student without changing its saved source', () => {
    render(<SliderLessonViewer content={saved} title="Синтетическая презентация" lessonIndex={0} isMobile={false} />);
    const frame=screen.getByTitle('Синтетическая презентация');
    expect(new URL(frame.getAttribute('src')!).searchParams.get('src')).toBe(source);
    expect(screen.getByRole('link',{name:'Скачать презентацию'})).toHaveAttribute('href',source);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
