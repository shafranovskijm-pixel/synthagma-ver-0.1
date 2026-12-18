import { useEffect } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import PublicCourseOffer from "../PublicCourseOffer";

const { rpc, from, invoke } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from, functions: { invoke } } }));

const path = "/o/test-center/kp";
const courses = [
  { id: "6405257a-ba98-4cc9-8cea-19064fa0ad92", title: "Метрология", duration: "16 ч", description: null, price: 0 },
  { id: "9a03b66e-51d6-4a24-96a3-26c66181a530", title: "Аудит", duration: null, description: "Практикум", price: 9999 },
];
const offer = { public_slug: "test-center", name: "Учебный центр", logo_url: null, revision: 3, courses };
const customer = { name: "Анна", email: "buyer@example.org", people: 12 };

function LocationProbe({ history }: { history: string[] }) {
  const { pathname, search, hash } = useLocation();
  useEffect(() => { history.push(pathname + search + hash); }, [pathname, search, hash, history]);
  return null;
}

function open() {
  const history: string[] = [];
  render(<HelmetProvider><MemoryRouter initialEntries={[path]}>
    <LocationProbe history={history} />
    <Routes><Route path="/o/:slug/kp" element={<PublicCourseOffer />} /></Routes>
  </MemoryRouter></HelmetProvider>);
  return history;
}

async function startQuote() {
  rpc.mockResolvedValueOnce({ data: offer, error: null });
  const history = open();
  const buttons = await screen.findAllByRole("button", { name: /Запросить стоимость/ });
  fireEvent.click(buttons[1]);
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(courses[1].title);
  const form = within(dialog);
  fireEvent.change(form.getByLabelText(/Ваше имя/), { target: { value: customer.name } });
  fireEvent.change(form.getByLabelText(/Электронная почта/), { target: { value: customer.email } });
  fireEvent.change(form.getByLabelText(/Количество слушателей/), { target: { value: String(customer.people) } });
  const consent = form.getByRole("checkbox");
  const submit = () => fireEvent.click(form.getByRole("button", { name: /Отправить запрос/ }));
  return { history, form, consent, submit };
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("shows the selected programs in order with quote buttons and no price or catalog links", async () => {
  rpc.mockResolvedValueOnce({ data: offer, error: null });
  open();
  const cards = await screen.findAllByRole("heading", { level: 3 });
  expect(cards.map(c => c.textContent)).toEqual(courses.map(c => c.title));
  expect(screen.getAllByRole("button", { name: /Запросить стоимость/ })).toHaveLength(2);
  expect(document.body).not.toHaveTextContent(/Бесплатно|₽|9\s?999/);
  expect(document.querySelector('a[href^="/course/"], a[href^="/c/"], a[href="/o/test-center"]')).toBeNull();
  expect(rpc).toHaveBeenCalledExactlyOnceWith("public_course_offer", { p_slug: offer.public_slug });
  expect(from).not.toHaveBeenCalled();
});

it("requires consent and submits to the selected program and revision without enrollment or contact data in the URL", async () => {
  const { history, consent, submit } = await startQuote();
  expect(consent).not.toBeChecked();
  submit();
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(consent);
  rpc.mockResolvedValueOnce({ data: true, error: null });
  submit();
  expect(await screen.findByText("Запрос отправлен")).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenNthCalledWith(2, "submit_course_quote", {
    p_slug: offer.public_slug, p_course: courses[1].id, p_revision: offer.revision,
    p_name: customer.name, p_email: customer.email, p_people: customer.people,
    p_consent: true, p_request_id: expect.stringMatching(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i),
  });
  expect(history).toEqual([path]);
  expect(invoke).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it("waits for confirmation and retries an unchanged request with the same ID after an ambiguous failure", async () => {
  const { form, consent, submit } = await startQuote();
  fireEvent.click(consent);
  rpc.mockResolvedValueOnce({ data: null, error: { message: "private database details" } })
    .mockResolvedValueOnce({ data: true, error: null });
  submit();
  expect(await form.findByRole("alert")).toBeVisible();
  expect(screen.queryByText(/Запрос отправлен|private database details/)).toBeNull();
  submit();
  expect(await screen.findByText("Запрос отправлен")).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(rpc.mock.calls[2]).toEqual(rpc.mock.calls[1]);
});

it("does not treat a negative response as success", async () => {
  const { form, consent, submit } = await startQuote();
  fireEvent.click(consent);
  rpc.mockResolvedValueOnce({ data: false, error: null });
  submit();
  expect(await form.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Запрос отправлен")).toBeNull();
});

it("never falls back to the entire catalog for an unpublished offer", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: null });
  open();
  expect(await screen.findByText("Предложение недоступно")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Запросить стоимость/ })).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it.each([
  { data: null, error: { message: "private database details" } },
  { data: { ...offer, public_slug: "other-center" }, error: null },
  { data: { ...offer, courses: [courses[0], courses[0]] }, error: null },
])("rejects invalid responses and allows safe reload", async failure => {
  rpc.mockResolvedValueOnce(failure).mockResolvedValueOnce({ data: offer, error: null });
  open();
  expect(await screen.findByText("Не удалось загрузить предложение")).toBeVisible();
  expect(screen.queryByText(/private database details|Метрология/)).toBeNull();
  expect(screen.queryByRole("button", { name: /Запросить стоимость/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Попробовать снова" }));
  await waitFor(() => expect(screen.getAllByRole("button", { name: /Запросить стоимость/ })).toHaveLength(2));
});
