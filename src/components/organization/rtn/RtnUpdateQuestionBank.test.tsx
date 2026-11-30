import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { RtnUpdateEvent } from "@/types/rtn-updates";
import { RtnUpdateQuestionBank } from "./RtnUpdateQuestionBank";

afterEach(cleanup);

const bank = {
  id: "a53c64a9-ba97-4096-aa56-c7dc9ad00151",
  source_id: "69bb9b88-ac67-408f-9977-53a92afed950",
  code: "ENERGY-I-AUTHORIAL-CORE",
};
const event: RtnUpdateEvent = {
  id: "073b5bea-8182-46dd-8bc7-3400f6b6999c", sequence: 2,
  kind: "bank_release", topic: "energy_supervision_knowledge_check", previous_event_id: null,
  bank_id: bank.id, source_revision_id: "9ece8edd-746e-4216-86a3-1c87f6d6f9fd",
  release_id: "bded74f0-c46f-43c2-afaa-afeb61906cef",
  canonical_url: "https://www.gosnadzor.ru/upload/energy.xlsx",
  title: "Учебная редакция для подготовки: ENERGY-I-AUTHORIAL-CORE", source_excerpt: "", own_summary: "",
  published_at: "2026-11-22T08:00:00Z", effective_from: "2026-11-22",
  observed_at: "2026-11-29T17:00:00Z", historical: false, notifiable: false,
};
const block = () => screen.getByRole("group", { name: "Банк вопросов изменения" });

describe("question-bank edition in the update feed", () => {
  it("shows the event original's official September edition even when today's bank has another release, source and pending original", () => {
    const today = {
      ...bank, source_revision_id: "385a697d-d400-43ee-82bd-6f2dff1d6c25",
      pending_source_revision_id: "4ca63aba-638f-4e09-8cc0-e99c311f2976",
      source_received_at: "2027-01-01T11:00:00Z", approved_on: "2027-01-01",
      effective_from: "2027-01-01", release_id: "4adf66fc-844d-445d-bd41-963f48c69b7c",
    };
    render(<RtnUpdateQuestionBank event={event} bank={today} />);
    expect(block()).toHaveTextContent("Раздел I · Энергонадзор");
    expect(block()).toHaveTextContent("Официальные вопросы с 01.09.2026");
    expect(block()).toHaveTextContent("Вопросы утверждены 10.08.2026");
    expect(block()).not.toHaveTextContent("2027");
    expect(block()).not.toHaveTextContent("22.11.2026");
    expect(block()).not.toHaveTextContent("Работники");
    expect(block()).not.toHaveTextContent("Загружен");
  });

  it("shows the same official source date for a source-change event without a learning-release date", () => {
    render(<RtnUpdateQuestionBank event={{ ...event, kind: "source_change", release_id: null, published_at: null, effective_from: null }} bank={bank} />);
    expect(block()).toHaveTextContent("Официальные вопросы с 01.09.2026");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps B.1.1 approval separate from the energy bank's September 2026 edition", () => {
    render(<RtnUpdateQuestionBank event={{ ...event, kind: "source_change", release_id: null, published_at: null, effective_from: null, source_revision_id: "6cf84a8d-f38a-458a-9ac2-de6a15845dd3" }} bank={{ ...bank, code: "B.1.1", source_id: "b13b7a50-ed1b-41bd-aab7-a017e1869e6d" }} />);
    expect(block()).toHaveTextContent("Б.1.1 · Химически опасные производственные объекты");
    expect(block()).toHaveTextContent("Вопросы утверждены 01.08.2024");
    expect(block()).not.toHaveTextContent("01.09.2026");
  });

  it("does not turn A.1's catalogue heading into a confirmed approval or application date", () => {
    render(<RtnUpdateQuestionBank event={{ ...event, source_revision_id: "31f41b6d-b527-44a7-8a29-8d6f76ddde9b" }} bank={{ ...bank, code: "A.1-COMPREHENSIVE", source_id: "c8b8b3b6-39d7-430b-b198-b5073b0741b2" }} />);
    expect(block()).toHaveTextContent("А.1 · Основы промышленной безопасности");
    expect(block()).toHaveTextContent("Дата официальной редакции не подтверждена");
    expect(block()).not.toHaveTextContent("01.09.2024");
    expect(block()).not.toHaveTextContent("01.09.2026");
  });

  it("does not give an unknown future original today's official date or categories", () => {
    render(<RtnUpdateQuestionBank event={{ ...event, source_revision_id: "385a697d-d400-43ee-82bd-6f2dff1d6c25" }} bank={bank} />);
    expect(block()).toHaveTextContent("Дата официальной редакции не подтверждена");
    expect(block()).not.toHaveTextContent("01.09.2026");
    expect(block()).not.toHaveTextContent("Работники");
  });

  it("keeps a missing bank reference neutral instead of guessing from the event title or URL", () => {
    render(<RtnUpdateQuestionBank event={event} />);
    expect(block()).toHaveTextContent("Банк вопросов Ростехнадзора");
    expect(block()).toHaveTextContent("Дата официальной редакции не подтверждена");
    expect(block()).not.toHaveTextContent("Раздел I");
    expect(block()).not.toHaveTextContent("01.09.2026");
  });

  it("rejects a different bank ID and an unrecognized source ID", () => {
    const { rerender } = render(<RtnUpdateQuestionBank event={event} bank={{ ...bank, id: "de6c0858-df47-4563-b3c8-ae9ab6e23c70" }} />);
    expect(block()).toHaveTextContent("Дата официальной редакции не подтверждена");
    expect(block()).not.toHaveTextContent("Раздел I");
    rerender(<RtnUpdateQuestionBank event={event} bank={{ ...bank, source_id: "42d9e336-d5a1-4d60-aa61-9f19330ace80" }} />);
    expect(block()).toHaveTextContent("Дата официальной редакции не подтверждена");
    expect(block()).not.toHaveTextContent("01.09.2026");
  });

  it("does not present ordinary news as an update of a test-question bank", () => {
    const { container } = render(<RtnUpdateQuestionBank event={{ ...event, kind: "news", bank_id: null, source_revision_id: null, release_id: null, effective_from: null }} bank={bank} />);
    expect(container).toBeEmptyDOMElement();
  });
});
