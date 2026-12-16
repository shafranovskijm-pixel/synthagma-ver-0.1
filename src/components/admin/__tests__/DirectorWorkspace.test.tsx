import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isDirectorTab, useDirectorWorkspace, validWorkspace } from "../director/directorWorkspace";

const { read } = vi.hoisted(() => ({read:vi.fn()}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {rpc: () => ({abortSignal: read})},
}));

const asOf = "2025-01-01T00:00:00.000Z";
const data = {
  asOf, metrics: {organizations:2, profiles:3, day:0, week:1, recent:0},
  report: {asOf, goal:"Пример", tasks:[], roles:{"00":{}}, short:[], long:[], focus:[], priorities:[], log:[]},
};

describe("Director access", () => {
  beforeEach(() => read.mockReset());
  it("keeps a measured zero, rejects missing totals and invalid routes", () => {
    expect(validWorkspace(data)).toBe(true);
    expect(validWorkspace({...data,metrics:{...data.metrics,profiles:null}})).toBe(false);
    expect(isDirectorTab("activity")).toBe(true);
    for (const key of ["sales","users","constructor","__proto__"]) expect(isDirectorTab(key)).toBe(false);
  });
  it("does not request a report before staff permission is confirmed", () => {
    const {result} = renderHook(() => useDirectorWorkspace(undefined));
    expect(read).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
  });
  it("discards a late report from a different account", async () => {
    let finish!: (v: unknown) => void;
    read.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}))
      .mockResolvedValueOnce({data:null,error:null});
    const {result,rerender} = renderHook((id:string) => useDirectorWorkspace(id),{initialProps:"first"});
    rerender("second");
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => finish({data,error:null}));
    expect(result.current.data).toBeNull();
    expect(result.current.failed).toBe(false);
  });
  it("removes a report when a new permission check fails and supports retry", async () => {
    read.mockResolvedValueOnce({data,error:null}).mockResolvedValueOnce({data,error:{code:"denied"}})
      .mockResolvedValueOnce({data:null,error:null});
    const {result} = renderHook(() => useDirectorWorkspace("first"));
    await waitFor(() => expect(result.current.data).toEqual(data));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.data).toBeNull();
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.failed).toBe(false));
    expect(result.current.data).toBeNull();
  });
});
