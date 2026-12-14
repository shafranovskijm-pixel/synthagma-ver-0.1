// Physical PDF pages, including the cover. Exact pairs only, independent of the
// question number (the two workbooks number the same examples differently).
const guidePages = new Map<string, number[]>([
  ["Рекомендации № 212, пп. 9–11", [6, 7]],
  ["Рекомендации № 212, п. 7", [6]],
  ["Рекомендации № 212, пп. 14, 18", [8, 10]],
  ["Рекомендации № 212, пп. 21–24", [10, 11]],
  ["Рекомендации № 212, п. 26", [12]],
  ["Рекомендации № 212, п. 27", [12]],
  ["Рекомендации № 212, пп. 4, 21, 23", [5, 10, 11]],
  ["Рекомендации № 212, пп. 30, 32, 36", [13, 14, 15]],
  ["Рекомендации № 212, пп. 34–35", [14, 15]],
  ["Рекомендации № 212, пп. 40–41", [16]],
  ["Рекомендации № 212, пп. 6–7, 27", [6, 12]],
  ["Рекомендации № 212, пп. 38–39", [15, 16]],
  ["Рекомендации № 212, пп. 28–30, 36", [12, 13, 15]],
  ["Рекомендации № 212, пп. 6–7", [6]],
  ["Рекомендации № 212, пп. 16–17, 36", [8, 9, 10, 15]],
  ["Рекомендации № 212, п. 23", [11]],
  ["Рекомендации № 212, п. 32", [14]],
]);

const guide = "https://www.gosnadzor.ru/industrial/rukovodstva-po-bezopasnosti/Пр-212.pdf";
const amendment = "https://minjust.consultant.ru/files/54606";
const order = "http://publication.pravo.gov.ru/file/pdf?eoNumber=0001202611300110";

export function sourcePages({citation, url}: {citation: string; url: string}) {
  if (url === "https://www.consultant.ru/document/cons_doc_LAW_538433/ed36686fc98ae2fb872b2032de22163cf5964841/") {
    const pages = guidePages.get(citation);
    if (pages) return { pdf: guide, pages, label: "PDF", title: "Руководство № 212" };
  }
  // The title of the amending order is on p. 1, the change of date on p. 2.
  if (url === "https://www.consultant.ru/document/cons_doc_LAW_373022/2ff7a8c72de3994f30496a0ccbb1ddafdaddf518/" &&
      citation === "Приказ № 519, п. 2 · срок истёк 01.03.2026") {
    return { pdf: amendment, pages: [1, 2], label: "Изменение срока · PDF", title: "Изменение срока по приказу № 4" };
  }
  if (url === "https://www.consultant.ru/document/cons_doc_LAW_550144/2ff7a8c72de3994f30496a0ccbb1ddafdaddf518/" &&
      citation === "Приказ № 412, п. 2 · с 01.03.2027") {
    return { pdf: order, pages: [1], label: "PDF", title: "Приказ № 412" };
  }
}
