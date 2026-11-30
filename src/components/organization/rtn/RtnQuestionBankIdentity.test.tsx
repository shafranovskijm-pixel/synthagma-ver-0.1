import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RtnQuestionBankIdentity } from "./RtnQuestionBankIdentity";

afterEach(cleanup);

const bank = {
  code: "ENERGY-I-AUTHORIAL-CORE",
  source_id: "69bb9b88-ac67-408f-9977-53a92afed950",
  source_revision_id: "9ece8edd-746e-4216-86a3-1c87f6d6f9fd",
  approved_on: null,
  source_acquisition_method: "admin_upload" as const,
  source_received_at: "2026-11-29T14:04:00Z",
  bank_revision_id: "a8fb6e5d-b58e-4016-88c1-89c535c67a04",
  question_count: 112,
  coverage: { kind: "module", question_count: 112, source_question_count: 569 },
};

describe("visible course question-bank passport", () => {
  it("puts the official edition, upload, audience and partial coverage in one accessible block", () => {
    const input = Object.freeze({ ...bank, coverage: Object.freeze({ ...bank.coverage }) });
    const before = JSON.stringify(input);
    render(<RtnQuestionBankIdentity bank={input} officialUrl="https://www.gosnadzor.ru/energy/" />);
    const region = screen.getByRole("region", { name: "Банк вопросов курса" });
    expect(region).toHaveTextContent("Банк вопросов Ростехнадзора");
    expect(region).toHaveTextContent("Раздел I · Энергонадзор");
    expect(region).toHaveTextContent("Официальные вопросы с 01.09.2026");
    expect(region).toHaveTextContent("Вопросы утверждены 10.08.2026");
    expect(region).toHaveTextContent("Загружен в СИНТАГМУ");
    expect(region).toHaveTextContent("29.11.2026, 17:04 МСК");
    expect(region).toHaveTextContent("Категории работников");
    expect(region).toHaveTextContent("Работники электросетевых и обслуживающих организаций");
    expect(region).toHaveTextContent("112 из 569");
    expect(region).not.toHaveTextContent(bank.source_revision_id);
    expect(screen.getByRole("link", { name: "Официальный источник банка" })).toHaveAttribute("href", "https://www.gosnadzor.ru/energy/");
    expect(JSON.stringify(input)).toBe(before);
  });

  it("keeps uncertainty visible and suppresses an unsafe source link", () => {
    render(<RtnQuestionBankIdentity bank={{ ...bank, code: "UNCONFIRMED", source_received_at: null, coverage: undefined }} officialUrl="https://gosnadzor.ru.evil.example/" />);
    const region = screen.getByRole("region", { name: "Банк вопросов курса" });
    expect(region).toHaveTextContent("Дата официальной редакции не подтверждена");
    expect(region).toHaveTextContent("Дата загрузки не подтверждена");
    expect(region).toHaveTextContent("Категория работников не подтверждена");
    expect(region).toHaveTextContent("Объём официального банка не подтверждён");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
