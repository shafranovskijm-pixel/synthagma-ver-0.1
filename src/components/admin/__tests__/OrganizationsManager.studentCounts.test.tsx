import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ value: {} as any }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useOrganizationsManager", () => ({ useOrganizationsManager: () => mocks.value }));
vi.mock("@/components/admin/OrganizationDetailsView", () => ({ OrganizationDetailsView: () => null }));
vi.mock("@/components/admin/organizations/OrgFormDialog", () => ({ OrgFormDialog: () => null }));
import { OrganizationsManager } from "../OrganizationsManager";
import { OrgStatsCards } from "../organizations/OrgStatsCards";
const org = (id: string, active?: number, archived?: number) => ({ id, name: id, email: id + "@example.invalid", users_count: active, archived_users_count: archived, courses_count: 1 });
beforeEach(() => {
  mocks.value = {
    organizations: [org("ready", 1675, 2), org("empty", 0, 0), org("unknown")],
    loading: false, detailsLoading: false, viewingOrg: null, viewMode: "list", selectedOrgIds: [], searchQuery: "",
    showStats: false, formData: {}, showPasswords: {}, newPassword: "", deleteOrg: null,
    setViewingOrg: vi.fn(), fetchOrganizations: vi.fn(), copyToClipboard: vi.fn(), openEdit: vi.fn(), setDeleteOrg: vi.fn(),
    isCreateOpen: false, isEditOpen: false, resetPasswordOrg: null, bulkDeleteOpen: false,
    setShowStats: vi.fn(), toggleSelectAllFiltered: vi.fn(), toggleSelectOrg: vi.fn(),
  };
  mocks.value.filteredOrganizations = mocks.value.organizations;
});
describe("admin roster counter presentation", () => {
  it.each(["list", "grid"])("keeps exact/zero/unknown distinct in %s view and exposes archived pupils", mode => {
    mocks.value.viewMode = mode;
    render(<OrganizationsManager />);
    expect(screen.getByLabelText("Ученики: 1675. В архиве: 2.")).toHaveTextContent("1675");
    expect(screen.getByLabelText("Ученики: 0. В архиве: 0.")).toHaveTextContent("0");
    expect(screen.getByLabelText("Число учеников не подтверждено. Повторите загрузку.")).toHaveTextContent("—");
  });

  it("does not present a partial sum as the overall number of pupils", () => {
    const { rerender } = render(<OrgStatsCards organizations={[org("ready", 19, 0), org("unknown")]} showStats onToggleStats={() => {}} />);
    const card = screen.getByText("Активные ученики").closest("div")?.parentElement;
    expect(card).toHaveTextContent("—");
    rerender(<OrgStatsCards organizations={[org("ready", 19, 0), org("zero", 0, 0)]} showStats onToggleStats={() => {}} />);
    expect(screen.getByText("Активные ученики").closest("div")?.parentElement).toHaveTextContent("19");
  });
});
