// Public explanations of ambiguity. These do not contain keyed exercises.
export const liftingReadingNotes = [
  {
    "number": 5,
    "why": "В опубликованном пункте 6 перечислены объекты перевозки и хранения, но фраза обрывается до названия документа. Следующий пункт 7 посвящён утилизации. Перенести его ответ на вопрос о перевозке и хранении нельзя.",
    "sources": [
      {
        "citation": "ФНП № 461, пп. 6 и 7 · PDF, с. 6",
        "url": "https://minjust.consultant.ru/files/25513#page=6"
      }
    ]
  },
  {
    "number": 108,
    "why": "Учётный номер исключили из обязательного перечня. Заводской номер, паспортная грузоподъёмность и даты следующих освидетельствований в нём остались. Само исключение номера из перечня не означает запрета указывать его дополнительно.",
    "sources": [
      {
        "citation": "Приказ № 16, приложение, п. 4 · PDF, с. 4",
        "url": "https://minjust.consultant.ru/files/51215#page=4"
      },
      {
        "citation": "ФНП № 461, п. 121 до изменения · PDF, с. 48",
        "url": "https://minjust.consultant.ru/files/25513#page=48"
      }
    ]
  },
  {
    "number": 119,
    "why": "В вопросе объединены два вида кранов. Правила исключают из своей области все краны-трубоукладчики и часть кранов-манипуляторов. По пункту 176 нельзя определить два общих запрета для обеих групп.",
    "sources": [
      {
        "citation": "Приказ № 16, приложение, п. 1, дополнение к п. 3, подп. «у» · PDF, с. 3",
        "url": "https://minjust.consultant.ru/files/51215#page=3"
      },
      {
        "citation": "Приказ № 16, приложение, п. 1, дополнение к п. 3, подп. «ц» · PDF, с. 4",
        "url": "https://minjust.consultant.ru/files/51215#page=4"
      },
      {
        "citation": "ФНП № 461, п. 176 · PDF, с. 77",
        "url": "https://minjust.consultant.ru/files/25513#page=77"
      }
    ]
  },
  {
    "number": 172,
    "why": "Статическое испытание и дополнительная проверка ловителей имеют разные условия. В вопросе не указан вид испытания и не уточнён тип подъёмника. Грузовые строительные подъёмники исключены из области этих правил.",
    "sources": [
      {
        "citation": "ФНП № 461, п. 177 · PDF, с. 77",
        "url": "https://minjust.consultant.ru/files/25513#page=77"
      },
      {
        "citation": "ФНП № 461, п. 184 · PDF, с. 79",
        "url": "https://minjust.consultant.ru/files/25513#page=79"
      },
      {
        "citation": "Приказ № 16, приложение, п. 1, дополнение к п. 3, подп. «ф» · PDF, с. 3",
        "url": "https://minjust.consultant.ru/files/51215#page=3"
      }
    ]
  },
  {
    "number": 194,
    "why": "В подпункте «и» теперь указаны паспорт и руководство по эксплуатации. Изменение этого подпункта не отменяет других оснований для запрета работы. Например, подпункт «к» отдельно охватывает нарушения правил и инструкций. По одному изменению нельзя заключить, что эксплуатацию можно продолжать.",
    "sources": [
      {
        "citation": "Приказ № 16, приложение, п. 9, новая редакция подп. «и» п. 251 · PDF, с. 4",
        "url": "https://minjust.consultant.ru/files/51215#page=4"
      },
      {
        "citation": "ФНП № 461, п. 251, подп. «к» · PDF, с. 105",
        "url": "https://minjust.consultant.ru/files/25513#page=105"
      }
    ]
  }
];

function rule500(clause: string, page: number) {
  return {
    citation: "Приказ № 500, " + clause + " · PDF, с. " + page,
    url: "http://publication.pravo.gov.ru/file/pdf?eoNumber=0001202012230013#page=" + page,
  };
}

