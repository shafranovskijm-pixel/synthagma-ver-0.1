import { helpTutorials } from "./helpTutorialData";
import type { HelpItem } from "./helpSearch";

export type HelpRole = "all" | "student" | "center";
export type HelpSection = "guides" | "faq" | "docs";

export const roles: Record<HelpRole, string> = {
  all: "Все", student: "Слушателю", center: "Учебному центру",
};
export const sections: Record<HelpSection, string> = {
  guides: "Инструкции", faq: "Вопросы", docs: "Документы",
};

export const quickActions: Record<HelpRole, [string, string][]> = {
  all: [
    ["access", "Не могу войти"], ["create-course", "Создать курс"],
    ["student-enrollment", "Зачислить ученика"], ["group-document-package", "Оформить документы группы"],
  ],
  student: [
    ["access", "Войти или восстановить пароль"], ["invite", "Найти письмо с доступом"],
    ["missing", "Найти свой курс"], ["check", "Проверить подключение"],
  ],
  center: [
    ["register-organization", "Зарегистрировать организацию"], ["ai", "Создать курс с ИИ"],
    ["student-enrollment", "Зачислить ученика"], ["group-document-package", "Оформить документы группы"],
  ],
};

export const newAnswers: HelpItem[] = [
  {
    id: "access", kind: "Ответ", title: "Не могу войти или забыл пароль",
    summary: "Восстановление по почте и вход по логину учебного центра.",
    keywords: ["войти", "вход", "логин", "восстановить доступ", "забыл пароль", "авторизация"],
    answer: "Для входа укажите почту или логин, который вы получили в учебном центре.\n\nЗабыли пароль? Укажите почту, на которую зарегистрирован аккаунт. Проверьте входящие и папку «Спам».\n\nЕсли вам выдали только логин или доступа к почте нет, попросите учебный центр уточнить данные для входа.",
    action: { label: "Восстановить пароль", href: "/login?recovery=1" },
  },
  {
    id: "invite", kind: "Ответ", title: "Не пришло письмо с доступом",
    summary: "Где проверить приглашение и к кому обратиться за новой ссылкой.",
    answer: "Откройте ящик, который указали при записи. Проверьте папки «Спам» и «Рассылки».\n\nПопросите учебный центр проверить адрес в карточке ученика, результат отправки и зачисление на нужный курс. Учебный центр может передать отдельную ссылку для входа.",
  },
  {
    id: "missing", kind: "Ответ", title: "В кабинете нет моего курса",
    summary: "Проверьте учётную запись и зачисление.",
    answer: "Проверьте, что вошли с логином или почтой из приглашения на этот курс. Если курс не появился, попросите учебный центр проверить зачисление и даты обучения. Укажите название курса и группы.",
  },
];

const ai: HelpItem = {
  id: "ai", kind: "Инструкция", title: "Как создать курс с ИИ",
  summary: "Как получить план, подготовить уроки и задать число вопросов в тестах.",
  keywords: ["AI", "нейросеть", "подробность", "генерация", "план курса", "искусственный интеллект"],
  steps: [
    { title: "Откройте курс в редакторе", description: "Создайте карточку курса. В меню «AI» выберите «Составить план», если этот пункт доступен, или используйте уже подготовленные занятия." },
    { title: "Задайте подробность", description: "В меню «AI» выберите «Сформировать материалы». Для развёрнутого урока выберите «Подробно» и нужный формат." },
    { title: "Укажите размер банков вопросов", description: "Например, 10 для промежуточного теста и 30 для итогового. Последний тест курса считается итоговым. Количество вопросов за одну попытку задаётся отдельно.", note: "Перед запуском проверьте число запросов и доступный лимит." },
    { title: "Проверьте черновик", description: "Проверьте факты и правильные ответы. Нажмите «Добавить в редактор», затем проверьте и сохраните курс." },
  ],
};

const cycle: HelpItem = {
  id: "cycle", kind: "Инструкция", title: "От курса до выпуска группы",
  summary: "Шесть шагов от создания курса до проверки документов.",
  steps: [
    { title: "Создайте курс", description: "Укажите программу, часы и форму обучения. До публикации курс можно оставить черновиком." },
    { title: "Зарегистрируйте слушателя", description: "Заполните ФИО и данные, зачислите на курс и убедитесь, что карточка сохранилась после обновления страницы." },
    { title: "Создайте учебную группу", description: "Привяжите курс, участников, даты и преподавателя. В карточке группы проверьте четыре блока готовности." },
    { title: "Выберите маршрут договора", description: "Пакет компании создаёт один договор с приложением. Для физического лица формируется отдельный договор на каждого выбранного слушателя." },
    { title: "Сформируйте пакет", description: "Выберите рабочий бланк или данные СИНТАГМЫ. Проверьте курс, участников, готовность группы, маршрут договора, источники данных, охват и предупреждения до сохранения." },
    { title: "Проверьте выпуск", description: "Откройте версии документов, статус обучения и готовность данных для ФИС ФРДО. Учитывайте текущий статус, формат и предупреждения у каждого результата." },
  ],
};

export const guides: HelpItem[] = [
  ...helpTutorials.map(guide => ({
    ...guide, kind: "Инструкция" as const,
    action: guide.id === "register-organization" ? { label: "Открыть регистрацию", href: "/register-organization" } : undefined,
  })),
  ai, cycle,
];

export const documents: HelpItem[] = [
  { id: "documents", kind: "Документ", title: "Все документы платформы", href: "/documents", summary: "Оферты, соглашения, согласия и политики" },
  { id: "user-agreement", kind: "Документ", title: "Пользовательское соглашение", href: "/documents/user-agreement" },
  { id: "paid-plan-offer", kind: "Документ", title: "Оферта для платного тарифа", href: "/documents/paid-plan-offer" },
  { id: "free-plan-offer", kind: "Документ", title: "Оферта для бесплатного тарифа", href: "/documents/free-plan-offer" },
  { id: "personal-data-policy", kind: "Документ", title: "Политика обработки персональных данных", href: "/documents/personal-data-policy", keywords: ["конфиденциальность"] },
  { id: "cookie-policy", kind: "Документ", title: "Политика использования cookie", href: "/documents/cookie-policy" },
];

export const resources: HelpItem[] = [
  { id: "check", kind: "Раздел", title: "Проверить подключение", href: "/connection-check", summary: "Если страница не открывается или материалы не загружаются." },
  { id: "news", kind: "Раздел", title: "Что нового в СИНТАГМЕ", href: "/whats-new", keywords: ["новости", "обновления"] },
  { id: "price", kind: "Раздел", title: "Тарифы и стоимость", href: "/#pricing", keywords: ["оплата", "подписка"] },
  { id: "store", kind: "Раздел", title: "Найти готовый курс в магазине", href: "/rostechnadzor-courses#catalog" },
];

export const related: Record<string, string> = {
  "create-course": "ai", ai: "create-course", "student-enrollment": "invite",
  "create-group": "group-document-package", "group-document-package": "cycle",
  "document-exchange": "group-document-package", "student-personal-file": "student-enrollment",
  cycle: "group-document-package", access: "invite", invite: "access", missing: "invite",
  "faq-package": "group-document-package", "faq-course": "create-course",
  "faq-enroll": "student-enrollment", "course-access": "invite",
};
