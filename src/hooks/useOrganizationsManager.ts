import { useState, useEffect, useCallback } from "react";
import { useUrlQueryState } from "@/hooks/useUrlNavigation";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getErrorMessage } from "@/utils/handleSupabaseError";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { getXLSX } from "@/utils/xlsxHelper";
import { fetchAdminOrganizationStudentCounts } from "@/api/adminOrganizationStudentCounts";

export interface Organization {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  inn: string | null;
  contact_name: string | null;
  ai_enabled: boolean;
  ai_provider?: string;
  created_at: string;
  subscription_plan?: string;
  promo_code?: string | null;
  is_paid?: boolean;
  paid_until?: string | null;
  tariff_type?: string;
  monthly_price?: number;
  users_count?: number;
  archived_users_count?: number;
  courses_count?: number;
  credentials?: { login_email: string; login_password: string } | null;
}

interface OrgFormData {
  name: string; email: string; phone: string; inn: string;
  contact_name: string; login_email: string; login_password: string;
}

const emptyForm: OrgFormData = { name: "", email: "", phone: "", inn: "", contact_name: "", login_email: "", login_password: "" };

export function useOrganizationsManager(openOrgId?: string | null, onOpenOrgHandled?: () => void) {
  const navigate = useNavigate();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [deleteOrg, setDeleteOrg] = useState<Organization | null>(null);
  const [editOrg, setEditOrg] = useState<Organization | null>(null);
  const [viewingOrgId, setViewingOrgId] = useUrlQueryState<string>("organizationId", "", undefined, { clear: ["organizationSection"] });
  const viewingOrg = organizations.find(org => org.id === viewingOrgId) ?? null;
  const setViewingOrg = (org: Organization | null) => setViewingOrgId(org?.id ?? "");
  const [resetPasswordOrg, setResetPasswordOrg] = useState<Organization | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resettingPassword, setResettingPassword] = useState(false);
  const [generatingCredentials, setGeneratingCredentials] = useState<string | null>(null);
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [showStats, setShowStats] = useState(false);
  const [formData, setFormData] = useState<OrgFormData>(emptyForm);
  const [saving, setSaving] = useState(false);

  const filteredOrganizations = organizations.filter((org) => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    return org.name.toLowerCase().includes(query) || org.email.toLowerCase().includes(query) ||
      (org.inn && org.inn.toLowerCase().includes(query)) || (org.phone && org.phone.toLowerCase().includes(query)) ||
      (org.contact_name && org.contact_name.toLowerCase().includes(query)) ||
      (org.credentials?.login_email && org.credentials.login_email.toLowerCase().includes(query));
  });

  const viewAsOrganization = (org: Organization) => {
    localStorage.setItem("adminViewAsOrg", JSON.stringify({ id: org.id, name: org.name }));
    navigate("/organization");
  };

  const fetchOrganizations = useCallback(async () => {
    try {
      const { data, error } = await supabase.from("organizations").select("*, is_paid, paid_until, tariff_type, monthly_price, subscription_plan, promo_code").order("created_at", { ascending: false });
      if (error) throw error;
      const orgs = (data || []).map(org => ({ ...org, users_count: undefined as number | undefined, archived_users_count: undefined as number | undefined, courses_count: undefined as number | undefined, credentials: undefined as Organization["credentials"] | undefined }));
      setOrganizations(orgs);
      setLoading(false);
      setDetailsLoading(true);
      const orgIds = orgs.map(o => o.id);
      // Fetch bounded server aggregates, not a row-capped cross-organization profile list.
      const [studentCounts, coursesRes, credRes] = await Promise.all([
        fetchAdminOrganizationStudentCounts(orgIds),
        supabase.from("courses").select("organization_id").in("organization_id", orgIds),
        supabase.rpc("get_decrypted_org_credentials_batch" as any, { p_organization_ids: orgIds }),
      ]);
      const courseCounts: Record<string, number> = {};
      (coursesRes.data || []).forEach(c => { courseCounts[c.organization_id] = (courseCounts[c.organization_id] || 0) + 1; });
      const credMap: Record<string, any> = {};
      ((credRes.data as any[]) || []).forEach((row) => {
        credMap[row.organization_id] = { login_email: row.login_email, login_password: row.login_password };
      });
      setOrganizations(prev => prev.map(org => ({ ...org, users_count: studentCounts.counts[org.id]?.active_count, archived_users_count: studentCounts.counts[org.id]?.archived_count, courses_count: coursesRes.error ? undefined : courseCounts[org.id] || 0, credentials: credMap[org.id] || null })));
      setDetailsLoading(false);
      if (studentCounts.failedOrganizationIds.length > 0) {
        toast.error("Не удалось проверить число учеников", {
          description: "Недоступные счётчики отмечены тире. Повторите загрузку.",
          action: { label: "Повторить", onClick: () => { void fetchOrganizations(); } },
        });
      }
    } catch (error) {
      console.error("Error fetching organizations:", error);
      toast.error("Ошибка", { description: "Не удалось загрузить организации" });
      setLoading(false); setDetailsLoading(false);
    }
  }, []);

  useEffect(() => { fetchOrganizations(); }, []);

  useEffect(() => {
    if (openOrgId && organizations.length > 0 && !viewingOrg) {
      const org = organizations.find(o => o.id === openOrgId);
      if (org) setViewingOrg(org);
      onOpenOrgHandled?.();
    }
  }, [openOrgId, organizations]);

  const handleCreate = async () => {
    if (!formData.name || !formData.email) { toast.error("Ошибка", { description: "Заполните обязательные поля" }); return; }
    setSaving(true);
    try {
      const { data: newOrg, error } = await supabase.from("organizations").insert({ name: formData.name, email: formData.email, phone: formData.phone || null, inn: formData.inn || null, contact_name: formData.contact_name || null }).select().single();
      if (error) throw error;
      if (formData.login_email && formData.login_password) {
        const { error: userError } = await supabase.functions.invoke("create-org-user", { body: { email: formData.login_email, password: formData.login_password, fullName: formData.contact_name || "Администратор", organizationId: newOrg.id } });
        if (userError) { console.error("Error creating user:", userError); toast.error("Предупреждение", { description: "Организация создана, но не удалось создать пользователя" }); }
        else { await supabase.from("organization_credentials").insert({ organization_id: newOrg.id, login_email: formData.login_email, login_password: formData.login_password }); }
      }
      try { await supabase.functions.invoke("seed-welcome-course", { body: { organizationId: newOrg.id } }); } catch (seedErr) { console.error("Seed welcome course error:", seedErr); }
      toast.success("Успешно", { description: "Организация создана" });
      setIsCreateOpen(false); setFormData(emptyForm); fetchOrganizations();
    } catch (error) { console.error("Error creating organization:", error); toast.error("Ошибка", { description: "Не удалось создать организацию" }); }
    finally { setSaving(false); }
  };

  const handleUpdate = async () => {
    if (!editOrg || !formData.name || !formData.email) { toast.error("Ошибка", { description: "Заполните обязательные поля" }); return; }
    setSaving(true);
    try {
      const { error } = await supabase.from("organizations").update({ name: formData.name, email: formData.email, phone: formData.phone || null, inn: formData.inn || null, contact_name: formData.contact_name || null }).eq("id", editOrg.id);
      if (error) throw error;
      toast.success("Успешно", { description: "Организация обновлена" });
      setIsEditOpen(false); setEditOrg(null); setFormData(emptyForm); fetchOrganizations();
    } catch (error) { console.error("Error updating organization:", error); toast.error("Ошибка", { description: "Не удалось обновить организацию" }); }
    finally { setSaving(false); }
  };

  const deleteOrgById = async (orgId: string) => {
    const { error } = await supabase.rpc("admin_delete_organization", { _org_id: orgId });
    if (error) throw error;
  };

  const handleDelete = async () => {
    if (!deleteOrg) return;
    try {
      await deleteOrgById(deleteOrg.id);
      toast.success("Успешно", { description: "Организация удалена" });
      setDeleteOrg(null); fetchOrganizations();
    } catch (error) { console.error("Error deleting organization:", error); toast.error("Ошибка", { description: "Не удалось удалить организацию. Проверьте консоль для деталей." }); }
  };

  const [selectedOrgIds, setSelectedOrgIds] = useState<string[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const toggleSelectOrg = (id: string) => setSelectedOrgIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleSelectAllFiltered = () => {
    const ids = filteredOrganizations.map(o => o.id);
    setSelectedOrgIds(prev => prev.length === ids.length && ids.every(id => prev.includes(id)) ? [] : ids);
  };
  const clearSelection = () => setSelectedOrgIds([]);

  const handleBulkDelete = async () => {
    if (selectedOrgIds.length === 0) return;
    setBulkDeleting(true);
    let success = 0, failed = 0;
    for (const id of selectedOrgIds) {
      try { await deleteOrgById(id); success++; } catch (e) { console.error("Bulk delete error:", id, e); failed++; }
    }
    setBulkDeleting(false);
    setBulkDeleteOpen(false);
    setSelectedOrgIds([]);
    if (failed === 0) toast.success("Успешно", { description: `Удалено организаций: ${success}` });
    else toast.error("Частично выполнено", { description: `Удалено: ${success}, ошибок: ${failed}` });
    fetchOrganizations();
  };


  const openEdit = (org: Organization) => {
    setEditOrg(org);
    setFormData({ name: org.name, email: org.email, phone: org.phone || "", inn: org.inn || "", contact_name: org.contact_name || "", login_email: org.credentials?.login_email || "", login_password: org.credentials?.login_password || "" });
    setIsEditOpen(true);
  };

  const togglePassword = (orgId: string) => setShowPasswords(prev => ({ ...prev, [orgId]: !prev[orgId] }));

  const copyToClipboard = async (text: string, fieldId: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedField(fieldId);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let password = '';
    for (let i = 0; i < 10; i++) password += chars.charAt(Math.floor(Math.random() * chars.length));
    return password;
  };

  const handleResetPassword = async () => {
    if (!resetPasswordOrg || !newPassword) { toast.error("Ошибка", { description: "Введите новый пароль" }); return; }
    if (newPassword.length < 6) { toast.error("Ошибка", { description: "Пароль должен быть не менее 6 символов" }); return; }
    setResettingPassword(true);
    try {
      const { data, error } = await supabase.functions.invoke("reset-org-password", { body: { organization_id: resetPasswordOrg.id, new_password: newPassword } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success("Успешно", { description: "Пароль изменён" });
      setResetPasswordOrg(null); setNewPassword(""); fetchOrganizations();
    } catch (error) { console.error("Error resetting password:", error); toast.error("Ошибка", { description: getErrorMessage(error, "Не удалось сбросить пароль") }); }
    finally { setResettingPassword(false); }
  };

  const handleGenerateCredentials = async (org: Organization) => {
    setGeneratingCredentials(org.id);
    try {
      const { data, error } = await supabase.functions.invoke("generate-org-credentials", { body: { organization_id: org.id } });
      if (error) throw error;
      toast.success("Успешно", { description: `Учётные данные созданы: ${data.login_email}` });
      fetchOrganizations();
    } catch (error) { console.error("Error generating credentials:", error); toast.error("Ошибка", { description: "Не удалось создать учётные данные" }); }
    finally { setGeneratingCredentials(null); }
  };

  const exportToExcel = async () => {
    const XLSX = await getXLSX();
    const data = organizations.map((org, index) => ({
      "№": index + 1, "Название": org.name, "ИНН": org.inn || "",
      "Email организации": org.email, "Телефон": org.phone || "",
      "Контактное лицо": org.contact_name || "",
      "Логин для входа": org.credentials?.login_email || "",
      "Пароль": org.credentials?.login_password || "",
      "Активных учеников": org.users_count ?? "Не подтверждено", "Курсов": org.courses_count ?? "Не подтверждено",
      "Дата создания": format(new Date(org.created_at), "dd.MM.yyyy", { locale: ru }),
    }));
    const worksheet = XLSX.utils.json_to_sheet(data);
    worksheet["!cols"] = [{ wch: 5 }, { wch: 30 }, { wch: 15 }, { wch: 25 }, { wch: 18 }, { wch: 20 }, { wch: 25 }, { wch: 15 }, { wch: 12 }, { wch: 10 }, { wch: 15 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Организации");
    XLSX.writeFile(workbook, `Организации_${format(new Date(), "dd-MM-yyyy")}.xlsx`);
    toast.success("Успешно", { description: "Файл скачан" });
  };

  return {
    organizations, filteredOrganizations, loading, detailsLoading,
    isCreateOpen, setIsCreateOpen, isEditOpen, setIsEditOpen,
    deleteOrg, setDeleteOrg, editOrg, viewingOrg, setViewingOrg,
    resetPasswordOrg, setResetPasswordOrg, newPassword, setNewPassword,
    resettingPassword, generatingCredentials,
    showPasswords, copiedField, searchQuery, setSearchQuery,
    viewMode, setViewMode, showStats, setShowStats,
    formData, setFormData, saving,
    handleCreate, handleUpdate, handleDelete, openEdit,
    togglePassword, copyToClipboard, generatePassword,
    handleResetPassword, handleGenerateCredentials,
    viewAsOrganization, exportToExcel, fetchOrganizations,
    selectedOrgIds, toggleSelectOrg, toggleSelectAllFiltered, clearSelection,
    bulkDeleteOpen, setBulkDeleteOpen, bulkDeleting, handleBulkDelete,
  };
}
