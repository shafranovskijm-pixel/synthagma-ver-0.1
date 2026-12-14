import {createHash, webcrypto} from 'node:crypto';
import {describe, expect, it, vi} from 'vitest';
import {availableWorkbooks, readWorkbook, validCitation, WORKBOOK_TYPE} from '../practiceWorkbook';
import {releaseIndex} from '../practiceReleaseIndex';
import {matchesClassifiedCourse} from '../courseClassification';

const area = releaseIndex.find(r=>r.code === 'Б.9.3')!;
const title = "Требования промышленной безопасности к подъемным сооружениям";
const docs = releaseIndex.filter(r=>r.course === area.course).map(r=>({
  course_id:area.course, id:r.document, name:r.label, documentType:WORKBOOK_TYPE, visible_to_students:true
}));
describe('independent practice assignments',()=>{
  it('distinguishes broad training from each area in the current course',()=>{
    expect(availableWorkbooks(area.course,docs,title).map(r=>r.code)).toEqual(['Б.9.3','Б.9.1','Б.9.5','Б.9.6','Б.9.8']);
    expect(availableWorkbooks(area.course,docs,title+' с изменениями')).toHaveLength(0);
    expect(availableWorkbooks(area.course,docs.map(d=>({...d,visible_to_students:false})),title)).toHaveLength(0);
    expect(matchesClassifiedCourse(title,'Б.9.6',area.course)).toBe(true);
    expect(matchesClassifiedCourse(title,'Б.9.60',area.course)).toBe(false);
  });
  it('requires a known, unchanged parent and separate local document for a copy',()=>{
    const copy = [{...docs[0],course_id:'child',id:'local'}];
    expect(availableWorkbooks('child',copy,title)).toEqual([]);
    expect(availableWorkbooks('child',docs,title,area.course)).toEqual([]);
    expect(availableWorkbooks('child',copy,title,area.course)[0]).toMatchObject({course:'child',document:'local',sha256:area.sha256});
    expect(availableWorkbooks('child',[...copy,...copy],title,area.course)).toEqual([]);
    expect(availableWorkbooks('child',copy,'Новый курс',area.course)).toEqual([]);
    expect(availableWorkbooks('child',[{...copy[0],documentType:'program'}],title,area.course)).toEqual([]);
  });
  it('keeps all 18 assignments separate',()=>{
    expect(new Set(releaseIndex.map(r=>r.document)).size).toBe(releaseIndex.length);
    expect(new Set(releaseIndex.map(r=>r.course)).size).toBe(18);
    for (const r of releaseIndex) expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('preserves the chain of private self-study editions and keeps old assignments read-only',()=>{
    const all: readonly import('../practiceWorkbook').WorkbookRelease[] = releaseIndex;
    const books = all.filter(r=>r.kind==='authored');
    const previous = new Set(books.map(r=>r.supersedes));
    const active = books.filter(r=>!previous.has(r.sha256));
    expect(new Set(active.map(r=>r.course)).size).toBe(15);
    for (const latest of active) {
      const family = books.filter(r=>r.course===latest.course && r.code===latest.code);
      const rows = family.map(r=>({id:r.document,course_id:r.course,name:r.label,
        documentType:WORKBOOK_TYPE,visible_to_students:true,file_url:null}));
      const selected = availableWorkbooks(latest.course,rows);
      expect(selected).toHaveLength(1);
      expect(selected[0].sha256).toBe(latest.sha256);
      expect(selected[0].archived).not.toBe(true);
      const versions = [selected[0],...(selected[0].previous??[])];
      expect(versions).toHaveLength(family.length);
      for (let i=1; i<versions.length; i++) {
        expect(versions[i].archived).toBe(true);
        expect(versions[i-1].supersedes).toBe(versions[i].sha256);
        const older = availableWorkbooks(latest.course,rows.filter(r=>r.id===versions[i].document));
        expect(older[0]).toMatchObject({archived:true,sha256:versions[i].sha256});
      }
    }
  });
  it('honours independently registered programmes even if a conflicting source is supplied',()=>{
    const registered = '6959da6e-a8c7-5243-bf85-0f66e62fd413';
    const local = {...docs[0], id:'local', file_url:null};
    expect(availableWorkbooks(registered,[{...local,course_id:registered}],title,area.course)).toEqual([]);
    expect(availableWorkbooks('copy',[{...local,course_id:'copy'}],'Б.9 · '+title,area.course)).toHaveLength(1);
    expect(availableWorkbooks('copy',[{...local,course_id:'copy'}],title,registered)).toEqual([]);
    expect(availableWorkbooks('copy',[{...local,course_id:'copy'}],title,'missing')).toEqual([]);
    expect(availableWorkbooks('copy',[{...local,course_id:'copy'}],'Б.9.3 · '+title,area.course)).toEqual([]);
  });
  it.each(['','/private/object','https://example.test/workbook'])('rejects file-backed assignments and supplements (%s)', file_url=>{
    const oil = releaseIndex.find(r=>r.code === 'Б.2.1')!;
    const oilTitle = 'Требования промышленной безопасности в нефтяной и газовой промышленности';
    for (const id of [oil.course,'copy']) {
      const base = {...docs[0],course_id:id,id:id===oil.course?oil.document:'local',name:oil.label,file_url:null};
      const extra = {...base,id:id===oil.course?'08c1237a-9b54-4a5b-8ecb-11e135594172':'extra',
        name:'Б.2.1 · Дополнение к перечню для чтения'};
      expect(availableWorkbooks(id,[base,extra],oilTitle,oil.course)[0].readingDocument).toBe(extra.id);
      expect(availableWorkbooks(id,[base,{...extra,file_url}],oilTitle,oil.course)[0].readingDocument).toBeUndefined();
      expect(availableWorkbooks(id,[{...base,file_url},extra],oilTitle,oil.course)).toEqual([]);
    }
  });
  it('checks the exact registered expiry even when the workbook digest matches', async()=>{
    const expires = '2027-01-01T00:00:00+03:00';
    const body = JSON.stringify({schema:1,code:'test',kind:'authored',revision:'1',observedAt:'2026-12-12',
      reviewDue:'2026-12-19',expires,cards:[{number:1,page:0,prompt:'Question',choices:['a','b'],solution:[0],
        why:'Explanation',sources:[{citation:'Article',url:'https://minjust.consultant.ru/files/11#page=3'}]}]});
    const release = {kind:'authored' as const,document:'doc',course:'copy',code:'test',
      sha256:createHash('sha256').update(body).digest('hex')};
    vi.stubGlobal('crypto', webcrypto);
    try {
      await expect(readWorkbook(body, release)).resolves.toMatchObject({expires});
      await expect(readWorkbook(body, {...release,expires})).resolves.toMatchObject({expires});
      await expect(readWorkbook(body, {...release,expires:'2026-12-31T21:00:00Z'})).rejects.toThrow('workbook_expiry_mismatch');
    } finally { vi.unstubAllGlobals(); }
  });
  it.each(['https://minjust.consultant.ru.evil.test/files/11#page=3','https://publication.pravo.gov.ru/file/pdf?eoNumber=0001202012230013&other=1','javascript:void(0)','http://example.org','https://www.consultant.ru/redirect'])('rejects %s',url=>{
    expect(validCitation({url,citation:'ст. 2'})).toBe(false);
  });
});
