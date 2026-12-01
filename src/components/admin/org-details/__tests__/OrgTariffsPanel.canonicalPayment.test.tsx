import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
const mocks = vi.hoisted(() => ({ write: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/hooks/useUrlNavigation", () => ({ useUrlQueryState: () => ["tariffs", vi.fn()] }));
vi.mock("@/utils/courseCache", () => ({ captureOfflineContext: () => ({ actorId: "synthetic-admin", revision: 1 }), isOfflineActorCurrent: () => true }));
vi.mock("@/hooks/usePostpaidAccessProfile", () => ({ usePostpaidAccessProfile: () => ({ data: { active: false }, isLoading: false, error: null, refetch: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const result = () => ({ data: table === "organization_usage" ? { storage_bytes: 0, ai_generations_count: 0 } : table === "organizations" ? {} : [], error: null });
    const chain = { select: () => chain, eq: () => chain, is: () => chain, order: () => chain,
      single: async () => result(), maybeSingle: async () => result(), then: (done: (value: unknown) => unknown) => Promise.resolve(result()).then(done),
      update: (payload: Record<string, unknown>) => ({ eq: (_key: string, id: string) => mocks.write(table, id, payload) }),
    };
    return chain;
  },
} }));
vi.mock("../OrganizationBillingHoldPanel", () => ({ OrganizationBillingHoldPanel: () => null }));
// Exercise the real async selection handler and VM, independent of portal geometry.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, disabled, onValueChange, children }: { value: string; disabled?: boolean; onValueChange: (value: string) => void; children: ReactNode }) => <select aria-label="Текущий тариф" value={value} disabled={disabled} onChange={event => onValueChange(event.target.value)}>{children}</select>,
  SelectTrigger: () => null, SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}));
import { OrgTariffsPanel } from "../OrgTariffsPanel";
import { useOrgDetailsView, type Organization } from "@/hooks/useOrgDetailsView";
import { SUBSCRIPTION_PLANS } from "@/constants/subscriptionPlans";

const initial = (extra: Record<string, unknown> = {}): Organization => ({
  id: "synthetic-organization", name: "Synthetic school", email: "synthetic@example.invalid", phone: null, inn: null, contact_name: null,
  ai_enabled: true, created_at: "2026-01-01", subscription_plan: "start", is_paid: false, paid_until: "2027-01-01T00:00:00Z",
  custom_max_courses: null, custom_max_students: null, custom_max_trained_per_month: null, custom_ai_generations_limit: null, custom_storage_limit_bytes: null,
  custom_enabled_categories: [], custom_price: null, custom_discount: null, ...extra,
} as Organization);
function Harness({ organization = initial() }: { organization?: Organization }) {
  const vm = useOrgDetailsView(organization);
  return <><output data-testid="vm-plan">{vm.planInfo.name}</output><OrgTariffsPanel
    organizationId={organization.id} subscriptionPlan={vm.planKey} onSubscriptionPlanChanged={vm.setPlanKey}
    tariffIsPaid={vm.tariffIsPaid} setTariffIsPaid={vm.setTariffIsPaid} planInfo={vm.planInfo}
    tariffCustomLabel={vm.tariffCustomLabel} setTariffCustomLabel={vm.setTariffCustomLabel}
    tariffPaidUntil={vm.tariffPaidUntil} setTariffPaidUntil={vm.setTariffPaidUntil}
    isSavingTariff={vm.isSavingTariff} saveTariffSettings={vm.saveTariffSettings}
    customLimits={vm.customLimits} setCustomLimits={vm.setCustomLimits} customCategories={vm.customCategories} setCustomCategories={vm.setCustomCategories}
    customPrice={vm.customPrice} setCustomPrice={vm.setCustomPrice} customDiscount={vm.customDiscount} setCustomDiscount={vm.setCustomDiscount}
  /></>;
}
const save = () => fireEvent.click(screen.getByRole("button", { name: "Сохранить тарифные настройки" }));
beforeEach(() => { vi.clearAllMocks(); mocks.write.mockResolvedValue({ data: null, error: null }); });

