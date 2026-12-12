import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Drill } from "@/components/course-learning/PracticeWorkbook";
import type { Workbook } from "../practiceWorkbook";
import type { PracticeSyncScope } from "../usePracticeSync";

// The initial read is deliberately held until the learner interacts.
const m = vi.hoisted(() => ({
  session: vi.fn(), user: vi.fn(), enrollment: vi.fn(), from: vi.fn(),
  bucket: vi.fn(), download: vi.fn(), upload: vi.fn(), list: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: {getSession:m.session, getUser:m.user}, from:m.from, storage:{from:m.bucket} },
}));
const scope: PracticeSyncScope = {
  userId: "11111111-1111-4111-8111-111111111111", organizationId: "22222222-2222-4222-8222-222222222222",
  courseId: "33333333-3333-4333-8333-333333333333", enrollmentId: "44444444-4444-4444-8444-444444444444",
  epoch: "3", sha256: "a".repeat(64),
};
const key = "practice-navigation-test";
const book: Workbook = {schema:1, revision:"test", code:"Б.2.1", source:"", observedAt:"2026-12-12", reviewDue:"2098-12-12",
  expires:"2099-01-01T00:00:00Z", addedChecks:[8], total:8,
  cards:Array.from({length:8},(_,i)=>({number:i+1, prompt:"Учебная карточка " + (i+1), page:1,
    context:null, choices:["Ответ А","Ответ Б"], solution:[1], why:"Проверка", sources:[]})) };
const cloud = (position=5,stamp=100) => ({ v:1, current:[stamp,"1234567890abcdef",position],
  results:{3:[stamp,"1234567890abcdef",true]},saved:{4:[stamp,"1234567890abcdef",true]} });
