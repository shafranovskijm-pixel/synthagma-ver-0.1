import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Search, Users, Shield, Building2, GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { TableSkeleton } from "@/components/shared/TableSkeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { UserTableRow, type UserWithRole } from "./users/UserTableRow";
import { useExplicitUserCredential } from "@/hooks/useExplicitUserCredential";
import { directoryError, readUsers } from "./users/readUsers";

const roleLabels: Record<string, string> = {
  admin: "Админ", organization: "Организация", company: "Компания",
  sales_manager: "Менеджер по продажам", student: "Слушатель",
};

export function UsersManager({ director = false }: { director?: boolean }) {
  return <UsersDirectory key={director ? "director" : "admin"} director={director} />;
}

function UsersDirectory({ director }: { director: boolean }) {
  const [users, setUsers] = useState<UserWithRole[]>([]);
  const [organizations, setOrganizations] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [errors, setErrors] = useState<{ profiles?: string; roles?: string; orgs?: string }>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState(10);
  const [deleteUser, setDeleteUser] = useState<UserWithRole | null>(null);
  const navigate = useNavigate();

  const viewAsStudent = (user: UserWithRole) => {
    localStorage.setItem('adminViewAsStudent', JSON.stringify({
      userId: user.user_id,
      name: user.full_name || user.email || 'Ученик',
      orgName: user.organization_name || '' }));
    navigate('/student');
  };

  const togglePasswordVisibility = (userId: string) => { void credentials.toggle(userId); };

  const copyCredentials = async (userId: string) => {
    const row = displayedUsers.find(user => user.user_id === userId);
    const password = credentials.passwordFor(userId);
    if (!row?.login || !password) return;
    try {
      await navigator.clipboard.writeText(`Логин: ${row.login}\nПароль: ${password}`);
      toast.success("Скопировано", { description: "Логин и пароль скопированы в буфер обмена" });
    } catch {
      toast.error("Не удалось скопировать учётные данные");
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setDeleteUser(null);
    setUsers([]);
    setOrganizations([]);
    void readUsers(signal, director).then(result => {
      if (signal.aborted) return;
      setUsers(result.users);
      setOrganizations(result.organizations);
      setErrors({ roles: result.roleError, orgs: result.orgError });
    }).catch(reason => {
      if (!signal.aborted) setErrors({ profiles: directoryError(reason) });
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => {
      controller.abort();
    };
  }, [reload, director]);

  const handleRoleChange = async (userId: string, newRole: "admin" | "organization" | "student") => {
    credentials.clear(userId);
    try {
      // Use secure RPC function for admin role management
      const { error } = await supabase.rpc('admin_update_user_role', {
        p_user_id: userId,
        p_new_role: newRole
      });

      if (error) throw error;

      setUsers((prev) =>
        prev.map((u) => (u.user_id === userId ? { ...u, role: newRole } : u))
      );

      toast.success("Успешно", { description: "Роль обновлена" });
    } catch (error: any) {
      console.error("Error updating role:", error);
      const errorMessage = error?.message?.includes("Cannot remove last admin") 
        ? "Нельзя удалить последнего администратора"
        : error?.message?.includes("Unauthorized") 
          ? "Недостаточно прав для изменения роли"
          : "Не удалось обновить роль";
      toast.error("Ошибка", { description: errorMessage });
    }
  };

  const handleOrgChange = async (userId: string, orgId: string | null) => {
    credentials.clear(userId);
    try {
      // Update profile
      const { error: profileError } = await supabase
        .from("profiles")
        .update({ organization_id: orgId })
        .eq("user_id", userId);

      if (profileError) throw profileError;

      const org = organizations.find((o) => o.id === orgId);
      setUsers((prev) =>
        prev.map((u) =>
          u.user_id === userId
            ? { ...u, organization_id: orgId, organization_name: org?.name || null }
            : u
        )
      );

      toast.success("Успешно", { description: "Организация обновлена" });
    } catch (error) {
      console.error("Error updating organization:", error);
      toast.error("Ошибка", { description: "Не удалось обновить организацию" });
    }
  };

  const handleDelete = async () => {
    if (!deleteUser) return;
    credentials.clear(deleteUser.user_id);

    try {
      // Delete user roles
      await supabase.from("user_roles").delete().eq("user_id", deleteUser.user_id);

      // Delete profile
      await supabase.from("profiles").delete().eq("user_id", deleteUser.user_id);

      // Note: We can't delete from auth.users from client - that would require admin API

      setUsers((prev) => prev.filter((u) => u.id !== deleteUser.id));
      toast.success("Успешно", { description: "Профиль пользователя удален" });
      setDeleteUser(null);
    } catch (error) {
      console.error("Error deleting user:", error);
      toast.error("Ошибка", { description: "Не удалось удалить пользователя" });
    }
  };

  const partial = Boolean(errors.roles || errors.orgs);
  const filteredUsers = users.filter((user) => {
    const matchesSearch =
      !searchQuery ||
      user.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      user.email?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesRole = errors.roles || roleFilter === "all" || user.role === roleFilter;

    return matchesSearch && matchesRole;
  });

  const displayedUsers = filteredUsers.slice(0, visibleCount);
  const credentials = useExplicitUserCredential(partial ? [] : displayedUsers, JSON.stringify([searchQuery, roleFilter, visibleCount]));
  useEffect(() => {
    if (credentials.failedVersion !== null) toast.error("Не удалось показать пароль. Повторите запрос.");
  }, [credentials.failedVersion]);

  // Reset visible count when filters change
  useEffect(() => {
    setVisibleCount(10);
  }, [searchQuery, roleFilter]);

  const stats = {
    total: users.length,
    admins: users.filter((u) => u.role === "admin").length,
    organizations: users.filter((u) => u.role === "organization").length,
    students: users.filter((u) => u.role === "student").length };

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-display font-bold">Пользователи</h2>
          <p className="text-muted-foreground">Управление пользователями платформы</p>
        </div>
        <TableSkeleton rows={8} cols={6} />
      </div>
    );
  }

  const notice = (
    <div role="alert" className="space-y-2 rounded-lg border p-4 text-sm">
      {errors.profiles && <p>Не удалось загрузить пользователей. {errors.profiles}</p>}
      {errors.roles && <p>Не удалось загрузить роли. {errors.roles}</p>}
      {errors.orgs && <p>Не удалось загрузить организации. {errors.orgs}</p>}
      {partial && <p>Профили открыты только для чтения до загрузки справочников.</p>}
      <Button variant="outline" size="sm" onClick={() => setReload(n => n + 1)}>Повторить загрузку</Button>
    </div>
  );
  const header = <div>
    <h2 className="text-2xl font-display font-bold">Пользователи</h2>
    <p className="text-muted-foreground">Управление пользователями платформы</p>
  </div>;
  if (errors.profiles) return <div className="space-y-6">{header}{notice}</div>;

  return (
    <div className="space-y-6">
      {header}
      {partial && notice}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Всего</CardDescription>
            <CardTitle className="text-3xl">{stats.total}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Shield className="w-3 h-3" /> Админы
            </CardDescription>
            <CardTitle className="text-3xl">{errors.roles ? "—" : stats.admins}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Building2 className="w-3 h-3" /> Организации
            </CardDescription>
            <CardTitle className="text-3xl">{errors.roles ? "—" : stats.organizations}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <GraduationCap className="w-3 h-3" /> Слушатели
            </CardDescription>
            <CardTitle className="text-3xl">{errors.roles ? "—" : stats.students}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Поиск по имени или email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select disabled={!!errors.roles} value={errors.roles ? "all" : roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder="Все роли" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все роли</SelectItem>
            <SelectItem value="admin">Админы</SelectItem>
            <SelectItem value="organization">Организации</SelectItem>
            <SelectItem value="student">Слушатели</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Пользователь</TableHead>
                <TableHead>Учётные данные</TableHead>
                <TableHead>Роль</TableHead>
                <TableHead>Организация</TableHead>
                <TableHead>Дата регистрации</TableHead>
                <TableHead className="text-right">Действия</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredUsers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="p-0">
                    <EmptyState
                      icon={Users}
                      title="Пользователи не найдены"
                      description="Попробуйте изменить фильтр роли или поисковый запрос."
                      className="border-0 rounded-none"
                    />
                  </TableCell>
                </TableRow>
              ) : (
                displayedUsers.map((user) => partial ? (
                  <TableRow key={user.id}>
                    <TableCell>{user.full_name || "Без имени"}<div className="text-muted-foreground">{user.email}</div></TableCell>
                    <TableCell>—</TableCell>
                    <TableCell>{user.role ? roleLabels[user.role] ?? user.role : "—"}</TableCell>
                    <TableCell>{user.organization_name ?? "—"}</TableCell>
                    <TableCell>{new Date(user.created_at).toLocaleDateString("ru-RU")}</TableCell>
                    <TableCell className="text-right">Только чтение</TableCell>
                  </TableRow>
                ) : (
                  <UserTableRow
                    key={user.id}
                    user={user}
                    revealedPassword={credentials.passwordFor(user.user_id)}
                    organizations={organizations}
                    isPasswordVisible={credentials.passwordFor(user.user_id) !== null}
                    isPasswordLoading={credentials.pendingUserId === user.user_id}
                    onTogglePassword={togglePasswordVisibility}
                    onCopyCredentials={copyCredentials}
                    onRoleChange={handleRoleChange}
                    onOrgChange={handleOrgChange}
                    onViewAsStudent={viewAsStudent}
                    onDelete={(user) => {
                      credentials.clear(user.user_id);
                      setDeleteUser(user);
                    }}
                    onNavigate={(uid) => navigate(`/admin/user/${uid}`)}
                  />
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {filteredUsers.length > visibleCount && (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            Показано {Math.min(visibleCount, filteredUsers.length)} из {filteredUsers.length}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Показать ещё:</span>
            {[10, 25, 50, 100].map((n) => (
              <Button key={n} variant="outline" size="sm" onClick={() => setVisibleCount((prev) => prev + n)}>
                +{n}
              </Button>
            ))}
          </div>
        </div>
      )}
      {filteredUsers.length > 0 && filteredUsers.length <= visibleCount && (
        <div className="text-sm text-muted-foreground">
          Показано {filteredUsers.length} из {filteredUsers.length}
        </div>
      )}

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteUser} onOpenChange={() => setDeleteUser(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить пользователя?</AlertDialogTitle>
            <AlertDialogDescription>
              Вы уверены, что хотите удалить профиль пользователя "{deleteUser?.full_name || deleteUser?.email}"? 
              Это действие удалит профиль и роль пользователя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
