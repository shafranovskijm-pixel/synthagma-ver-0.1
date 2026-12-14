// Standalone learning only. These are editorial premises and references,
// never solutions, attempt data, option IDs or text from the source workbook.
import type { EnergyEdition } from "./rtnEnergyIndex";

export interface EnergyClarification {
  context: string;
  note: string;
  links: {title:string; url:string}[];
  rule?: "796" | "903н";
}

const inspection = "https://www.consultant.ru/document/cons_doc_LAW_372952/f002825645c84a651180e58ed2ef07d95d32a468/";
const test = "https://www.consultant.ru/document/cons_doc_LAW_374368/a1302ea11ef6033c3013c436f73113240266becc/";
const topics = {
  inspectionHV: {
    context: "Осматривают установку 6 кВ. Дежурный обслуживает её в составе смены и не является старшим. Сравните требования к группам для осмотра без выполнения работ. Речь идёт о том, кому право осмотра нельзя предоставить из-за недостаточной группы.",
    note: "Единоличный осмотр и единоличное обслуживание — разные полномочия. Для осмотра учитывают категорию работника, дежурство и напряжение. Самой группы недостаточно. Право оформляют организационно-распорядительным документом.",
    links: [
      {title:"Пункт 3.4 · Осмотр (после таблицы 1)",url:inspection},
      {title:"Пункт 3.2 · Оперативное обслуживание",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/8c4c95fbc2ea4aeb7613d5016a1e9456233c158e/"},
    ],
  },
  inspectionLV: {
    context: "Осматривают установку 0,4 кВ без выполнения работ. Сравните категории персонала и группы. У кого недостаточна сама группа, даже если организация готова оформить право осмотра?",
    note: "Требования к дежурному оперативному работнику и административно-техническому персоналу различаются. Более высокая группа сама по себе не заменяет документ о предоставлении права осмотра.",
    links:[{title:"Пункт 3.4 · Осмотр (после таблицы 1)",url:inspection}],
  },
  briefing: {
    context: "Бригада работает по наряду-допуску. Проводившие целевой инструктаж уже подтвердили его со своей стороны. Как подтвердить получение инструктажа членами бригады?",
    note: "В таблицах наряда должны быть подтверждения обеих сторон. При работе по распоряжению их вносят в журнал учёта работ. Форма записи зависит от основания работы.",
    links:[{title:"Пункт 10.10 · Оформление целевого инструктажа",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/f6e055b649a1c61572a9a66088cb3f04645c6872/"}],
  },
  solo: {
    context: "Рассмотрите работу по распоряжению в помещении с установкой 0,4 кВ. Помещение не относится к особо опасным. Особо неблагоприятных условий нет. Какое сочетание полномочий и группы требуется?",
    note: "Важно проверить и группу, и предоставленное право. Вывод для условий этой задачи нельзя переносить на любое помещение или любой вид работ.",
    links:[{title:"Пункт 7.10 · Работа по распоряжению",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/53a6a77ac176fa2c4038ea9f8a187be0e8d4fe31/"}],
  },
  assessment: {
    rule:"796",
    context: "Комиссия проверяет знания работника. В задаче рассматривается общая доля ошибок по вопросам всех членов комиссии. Это отдельный критерий, который не задаёт проходной балл тренажёра.",
    note: "Важна строгая граница «более». Ровно 30 % не превышают порог. Проверяют также долю ошибок в каждой обязательной для работника области. Общий результат не отменяет это второе основание.",
    links:[{title:"Пункты 40 и 59 · Критерии проверки знаний",url:test}],
  },
  software: {
    rule:"796",
    context: "Работник проходит проверку знаний в комиссии с применением автоэкзаменатора. Требуется определить порядок выставления итоговой оценки в этой процедуре. Самоподготовка в СИНТАГМЕ проходит отдельно.",
    note: "Результат программы и решение комиссии — разные этапы. При неудовлетворительной оценке программы комиссия устанавливает итог по устному опросу. Тренировочная попытка этот опрос не заменяет.",
    links:[{title:"Пункт 60 · Роль автоэкзаменатора",url:test}],
  },
} satisfies Record<string,EnergyClarification>;

export type PinnedContext = EnergyClarification & {
  id:string; number:number; optionCount:number; promptHash:string; feedbackHash:string;
};

// Each prompt digest covers its exact question ID, text, option IDs and texts.
// Repeated numbers, same wording or a similar worksheet are not sufficient.
const bindings: Record<string, {
  bank:string; revision:string; digest:string; code:string;
  cases: [keyof typeof topics,number,number,string,string][];
}> = {
  "d2e32592-b6ce-42d1-af44-dcc9a36482de": {
    code:"ENERGY-I-AUTHORIAL-CORE",bank:"5395768f-966c-4e66-ae20-f3b385c60336",
    revision:"095d20c4-c565-493f-83fd-f5faa186cbe3",digest:"61e7705c967902f1355eae4cfb089ae5ca367263ef6163d0b8e7bc4af04e7d3b",
    cases:[
      ["inspectionHV",22,3,"ed856c8754f90d1015858eeb6fdc52a2e338341449bb8032717cc4d35d580784","26ad911af3a17f175c1b067343eb18a0c5546c9ec32324b8750e719551021062"],
      ["inspectionLV",23,4,"beb6bdabbd5228f519b0a8eb9082048b34be4508119f714e33f16458a50057e7","c8cab75158d8bd8c7fcce137d9ebb42c0314f523ed82bede30002d7867d7f371"],
      ["briefing",57,3,"f512b1a3cb68c73ac25824048c048356311b5bd6e215cea7489091f05e4fd962","59add5f627f660bb4ef03282990c3f4674a4ff7aab9ffb523db2bd23f2fa6de9"],
      ["solo",67,4,"01b83310d53a028c9a414743e4c101e99d42021765e614b0267651270a02308d","95ee979cc31af61010e4bee83a0c25832ff211931d100020a2311e14ff61b712"],
      ["assessment",28,4,"cffc51874abeec1f6d48ef2bb902601b61cdfe5fd70fde0ebf99c684c472f102","a5f7dbb72c72da4a352234bd520ebdce39b012ad7a28685a6587c69b4ee049ef"],
      ["software",29,4,"b7796aee505ef31f2f61c0e8fccbe64b99f93ef4641972db6bbe72712f862e9f","84ec8e8d710cfe603ba0578b3514ab83caf1610860f8538fdc83a867e603c9c1"],
    ],
  },
  "96f788d6-9ff8-4d4f-a66f-2ffeb96eefd8": {
    code:"ENERGY-II-AUTHORIAL-CORE",bank:"64084d11-6ea6-40e2-9285-c7e4665f0814",
    revision:"43b6362f-0576-40fd-8807-d1b873f58c31",digest:"da203948a93e961c9f1c5a0c16fbe63a5e987369c5891f49a15f5df13c0fb8b4",
    cases:[
      ["inspectionHV",22,3,"bdc72c95359140c2c538f511b5439fecd0851c6ad200d10b4807685638ca84ad","be8f604d671fb5cbd03b6fb3fd9969d3fe9253953b2979bc6fd2f9e11c15361a"],
      ["inspectionLV",23,4,"7d276701d63d30ceee142384df9e480581925a174cff1d73ef0d3df2705630de","12783141df608e7f79421aaac4d71264dd53fd5654151bd9da59bc10232bfac5"],
      ["briefing",57,3,"b3ea5deb6edcbe77acc45746c00a05fe5a030cd042bcbd7cfb129b4f3075e5e1","092540b30252a2b8c23007215602b47d10ebaee7c4da01a8e8bfad814a7435f2"],
      ["solo",67,4,"36158b0cf63806b5f8d74428d30edc66aa57bd6c0fde1348a0dc0778a51cbe8d","511d1f3d26b1aec186e87cd8b642692e5da578bc65bf007f4998cfd60e466b25"],
      ["assessment",28,4,"b4eee3daef20cf83884ff14f80ec89ca1827e3a14a99b2cec2989b777ae0f043","9c1f312dd5a6237cf8fffec955914c306bf5669cd64739fcadf3006edf3fe848"],
      ["software",29,4,"245f59bcbcc564cc100498e18c17dabbcdba0d79f90dc269500b4b28da982a6b","1400496b7c53e8340d6c55f062e6b63a55b91eb19c2fb6a86dc2eb6703c70e27"],
    ],
  },
  "ef099f06-962d-4f89-b8c9-56d4d2d33e5e": {
    code:"ENERGY-V-AUTHORIAL-CORE",bank:"525935a5-3d75-4591-a533-a44c0f872673",
    revision:"658372f8-5e1c-482f-a40e-df046899b87b",digest:"1224a29b5368d3c1dd221206cd853ecfa85cb97109d26973c834e1a8b52e80c2",
    cases:[
      ["inspectionHV",22,3,"a31a781f1ed4a0fcbb7220a7c6a37a9c0f8f3e8f6f35bb2c6f727e429672e150","9e50a5c9a81fb0c28f4390d7a7526a9aa8976212a34efaeef886cee35134ef1e"],
      ["inspectionLV",23,4,"00fe9de97ab85b2909ed4ce93aaa1f45923c5ef118e369c7467e92e7aa70b756","b33a396cc8f21f6cca5a9326e2e79a405b2098920230a949c4c35fc86f69ce42"],
      ["briefing",57,3,"e63f4d61789e0d1cbbd5951bb3ad3abe726cd203e657107e1d679931a3eb79f6","a39095e5c6636984c4180725c61e675b47ec1c95b47de47b5c32ef916a57d892"],
      ["solo",67,4,"180d7d1d98ef53a241efff293c09fda063d6ea34e5e8ffd17f7563bf941d21c1","2523c3a657663215d2d18f82e57d71909fce514c6b5473ea01785d3c71894fbe"],
      ["assessment",28,4,"c2ffcd8ab76a741d48e504035a2580958a0fadec55b869f5e0c3b96ec1d8c6c7","e44482795d3584f8e68ea6416c72f0de85b27ac098421bfedc745e5cbc5e51f6"],
      ["software",29,4,"2580ca34e3e005f6d9c96608803f0ab7efe1722d4e587e2e87bc792375155f11","5b382703bec0c1c8dd39f58e859503135788038745a5c145128ca9c47558ddc0"],
    ],
  },
  "a00aebe9-e8ce-44f2-8ab0-7e2079269686": {
    code:"ENERGY-V-NONINDUSTRIAL-CORE",bank:"b4c1847e-0329-4da2-b5c9-1a26bf4aaeba",
    revision:"c9d9ec62-8362-4c93-a0ed-e31946de94f5",digest:"9a128a025acaedceac81c9e66525fc6c3986d26300faab59088d4a020954c38e",
    cases:[
      ["briefing",16,3,"471dc403605be8664c88577f6f5ff5da3353d305e336499d93b02cdf35967c33","82488dc0c5b5eec9a7fe31c36651a263f16dcce43875cdd3b3601da5de736af0"],
      ["solo",22,4,"c83b46ce0c7005ed543c94f9da54a1eac3fb23cf5d276d5fccbd9914f00e7af9","c147cebf94cab23a4b8b8462f991a33956520daf1e24de21cc67433077e3f964"],
    ],
  },
  "3f190d37-6a67-44d5-9ba3-e030bca536ce": {
    code:"ENERGY-VI-CONSUMER-PERSONNEL-FIRSTAID",bank:"9099cfba-dfc9-4819-8f2c-31d2210c9df3",
    revision:"79fb2002-62e0-4ec9-94a6-b830a28fe0a9",digest:"6c30cca2adb612e8d930005031c97d973dcffefab80957a8323f6eac8e4b8a26",
    cases:[
      ["assessment",28,4,"ab40ef0e12571dc35812a775be90ba6379858432debdd0f7e87c49a17e256391","9f15ec7cfdbf82c1e53309c8855f29e01f7349caa53d0b637a2d812e336d9d09"],
      ["software",29,4,"a0d66b72b9cd4090ffda8195d62b4cee6f4e18fc99c86676e07d103b93bb4811","588e87b508a248caa03f1cfc6316bcc072bf7ff7db3bffbd6116378e40557c83"],
    ],
  },
};

const explanations = {
  inspectionHV:"32bc02216f4ba05a9477e145afeac931fed77c38a8b7559093f37e80b0ea12e8",
  inspectionLV:"24d0246ae5c5f9fdb0d9e55f64999cf202a92e034bc3a79822a998f4052899c1",
  briefing:"7b48eb3fb06d56dca9bd68b5c427b0cbcf3bc6207e2e96938692efd4c783fb93",
  solo:"418e9d19a1943039e611be89bbba63d46ba4ece3994dae9d7aab1b70cc1cae99",
  assessment:"4a7fe261e41bf7f651e58628dfa85766ae0840ceb797f28e6537153232849ef8",
  software:"f782953d853e0c325ff38febc5472f1634020bf2303b1dfa5489f3e777564158",
};

export function matchingEdition(org:string, edition:EnergyEdition) {
  const block=bindings[edition.release];
  if (org!=="cdd87239-1b04-47c9-8cd6-7ad57af4c54b" || !block ||
      edition.code!==block.code || edition.bank!==block.bank ||
      edition.revision!==block.revision || edition.idsDigest!==block.digest) return;
  return block;
}

export function linkedPremises(org:string, edition:EnergyEdition):PinnedContext[] {
  const rows=matchingEdition(org,edition)?.cases ?? [];
  return rows.map(([kind,number,optionCount,id,promptHash])=>({
    ...topics[kind],number,optionCount,id,promptHash,feedbackHash:explanations[kind],
  }));
}