const obj = (x:unknown) => {
  const body = JSON.stringify(x);
  return {data:{size:body.length,text:async()=>body},error:null};
};
const button=(name:string|RegExp)=>screen.getByRole("button",{name});
const click=(name:string|RegExp)=>fireEvent.click(button(name));
const first=async (current=8) => {
  localStorage.setItem(key,JSON.stringify({current,results:{},saved:[]}));
  let deliver:(o:ReturnType<typeof obj>)=>void = ()=>{throw Error("no download")};
  m.download.mockReturnValueOnce(new Promise(resolve=>{deliver=resolve}));
  const view=render(<Drill book={book} sync={scope} storageKey={key}/>);
  await waitFor(()=>expect(m.download).toHaveBeenCalledTimes(1));
  expect(screen.getByText(/Синхронизация отметок/)).toBeInTheDocument();
  return {view,finish:async(mark=cloud())=>{
    await act(async()=>{deliver(obj(mark))});
    expect(await screen.findByText(/Отметки сохранены в кабинете/)).toBeInTheDocument();
  }};
};
const secondTab=async(position=6)=>{
  const marks=cloud(position,Date.now()+1);
  const newValue=JSON.stringify({current:position,results:{3:true},saved:[4],_marks:marks});
  await act(async()=>{
    localStorage.setItem(key,newValue);
    window.dispatchEvent(new StorageEvent("storage",{key,newValue}));
  });
};
beforeEach(()=>{
  vi.resetAllMocks();
  m.session.mockResolvedValue({data:{session:{user:{id:scope.userId},access_token:"test-session"}},error:null});
  m.user.mockResolvedValue({data:{user:{id:scope.userId}},error:null});
  m.from.mockReturnValue({select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    setHeader:vi.fn().mockReturnThis(),maybeSingle:m.enrollment});
  m.enrollment.mockResolvedValue({data:{id:scope.enrollmentId,user_id:scope.userId,course_id:scope.courseId,
      courses:{organization_id:scope.organizationId},status:"active",expires_at:null,learning_progress_epoch:3},error:null});
  m.list.mockResolvedValue({data:[],error:null});
  m.bucket.mockReturnValue({download:m.download,upload:m.upload,list:m.list});
  m.download.mockResolvedValue(obj(cloud()));
  m.upload.mockResolvedValue({error:null});
});
afterEach(async()=>{
  cleanup();
  await act(async()=>{await Promise.resolve()});
  localStorage.clear();
  vi.restoreAllMocks();
});
it("opening all 8 during delayed hydration stays open, retains query and filter", async()=>{
  const {finish}=await first();
  click("Все вопросы · 8");
  click(/Добавлена проверка/);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"8"}});
  await finish();
  expect(button("К вопросу")).toBeEnabled();
  expect(button(/Добавлена проверка/)).toHaveAttribute("aria-pressed","true");
  expect(screen.getByRole("searchbox")).toHaveValue("8");
  expect(button(/^№ 8 /)).toBeVisible();
});
it("a pending radio survives both delayed hydration and the other tab's position", async()=>{
  const {finish}=await first();
  fireEvent.click(screen.getByRole("radio",{name:"Ответ Б"}));
  await finish();
  await secondTab();
  expect(screen.getByText("Вопрос № 8")).toBeVisible();
  expect(screen.getByRole("radio",{name:"Ответ Б"})).toBeChecked();
  click("Проверить ответ");
  expect(screen.getByRole("heading",{name:"Верно"})).toBeVisible();
  expect(JSON.parse(localStorage.getItem(key)!).results).toEqual({3:true,8:true});
});
it("pending position must not scroll an open 8-item list back to the top", async()=>{
  const {finish}=await first();
  click("Все вопросы · 8");
  const pane=screen.getByRole("searchbox").closest(".overflow-y-auto") as HTMLElement;
  expect(pane).toBeTruthy();
  pane.scrollTop=5028;
  await finish();
  expect(pane.scrollTop).toBe(5028);
});
it("explicitly picking the currently visible card from a filtered list should survive a slow read", async()=>{
  const {finish}=await first();
  click("Все вопросы · 8"); click(/Добавлена проверка/); click(/^№ 8 /);
  expect(screen.getByText("Вопрос № 8 · Добавлена проверка")).toBeVisible();
  await finish();
  expect(screen.getByText(/^Вопрос № /).textContent).toBe("Вопрос № 8 · Добавлена проверка");
});
it("remote tab must not replace the card deliberately chosen in this tab before selecting an answer",async()=>{
  const {finish}=await first(1);
  await finish();
  click("Все вопросы · 8"); click(/Добавлена проверка/); click(/^№ 8 /);
  expect(screen.getByText("Вопрос № 8 · Добавлена проверка")).toBeVisible();
  await secondTab();
  expect(screen.getByText(/^Вопрос № /).textContent).toBe("Вопрос № 8 · Добавлена проверка");
});
it("absent local intent the first remote position is still restored",async()=>{
  const {finish}=await first();
  await finish();
  expect(screen.getByText("Вопрос № 5")).toBeVisible();
  expect(m.upload).not.toHaveBeenCalled();
});
it("a same-card explicit selection persists past hydration, closing and offline reopening",async()=>{
  const {finish,view}=await first();
  click("Все вопросы · 8"); click(/Добавлена проверка/); click(/^№ 8 /);
  await finish();
  view.unmount();
  render(<Drill book={book} storageKey={key}/>);
  expect(screen.getByText(/^Вопрос № /).textContent).toBe("Вопрос № 8");
});
it("pending same-card choice survives picking the identical question from the list, then explicit retry still resets",async()=>{
  const {finish}=await first();
  fireEvent.click(screen.getByRole("radio",{name:"Ответ Б"}));
  click("Все вопросы · 8"); click(/Добавлена проверка/);
  await finish();
  click(/^№ 8 /);
  expect(screen.getByRole("radio",{name:"Ответ Б"})).toBeChecked();
  expect(localStorage.getItem(key)).not.toMatch(/Ответ Б|selected|solution/);
  click("Проверить ответ");
  expect(screen.getByRole("heading",{name:"Верно"})).toBeVisible();
  click("Ещё раз");
  expect(screen.getByRole("radio",{name:"Ответ Б"})).not.toBeChecked();
  expect(button("Проверить ответ")).toBeDisabled();
});
it("merges bookmarks without moving the question the learner just bookmarked",async()=>{
  const {finish}=await first();
  click("В закладки");
  await finish();
  expect(screen.getByText("Вопрос № 8")).toBeVisible();
  expect(button("В закладках")).toHaveAttribute("aria-pressed","true");
  click("Все вопросы · 8");
  expect(button("Закладки · 2")).toBeVisible();
});
it("does not advertise a filter for a non-matching card and shows the previous result on return",async()=>{
  const {finish}=await first();
  await finish();
  click("Все вопросы · 8"); click(/Добавлена проверка/); click("К вопросу");
  expect(screen.getByText("Вопрос № 5")).toBeVisible();
  click("Все вопросы · 8"); click("Все"); click(/^№ 3 /);
  expect(screen.getByText("Ранее верно")).toBeVisible();
  expect(button("Проверить ответ")).toBeDisabled();
});
