/** Temporary explicit pilot presentation, not a grant of API or billing authority. */
export const MANAGED_RTN_PILOT_ORGANIZATION_ID = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b";
export type RtnCoursePresentation = "pending" | "admin" | "managed" | "legacy";

/** A future administrator-managed server setting can replace this single pilot selector. */
export function rtnCoursePresentation(context: {
  organizationId: string; actorId: string | null | undefined;
  actorRole: string | null | undefined; authLoading: boolean;
}): RtnCoursePresentation {
  if (context.authLoading || !context.actorId) return "pending";
  if (context.actorRole === "admin") return "admin";
  return context.organizationId.toLowerCase() === MANAGED_RTN_PILOT_ORGANIZATION_ID ? "managed" : "legacy";
}
