import { describe, expect, it, vi } from 'vitest';
import { MARKETPLACE_ORG_ID } from '@/constants/marketplace';
import { broaderProgrammeSearch, classifiedCourseTitle, matchesClassifiedCourse } from '../courseClassification';
import { loadPublicCourseCatalog } from '../publicCourseCatalog';
import { filterPublicCourses } from '../publicCourseExplorer';

vi.mock('@/integrations/supabase/publicCatalogClient', () => ({ publicCatalogClient: {} }));

const lifting = 'Требования промышленной безопасности к подъемным сооружениям';
const liftingId = '3ef04715-2be1-4981-a5c1-c84e6b57087c';
const publicId = '6959da6e-a8c7-5243-bf85-0f66e62fd413';
const newLifting = 'Новые · ' + lifting.replace('подъемным', 'подъёмным');

describe('course classification', () => {
  it('offers a separate programme search only for a registered area without trailing terms', () => {
    for (const query of ['Б.9.3', 'B 9 1', 'б.9.5', 'Б.9.6', 'Б 9 8']) {
      expect(broaderProgrammeSearch(query)?.programme).toBe('Б.9');
    }
    expect(broaderProgrammeSearch('Б1.1')).toEqual({area: 'Б.1.1', programme: 'Б.1'});
    expect(broaderProgrammeSearch('Б.2.1')?.programme).toEqual('Б.2');
    for (const query of ['Б.11', 'Б.1', 'Б.9.4', 'Б.9.30', 'Б.9.3 кран', 'А.1', 'электрика']) {
      expect(broaderProgrammeSearch(query)).toBeUndefined();
    }
    expect(matchesClassifiedCourse(lifting, 'Б.9.3', publicId)).toBe(false);
  });

  it('shows the direct source code on a verified copy and keeps only the source aliases', () => {
    expect(classifiedCourseTitle(lifting, 'copy', liftingId)).toBe('Б.9 · ' + lifting);
    expect(classifiedCourseTitle('Б.9 · ' + lifting, 'copy', liftingId)).toBe('Б.9 · ' + lifting);
    expect(matchesClassifiedCourse(lifting, 'Б.9.3', 'copy', liftingId)).toBe(true);
    expect(matchesClassifiedCourse(lifting, 'B.9.8 подъемным', 'copy', liftingId)).toBe(true);
    expect(matchesClassifiedCourse(lifting, 'Б.9.30', 'copy', liftingId)).toBe(false);
    expect(matchesClassifiedCourse(lifting, 'Б.9.4', 'copy', liftingId)).toBe(false);
    expect(matchesClassifiedCourse(newLifting, 'Б.9.3', 'copy', publicId)).toBe(false);
    expect(matchesClassifiedCourse(newLifting, 'Б.9.3', publicId, liftingId)).toBe(false);
  });

  it('does not infer a source from a similar name, a stale alias or a missing copy', () => {
    const renamed = lifting + ' в метро';
    expect(classifiedCourseTitle(renamed, 'copy', liftingId)).toBe(renamed);
    expect(classifiedCourseTitle(lifting, null, liftingId)).toBe(lifting);
    expect(matchesClassifiedCourse(renamed, 'Б.9.3', 'copy', liftingId)).toBe(false);
    expect(matchesClassifiedCourse(lifting, 'Б.9.3', 'copy', null)).toBe(false);
    expect(matchesClassifiedCourse(lifting, 'Б.9.3', 'copy', 'unknown')).toBe(false);
    expect(classifiedCourseTitle(lifting, '168cd8e0-6c32-4f2c-ac6a-fc567649ab8d', liftingId)).toBe(lifting);
  });

  it('requires both a verified ID and the complete title, even for another copy of the same course', () => {
    expect(classifiedCourseTitle(lifting)).toBe(lifting);
    expect(classifiedCourseTitle(lifting, 'other')).toBe(lifting);
    expect(classifiedCourseTitle(lifting + ' в метро', liftingId)).toBe(lifting + ' в метро');
    expect(classifiedCourseTitle(lifting, '168cd8e0-6c32-4f2c-ac6a-fc567649ab8d')).toBe(lifting);
    const energy = 'Требования промышленной безопасности на объектах энергетики';
    expect(classifiedCourseTitle(energy, 'baeb6339-a530-4232-b9fc-3239c0faaa79')).toBe(energy);
  });

  it('keeps the original spelling and places the label before the edition once', () => {
    const title = classifiedCourseTitle(newLifting, publicId);
    expect(title).toBe('Б.9 · ' + newLifting);
    expect(classifiedCourseTitle(title, publicId)).toBe(title);
    expect(classifiedCourseTitle(lifting, liftingId)).toBe('Б.9 · ' + lifting);
    expect(classifiedCourseTitle(lifting.toUpperCase(), liftingId)).toBe('Б.9 · ' + lifting.toUpperCase());
  });

  it.each(['Б.9', 'Б9', ' б 9  ', 'B9', 'b.9', 'Б.9 ПОДЪЁМНЫМ', 'B.9 · требования'])('finds lifting with %s', query => {
    expect(matchesClassifiedCourse(lifting, query, liftingId)).toBe(true);
    expect(matchesClassifiedCourse('Б.9 · ' + newLifting, query, publicId)).toBe(true);
  });

  it('keeps the narrow area as an alias of the verified private course only', () => {
    for (const query of ['Б.9.3', 'б9.3', 'B 9 3 подъём']) {
      expect(matchesClassifiedCourse(lifting, query, liftingId)).toBe(true);
      expect(matchesClassifiedCourse('Б.9 · ' + lifting, query, liftingId)).toBe(true);
      expect(matchesClassifiedCourse(newLifting, query, publicId)).toBe(false);
      expect(matchesClassifiedCourse('Курс заменён', query, liftingId)).toBe(false);
    }
    expect(matchesClassifiedCourse(lifting, 'Б.9.30', liftingId)).toBe(false);
    expect(matchesClassifiedCourse(lifting, 'Б.9.4', liftingId)).toBe(false);
  });

  it('does not merge different numeric segments', () => {
    const title = 'Требования промышленной безопасности на объектах хранения и переработки растительного сырья';
    const id = '42b745e8-c5d0-4242-a3a5-fa0f364c6a0d';
    expect(matchesClassifiedCourse(title, 'Б.1', id)).toBe(false);
    expect(matchesClassifiedCourse(title, 'Б.1.1', id)).toBe(false);
    expect(matchesClassifiedCourse(title, 'B11', id)).toBe(true);
    expect(matchesClassifiedCourse(title, 'Б.11 химия', id)).toBe(false);
  });

  it.each([
    ['2c333f8c-4eb5-4a24-8e49-67b5ffd35072', 'Организация противопожарного инструктажа: подготовка инструктирующих лиц', 'МЧС № 596, прил. 4'],
    ['205d29f9-09cf-4787-9971-1ca512601f15', 'Сбор, транспортирование, обработка, утилизация, обезвреживание, размещение отходов I–IV классов опасности', 'Минприроды № 755'],
    ['75d7f2be-83bc-4609-bca8-e07cc8cf56bc', 'Штамповщик 3-го разряда: листовая штамповка и контроль качества', 'ОКПДТР 105432'],
  ])('uses the applicable reference for %s', (id, title, prefix) => {
    expect(classifiedCourseTitle(title, id)).toBe(prefix + ' · ' + title);
    expect(matchesClassifiedCourse(title, prefix, id)).toBe(true);
  });

  it('searches public title, description and category without mutating rows or including hidden courses', async () => {
    const row = (id: string, title: string, hidden = false) => ({
      id, course_id: id, description_short: 'Для специалистов',
      course: { id, title, organization_id: MARKETPLACE_ORG_ID, description: null,
        is_published: true, hidden_from_catalog: hidden, category: { name: 'Промышленность' } },
    });
    const rows = [
      row('0a0657d7-cb73-484d-b384-4dfc378d5998', 'Требования промышленной безопасности на объектах хранения и переработки растительного сырья'),
      row(publicId, newLifting),
      row('3a797052-674f-4795-b128-0094e8bc2a5a', lifting, true),
    ];
    const { groups } = await loadPublicCourseCatalog({ fetchPage: async () => rows });
    expect(groups[0].courses.map(c => c.title.split(' · ')[0])).toEqual(['Б.9', 'Б.11']);
    expect(rows[1].course.title).toBe(newLifting);
    expect(filterPublicCourses(groups, 'Б.1')).toEqual([]);
    expect(filterPublicCourses(groups, 'Б.9.3')).toEqual([]);
    expect(filterPublicCourses(groups, 'B9 специалист подъемным').map(c => c.courseId)).toEqual([publicId]);
    expect(filterPublicCourses(groups, 'Промышленность специалист')).toHaveLength(2);
    expect(filterPublicCourses(groups, 'Б 9', 'Медицина')).toEqual([]);
  });
});
