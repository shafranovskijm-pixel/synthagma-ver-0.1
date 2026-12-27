import type { HelpTutorialStep } from "./helpTutorialData";

export interface HelpItem {
  id: string;
  title: string;
  kind: "Инструкция" | "Ответ" | "Документ" | "Раздел";
  summary?: string;
  keywords?: string[];
  steps?: HelpTutorialStep[];
  answer?: string;
  href?: string;
  action?: { label: string; href: string };
}

export const normalizeHelp = (text: string) =>
  text.toLocaleLowerCase("ru").replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();

const stopWords = new Set("а и с со по в у из что мне мои это можно на не как для при к от где или я мой вам о об есть ли за нет".split(" "));
function stem(word: string) {
  return word.length < 6 ? word :
    word.replace(/(иями|ами|ого|ение|ений|ции|цию|ция|енный|ыми|ить|ать|ти|ая|ый|ие|ое|ах|ях|ов|ам|ем|ой|ом|ей|ую|ые|ы|а|и|у|е|я|ю|ь)$/, "");
}

// Prefer common user tasks, while still searching the actual guide, captions and FAQ.
const intent: [RegExp, string][] = [
  [/не (открыва|работа|груз|загружа)|подключен|соединен|ошибк|завис/, "check"],
  [/письм|приглашен|не приш|почту не|на почт/, "invite"],
  [/не вижу|пропал|нет курс|найти свой курс|мои курсы/, "missing"],
  [/вход|войти|зайти|логин|парол|сброс|авторизац|забыл/, "access"],
  [/техподдерж|поддержк|телеграм|telegram|написать|задать вопрос/, "support"],
  [/(^| )(ии|ai)( |$)|нейросет|интеллект|генер|подробност|тест|промежут|вопросов/, "ai"],
  [/фрдо|frdo/, "frdo"],
  [/лимит/, "limits"],
  [/магазин|готов(ый|ые|ых) курс|каталог/, "store"],
  [/тариф|подписк|оплат|стоимост|сколько стоит|цена/, "price"],
  [/зачис|добавить (учен|слушат)|зарегистрир.*(учен|слушат)/, "student-enrollment"],
  [/оферт/, "paid-plan-offer"],
  [/политик|персональн.*данн|конфиденц/, "personal-data-policy"],
  [/выда[тч]|удостоверен|диплом|документ.*об обучен/, "issued"],
  [/документ.*групп|пакет документ|^документ(ы|ов)?$/, "group-document-package"],
  [/личн.*дел/, "student-personal-file"],
  [/созда.*групп/, "create-group"],
  [/регистрац|зарегистрир/, "register-organization"],
  [/созда.*курс|сделать.*курс|новый курс|^курсы?$|публикац/, "create-course"],
  [/доступ/, "course-access"],
  [/учени|слушат/, "student-enrollment"],
];

export function indexHelp(items: HelpItem[]) {
  const index = items.map(item => {
    const steps = (item.steps ?? []).flatMap(step => [
      step.title, step.description, step.note,
      ...(step.screenshots ?? []).flatMap(image => [image.alt, image.caption]),
    ]);
    return {
      item,
      title: normalizeHelp(item.title),
      keywords: normalizeHelp((item.keywords ?? []).join(" ")),
      body: normalizeHelp([item.answer, item.summary, ...steps].join(" ")),
    };
  });

  return (query: string) => {
    const term = normalizeHelp(query);
    if (!term) return [];
    const tasks = intent.filter(([pattern]) => pattern.test(term)).map(([, id]) => id);
    const words = term.split(" ").filter(word => !stopWords.has(word)).map(stem);
    const hits: { item: HelpItem; score: number }[] = [];
    for (const { item, title, keywords, body } of index) {
      const rank = tasks.indexOf(item.id);
      const points = words.map(word => title.includes(word) ? 16
        : keywords.includes(word) ? 10 : word.length >= 3 && body.includes(word) ? 3 : 0);
      const exact = title === term ? 260 : term.length > 2 && title.includes(term) ? 70
        : term.length > 2 && keywords.includes(term) ? 45 : 0;
      if (rank < 0 && !exact && (!points.length || points.includes(0))) continue;
      const score = (rank >= 0 ? 180 - rank * 30 : 0) + exact + points.reduce((a, b) => a + b, 0);
      hits.push({ item, score });
    }
    return hits.sort((a, b) => b.score - a.score).map(hit => hit.item);
  };
}