describe("admin tariff editing follows canonical prices and explicit payment confirmation", () => {
  it("uses the same monthly price table as the public landing and shows inherited Start limits", () => {
    render(<Harness />);
    for (const plan of Object.values(SUBSCRIPTION_PLANS)) {
      const option = screen.getByRole("option", { name: content => content.replace(/\u00a0/g, " ") === (plan.price === 0 ? plan.name : plan.name + " — " + plan.price.toLocaleString("ru-RU").replace(/\u00a0/g, " ") + " ₽/мес") });
      expect(option).toHaveAttribute("value", plan.id);
    }
    expect(screen.queryByRole("option", { name: /3.?490/ })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("По тарифу: 15")).toHaveValue(null);
    expect(screen.getByPlaceholderText("По тарифу: 100")).toHaveValue(null);
    expect(screen.getByPlaceholderText("По тарифу: 60")).toHaveValue(null);
    expect(screen.getByPlaceholderText("По тарифу: 3 ГБ")).toHaveValue(null);
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("refreshes the selected plan, its price and defaults only after a successful plan write", async () => {
    let resolve!: (value: unknown) => void;
    mocks.write.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    render(<Harness />);
    fireEvent.change(screen.getByRole("combobox", { name: "Текущий тариф" }), { target: { value: "standard" } });
    expect(screen.getByTestId("vm-plan")).toHaveTextContent("Старт");
    expect(screen.getByRole("combobox")).toBeDisabled();
    await act(async () => { resolve({ error: null }); });
    expect(screen.getByTestId("vm-plan")).toHaveTextContent("Стандарт");
    expect(screen.getByRole("combobox")).toHaveValue("standard");
    expect(screen.getByPlaceholderText("По тарифу: 30")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("По тарифу: 200")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("По тарифу: 10 ГБ")).toBeInTheDocument();
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith("organizations", "synthetic-organization", { subscription_plan: "standard" });
    expect(mocks.success).toHaveBeenCalledWith('Тариф изменён на "Стандарт"');
  });

  it.each(["server", "network"])("keeps the previous plan and limits after %s failure", async mode => {
    if (mode === "server") mocks.write.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    else mocks.write.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<Harness />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "professional" } });
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Ошибка смены тарифа"));
    expect(screen.getByTestId("vm-plan")).toHaveTextContent("Старт");
    expect(screen.getByRole("combobox")).toHaveValue("start");
    expect(screen.getByRole("combobox")).not.toBeDisabled();
    expect(screen.getByPlaceholderText("По тарифу: 15")).toBeInTheDocument();
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("does not infer payment from a future date or from choosing a paid plan", async () => {
    const { container } = render(<Harness />);
    expect(screen.getByRole("switch", { name: "Оплата подтверждена" })).not.toBeChecked();
    fireEvent.change(container.querySelector('input[type="date"]')!, { target: { value: "2027-02-01" } });
    save();
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    expect(mocks.write.mock.calls[0]).toEqual(["organizations", "synthetic-organization", expect.objectContaining({ paid_until: "2027-02-01", is_paid: false })]);
    expect(screen.getByRole("switch", { name: "Оплата подтверждена" })).not.toBeChecked();
  });

  it("saves explicit payment confirmation and expiry while preserving custom commercial settings", async () => {
    render(<Harness organization={initial({ custom_max_courses: 27, custom_max_students: 42, custom_max_trained_per_month: 17, custom_ai_generations_limit: 99, custom_storage_limit_bytes: 12345, custom_enabled_categories: ["crm"], custom_price: 4000, custom_discount: 500 })} />);
    fireEvent.click(screen.getByRole("switch", { name: "Оплата подтверждена" }));
    save();
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Тарифные настройки сохранены"));
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith("organizations", "synthetic-organization", {
      tariff_custom_label: null, paid_until: "2027-01-01", is_paid: true, custom_max_courses: 27, custom_max_students: 42, custom_max_trained_per_month: 17,
      custom_ai_generations_limit: 99, custom_storage_limit_bytes: 12345, custom_enabled_categories: ["crm"], custom_price: 4000, custom_discount: 500,
    });
    expect(mocks.write.mock.calls.every(call => call[0] === "organizations")).toBe(true);
  });

  it("does not announce paid settings as saved after a failed write and leaves the draft available for retry", async () => {
    mocks.write.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Harness />);
    fireEvent.click(screen.getByRole("switch", { name: "Оплата подтверждена" }));
    save();
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Ошибка сохранения тарифных настроек"));
    expect(mocks.success).not.toHaveBeenCalled();
    expect(screen.getByRole("switch", { name: "Оплата подтверждена" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Сохранить тарифные настройки" })).not.toBeDisabled();
    quiet.mockRestore();
  });

  it("preserves a stored confirmation regardless of expiry until the administrator explicitly clears it", async () => {
    render(<Harness organization={initial({ is_paid: true, paid_until: "2025-01-01T00:00:00Z" })} />);
    expect(screen.getByRole("switch", { name: "Оплата подтверждена" })).toBeChecked();
    fireEvent.click(screen.getByRole("switch", { name: "Оплата подтверждена" }));
    save();
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    expect(mocks.write.mock.calls[0][2]).toMatchObject({ is_paid: false, paid_until: "2025-01-01" });
  });

  it("keeps existing paid-status and custom values while switching plans; does not write them implicitly", async () => {
    render(<Harness organization={initial({ is_paid: true, custom_price: 1000 })} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "professional" } });
    await waitFor(() => expect(screen.getByTestId("vm-plan")).toHaveTextContent("Профессиональный"));
    expect(screen.getByRole("switch", { name: "Оплата подтверждена" })).toBeChecked();
    expect(screen.getAllByPlaceholderText("По тарифу: безлимит")).toHaveLength(4);
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith("organizations", "synthetic-organization", { subscription_plan: "professional" });
  });
});
