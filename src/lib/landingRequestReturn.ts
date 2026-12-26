import { loginWithNext } from "@/utils/authReturn";
import { publicCoursePath } from "./publicCoursePath";
import {
  COURSE_PRICING_INTENT_KEY,
  readCoursePricingIntent,
  validateCoursePricingIntent,
  type CoursePricingIntent,
} from "./courseLandingInquiry";

export const LANDING_REQUEST_ANCHOR = "course-request";

interface RequestRoute {
  courseId: string;
  /** Route parameter, not the slug of a possibly newer edition. */
  slug?: string | null;
}

const key = "sintagma.landing.request-return.v1";
const lifetime = 30 * 60_000;

function requestPath({ courseId, slug }: RequestRoute) {
  // Rebuild a known public route; never copy search/hash, form data or lead parameters.
  const usableSlug = slug && !/[/?#\\]/.test(slug) && slug !== "." && slug !== ".." ? slug : null;
  return publicCoursePath({ id: encodeURIComponent(courseId), slug: usableSlug }, false);
}

/** Call only on the guest's explicit login action in request mode. */
export function landingRequestLoginHref(route: RequestRoute, selected: CoursePricingIntent | null): string {
  const path = requestPath(route);
  const preference = readCoursePricingIntent({ [COURSE_PRICING_INTENT_KEY]: selected });
  try {
    // At most one public preference per tab. The reader above projects only the allowed fields.
    sessionStorage.removeItem(key);
    if (preference) sessionStorage.setItem(key, JSON.stringify({
      path, courseId: route.courseId, at: Date.now(), [COURSE_PRICING_INTENT_KEY]: preference,
    }));
  } catch { /* Storage is optional. The user can choose the tariff again after login. */ }
  return loginWithNext(path + "#" + LANDING_REQUEST_ANCHOR);
}

/**
 * Consume once after the signed-in course and pending status have resolved.
 * Pass no tiers for a closed form. This returns a display choice, never a submission.
 */
export function takeLandingRequestPricing(route: RequestRoute, visibleTiers: unknown): CoursePricingIntent | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    const saved = JSON.parse(raw);
    if (saved?.courseId !== route.courseId || saved.path !== requestPath(route) || !Number.isSafeInteger(saved.at)) return null;
    const age = Date.now() - saved.at;
    if (age < 0 || age >= lifetime) return null;
    return validateCoursePricingIntent(saved, visibleTiers);
  } catch {
    return null;
  }
}
