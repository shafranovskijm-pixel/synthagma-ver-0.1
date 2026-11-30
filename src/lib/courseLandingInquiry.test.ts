import { describe, expect, it } from "vitest";
import { COURSE_CONTACT_INTENT_KEY as contactKey, COURSE_PRICING_INTENT_KEY as key, courseInquiryExtra, courseInquiryNotificationHasWarning, coursePricingChoices, readCourseContactIntent, readCoursePricingIntent, selectedCoursePricing, validateCoursePricingIntent } from "./courseLandingInquiry";
const tiers = Object.freeze([{ name: "Тариф", price: 6000 }, { name: "Тариф", price: 0 }, { name: "Тариф", price: 60000 }].map(Object.freeze));
describe("course inquiry preferences are not payments or entitlements", () => {
  it("keeps duplicate names, original indices and configured amounts unchanged", () => {
    expect(coursePricingChoices(tiers)).toEqual([{ index: 0, name: "Тариф", price: 6000 }, { index: 1, name: "Тариф", price: 0 }, { index: 2, name: "Тариф", price: 60000 }]);
    expect(selectedCoursePricing(tiers, 2)).toEqual({ v: 1, tier_index: 2, name: "Тариф", price: 60000, currency: "RUB" });
  });
  it("preserves zero as a manual inquiry preference without an access/payment flag", () => {
    const value = selectedCoursePricing(tiers, 1)!;
    expect(value.price).toBe(0); expect(Object.keys(value).sort()).toEqual(["currency", "name", "price", "tier_index", "v"]);
  });
  it("requires an explicit valid index and never chooses a popular or first tier implicitly", () => {
    for (const index of [null, undefined, -1, 1.5, 3]) expect(selectedCoursePricing(tiers, index)).toBeNull();
  });
  it("merges custom fields without mutating them and reserves typed preference/contact keys", () => {
    const custom = Object.freeze({ comment: "Уточнить расписание", [key]: { v: 8 }, [contactKey]: "stale" });
    const extra = courseInquiryExtra(custom, selectedCoursePricing(tiers, 2), { name: " QA Applicant ", email: " applicant@example.invalid ", phone: " +70000000000 " });
    expect(extra.comment).toBe(custom.comment); expect(custom[key]).toEqual({ v: 8 });
    expect(readCoursePricingIntent(extra)?.price).toBe(60000);
    expect(readCourseContactIntent(extra)).toEqual({ v: 1, name: "QA Applicant", email: "applicant@example.invalid", phone: "+70000000000" });
  });
  it("does not let custom fields forge a selected plan when no plan is selected", () => {
    expect(readCoursePricingIntent(courseInquiryExtra({ [key]: selectedCoursePricing(tiers, 0) }, null))).toBeNull();
  });
  it("treats old or malformed stored metadata as unknown", () => {
    for (const extra of [null, [], {}, { [key]: { v: 2 } }, { [key]: { v: 1, tier_index: 0, name: "Тариф", price: "6000", currency: "RUB" } }, { [key]: { v: 1, tier_index: 0, name: "<b>bad</b>", price: 6000, currency: "RUB" } }]) expect(readCoursePricingIntent(extra)).toBeNull();
  });
  it("rejects an altered amount/index snapshot against current server-owned tiers", () => {
    const intent = selectedCoursePricing(tiers, 2)!;
    expect(validateCoursePricingIntent({ [key]: intent }, tiers)).toEqual(intent);
    expect(validateCoursePricingIntent({ [key]: { ...intent, price: 1 } }, tiers)).toBeNull();
    expect(validateCoursePricingIntent({ [key]: intent }, [{ name: "Тариф", price: 5 }])).toBeNull();
  });
  it("rejects unsafe contact content and invalid tier data", () => {
    expect(readCourseContactIntent({ [contactKey]: { v: 1, name: "<script>", email: "x", phone: "" } })).toBeNull();
    expect(coursePricingChoices([{ name: "Тариф", price: NaN }, { name: "", price: 0 }, { name: "Тариф", price: -1 }])).toEqual([]);
  });
  it("keeps saved inquiries separate from notification delivery outcomes", () => {
    expect(courseInquiryNotificationHasWarning({ data: { success: true } })).toBe(false);
    expect(courseInquiryNotificationHasWarning({ data: { success: true, notification_warning: false } })).toBe(false);
    expect(courseInquiryNotificationHasWarning({ data: { success: true, notification_warning: true } })).toBe(true);
    expect(courseInquiryNotificationHasWarning({ data: { success: false, request_saved: true } })).toBe(true);
    expect(courseInquiryNotificationHasWarning({ error: Error("Network outcome unknown") })).toBe(true);
  });
});
