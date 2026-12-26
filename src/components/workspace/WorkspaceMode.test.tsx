import { afterEach, expect, it, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { useWorkspaceMode, WorkspaceSwitch } from "./WorkspaceMode";
import { RestoreRadio } from "@/components/radio/RadioPlayerButton";
vi.mock("@/hooks/useRadioPlayer", () => ({ useRadioPlayer: () => { throw Error("No duplicate player"); } }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

function Shell({actor = "a", org = "x", role = "organization"}: { actor?: string; org?:string; role?: "organization" | "student" | "admin" }) {
  const mode = useWorkspaceMode(role, actor, org);
  return <><WorkspaceSwitch mode={mode}/><input aria-label="Правка" defaultValue=""/><output>{mode.modern ? "new" : "old"}</output></>;
}
it("keeps the editor mounted and stores layout separately by signed-in actor, center and role", () => {
  const shell = render(<Shell/>);
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target:{ value:"Без сохранения" }});
  fireEvent.click(screen.getByText("Прежний интерфейс"));
  expect(screen.getByRole("textbox")).toHaveValue("Без сохранения");
  for (const el of [<Shell actor="b"/>, <Shell org="y"/>, <Shell role="student"/>, <Shell role="admin"/>]) {
    shell.rerender(el);
    expect(screen.getByText("new")).toBeTruthy();
  }
  shell.unmount();
  render(<Shell/>);
  expect(screen.getByText("old")).toBeTruthy();
  fireEvent.click(screen.getByText("Новый интерфейс"));
  expect(screen.getByText("new")).toBeTruthy();
});
it("never saves an unresolved identity, allows switching if persistence is unavailable", () => {
  const shell = render(<Shell org=""/>);
  expect(screen.queryByRole("button")).toBeNull();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {throw Error("disabled");});
  shell.rerender(<Shell/>);
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByText("old")).toBeTruthy();
});
it("lets users bring back a hidden radio from the menu without starting playback", () => {
  localStorage.setItem("radio.userHidden","1");
  render(<RestoreRadio/>);
  fireEvent.click(screen.getByText("Показать радио"));
  expect(localStorage.getItem("radio.userHidden")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});
