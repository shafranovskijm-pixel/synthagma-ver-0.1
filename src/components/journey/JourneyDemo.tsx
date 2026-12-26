import { useState, type KeyboardEvent } from 'react';
import { usePublicCourseCatalog } from '@/hooks/usePublicCourseCatalog';
import type { PublicCatalogCourse, PublicCourseCatalog } from '@/lib/publicCourseCatalog';
import { courseCatalogLoginHref, publicCourseText } from '@/lib/publicCourseExplorer';
import { coverFor } from '@/lib/publicCourseCover';
import { Icon } from './Icons';
import './demo.css';

export function useJourneyCatalog() {
  const { data, isError, isPaused, failureCount, refetch } = usePublicCourseCatalog({
    refetchInterval: 5 * 60 * 1000,
    refetchOnWindowFocus: 'always',
  });
  // A failed refresh can leave a previously public course in the query cache.
  const unavailable = isError || isPaused || failureCount > 0;
  return { data: unavailable ? undefined : data, unavailable, refetch };
}

type Catalog = ReturnType<typeof useJourneyCatalog>;

const plurals = new Intl.PluralRules('ru');
function quantity(count: number, one: string, few: string, many: string) {
  const form = plurals.select(count);
  return `${count} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

export function JourneyCount({ catalog }: { catalog: Catalog }) {
  return <>{catalog.data
    ? quantity(catalog.data.totalCount, 'готовый курс', 'готовых курса', 'готовых курсов')
    : 'готовые курсы'}</>;
}

function courseExamples({ groups, examples }: PublicCourseCatalog) {
  const safety = groups.find(group => group.title === 'Охрана труда')?.courses[0];
  const candidates = [safety, ...examples, ...groups.map(group => group.courses[0])];
  const cards: { course: PublicCatalogCourse; href: string }[] = [];
  const seen = new Set<string>();
  for (const course of candidates) {
    if (!course || seen.has(course.courseId)) continue;
    const href = courseCatalogLoginHref(course.courseId);
    if (!href) continue;
    cards.push({ course, href });
    seen.add(course.courseId);
    if (cards.length === 3) break;
  }
  return cards;
}

function ShopPreview({ catalog }: { catalog: Catalog }) {
  const [selectedId, setSelectedId] = useState<string>();
  if (catalog.unavailable) {
    return <div className="shop-status" role="alert">
      <p>Не удалось обновить каталог.</p>
      <button type="button" className="btn" onClick={() => void catalog.refetch({ cancelRefetch: false })}>
        Повторить загрузку
      </button>
    </div>;
  }
  if (!catalog.data) return <p className="shop-status" role="status">Загружаем каталог…</p>;

  const cards = courseExamples(catalog.data);
  const current = cards.find(card => card.course.courseId === selectedId) ?? cards[0];
  if (!current) return <p className="shop-status" role="status">Пока нет доступных курсов.</p>;
  const { course, href } = current;
  return (
    <div className="shop-preview">
      <a className="shoplink" href={href} target="_blank" rel="noopener noreferrer"
        aria-label={`Открыть в кабинете курс «${course.title}»`}>
        <div className="shop-cover">
          <img src={coverFor(course)} width="640" height="320" alt="" loading="lazy" decoding="async" />
          <span>Курс СИНТАГМЫ</span><span>Бесплатно</span>
        </div>
        <div className="shop-details">
          <span>{course.categoryName}</span>
          <h4 className="font-display">{course.title}</h4>
          <p>{publicCourseText(course.description) || 'Откройте курс в кабинете организации, чтобы изучить материалы, состав и тесты перед назначением ученикам.'}</p>
          <div>Посмотреть курс <Icon name="right" /></div>
        </div>
      </a>
      {cards.length > 1 && <div className="shop-pager" role="group" aria-label="Примеры курсов">
        {cards.map(({ course: choice }) => (
          <button key={choice.courseId} type="button" aria-label={`Показать курс «${choice.title}»`}
            aria-pressed={course.courseId === choice.courseId} onClick={() => setSelectedId(choice.courseId)} />
        ))}
      </div>}
    </div>
  );
}

const steps = [
  { phase: 'Шаг 1 из 2', action: 'Составить план', note: 'Тема уже указана. Попросите ИИ предложить структуру курса.' },
  { phase: 'Шаг 2 из 2', action: 'Добавить план в черновик', note: 'Проверьте план. Если он вам подходит, добавьте его в черновик.' },
  { phase: 'План добавлен', action: 'Повторить пример', note: 'План в черновике. Дальше можно подготовить урок и два теста, затем проверить материалы.' },
];
const lessons = ['От таблицы продаж до отчёта по регионам', 'Промежуточный тест', 'Итоговый тест'];

function PlanExample({ step, onNext }: { step: number; onNext: () => void }) {
  const { phase, action, note } = steps[step];
  const finished = step === steps.length - 1;
  return <section className="lab" aria-label="Пример создания плана курса">
    <div className="labLine"><span>Учебный пример</span><span id="phase">{phase}</span></div>
    <h4>Сводные таблицы в Excel</h4>
    <ol id="outline" className={step === 0 ? 'wait' : ''} aria-hidden={step === 0}>
      {lessons.map(lesson => <li key={lesson}>{step === 0 ? <i /> : lesson}</li>)}
    </ol>
    <p className="labNote" role="status">{note}</p>
    <button className={finished ? 'btn done' : 'btn'} type="button" onClick={onNext}>
      {action}{!finished && <Icon name="right" />}
    </button>
  </section>;
}

const chapters = [
  {
    label: 'Магазин', at: 2.64, stamp: '00:03',
    title: 'Готовые курсы',
    body: 'Выберите курс, бесплатно добавьте его в кабинет центра и проверьте материалы перед запуском группы.',
    note: 'В открытой карточке курса нажмите «Получить бесплатно» и подтвердите добавление. Копия появится в разделе «Курсы». Действуют лимиты вашего тарифа.',
  },
  {
    label: 'Курс с ИИ', at: 7.64, stamp: '00:08',
    title: 'План курса за два нажатия',
    body: 'Задайте тему. ИИ предложит план, поможет написать уроки и составить тесты. Вы выбираете подробность и число вопросов, а перед запуском проверяете материалы.',
    note: 'В демонстрации использован готовый пример. При проверке в кабинете ИИ подготовил урок по Excel из 27 блоков, 10 вопросов для промежуточного теста и 30 для итогового.',
  },
  {
    label: 'Доступ', at: 34.24, stamp: '00:34',
    title: 'Курс в кабинете слушателя',
    body: 'Выберите слушателя и назначьте ему готовую программу. В его кабинете появятся учебные материалы и итоговый тест.',
    note: 'Пример учебного центра «Маяк». В демо можно пройти этот путь с вымышленным слушателем без регистрации.',
    image: 'access.jpg', alt: 'Кабинет центра. Слушателю из группы ДПО-12 назначают курс по электронному журналу.',
  },
  {
    label: 'Урок и тест', short: 'Тест', at: 38.64, stamp: '00:39',
    title: 'Что видит слушатель',
    body: 'Слушатель изучает урок, отвечает на вопросы и сразу проверяет себя. Учебный центр видит результат.',
    note: 'В демонстрации «Маяка» у теста два вопроса. В конструкторе своего курса методист сам задаёт количество вопросов.',
    image: 'test.jpg', alt: 'Слушатель изучил урок про журнал и выбрал ответы на оба вопроса.',
  },
  {
    label: 'Документы', at: 45.04, stamp: '00:45',
    title: 'От результата к документу',
    body: 'После теста откройте протокол и свидетельство. В примере видны имя слушателя, программа и результат проверки знаний.',
    note: 'На экране учебный образец центра «Маяк» без юридической силы. Данные из демо в реестры не передаются.',
    image: 'certificate.png', alt: 'Учебный образец свидетельства. Алексей Примеров верно ответил на оба вопроса и получил зачёт.',
  },
];

interface JourneyDemoProps {
  catalog: Catalog;
  chapter: number;
  onChapter: (index: number) => void;
  onPlay: (seconds: number) => void;
}

export function JourneyDemo({ catalog, chapter, onChapter, onPlay }: JourneyDemoProps) {
  const [step, setStep] = useState(0);
  const part = chapters[chapter];
  const shop = chapter === 0;
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = chapters.length - 1; break;
      case 'ArrowLeft': next = (index + chapters.length - 1) % chapters.length; break;
      case 'ArrowRight': next = (index + 1) % chapters.length; break;
      default: return;
    }
    event.preventDefault();
    onChapter(next);
    document.getElementById(`tab${next}`)?.focus();
  }

  return <section className="block" id="product">
    <div className="wrap">
      <div className="sectionTag">Возможности</div>
      <h2 className="font-display">СИНТАГМА <span className="ice">в работе</span></h2>
      <div className="chapters" id="steps" role="tablist" aria-label="Этапы обучения">
        {chapters.map(({ label, short }, i) => <button key={label} type="button" className="chapter" id={`tab${i}`}
          role="tab" aria-selected={chapter === i} aria-controls="stage" tabIndex={chapter === i ? 0 : -1}
          onClick={() => onChapter(i)} onKeyDown={event => navigate(event, i)}>
          <span aria-hidden="true">0{i + 1}</span>
          {short ? <><span className="lgOnly">{label}</span><span className="smOnly">{short}</span></> : label}
        </button>)}
      </div>
      <div className="spot" id="stage" role="tabpanel" data-page={chapter} aria-labelledby={`tab${chapter}`} tabIndex={0}>
        <div className="copy shown" id="copy" key={`copy-${chapter}`}>
          {shop && <div id="shopcount">Магазин курсов{catalog.data && ' · ' + quantity(catalog.data.directionsCount, 'направление', 'направления', 'направлений')}</div>}
          <h3 id="what">{shop && catalog.data ? <JourneyCount catalog={catalog} /> : part.title}</h3>
          <p id="how">{part.body}</p>
          {shop && <a id="browse" className="btn" target="_blank" rel="noopener noreferrer" href="/rostechnadzor-courses#catalog">
            Открыть магазин <Icon name="diagonal" />
          </a>}
          {chapter === 1 && <details className="lessonSample">
            <summary>Пример задания из урока <Icon name="chev" /></summary>
            <p><strong>Сравните выручку по регионам за каждый месяц.</strong></p>
            <p>В сводной таблице перетащите «Регион» в строки, «Дату» в столбцы, а «Выручку» в значения. Сгруппируйте даты по годам и месяцам.</p>
            <p>Теперь замените «Сумму» на «Количество». Что показывает отчёт, если каждая строка — одна сделка с указанной суммой?</p>
            <details>
              <summary>Сверить ответ <Icon name="chev" /></summary>
              <p>Вы видите число сделок. Регион с самой большой выручкой может уступать по числу сделок, если средний чек в нём выше.</p>
            </details>
          </details>}
          <button className="watch" id="watch" type="button" data-at={part.at} aria-haspopup="dialog" onClick={() => onPlay(part.at)}>
            <b><Icon name="triangle" /></b>Смотреть с <time id="stamp">{part.stamp}</time>
          </button>
        </div>
        <div className="screen shown" id="screen" key={`screen-${chapter}`}>
          {shop ? <ShopPreview catalog={catalog} /> : chapter === 1
            ? <PlanExample step={step} onNext={() => setStep(current => (current + 1) % steps.length)} />
            : <img src={`/journey/${part.image}`} alt={part.alt} id={chapter === 4 ? 'cert' : undefined} />}
        </div>
      </div>
      <p className="under" id="under">{part.note}</p>
    </div>
  </section>;
}
