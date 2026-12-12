/** Display labels only. Never infer an attestation area from a keyword or
 * replace the name of a programme on a certificate or historical result.
 * Б.1–Б.12 group related areas in Rostekhnadzor order 285. They do not
 * imply coverage of every exam in the group. */
interface CourseLabel {
  label: string;
  title: string;
  aliases?: readonly string[];
}

const liftingCourse = '3ef04715-2be1-4981-a5c1-c84e6b57087c';
const labels = new Map<string, CourseLabel>();

function normalized(text: string) {
  return text.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

function register(label: string, title: string, ...ids: string[]) {
  for (const id of ids) {
    labels.set(id, {
      label, title: normalized(title),
      // Only known assignments get area aliases. The broader programme title is retained.
      aliases: id === liftingCourse ? ['Б.9.3', 'Б.9.1', 'Б.9.5', 'Б.9.6', 'Б.9.8'] :
        id === '3ab2db6a-d705-4ce2-bae0-3074023a6eec' ? ['Б.1.1'] :
        id === '288b7e15-c73f-4ec4-9575-7597ba41963d' ? ['Б.2.1'] : undefined,
    });
  }
}

register('А.1', 'Общие требования промышленной безопасности', '57e33bf4-f532-4722-a1cf-2c433e8f05eb');
register('Б.1', 'Требования промышленной безопасности в химической, нефтехимической и нефтеперерабатывающей промышленности',
  '3ab2db6a-d705-4ce2-bae0-3074023a6eec', 'e60c7306-90ee-44fc-9526-21d70fd20844', '0fc67833-22ba-5443-a9ca-261a4f35df52');
register('Б.2', 'Требования промышленной безопасности в нефтяной и газовой промышленности',
  '288b7e15-c73f-4ec4-9575-7597ba41963d', '5f173f93-c026-5cda-be9e-634cc6782fab');
register('Б.3', 'Требования промышленной безопасности в металлургической промышленности',
  '168cd8e0-6c32-4f2c-ac6a-fc567649ab8d', 'e8c3ad96-f08d-59d2-8882-f54d379c6f72');
register('Б.4', 'Требования промышленной безопасности в горнорудной промышленности', 'a78bfbe6-706b-4ac8-b2d8-e0d6b08761e6');
register('Б.5', 'Требования промышленной безопасности в угольной промышленности', '58936fc0-6cf6-4903-9084-eb30f3cd3a67');
register('Б.6', 'Требования промышленной безопасности в области маркшейдерского обеспечения горных работ',
  'e0b9a2fc-2623-4b5b-bc80-96346c5a0cad');
register('Б.7', 'Требования промышленной безопасности на объектах газораспределения и газопотребления',
  '95920700-642d-4020-8fc5-19f0de71ba74', 'cc283e6c-f643-40a1-a431-d5afd4dc0559', '16b1d591-d60a-55db-9436-22cf60c79ce5');
register('Б.8', 'Требования промышленной безопасности к оборудованию, работающему под давлением',
  'f6912690-77f4-4325-bfda-6749abe92a11', 'dcb6218e-e693-4429-8c58-0aaf900c6859');
register('Б.8', 'Промышленная безопасность: эксплуатация оборудования, работающего под избыточным давлением',
  '2a67f146-de65-5326-a028-964ece1e5a0a');
register('Б.9', 'Требования промышленной безопасности к подъёмным сооружениям',
  liftingCourse, '3a797052-674f-4795-b128-0094e8bc2a5a', '6959da6e-a8c7-5243-bf85-0f66e62fd413');
register('Б.10', 'Требования промышленной безопасности при транспортировании опасных веществ',
  '59ce1164-208b-4f99-98c8-652fb0770cbd', '8bd0490d-ee31-4c80-b716-568bfabeb526', '0ba458ad-b315-50fd-ba74-bbc89a75e216');
register('Б.11', 'Требования промышленной безопасности на объектах хранения и переработки растительного сырья',
  '42b745e8-c5d0-4242-a3a5-fa0f364c6a0d', '0a0657d7-cb73-484d-b384-4dfc378d5998', '26e29b57-7b7a-52e5-8829-e6bc8ea176d0');
register('Б.12', 'Требования промышленной безопасности, относящиеся к взрывным работам', '7d98d2f1-60f7-4d1f-8daf-21f71688c1f5');

// Fire safety and waste use the reference to the model programme, not a
// Rostekhnadzor area. The profession is from ОК 016-2025.
register('МЧС № 596, прил. 1', 'Пожарная безопасность для ответственных на объектах с массовым пребыванием людей и установленных категорий опасности',
  'cbc8495f-983d-476e-9b3d-8ce5d67c652e');
register('МЧС № 596, прил. 3', 'Пожарная безопасность для главных специалистов технического и производственного профиля',
  'd3afb1df-f7b9-432c-b20e-d7120fe249bd');
register('МЧС № 596, прил. 4', 'Организация противопожарного инструктажа: подготовка инструктирующих лиц',
  '2c333f8c-4eb5-4a24-8e49-67b5ffd35072');
register('МЧС № 596, прил. 5', 'Специалист по пожарной профилактике', '94941683-7564-4d63-b19d-6fca1600c3c6');
register('МЧС № 596', 'Пожарная безопасность для лиц, ответственных за обеспечение пожарной безопасности',
  '2b39c8c9-3093-53f4-8aa2-9b399e78d063');
register('МЧС № 596, прил. 3', 'Пожарная безопасность для главных специалистов технического и производственного профиля; практический профиль Ф5',
  'c9ae7e10-c288-5972-a2d3-ec55aa90f2fb');
register('МЧС № 596, прил. 4', 'Пожарная безопасность для лиц, проводящих противопожарный инструктаж; практический профиль Ф4',
  '6d020d76-3f76-52c0-aecb-14d4e711602c');
register('МЧС № 596, прил. 5', 'Профессиональная переподготовка для получения квалификации «Специалист по пожарной профилактике»',
  '166af073-b8f7-403b-96b1-e6578db26eef');
register('Минприроды № 755', 'Сбор, транспортирование, обработка, утилизация, обезвреживание, размещение отходов I–IV классов опасности',
  '205d29f9-09cf-4787-9971-1ca512601f15');
register('Минприроды № 755', 'Деятельность по сбору, транспортированию, обработке, утилизации, обезвреживанию, размещению отходов I–IV классов опасности',
  '5080f1d5-7fc1-58ef-9459-47a7d9c6205a');
register('ОКПДТР 105432', 'Штамповщик 3-го разряда: листовая штамповка и контроль качества', '75d7f2be-83bc-4609-bca8-e07cc8cf56bc');

function classification(title: string, courseId?: string | null, sourceCourseId?: string | null) {
  if (!courseId || !title) return;
  // A copy has its own ID. Use only its direct source for display and search.
  // An independently registered course always keeps its own programme scope.
  const own = courseId.toLowerCase();
  const origin = labels.has(own) ? own : typeof sourceCourseId === 'string' ? sourceCourseId.toLowerCase() : undefined;
  if (!origin) return;
  const known = labels.get(origin);
  if (!known) return;
  const prefix = known.label + ' · ';
  const base = title.startsWith(prefix) ? title.slice(prefix.length) : title;
  // The built-in duplicate action appends this literal suffix. A title
  // alone (without a confirmed parent) never creates a programme binding.
  const programme = origin === own ? base : base.replace(/(?: \(копия\))+$/, '');
  if (normalized(programme).replace(/^новые\s*·\s*/, '') !== known.title) return;
  return { ...known, display: prefix + base, origin };
}

/** The registered programme used for both its label and its training releases. */
export function classifiedCourseOrigin(title: string, courseId: string, sourceCourseId?: string | null) {
  return classification(title, courseId, sourceCourseId)?.origin;
}

export function classifiedCourseTitle(title: string, courseId?: string | null, sourceCourseId?: string | null): string {
  return classification(title, courseId, sourceCourseId)?.display ?? title;
}

/** Preserve each number as a segment so Б.1, Б.11 and Б.1.1 stay distinct. */
export function parseCourseCodeSearch(query: string) {
  const match = /^([бbаa])\s*\.?\s*(\d+(?:(?:\s*\.\s*|\s+)\d+){0,2})(?=$|[\s·:–—-]|\.(?!\d))/iu.exec(query.trim());
  if (!match) return;
  const letter = /[бb]/iu.test(match[1]) ? 'Б' : 'А';
  const code = letter + '.' + match[2].replace(/\s*\.\s*|\s+/g, '.');
  return { code, rest: query.trim().slice(match[0].length).replace(/^[\s.·:–—-]+/, '') };
}

export function matchesClassifiedCourse(title: string, query: string, courseId?: string | null, sourceCourseId?: string | null): boolean {
  const match = classification(title, courseId, sourceCourseId);
  const search = parseCourseCodeSearch(query);
  if (search) {
    const code = match?.label ?? parseCourseCodeSearch(title)?.code;
    if (code !== search.code && !match?.aliases?.includes(search.code)) return false;
  }
  return normalized(match?.display ?? title).includes(normalized(search?.rest ?? query));
}

// An explicit search suggestion only. Never use it to grant an alias,
// select a document or change an enrollment or a purchase.
export function broaderProgrammeSearch(query: string) {
  const search = parseCourseCodeSearch(query);
  if (!search || search.rest) return;
  for (const known of labels.values()) {
    if (known.aliases?.includes(search.code)) return { area: search.code, programme: known.label };
  }
}
