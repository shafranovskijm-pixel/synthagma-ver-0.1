/** Only discovery; the server registry is authoritative. Never a permission or billing grant. */
export const MANAGED_RTN_ORGANIZATION_ID = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b";
export const isManagedRtnOrganization = (id: string | null | undefined) => id === MANAGED_RTN_ORGANIZATION_ID;
export function holdOrdinaryRtnTest(input: { organizationId: string | null | undefined; lessonId: string | null | undefined; lessonType: string | null | undefined; resolved: boolean; replacementRequired: boolean; testLessonId: string | null }): boolean {
  if (!isManagedRtnOrganization(input.organizationId) || input.lessonType !== "test") return false;
  // An error, offline copy or absent response cannot authorize legacy fallback.
  if (!input.resolved) return true;
  return input.replacementRequired && input.testLessonId === input.lessonId;
}
