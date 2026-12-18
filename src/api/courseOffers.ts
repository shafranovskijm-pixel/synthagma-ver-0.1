import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { getBaseUrl } from "@/utils/getBaseUrl";

const id = z.string().uuid();
const revision = z.number().int().positive();
const slugFormat = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const program = z.object({
  id,
  title: z.string().min(1),
  description: z.string().nullable(),
  duration: z.string().nullable(),
});
const offer = z.object({
  public_slug: z.string(),
  name: z.string().min(1),
  logo_url: z.string().nullable(),
  revision,
  courses: z.array(program).max(100),
});
const manager = z.object({
  active: z.boolean(),
  revision: z.number().int().nonnegative(),
  course_ids: z.array(id).max(100),
  requests: z.array(z.object({
    id,
    course_title: z.string(),
    name: z.string(),
    email: z.string(),
    people: z.number().int().positive(),
    created_at: z.string(),
    handled: z.boolean(),
  })),
});
export type CourseOfferManager = z.infer<typeof manager>;
export type PublicCourseOffer = z.infer<typeof offer>;
export type OfferedProgram = z.infer<typeof program>;

export function courseOfferUrl(slug: string) {
  if (slug.length > 255 || !slugFormat.test(slug)) return "";
  return getBaseUrl() + "/o/" + slug + "/kp";
}

// Keep the RPC surface narrow while the generated Supabase types catch up.
type Method = "course_offer_manage" | "course_offer_save" | "course_offer_mark"
  | "public_course_offer" | "submit_course_quote";
type Call = (method: Method, params: Record<string, unknown>) =>
  PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;

async function call<T extends z.ZodTypeAny>(method: Method, params: Record<string, unknown>, schema: T): Promise<z.infer<T>> {
  const rpc = supabase.rpc.bind(supabase) as unknown as Call;
  const { data, error } = await rpc(method, params);
  if (error) {
    const code = error.message || "";
    if (error.code === "42501") throw new Error("Нет доступа к настройкам этого центра.");
    if (error.code === "40001" || /conflict|revision|stale/i.test(code))
      throw new Error("Подборка изменилась. Обновите страницу и проверьте программы.");
    if (/rate_limit|too_many|throttled/i.test(code)) throw new Error("Слишком много запросов. Пожалуйста, повторите позже.");
    if (code === "course_quote_invalid") throw new Error("Проверьте имя, электронную почту и количество слушателей.");
    if (/not_available|unavailable|invalid_course|hidden/i.test(code))
      throw new Error("Программа недоступна. Обновите список и выберите другую.");
    throw new Error("Не удалось подтвердить операцию. Проверьте соединение и повторите.");
  }
  const result = schema.safeParse(data);
  if (!result.success) throw new Error("Сервер не подтвердил операцию. Обновите страницу и проверьте результат.");
  return result.data;
}

export function loadOfferManager(org: string): Promise<CourseOfferManager> {
  return call("course_offer_manage", { p_org: org }, manager);
}

export async function saveCourseOffer(org: string, ids: string[], active: boolean, version: number): Promise<number> {
  const result = await call("course_offer_save",
    { p_org: org, p_ids: ids, p_active: active, p_revision: version }, z.object({ revision }));
  return result.revision;
}

export async function markCourseQuote(org: string, request: string, handled: boolean): Promise<void> {
  await call("course_offer_mark", { p_org: org, p_id: request, p_handled: handled }, z.literal(true));
}

export async function loadPublicCourseOffer(slug: string): Promise<PublicCourseOffer | null> {
  if (!courseOfferUrl(slug)) return null;
  const data = await call("public_course_offer", { p_slug: slug }, offer.nullable());
  if (data && (data.public_slug !== slug || new Set(data.courses.map(c => c.id)).size !== data.courses.length))
    throw new Error("Не удалось подтвердить список программ.");
  return data;
}

export const quoteContact = z.object({
  name: z.string().trim().min(2).max(100).regex(/^[^\u0000-\u001f\u007f]+$/),
  email: z.string().trim().email().max(200),
  people: z.number().int().min(1).max(10000),
  consent: z.literal(true),
});

export async function submitCourseQuote(slug: string, course: string, version: number, requestId: string,
  contact: z.infer<typeof quoteContact>): Promise<void> {
  const { name, email, people, consent } = quoteContact.parse(contact);
  await call("submit_course_quote", {
    p_slug: slug, p_course: course, p_revision: version, p_request_id: requestId,
    p_name: name, p_email: email, p_people: people, p_consent: consent,
  }, z.literal(true));
}
