import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import type { UserWithRole } from "./UserTableRow";

const indexSchema = z.object({
  profiles: z.array(z.object({
    id: z.string().min(1), user_id: z.string().min(1),
    full_name: z.string().nullable(), email: z.string().nullable(),
    avatar_url: z.string().nullable(), organization_id: z.string().nullable(),
    login: z.string().nullable(), created_at: z.string().refine(value => Number.isFinite(Date.parse(value))),
  })),
  roles: z.array(z.object({ user_id: z.string().min(1), role: z.string().min(1) })),
  organizations: z.array(z.object({ id: z.string().min(1), name: z.string() })),
});

type Page<T> = {
  data: T[] | null;
  error: unknown;
  count?: number | null;
  status?: number;
};

// Preserve the existing client-side search, even when PostgREST limits a response.
// Do not publish a partial page set as the total for a directory.
const PAGE_SIZE = 250;

type DirectoryQuery<T> = PromiseLike<Page<T>> & {
  range?(from: number, to: number): DirectoryQuery<T>;
  abortSignal?(signal: AbortSignal): DirectoryQuery<T>;
};

async function readPages<T>(read: (offset: number) => DirectoryQuery<T>, signal: AbortSignal) {
  const rows: T[] = [];
  let total = 0;
  do {
    signal.throwIfAborted();
    const query = read(rows.length);
    const requested = query.range?.(rows.length, rows.length + PAGE_SIZE - 1) ?? query;
    const timeout = AbortSignal.timeout(20000);
    const requestSignal = AbortSignal.any([signal, timeout]);
    const page = await (requested.abortSignal?.(requestSignal) ?? requested);
    if (timeout.aborted) throw { status: 504 };
    if (page.error || !Array.isArray(page.data)) throw page;
    if (rows.length === 0) total = page.count ?? page.data.length;
    if ((!page.data.length && rows.length < total) || rows.length + page.data.length > total) {
      throw new Error("Incomplete directory");
    }
    rows.push(...page.data);
  } while (rows.length < total);
  return rows;
}

export function directoryError(reason: unknown) {
  const page = reason as { status?: number; code?: string; error?: { code?: string; message?: string } };
  const code = page?.error?.code ?? page?.code;
  if (page?.status === 401 || code === "PGRST301") return "Сеанс истёк. Войдите снова.";
  if (page?.status === 403 || code === "42501") return "Недостаточно прав для чтения.";
  if (page?.status === 429) return "Слишком много запросов. Подождите минуту.";
  if (page?.status === 504 || code === "57014" || code === "PGRST003") return "Сервер не успел ответить.";
  if (page?.status === 0 || reason instanceof TypeError) return "Не удалось связаться с сервером.";
  if (page?.status && page.status >= 500) return "Сервис временно недоступен.";
  return "Не удалось подтвердить данные.";
}

async function readDirectories(signal: AbortSignal) {
  const profiles = await readPages(offset => {
    const query = supabase.from("profiles")
      .select("id, user_id, full_name, email, avatar_url, organization_id, login, created_at", { count: offset ? undefined : "exact" })
      .order("created_at", { ascending: false }).order("id");
    return query;
  }, signal);
  const [roles, orgs] = await Promise.allSettled([
    readPages(offset => {
      const query = supabase.from("user_roles")
        .select("user_id, role", { count: offset ? undefined : "exact" }).order("id");
      return query;
    }, signal),
    readPages(offset => {
      const query = supabase.from("organizations")
        .select("id, name", { count: offset ? undefined : "exact" }).order("name").order("id");
      return query;
    }, signal),
  ]);
  return {
    profiles,
    roles: roles.status === "fulfilled" ? roles.value : [],
    organizations: orgs.status === "fulfilled" ? orgs.value : [],
    roleError: roles.status === "rejected" ? directoryError(roles.reason) : null,
    orgError: orgs.status === "rejected" ? directoryError(orgs.reason) : null,
  };
}

async function readDirectorIndex(signal: AbortSignal) {
  // The private RPC is deliberately the only source in this mode. Never fall back
  // to separate table reads after a denial, missing function, or invalid result.
  const query = supabase.rpc("director_user_index" as never);
  const response = await (query.abortSignal?.(signal) ?? query);
  if (response.error) throw response;
  if (response.data === null) throw { status: 403 };
  const parsed = indexSchema.safeParse(response.data);
  if (!parsed.success) throw new Error("Invalid user directory");
  const { profiles, roles, organizations } = parsed.data;
  return {
    profiles, roles, organizations: organizations.map(({ id, name }) => ({ id, name })),
    roleError: null, orgError: null,
  };
}

export async function readUsers(signal: AbortSignal, director: boolean) {
  const {profiles, roles, organizations, roleError, orgError} = director
    ? await readDirectorIndex(signal)
    : await readDirectories(signal);
  const names = new Map(organizations.map(o => [o.id, o.name]));
  const priorities = ["admin", "organization", "company", "sales_manager", "student"];
  const byUser = new Map<string, string>();
  for (const row of roles) {
    const current = byUser.get(row.user_id);
    if (!current || priorities.indexOf(row.role) < priorities.indexOf(current)) byUser.set(row.user_id, row.role);
  }
  const users: UserWithRole[] = profiles.map(profile => ({
    id: profile.id, user_id: profile.user_id, full_name: profile.full_name, email: profile.email,
    avatar_url: profile.avatar_url, organization_id: profile.organization_id,
    login: profile.login, created_at: profile.created_at,
    generated_password: null,
    role: byUser.get(profile.user_id) ?? null,
    organization_name: names.get(profile.organization_id) ?? null,
  }));
  return { users, organizations, roleError, orgError };
}
