import { z } from "zod";
import { MARKETPLACE_ORG_ID } from "@/constants/marketplace";
import { supabase } from "@/integrations/supabase/client";
import { currentCatalogEditions } from "@/lib/platformCatalogEditions";

const card = z.object({
  id: z.string().uuid(),
  title: z.string(),
  slug: z.string().nullable(),
  description: z.string().nullable(),
  duration: z.string().nullable(),
  price: z.number().finite(),
  cover_image_url: z.string().nullable(),
  accent_color: z.string().nullable(),
  platform_edition: z.unknown().optional(),
}).transform(row => ({ ...row, id: row.id, slug: row.slug }));
const showcase = z.object({
  name: z.string(),
  public_slug: z.string(),
  description: z.string().nullable(),
  logo_url: z.string().nullable(),
  is_platform: z.boolean(),
  courses: z.array(card),
});
export type OrganizationShowcaseData = z.infer<typeof showcase>;

type ShowcaseRpc = (name: "public_organization_showcase", args: { p_slug: string }) =>
  PromiseLike<{ data: unknown; error: unknown }>;

export async function loadOrganizationShowcase(slug: string): Promise<OrganizationShowcaseData | null> {
  if (!slug || slug.length > 255 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  const read = supabase.rpc.bind(supabase) as unknown as ShowcaseRpc;
  const { data, error } = await read("public_organization_showcase", { p_slug: slug });
  if (error) throw error;
  if (data === null) return null;
  const result = showcase.parse(data);
  if (result.public_slug !== slug) throw new Error("Unexpected school in showcase response");
  if (result.is_platform) {
    result.courses = await currentCatalogEditions(MARKETPLACE_ORG_ID, result.courses);
  }
  return result;
}
