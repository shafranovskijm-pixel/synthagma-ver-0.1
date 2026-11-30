import { describe, expect, it } from "vitest";
import { rtnQuestionBankIdentity, rtnQuestionBankOfficialUrl, type RtnQuestionBankIdentityInput } from "./rtnQuestionBankIdentity";

const energy = {
  code: "ENERGY-I-AUTHORIAL-CORE",
  source_id: "69bb9b88-ac67-408f-9977-53a92afed950",
  source_revision_id: "9ece8edd-746e-4216-86a3-1c87f6d6f9fd",
  approved_on: null,
  source_acquisition_method: "admin_upload",
  source_received_at: "2026-11-29T21:47:00Z",
  bank_revision_id: "a8fb6e5d-b58e-4016-88c1-89c535c67a04",
  question_count: 112,
  coverage: { kind: "module", question_count: 112, source_question_count: 569 },
} satisfies RtnQuestionBankIdentityInput;

describe("official question bank identity", () => {
  it("separates the official edition, its approval and the actual upload with an explicit Moscow timezone", () => {
    const info = rtnQuestionBankIdentity(energy);
    expect(info.editionLabel).toBe("Официальные вопросы с 01.09.2026");
    expect(info.approvalLabel).toBe("Вопросы утверждены 10.08.2026");
    expect(info.receivedAt).toBe("30.11.2026, 00:47");
    expect(info.receivedLabel).toBe("Загружен в СИНТАГМУ");
  });

  it("does not turn the industrial catalogue heading or upload year into an official approval date", () => {
    const a1 = rtnQuestionBankIdentity({ ...energy, code: "A.1-COMPREHENSIVE", source_id: "c8b8b3b6-39d7-430b-b198-b5073b0741b2", source_revision_id: "31f41b6d-b527-44a7-8a29-8d6f76ddde9b", approved_on: "2024-09-01" });
    const b1 = rtnQuestionBankIdentity({ ...energy, code: "B.1.1", source_id: "b13b7a50-ed1b-41bd-aab7-a017e1869e6d", source_revision_id: "6cf84a8d-f38a-458a-9ac2-de6a15845dd3" });
    expect(a1.editionLabel).toBe("Дата официальной редакции не подтверждена");
    expect(b1.editionLabel).toBe("Вопросы утверждены 01.08.2024");
    expect(b1.approvalLabel).toBeNull();
    expect(a1.audienceLabel).toBe("Область подготовки");
    expect(b1.audienceLabel).toBe("Область подготовки");
  });

  it("keeps the displayed release's original when a different pending source arrives", () => {
    const pending = { ...energy, pending_source_revision_id: "f7f34f31-90e9-4b1c-bdeb-4f844371c3b8" };
    expect(rtnQuestionBankIdentity(pending).editionLabel).toBe("Официальные вопросы с 01.09.2026");
    expect(rtnQuestionBankIdentity(pending).receivedAt).toBe("30.11.2026, 00:47");
  });

  it("does not lend an old official date to a new original or a mismatched bank/source pair", () => {
    const newer = rtnQuestionBankIdentity({ ...energy, source_revision_id: "f7f34f31-90e9-4b1c-bdeb-4f844371c3b8", approved_on: "2026-12-01" });
    const wrong = rtnQuestionBankIdentity({ ...energy, code: "B.1.1", approved_on: "2024-08-01" });
    expect(newer.editionLabel).toBe("Дата официальной редакции не подтверждена");
    expect(newer.audience).toBe("Категория работников этой редакции не подтверждена");
    expect(newer.audienceLabel).toBe("Для кого банк");
    expect(wrong.editionLabel).toBe("Дата официальной редакции не подтверждена");
    expect(wrong.audience).toBe("Категория работников не подтверждена");
  });

  it("uses the official parent section and distinguishes I, II, IV, VI and nonindustrial consumers", () => {
    const pairs = [
      ["ENERGY-I", "Работники электросетевых"],
      ["ENERGY-II-AUTHORIAL-CORE", "Работники электростанций"],
      ["ENERGY-III-FIRST-AID", "потребителей тепловой энергии"],
      ["ENERGY-IV-FIRST-AID", "Работники теплоснабжающих"],
      ["ENERGY-V-AUTHORIAL-CORE", "потребителей электрической энергии"],
      ["ENERGY-VI-CONSUMER-PERSONNEL-FIRSTAID", "оперативно-диспетчерского управления"],
      ["ENERGY-V-NONINDUSTRIAL-CORE", "непромышленных потребителей"],
      ["ENERGY-V (непром. потребители)", "непромышленных потребителей"],
    ];
    for (const [code, audience] of pairs) expect(rtnQuestionBankIdentity({ ...energy, code }).audience).toContain(audience);
    expect(rtnQuestionBankIdentity({ ...energy, code: "ENERGY-IIX" }).audience).toBe("Категория работников не подтверждена");
  });

  it("shows partial coverage only from consistent server counts and does not silently claim the whole bank", () => {
    expect(rtnQuestionBankIdentity(energy).coverageLabel).toBe("В учебном модуле 112 из 569 вопросов официального банка");
    const full = { ...energy, question_count: 569, coverage: { kind: "full_bank", question_count: 569, source_question_count: 569 } };
    expect(rtnQuestionBankIdentity(full).coverageLabel).toBe("569 вопросов в официальном банке");
    for (const coverage of [
      undefined, { kind: "module", question_count: "112", source_question_count: 569 },
      { kind: "module", question_count: 112.5, source_question_count: 569 },
      { kind: "module", question_count: -1, source_question_count: 569 },
      { kind: "module", question_count: 570, source_question_count: 569 },
      { kind: "full_bank", question_count: 112, source_question_count: 569 },
      { kind: "module", question_count: 111, source_question_count: 569 },
      { kind: "module", question_count: 112, source_question_count: 0 },
    ]) expect(rtnQuestionBankIdentity({ ...energy, coverage }).coverageLabel).toBe("Объём официального банка не подтверждён");
    expect(rtnQuestionBankIdentity({ ...energy, bank_revision_id: null }).coverageLabel).toBe("Объём официального банка не подтверждён");
  });

  it("withholds release provenance when active release IDs contradict the displayed source or bank revision", () => {
    const active = { release_id: "115e6709-63c1-4b1b-a049-b7279a454e04", source_revision_id: energy.source_revision_id, bank_revision_id: energy.bank_revision_id, question_count: 112, effective_from: "2026-11-29", approved_on: null };
    const valid = { ...energy, release_id: active.release_id, active_release: active };
    expect(rtnQuestionBankIdentity(valid).editionLabel).toBe("Официальные вопросы с 01.09.2026");
    for (const delta of [
      { release_id: "other" }, { source_revision_id: "other" }, { bank_revision_id: "other" }, { question_count: 113 },
    ]) {
      const info = rtnQuestionBankIdentity({ ...valid, active_release: { ...active, ...delta } });
      expect(info.editionLabel).toBe("Дата официальной редакции не подтверждена");
      expect(info.receivedAt).toBeNull();
      expect(info.audience).toBe("Категория работников этой редакции не подтверждена");
      expect(info.audienceLabel).toBe("Для кого банк");
      expect(info.coverageLabel).toBe("Объём официального банка не подтверждён");
    }
  });

  it("never fabricates an upload date from malformed dates or an unverified acquisition method", () => {
    for (const source_received_at of [null, "not-a-date", "2026-11-30", "2026-02-30T10:00:00Z", "2026-11-30T10:00:00", "0000-01-01T10:00:00Z"]) {
      expect(rtnQuestionBankIdentity({ ...energy, source_received_at }).receivedAt).toBeNull();
    }
    expect(rtnQuestionBankIdentity({ ...energy, source_acquisition_method: "unknown" }).receivedAt).toBeNull();
    expect(rtnQuestionBankIdentity({ ...energy, source_revision_id: null }).receivedAt).toBeNull();
    expect(rtnQuestionBankIdentity({ ...energy, source_acquisition_method: "official_http" }).receivedLabel).toBe("Получен в СИНТАГМУ");
  });

  it("never substitutes a later automatic check for the original upload", () => {
    const checked = { ...energy, last_checked_at: "2027-01-01T10:00:00Z", last_success_at: "2027-01-01T10:00:00Z" };
    expect(rtnQuestionBankIdentity(checked).receivedAt).toBe("30.11.2026, 00:47");
  });

  it("only links to genuine HTTPS official-source hosts without credentials or custom ports", () => {
    expect(rtnQuestionBankOfficialUrl("https://www.gosnadzor.ru/energy/")).toBe("https://www.gosnadzor.ru/energy/");
    expect(rtnQuestionBankOfficialUrl("https://region.gosnadzor.ru/news/")).toBe("https://region.gosnadzor.ru/news/");
    for (const url of ["javascript:alert(1)", "http://www.gosnadzor.ru/", "https://gosnadzor.ru.evil.example/", "https://user:password@gosnadzor.ru/", "https://gosnadzor.ru:8443/", null]) {
      expect(rtnQuestionBankOfficialUrl(url)).toBeNull();
    }
  });
});
