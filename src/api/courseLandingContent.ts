import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";

type Content = { [key: string]: Json | undefined };
type Target = { id: string; organizationId: string };
type PageFields = Partial<Pick<Tables<"courses">, "slug" | "accent_color" | "price" | "allow_materials_download">>;
type Change = {
  edit: (current: Content) => Content;
  expectedAt?: string;
  fields?: PageFields;
};
const fields = "id,organization_id,updated_at,landing_content";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const object = (value: unknown): value is Content =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function atlasEnabled(content: unknown): boolean | undefined {
  if (content === null) return false;
  if (!object(content)) return;
  const setting = content.learning_atlas;
  if (setting === undefined) return false;
  if (object(setting) && setting.version === 1 && typeof setting.enabled === "boolean") return setting.enabled;
}

export const conflictMessage = "Сохранение не подтверждено. Обновите страницу и проверьте настройки курса.";

// JSONB may return keys in a different order. Verify the complete payload, including unrelated settings.
function canonical(value: Json) {
  return JSON.stringify(value, (_, v) => object(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]]))
    : v);
}

// All writers of this shared JSON column compare the timestamp maintained by the courses trigger.
// Never send page content, enrollment details or analytics identifiers in query-string filters.
async function save(target: Target, change: Change | { enabled: boolean; current: () => boolean }) {
  const { id, organizationId } = target;
  if (!uuid.test(id) || !uuid.test(organizationId)) throw new Error(conflictMessage);
  const matches = (row: Pick<Tables<"courses">, "id" | "organization_id" | "updated_at"> | null) =>
    row?.id === id && row.organization_id === organizationId && Number.isFinite(Date.parse(row.updated_at));
  const { data, error } = await supabase.from("courses").select(fields)
    .eq("id", id).eq("organization_id", organizationId).maybeSingle();
  if (error || !data || !matches(data)) throw new Error(conflictMessage);
  const old = data.landing_content === null ? {} : data.landing_content;
  if (!object(old)) throw new Error(conflictMessage);
  let next: Content;
  if ("enabled" in change) {
    if (!change.current() || atlasEnabled(old) === undefined) throw new Error(conflictMessage);
    const config = object(old.learning_atlas) ? old.learning_atlas : {};
    next = { ...old, learning_atlas: { ...config, version: 1, enabled: change.enabled } };
  } else {
    if (change.expectedAt !== undefined && data.updated_at !== change.expectedAt) throw new Error(conflictMessage);
    const edited = change.edit(old);
    if (!object(edited)) throw new Error(conflictMessage);
    // A page template, stale editor or historical page snapshot must not switch the course player.
    next = { ...edited };
    if (old.learning_atlas === undefined) delete next.learning_atlas;
    else next.learning_atlas = old.learning_atlas;
  }
  const { data: saved, error: saveError } = await supabase.from("courses")
    .update({ ...("fields" in change ? change.fields : {}), landing_content: next })
    .eq("id", id).eq("organization_id", organizationId).eq("updated_at", data.updated_at)
    .select(fields).maybeSingle();
  if (saveError) throw saveError;
  if (!saved || !matches(saved) || saved.updated_at === data.updated_at ||
      canonical(saved.landing_content) !== canonical(next)) throw new Error(conflictMessage);
  return saved;
}

export const editCourseLanding = (target: Target, change: Change) => save(target, change);
export const setLearningAtlas = (target: Target, enabled: boolean, current: () => boolean) =>
  save(target, { enabled, current });
