import {describe, expect, it} from 'vitest';
import {availableWorkbooks, validCitation, WORKBOOK_TYPE} from '../practiceWorkbook';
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
  it.each(['https://minjust.consultant.ru.evil.test/files/11#page=3','https://publication.pravo.gov.ru/file/pdf?eoNumber=0001202012230013&other=1','javascript:void(0)','http://example.org','https://www.consultant.ru/redirect'])('rejects %s',url=>{
    expect(validCitation({url,citation:'ст. 2'})).toBe(false);
  });
});
