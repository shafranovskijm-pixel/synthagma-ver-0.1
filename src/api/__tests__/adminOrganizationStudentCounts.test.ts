import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
import { fetchAdminOrganizationStudentCounts, adminOrganizationStudentCountLabel } from "../adminOrganizationStudentCounts";

const counts = (active = 0, archived = 0) => ({ data: [{ active_count: active, archived_count: archived, total_count: active + archived }], error: null });
beforeEach(() => { vi.clearAllMocks(); });

describe("admin organization student roster counters", () => {
  it("keeps exact per-organization aggregates beyond the 1000-row profile API limit", async () => {
    mocks.rpc.mockImplementation(async (_name, args) => args.p_organization_id === "large"
      ? counts(1675, 2) : counts(19));
    const result = await fetchAdminOrganizationStudentCounts(["large", "small"]);
    expect(result).toEqual({ counts: { large: { active_count: 1675, archived_count: 2, total_count: 1677 }, small: { active_count: 19, archived_count: 0, total_count: 19 } }, failedOrganizationIds: [] });
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "get_organization_students_counts", { p_organization_id: "large" });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "get_organization_students_counts", { p_organization_id: "small" });
  });

  it("limits 43 independent authorized counts to four in flight and visits each tenant once", async () => {
    let inFlight = 0, peak = 0;
    const waiting: Array<() => void> = [];
    mocks.rpc.mockImplementation((_name, args) => new Promise(resolve => {
      peak = Math.max(peak, ++inFlight);
      waiting.push(() => { inFlight--; resolve(counts(Number(args.p_organization_id.slice(4)))); });
    }));
    const ids = Array.from({ length: 43 }, (_, i) => "org-" + i);
    const pending = fetchAdminOrganizationStudentCounts([...ids, "org-0"]);
    expect(mocks.rpc).toHaveBeenCalledTimes(4);
    for (let batch = 0; batch < 11; batch++) {
      const current = waiting.splice(0);
      current.forEach(release => release());
      await Promise.resolve(); await Promise.resolve();
    }
    const result = await pending;
    expect(peak).toBe(4);
    expect(mocks.rpc).toHaveBeenCalledTimes(43);
    expect(Object.keys(result.counts)).toHaveLength(43);
    expect(result.counts["org-42"].active_count).toBe(42);
    expect(result.failedOrganizationIds).toEqual([]);
  });

  it("keeps confirmed zero and bigint decimal strings separate from unavailable data", async () => {
    mocks.rpc.mockResolvedValueOnce(counts()).mockResolvedValueOnce({ data: [{ active_count: "1675", archived_count: "2", total_count: "1677" }], error: null });
    const result = await fetchAdminOrganizationStudentCounts(["empty", "large"]);
    expect(result.counts.empty.active_count).toBe(0);
    expect(result.counts.large.total_count).toBe(1677);
    expect(result.failedOrganizationIds).toEqual([]);
  });

  it("isolates permission/network failures without converting them to zero or losing successful organizations", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "forbidden" } })
      .mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(counts(2));
    const result = await fetchAdminOrganizationStudentCounts(["forbidden", "offline", "ready"]);
    expect(result.counts).toEqual({ ready: { active_count: 2, archived_count: 0, total_count: 2 } });
    expect(result.failedOrganizationIds).toEqual(["forbidden", "offline"]);
  });

  it.each([
    ["empty response", []], ["missing response", null], ["duplicate rows", [counts().data[0], counts().data[0]]],
    ["missing field", [{ archived_count: 0, total_count: 0 }]],
    ["null", [{ active_count: null, archived_count: 0, total_count: 0 }]],
    ["negative", [{ active_count: -1, archived_count: 0, total_count: -1 }]],
    ["fraction", [{ active_count: 1.5, archived_count: 0, total_count: 1.5 }]],
    ["unsafe integer", [{ active_count: Number.MAX_SAFE_INTEGER + 1, archived_count: 0, total_count: Number.MAX_SAFE_INTEGER + 1 }]],
    ["inconsistent total", [{ active_count: 19, archived_count: 2, total_count: 19 }]],
    ["empty string", [{ active_count: "", archived_count: 0, total_count: 0 }]],
    ["exponent string", [{ active_count: "1e3", archived_count: 0, total_count: 1000 }]],
    ["boolean", [{ active_count: false, archived_count: 0, total_count: 0 }]],
  ])("does not announce malformed %s as a real counter", async (_name, data) => {
    mocks.rpc.mockResolvedValue({ data, error: null });
    expect(await fetchAdminOrganizationStudentCounts(["tenant"])).toEqual({ counts: {}, failedOrganizationIds: ["tenant"] });
  });

  it("does not issue RPCs for an empty organization list", async () => {
    expect(await fetchAdminOrganizationStudentCounts([])).toEqual({ counts: {}, failedOrganizationIds: [] });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("labels active and archived pupils separately, including a confirmed zero", () => {
    expect(adminOrganizationStudentCountLabel({ users_count: 1675, archived_users_count: 2 })).toBe("Ученики: 1675. В архиве: 2.");
    expect(adminOrganizationStudentCountLabel({ users_count: 0, archived_users_count: 2 })).toBe("Ученики: 0. В архиве: 2.");
    expect(adminOrganizationStudentCountLabel({})).toContain("не подтверждено");
  });
});
