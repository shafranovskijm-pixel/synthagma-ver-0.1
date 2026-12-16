import { beforeEach, afterEach, vi, expect, it } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import JoinByLink from "../JoinByLink";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), register: vi.fn(), signIn: vi.fn(), warning: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({useAuth: () => ({user: null, loading: false})}));
vi.mock("@/utils/safeInvoke", () => ({safeInvoke: mocks.register}));
vi.mock("@/components/ui/SigmaLogo", () => ({SigmaLogo: () => null}));
vi.mock("sonner", () => ({toast: {warning: mocks.warning, success: vi.fn(), error: vi.fn()}}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {
  rpc: mocks.rpc,
  auth: {signInWithPassword: mocks.signIn},
  from: () => ({select: () => ({eq: () => ({single: async () => ({data: {name:"Учебный пример"}})})})}),
}}));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.rpc.mockResolvedValueOnce({data: [{id:"link",token:"token",organization_id:"org"}]})
    .mockResolvedValue({data:{automatic:true,changedAt:"now"}});
  mocks.register.mockResolvedValue({data:{success:true,user_id:"alice",is_existing:false}});
  mocks.signIn.mockResolvedValue({data:{user:{id:"alice"}}});
});
afterEach(cleanup);

async function submit(optIn: boolean) {
  const view = render(<MemoryRouter initialEntries={["/join/token"]}><Routes>
    <Route path="/join/:token" element={<JoinByLink/>}/>
    <Route path="/student" element={<span>Кабинет открыт</span>}/>
  </Routes></MemoryRouter>);
  const box = await screen.findByRole("checkbox", {name:/Обновлять все мои курсы автоматически/});
  expect(box).not.toBeChecked();
  for(const [field,value] of Object.entries({name:"Пример",email:"alice@example.invalid",password:"test-example",confirmPassword:"test-example"})){
    fireEvent.change(view.container.querySelector("#"+field)!,{target:{value}});
  }
  if(optIn) fireEvent.click(box);
  fireEvent.submit(view.container.querySelector("form")!);
  expect(await screen.findByText("Кабинет открыт")).toBeInTheDocument();
  expect(mocks.register).toHaveBeenCalledOnce();
  expect(mocks.signIn).toHaveBeenCalledOnce();
}
it("по умолчанию регистрирует без автообновления",async () => {
  await submit(false);
  expect(mocks.rpc).toHaveBeenCalledOnce();
  expect(mocks.warning).not.toHaveBeenCalled();
});
it("сохраняет согласие после успешного входа нового слушателя",async () => {
  await submit(true);
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.rpc.mock.invocationCallOrder[1]).toBeGreaterThan(mocks.signIn.mock.invocationCallOrder[0]);
  expect(mocks.rpc).toHaveBeenLastCalledWith("set_student_course_updates",{
    p_actor:"alice",p_origin:"registration",p_automatic:true,p_expected:null,
  });
  expect(mocks.warning).not.toHaveBeenCalled();
});
it("не меняет выбор существующего аккаунта",async () => {
  mocks.register.mockResolvedValue({data:{success:true,user_id:"alice",is_existing:true}});
  await submit(true);
  expect(mocks.rpc).toHaveBeenCalledOnce();
  expect(mocks.warning).toHaveBeenCalledOnce();
});
it("при недоступности настроек сообщает об этом и завершает регистрацию",async () => {
  mocks.rpc.mockResolvedValue({data:null,error:new Error("offline")});
  await submit(true);
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.warning).toHaveBeenCalledWith("Автообновление не подтверждено",expect.anything());
});
