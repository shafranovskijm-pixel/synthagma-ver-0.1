import { supabase } from "@/integrations/supabase/client";

export type Edition = {
  id: string;
  courseId: string;
  title: string;
  summary: string;
  revision: number;
  current: number;
  date: string;
  via: "manual" | "automatic" | null;
};
export type UpdateFeed = { automatic: boolean; changedAt: string | null; courses: Edition[] };
export const courseFeedChanged = "sintagma:course-update-feed";

type CourseRPC = (name: "student_course_updates" | "set_student_course_updates" | "student_course_material",
  args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
async function call(name: Parameters<CourseRPC>[0], actor: string, args: Record<string, unknown>) {
  if (!actor) throw Error("Missing actor");
  const { data, error } = await (supabase.rpc as unknown as CourseRPC)(name, {p_actor:actor, ...args});
  if (error) throw error;
  return data;
}
export async function studentUpdates(actor: string, ids: string[] = []): Promise<UpdateFeed> {
  const data = await call("student_course_updates",actor,{p_accept:ids}) as UpdateFeed;
  if (!data || typeof data.automatic !== "boolean" || !Array.isArray(data.courses)) throw Error("No course feed");
  return data;
}
export async function setAutomatic(actor: string, automatic: boolean, origin: "registration"|"settings", expected: string|null) {
  const data = await call("set_student_course_updates",actor,{
    p_automatic:automatic, p_origin:origin, p_expected:expected,
  }) as Pick<UpdateFeed,"automatic"|"changedAt">;
  if (!data?.changedAt || data.automatic!==automatic) throw Error("Choice was not saved");
  return data;
}
export async function registerAutomatic(requested:boolean, result:{user_id?:string;is_existing?:boolean;success?:boolean}, signedIn?:string) {
  if (!requested) return;
  if (!signedIn || signedIn!==result.user_id || result.is_existing!==false || !result.success) {
    throw Error("Confirm the preference in the authenticated profile");
  }
  await setAutomatic(signedIn,true,"registration",null);
}
export async function studentMaterial(actor:string, course:string, enrollment:string, lesson:string) {
  const data = await call("student_course_material",actor,{
    p_course:course,p_enrollment:enrollment,p_lesson:lesson,
  }) as {revision:number;body:string}|null;
  return data && typeof data.body==="string" && data.body.trim() ? data : null;
}
