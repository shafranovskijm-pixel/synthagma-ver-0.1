import { beforeEach, describe, expect, it, vi } from "vitest";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { recordManagedRtnSourceEvidence, type ManagedRtnSourceEvidenceInput } from "../rtn-course-bridge";
const base = { parentBankId: "90000000-0000-4000-8000-000000000009", sourceRevisionId: "80000000-0000-4000-8000-000000000008", sha256: "a".repeat(64), url: "https://www.gosnadzor.ru/upload/synthetic-bank.pdf", note: "Synthetic original and currentness reviewed; date absent in this fixture only.", accepted: true };
function response(input: ManagedRtnSourceEvidenceInput) { return { id: "10000000-0000-4000-8000-000000000001", parent_bank_id: input.parentBankId, source_revision_id: input.sourceRevisionId, source_sha256: input.sha256, verdict: input.accepted ? "accepted" : "withdrawn", official_edition_on: input.officialDate, official_date_kind: input.dateKind }; }
beforeEach(() => rpc.mockReset());
describe("managed primary-source evidence API", () => {
  it("sends real SQL null for unknown and checks the returned kind/date", async () => {
    const input = { ...base, dateKind: "unknown_date", officialDate: null } as const;
    rpc.mockResolvedValue({ data: response(input), error: null });
    await recordManagedRtnSourceEvidence(input);
    expect(rpc).toHaveBeenCalledTimes(1); expect(rpc).toHaveBeenCalledWith("admin_record_managed_rtn_source_evidence", expect.objectContaining({ p_official_edition_on: null, p_official_date_kind: "unknown_date", p_source_sha256: base.sha256 }));
  });
  it.each(["approved_on", "effective_from", "edition_on"] as const)("preserves the dated %s path", async kind => {
    const input = { ...base, dateKind: kind, officialDate: "2024-08-01" };
    rpc.mockResolvedValue({ data: response(input), error: null }); await recordManagedRtnSourceEvidence(input);
    expect(rpc.mock.calls[0][1].p_official_edition_on).toBe("2024-08-01");
  });
  it.each([{ dateKind: "unknown_date", officialDate: "2024-09-01" }, { dateKind: "edition_on", officialDate: null }, { dateKind: "unknown_date", officialDate: "" }, { dateKind: "edition_on", officialDate: "2026-02-30" }])("rejects contradictory input before RPC: %j", async pair => {
    await expect(recordManagedRtnSourceEvidence({ ...base, ...pair } as ManagedRtnSourceEvidenceInput)).rejects.toThrow(); expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["official_edition_on", "official_date_kind", "source_sha256"])("rejects mismatched response %s", async field => {
    const input = { ...base, dateKind: "unknown_date", officialDate: null } as const;
    rpc.mockResolvedValue({ data: { ...response(input), [field]: field === "official_edition_on" ? "2024-09-01" : "mismatch" }, error: null });
    await expect(recordManagedRtnSourceEvidence(input)).rejects.toThrow();
  });
  it("propagates backend denial and does not turn it into a successful receipt", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    await expect(recordManagedRtnSourceEvidence({ ...base, dateKind: "unknown_date", officialDate: null })).rejects.toMatchObject({ code: "42501" });
  });
  it("can withdraw an undated source without fabricating a calendar date", async () => {
    const input = { ...base, accepted: false, dateKind: "unknown_date", officialDate: null } as const;
    rpc.mockResolvedValue({ data: response(input), error: null }); await recordManagedRtnSourceEvidence(input);
    expect(rpc.mock.calls[0][1].p_accepted).toBe(false); expect(rpc.mock.calls[0][1].p_official_edition_on).toBeNull();
  });
});
