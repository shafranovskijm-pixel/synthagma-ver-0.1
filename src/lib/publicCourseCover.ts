import type { PublicCatalogCourse } from '@/lib/publicCourseCatalog';
import electricalCover from '@/assets/demo/course-electrical.jpg';
import fireCover from '@/assets/demo/course-fire.jpg';
import firstAidCover from '@/assets/demo/course-firstaid.jpg';
import safetyCover from '@/assets/demo/course-safety.jpg';
import aiCover from '@/assets/presentation/ai-assistant-bg.jpg';
import procurementCover from '@/assets/cover_44fz.jpg';
import documentsCover from '@/assets/demo/demo-feature-documents.jpg';
import learningCover from '@/assets/demo/demo-feature-constructor.jpg';

export function coverFor(course: PublicCatalogCourse) {
  const subject = `${course.title} ${course.categoryName}`.toLocaleLowerCase('ru');
  if (/44.?фз|223.?фз|закуп|контракт/.test(subject)) return procurementCover;
  if (/искусственн|нейросет|генеративн|\bии\b/.test(subject)) return aiCover;
  if (/пожар|эвакуац/.test(subject)) return fireCover;
  if (/медицин|помощ|здравоохран/.test(subject)) return firstAidCover;
  if (/электр|энергет|котельн/.test(subject)) return electricalCover;
  if (/охран|промышлен|безопас|професси|машинист|слесар/.test(subject)) return safetyCover;
  if (/кадр|бухгалтер|документ|право|юрист/.test(subject)) return documentsCover;
  return learningCover;
}
