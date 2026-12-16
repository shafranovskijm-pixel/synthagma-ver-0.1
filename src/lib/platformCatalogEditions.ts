import { MARKETPLACE_ORG_ID } from "@/constants/marketplace";
import { supabase } from "@/integrations/supabase/client";

type CatalogRow = { id: string; platform_edition?: unknown; landing_content?: unknown };
type Predecessor = { course: string; listing: string };
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only for discovery lists. A learner's enrollments always point to their original course. */
export async function currentCatalogEditions<T extends CatalogRow>(organizationId: string, rows: T[]): Promise<T[]> {
  if (organizationId !== MARKETPLACE_ORG_ID) return rows;

  const previous = new Map<string, Predecessor>();
  const linked = new Set<string>();
  const invalid = new Set<string>();
  for (const row of rows) {
    const marker = row.platform_edition ?? (record(row.landing_content) ? row.landing_content.platform_edition : null);
    if (marker == null) continue;
    if (!record(marker) || marker.version !== 1 ||
        typeof marker.previous_course_id !== "string" || !UUID.test(marker.previous_course_id) ||
        typeof marker.previous_marketplace_id !== "string" || !UUID.test(marker.previous_marketplace_id) ||
        marker.previous_course_id.toLowerCase() === row.id) {
      invalid.add(row.id);
      continue;
    }
    const course = marker.previous_course_id.toLowerCase();
    previous.set(row.id, { course, listing: marker.previous_marketplace_id.toLowerCase() });
    linked.add(row.id);
    linked.add(course);
  }
  const originalRows = () => rows.filter(row => !invalid.has(row.id) && !previous.has(row.id));
  if (!linked.size) return invalid.size ? originalRows() : rows;

  // One request for all linked IDs. A failed marketplace read must not erase the original
  // catalogue. Public RLS hides inactive listings, including a superseded predecessor.
  const active = new Map<string, string>();
  try {
    const { data, error } = await supabase.from("marketplace_courses")
      .select("id, course_id, organization_id, is_active, is_validated")
      .eq("organization_id", MARKETPLACE_ORG_ID)
      .eq("is_active", true).eq("is_validated", true)
      .in("course_id", [...linked]);
    if (error || !data) return originalRows();
    for (const item of data) {
      if (item.organization_id === MARKETPLACE_ORG_ID && item.is_active === true && item.is_validated === true) {
        active.set(item.course_id, item.id);
      }
    }
  } catch {
    return originalRows();
  }

  // Follow explicit UUIDs only. If both sides are active during a faulty switch, prefer
  // the earlier active edition. Never publish a branch with a cycle or a mismatched ID.
  const winners = new Map<string, { id: string; depth: number }>();
  for (const row of rows) {
    if (!active.has(row.id) || !linked.has(row.id)) continue;
    const seen = new Set<string>();
    let root = row.id;
    while (previous.has(root) && !seen.has(root)) {
      seen.add(root);
      const parent = previous.get(root)!;
      if (active.has(parent.course) && active.get(parent.course) !== parent.listing) break;
      root = parent.course;
    }
    if (seen.has(root) || invalid.has(root)) continue;
    const current = winners.get(root);
    if (!current || seen.size < current.depth || (seen.size === current.depth && row.id < current.id)) {
      winners.set(root, { id: row.id, depth: seen.size });
    }
  }
  const selected = new Set([...winners.values()].map(item => item.id));
  return rows.filter(row => !invalid.has(row.id) && (!linked.has(row.id) || selected.has(row.id)));
}
