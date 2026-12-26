import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { JourneyPricing } from "./JourneyPricing";

afterEach(cleanup);

async function openCalculator() {
  render(<JourneyPricing />);
  const summary = screen.getByText("Подобрать тариф по нагрузке");
  fireEvent.click(summary);
  await screen.findByText("По вашим условиям");
  return summary;
}

function setCount(name: string, value: string) {
  fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value } });
}

function chooseFeature(label: string) {
  const option = screen.getByRole("option", { name: label }) as HTMLOptionElement;
  fireEvent.change(screen.getByRole("combobox"), { target: { value: option.value } });
}

function expectMatch(id: string) {
  expect(screen.getByText("По вашим условиям").closest("article")).toHaveAttribute("id", `plan-${id}`);
  expect(screen.getByRole("link", { name: "К тарифу ↓" })).toHaveAttribute("href", `#plan-${id}`);
}

describe("JourneyPricing", () => {
  it("does not present an example as a recommendation until the visitor opens the calculator", async () => {
    render(<JourneyPricing />);
    const summary = screen.getByText("Подобрать тариф по нагрузке");
    expect(screen.queryByText("По вашим условиям")).toBeNull();
    fireEvent.click(summary);
    await screen.findByText("По вашим условиям");
    expectMatch("standard");
    expect(screen.getByRole("status")).toHaveTextContent("лимит завершений в месяц — 60");
    fireEvent.click(summary);
    await waitFor(() => expect(screen.queryByText("По вашим условиям")).toBeNull());
  });

  it("treats assigned learners, course count and completions as independent inclusive limits", async () => {
    await openCalculator();
    setCount("Курсов в кабинете", "15");
    setCount("Слушателей в месяц", "100");
    setCount("Завершений в месяц", "60");
    expectMatch("start");
    setCount("Слушателей в месяц", "101");
    expectMatch("standard");
    expect(screen.getByRole("status")).toHaveTextContent("лимит слушателей в месяц — 100");
    setCount("Курсов в кабинете", "31");
    expectMatch("professional");
    expect(screen.getByRole("status")).toHaveTextContent("лимит курсов — 30");
    setCount("Курсов в кабинете", "30");
    setCount("Слушателей в месяц", "200");
    setCount("Завершений в месяц", "100");
    expectMatch("standard");
    setCount("Завершений в месяц", "9999999");
    expectMatch("professional");
  });

  it("uses the cheapest plan with the requested capability and resets the complete form", async () => {
    await openCalculator();
    setCount("Курсов в кабинете", "3");
    setCount("Слушателей в месяц", "10");
    setCount("Завершений в месяц", "10");
    expectMatch("free");
    chooseFeature("Email-рассылки");
    expectMatch("start");
    chooseFeature("CRM и продажи");
    expectMatch("standard");
    chooseFeature("Вебинары");
    expectMatch("professional");
    expect(screen.getByRole("status")).toHaveTextContent("нет выбранной функции");
    fireEvent.click(screen.getByRole("button", { name: "Вернуть пример" }));
    expectMatch("standard");
    expect(screen.getByRole("combobox")).toHaveDisplayValue("Только обучение");
    expect(screen.getByRole("spinbutton", { name: "Завершений в месяц" })).toHaveValue(70);
  });

  it("removes a stale recommendation and link when the quantity is invalid", async () => {
    await openCalculator();
    for (const invalid of ["", "-1", "2.5", "10000000"]) {
      setCount("Курсов в кабинете", invalid);
      expect(screen.queryByText("По вашим условиям")).toBeNull();
      expect(screen.queryByRole("link", { name: "К тарифу ↓" })).toBeNull();
      expect(screen.getByRole("status")).toHaveTextContent("Укажите целые числа");
    }
    setCount("Курсов в кабинете", "0");
    expectMatch("standard");
  });

  it("shows the full discounted year while preserving monthly quotas and the registration plan", async () => {
    await openCalculator();
    setCount("Завершений в месяц", "60");
    const annual = screen.getByRole("button", { name: /За год/ });
    fireEvent.click(annual);
    expect(annual).toHaveAttribute("aria-pressed", "true");
    expectMatch("start");
    expect(screen.getByRole("status")).toHaveTextContent("45 798 ₽ в год");
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(4);
    const ids = ["free", "start", "standard", "professional"];
    const totals = ["0 ₽", "45 798 ₽", "71 298 ₽", "173 298 ₽"];
    cards.forEach((card, i) => {
      expect(within(card).getByText(totals[i])).toBeVisible();
      expect(within(card).getByRole("link")).toHaveAttribute("href", `/register-organization?plan=${ids[i]}`);
    });
    setCount("Завершений в месяц", "61");
    expectMatch("standard");
    fireEvent.click(screen.getByRole("button", { name: "За месяц" }));
    expect(screen.getByRole("status")).toHaveTextContent("6 990 ₽ в месяц");
  });

  it("keeps personal file counts separate from disk space and paid extras", () => {
    render(<JourneyPricing />);
    fireEvent.click(screen.getByText("Сравнить возможности всех тарифов"));
    const rowValues = (name: string) => {
      const row = screen.getByRole("rowheader", { name }).closest("tr")!;
      return within(row).getAllByRole("cell").map((cell) => cell.textContent);
    };
    expect(rowValues("Личные дела")).toEqual(Array(4).fill("Без лимита"));
    expect(rowValues("Хранилище файлов")).toEqual(["100 МБ", "3 ГБ", "10 ГБ", "Без лимита"]);
    expect(rowValues("Завершения / мес.")).toEqual(["10", "60", "100", "Без лимита"]);
    expect(rowValues("3D-тренажёры")).toEqual(["—", "—", "—", "За доплату"]);
    fireEvent.click(screen.getByText("Как получить предложение для руководителя?"));
    expect(screen.getByRole("link", { name: "коммерческое предложение" })).toHaveAttribute("href", "/proposal/platform");
  });
});
