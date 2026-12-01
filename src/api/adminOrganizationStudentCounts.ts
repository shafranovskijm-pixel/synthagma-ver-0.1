import { supabase } from "@/integrations/supabase/client";

export interface AdminOrganizationStudentCounts {
  active_count: number;
  archived_count: number;
  total_count: number;
}

const MAX_CONCURRENT_COUNTS = 4;

function confirmedCount(value: unknown): number {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) {
    throw new Error("Unconfirmed organization student count");
  }
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("Invalid organization student count");
  }
  return count;
}

/** Use the same authorized roster aggregate as the organization dashboard.
 * Downloading profiles across organizations can silently stop at the API row cap.
 */
export async function fetchAdminOrganizationStudentCounts(organizationIds: readonly string[]) {
  const ids = [...new Set(organizationIds)];
  const counts: Record<string, AdminOrganizationStudentCounts> = {};
  const failedOrganizationIds: string[] = [];
  let next = 0;

  const worker = async () => {
    while (next < ids.length) {
      const organizationId = ids[next++];
      try {
        const { data, error } = await supabase.rpc("get_organization_students_counts", {
          p_organization_id: organizationId,
        });
        if (error) throw error;
        if (!Array.isArray(data) || data.length !== 1) throw new Error("Missing organization student counts");
        const row = data[0];
        const result = {
          active_count: confirmedCount(row.active_count),
          archived_count: confirmedCount(row.archived_count),
          total_count: confirmedCount(row.total_count),
        };
        if (!Number.isSafeInteger(result.active_count + result.archived_count)
          || result.total_count !== result.active_count + result.archived_count) {
          throw new Error("Inconsistent organization student counts");
        }
        counts[organizationId] = result;
      } catch {
        // Missing data and forbidden/failed requests are not confirmed zeros.
        failedOrganizationIds.push(organizationId);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_COUNTS, ids.length) }, worker));
  return { counts, failedOrganizationIds };
}

export function adminOrganizationStudentCountLabel(organization: {
  users_count?: number;
  archived_users_count?: number;
}): string {
  return organization.users_count === undefined
    ? "Число учеников не подтверждено. Повторите загрузку."
    : `Ученики: ${organization.users_count}. В архиве: ${organization.archived_users_count ?? 0}.`;
}
