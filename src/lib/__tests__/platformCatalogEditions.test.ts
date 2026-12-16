import { beforeEach, describe, expect, it, vi } from "vitest";
import { MARKETPLACE_ORG_ID as owner } from "@/constants/marketplace";
import { currentCatalogEditions } from "../platformCatalogEditions";

const { from, read } = vi.hoisted(() => ({ from: vi.fn(), read: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const id = (n: number) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const listing = (n: number) => ({
  id: id(n + 100), course_id: id(n), organization_id: owner, is_active: true, is_validated: true,
});
const after = (n: number) => ({
  version: 1, previous_course_id: id(n), previous_marketplace_id: listing(n).id,
});
const original = { id: id(1), title: "Одинаковое название" };
const second = { id: id(2), platform_edition: after(1) };
const third = { id: id(3), landing_content: { platform_edition: after(2) } };
const unrelated = { ...original, id: id(4) };
const rows = [third, unrelated, original, second];

beforeEach(() => {
  vi.resetAllMocks();
  from.mockReturnValue({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: read });
});

describe("platform course catalogue editions", () => {
  it("keeps client copies and unlinked sources untouched without a marketplace request", async () => {
    expect(await currentCatalogEditions(id(95), rows)).toBe(rows);
    expect(await currentCatalogEditions(owner, [original, unrelated])).toEqual([original, unrelated]);
    expect(from).not.toHaveBeenCalled();
  });

  it.each([1, 2, 3])("resolves only edition %i when RLS hides the rest of the chain", async n => {
    read.mockResolvedValue({ data: [listing(n)], error: null });
    const result = await currentCatalogEditions(owner, rows);
    expect(result).toEqual(rows.filter(row => row.id === id(n) || row === unrelated));
    expect(from).toHaveBeenCalledWith("marketplace_courses");
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("course_id", expect.arrayContaining([id(1), id(2), id(3)]));
    expect(read.mock.calls[0][1]).toHaveLength(3);
  });

  it("ignores unvalidated, inactive and cross-tenant listings", async () => {
    read.mockResolvedValue({ data: [
      { ...listing(1), is_active: false }, { ...listing(2), is_validated: false },
      { ...listing(3), organization_id: id(95) },
    ] });
    expect(await currentCatalogEditions(owner, rows)).toEqual([unrelated]);
  });

  it("does not double-list even if old and new are both active", async () => {
    read.mockResolvedValue({ data: [listing(3), listing(2)] });
    expect(await currentCatalogEditions(owner, rows)).toEqual([unrelated, second]);
  });

  it("preserves original courses on query errors and thrown network errors", async () => {
    read.mockResolvedValueOnce({ error: { message: "offline" }, data: null }).mockRejectedValueOnce(new Error("offline"));
    expect(await currentCatalogEditions(owner, rows)).toEqual([unrelated, original]);
    expect(await currentCatalogEditions(owner, rows)).toEqual([unrelated, original]);
  });

  it("does not select a cyclic chain or use an invalid marker to hide an unrelated course", async () => {
    const cycle = { ...original, platform_edition: after(3) };
    const bad = { id: id(5), platform_edition: { ...after(4), previous_marketplace_id: "invalid" } };
    read.mockResolvedValue({ data: [listing(3), listing(5)] });
    expect(await currentCatalogEditions(owner, [cycle, second, third, bad, unrelated])).toEqual([unrelated]);
  });

  it("does not promote a descendant with a mismatched visible predecessor", async () => {
    const wrong = { ...second, platform_edition: { ...after(1), previous_marketplace_id: id(99) } };
    read.mockResolvedValue({ data: [listing(1), listing(3)] });
    expect(await currentCatalogEditions(owner, [wrong, third])).toEqual([]);
  });
});
