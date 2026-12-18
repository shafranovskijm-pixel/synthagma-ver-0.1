/** A missing slug is a /c/ alias only for platform editions. */
export function publicCoursePath(course: { id: string; slug: string | null }, platform: boolean) {
  const slug = course.slug?.trim();
  if (slug) return `/c/${encodeURIComponent(slug)}`;
  return platform ? `/c/${course.id}` : `/course/${course.id}/landing`;
}
