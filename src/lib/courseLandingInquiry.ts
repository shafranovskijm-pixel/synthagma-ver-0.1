/** A public inquiry preference. It never grants access or proves payment. */
export const COURSE_PRICING_INTENT_KEY = "_sintagma_course_pricing";
export const COURSE_CONTACT_INTENT_KEY = "_sintagma_course_contact";

export interface CoursePricingIntent {
  v: 1;
  tier_index: number;
  name: string;
  price: number;
  currency: "RUB";
}
export interface CourseContactIntent { v: 1; name: string; email: string; phone: string }
export interface CoursePricingChoice { index: number; name: string; price: number }
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max &&
  !/[<>]/.test(value) && !Array.from(value).some(ch => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);
export function validCourseContact(contact: { name: string; email: string; phone: string }): boolean {
  return text(contact.name, 200) && text(contact.email, 254) && text(contact.phone, 80);
}
const price = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000_000;

export function coursePricingChoices(tiers: unknown): CoursePricingChoice[] {
  if (!Array.isArray(tiers) || tiers.length > 50) return [];
  return tiers.flatMap((tier, index) => record(tier) && text(tier.name, 200) && tier.name.trim() && price(tier.price)
    ? [{ index, name: tier.name, price: tier.price }] : []);
}

export function selectedCoursePricing(tiers: unknown, index: number | null | undefined): CoursePricingIntent | null {
  if (!Number.isSafeInteger(index) || index == null || index < 0) return null;
  const tier = coursePricingChoices(tiers).find(item => item.index === index);
  return tier ? { v: 1, tier_index: tier.index, name: tier.name, price: tier.price, currency: "RUB" } : null;
}

export function readCoursePricingIntent(extra: unknown): CoursePricingIntent | null {
  const value = record(extra) ? extra[COURSE_PRICING_INTENT_KEY] : null;
  if (!record(value) || value.v !== 1 || !Number.isSafeInteger(value.tier_index) || (value.tier_index as number) < 0
    || (value.tier_index as number) >= 50 || !text(value.name, 200) || !value.name.trim() || !price(value.price) || value.currency !== "RUB") return null;
  return { v: 1, tier_index: value.tier_index as number, name: value.name, price: value.price, currency: "RUB" };
}

/** Revalidate against server-owned current tiers before any notification/fulfilment. */
export function validateCoursePricingIntent(extra: unknown, tiers: unknown): CoursePricingIntent | null {
  const intent = readCoursePricingIntent(extra);
  const actual = intent && selectedCoursePricing(tiers, intent.tier_index);
  return actual && actual.name === intent!.name && actual.price === intent!.price ? actual : null;
}

export function readCourseContactIntent(extra: unknown): CourseContactIntent | null {
  const value = record(extra) ? extra[COURSE_CONTACT_INTENT_KEY] : null;
  if (!record(value) || value.v !== 1 || !text(value.name, 200) || !text(value.email, 254) || !text(value.phone, 80)) return null;
  return { v: 1, name: value.name, email: value.email, phone: value.phone };
}

export function courseInquiryExtra(extra: unknown, selected: CoursePricingIntent | null,
  contact?: { name: string; email: string; phone: string }): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (record(extra)) for (const [key, value] of Object.entries(extra)) {
    if (![COURSE_PRICING_INTENT_KEY, COURSE_CONTACT_INTENT_KEY, "_sintagma_course_consent", "__proto__", "constructor", "prototype"].includes(key)) result[key] = value;
  }
  if (selected) result[COURSE_PRICING_INTENT_KEY] = { ...selected };
  if (contact && validCourseContact(contact)) {
    result[COURSE_CONTACT_INTENT_KEY] = { v: 1, name: contact.name.trim(), email: contact.email.trim(), phone: contact.phone.trim() };
  }
  return result;
}

export function coursePricingLabel(value: Pick<CoursePricingIntent, "tier_index" | "name" | "price">): string {
  const amount = value.price === 0 ? "Бесплатно" : `${value.price.toLocaleString("ru-RU")} ₽`;
  return `${value.name} ${value.tier_index + 1} — ${amount}`;
}

/** A saved request is retained even when a separate notification is unconfirmed. */
export function courseInquiryNotificationHasWarning(result: { data?: unknown; error?: unknown }): boolean {
  if (result.error || !record(result.data) || result.data.success !== true) return true;
  return result.data.notification_warning !== undefined && result.data.notification_warning !== false;
}
