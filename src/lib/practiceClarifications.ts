import type { Workbook } from "./practiceWorkbook";

// Only the registry is public. Feedback is read through the enrolled course.
export const clarificationIndex = {"document":"1ff798ca-7235-55c0-9955-b61ff28150f2","label":"Б.9 · Уточнения к пояснениям · 14.12.2026","sha256":"843385be7b91262f9769144bc9ec11fdb3e25181c4cbc2186ee6400896d0585f","books":["4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd","0940256fe91ff367f84d38e3da886cbb8e387ad91565444b30fbc7cad0f1e9e8"]} as const;

export function acceptsClarifications(hash: string) {
  return clarificationIndex.books.some(parent => parent === hash);
}

// The caller verifies both byte digests first. Never change an exercise,
// its slot or progress identity on a wording correction.
export function applyClarifications(book: Workbook, hash: string, data: unknown): Workbook {
  if (!acceptsClarifications(hash) || !data || typeof data !== "object" ||
      !("schema" in data) || data.schema !== 1 || !("entries" in data) || !Array.isArray(data.entries)) return book;
  const edits = new Map<number,string>();
  const seen = new Set<string>();
  for (const entry of data.entries) {
    if (!entry || !acceptsClarifications(entry.hash) || !Number.isSafeInteger(entry.number) || entry.number < 1 ||
        typeof entry.why !== "string" || !entry.why.trim()) return book;
    const key = entry.hash + "/" + entry.number;
    if (seen.has(key)) return book;
    seen.add(key);
    if (entry.hash === hash) edits.set(entry.number,entry.why);
  }
  if (!edits.size) return book;
  let matched = 0;
  const cards = book.cards.map(card => {
    const why = edits.get(card.sourceNumber ?? card.number);
    if (!why || !("choices" in card)) return card;
    matched++;
    return {...card,why};
  });
  return matched === edits.size ? {...book,cards,clarifiedCount:matched} : book;
}
