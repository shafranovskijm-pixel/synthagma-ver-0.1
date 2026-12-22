import { MARKETPLACE_ORG_ID } from "@/constants/marketplace";
import { supabase } from "@/integrations/supabase/client";
import { currentCatalogEditions } from "./platformCatalogEditions";
import { getEnrollmentConfig } from "./landing-enrollment";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const columns = "id, title, description, duration, price, cover_image_url, landing_content, organization_id, accent_color, slug, require_enrollment_approval";
const published = () => supabase.from("courses").select(columns).eq("is_published", true);

async function lookup(courseId?: string, slug?: string) {
  if (slug) {
    // Existing slugs, including UUID-shaped slugs, retain priority. A failed
    // query is not evidence that the slug is absent.
    const result = await published().eq("slug", slug).maybeSingle();
    if (result.error) throw result.error;
    if (result.data || !UUID.test(slug)) return result.data;
    const fallback = await published().eq("organization_id", MARKETPLACE_ORG_ID)
      .eq("id", slug.toLowerCase()).maybeSingle();
    if (fallback.error) throw fallback.error;
    return fallback.data?.organization_id === MARKETPLACE_ORG_ID ? fallback.data : null;
  }
  if (!courseId) return null;
  const result = await published().eq("id", courseId).maybeSingle();
  if (result.error) throw result.error;
  return result.data;
}
type Landing = NonNullable<Awaited<ReturnType<typeof lookup>>>;

export class LandingRequestReadError extends Error {
  constructor() {
    super("Не удалось проверить статус заявки. Попробуйте ещё раз.");
  }
}

export function pendingLandingRequest(courseId: string, userId: string) {
  return supabase.from("enrollment_requests").select("id, created_at")
    .eq("user_id", userId).eq("course_id", courseId).eq("status", "pending").maybeSingle();
}

async function learnerState(course: Landing, userId?: string) {
  if (!userId) return { course, enrolled: false, pending: false, pendingCreatedAt: null };
  const [enrollment, request] = await Promise.all([
    supabase.from("enrollments").select("id").eq("user_id", userId).eq("course_id", course.id).maybeSingle(),
    pendingLandingRequest(course.id, userId),
  ]);
  if (course.organization_id === MARKETPLACE_ORG_ID || getEnrollmentConfig(course.landing_content).mode === "request") {
    if (enrollment.error) throw enrollment.error;
    if (request.error && !enrollment.data) throw new LandingRequestReadError();
  }
  return { course, enrolled: !!enrollment.data, pending: !!request.data, pendingCreatedAt: request.data?.created_at ?? null };
}

/** Public aliases follow explicit edition links only. Never migrate an enrollment or edit an order. */
export async function resolveCourseLanding(courseId?: string, slug?: string, userId?: string) {
  const first = await lookup(courseId, slug);
  if (!first) return null;
  const state = await learnerState(first, userId);
  // Keep the direct editor preview, other sellers, and existing learner links exact.
  if (!slug || first.organization_id !== MARKETPLACE_ORG_ID || state.enrolled || state.pending) return state;

  const chain: Landing[] = [first];
  const seen = new Set([first.id]);
  let cursor = first;
  while (true) {
    const { data, error } = await supabase.from("courses")
      .select("id, title, description, duration, price, cover_image_url, landing_content, organization_id, accent_color, slug, require_enrollment_approval, category:course_categories(hidden_from_catalog)")
      .eq("organization_id", MARKETPLACE_ORG_ID).eq("is_published", true).eq("hidden_from_catalog", false)
      .eq("landing_content->platform_edition->>previous_course_id", cursor.id).maybeSingle();
    if (error) throw error;
    if (!data) break;
    if (data.organization_id !== MARKETPLACE_ORG_ID || data.category?.hidden_from_catalog || seen.has(data.id)) return null;
    const marker = data.landing_content;
    if (!marker || typeof marker !== "object" || Array.isArray(marker) ||
      !marker.platform_edition || typeof marker.platform_edition !== "object" || Array.isArray(marker.platform_edition) ||
      marker.platform_edition.previous_course_id !== cursor.id) return null;
    seen.add(data.id);
    chain.push(data);
    cursor = data;
  }
  const visible = await currentCatalogEditions(MARKETPLACE_ORG_ID, chain);
  if (visible.length !== 1) return null;
  return visible[0].id === first.id ? state : learnerState(visible[0], userId);
}