const chemicalReadingNotes = [
  {
    number: 10,
    why: "Сначала определите тип установки. Пункт 626 входит в раздел об аммиачных холодильных установках и системах. В вопросе тип установки не указан, поэтому применять этот срок ко всем сосудам и трубопроводам нельзя.",
    sources: [rule500("п. 448", 89), rule500("п. 626", 131)],
  },
  {
    number: 18,
    why: "Сопоставьте класс опасности со способом управления. В пункте 17 для I и II классов указаны автоматические устройства, а для III класса — устройства с дистанционным управлением. Вопрос объединяет условия из разных строк.",
    sources: [rule500("п. 17", 8)],
  },
  {
    number: 78,
    why: "Кто назначает срок, а кто записывает его в паспорт? Если машина или оборудование для опасного производственного объекта подпадает под ТР ТС 010/2011, срок устанавливает разработчик. По пункту 126 изготовитель вносит срок в паспорт. Для арматуры сначала уточните применимый регламент. Правило для самого технологического трубопровода переносить на его арматуру нельзя.",
    sources: [
      rule500("п. 126", 36),
      {"citation":"ТР ТС 010/2011, ст. 4, п. 3, абз. 6","url":"https://www.consultant.ru/document/cons_doc_LAW_120962/5f8bd7a3480fd2d1f3672a1db42c21687f65f21e/"},
      {"citation":"ТР ТС 010/2011, ст. 1, пп. 3–5 и 7","url":"https://www.consultant.ru/document/cons_doc_LAW_120962/6a0b717172bbd0fb9f5e00ed03ee2e3eccd1bb71/"},
    ],
  },
  {
    number: 87,
    why: "Пункт 1218 описывает наземные склады жидкого аммиака. Исключение в пункте 1219 касается конкретного раздела. Из него нельзя сделать вывод об освобождении склада от всех требований Правил.",
    sources: [rule500("пп. 1218–1219", 248)],
  },
  {
    number: 106,
    why: "Уточните вид производства. Пункт 884 относится к производству растительных масел методом прессования и экстракции. В вопросе отрасль не указана, поэтому единый порог для всех производств из этого пункта не следует.",
    sources: [rule500("п. 727", 152), rule500("п. 884, начало", 186), rule500("п. 884, продолжение", 187)],
  },
];

// Only these pairs have identical source wording after whitespace normalization.
// Never infer a match by position, title or text search in a new edition.
const installationToOperation = new Map([[134, 5], [115, 108], [108, 119], [71, 172], [122, 194]]);

export function readingNoteFor(workbookHash: string, number: number) {
  switch (workbookHash) {
    case "10f7c2b8591f29570e788af5bf1759b593d2eccd9e44b692684c54a424b23735":
      if (number !== 213) return;
      return {
        number,
        why: "Учебный пример. Канатная дорога уже введена в эксплуатацию. Срок службы известен и не истёк, число циклов в пределах нормы. Изменений конструкции, повреждений и других оснований для экспертизы нет. Наступил срок ежегодного технического освидетельствования. Его провести нужно. Сама эта дата не требует новой экспертизы промышленной безопасности. Если срок службы неизвестен, этот пример неприменим.",
        sources: [
          {"citation":"Приказ № 441, пп. 593–595, 599","url":"https://www.consultant.ru/document/cons_doc_LAW_373146/c0404e74a4ea8d6d2d2ca898014900b84c7b8a01/"},
          {"citation":"Приказ № 441, п. 600","url":"https://www.consultant.ru/document/cons_doc_LAW_373146/30daba94f9ce414133de1967f8221f9ee1973a66/"},
        ],
      };
    case "8816ea3db5b8fb7db535f51b2ddf298d0ea8859bdf0ba7888f7e5a873e047976":
      return chemicalReadingNotes.find(n => n.number === number);
    case "4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd":
      return liftingReadingNotes.find(n => n.number === number);
    case "0940256fe91ff367f84d38e3da886cbb8e387ad91565444b30fbc7cad0f1e9e8": {
      const original = installationToOperation.get(number);
      const note = liftingReadingNotes.find(n => n.number === original);
      return note && {...note, number};
    }
  }
}
