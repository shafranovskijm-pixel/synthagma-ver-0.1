-- Public school storefront only. Keep the login slug, table grants and RLS unchanged.
CREATE FUNCTION public.public_organization_showcase(p_slug text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $showcase$
  SELECT jsonb_build_object(
    'public_slug', o.public_slug, 'name', o.name, 'description', o.description,
    'logo_url', CASE WHEN logo.url ~ '^https://[^?#[:space:]]+$' THEN logo.url END,
    'is_platform', o.id = '4ac2c05a-d8b5-4e72-ba31-f2c743091d95'::uuid,
    'courses', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', c.id, 'slug', c.slug, 'title', c.title, 'description', c.description,
          'duration', c.duration, 'price', c.price, 'cover_image_url', c.cover_image_url,
          'accent_color', c.accent_color
        ) || CASE WHEN c.organization_id = '4ac2c05a-d8b5-4e72-ba31-f2c743091d95'::uuid
                       AND c.landing_content->'platform_edition' IS NOT NULL
          THEN jsonb_build_object('platform_edition', jsonb_build_object(
            'version', c.landing_content#>'{platform_edition,version}',
            'previous_course_id', c.landing_content#>>'{platform_edition,previous_course_id}',
            'previous_marketplace_id', c.landing_content#>>'{platform_edition,previous_marketplace_id}'
          )) ELSE '{}'::jsonb END
        ORDER BY c.catalog_order, c.id
      )
      FROM public.courses c
      WHERE c.organization_id = o.id
        AND c.is_published IS TRUE AND c.hidden_from_catalog IS FALSE
        AND (c.category_id IS NULL OR EXISTS (
          SELECT 1 FROM public.course_categories cat
          WHERE cat.id = c.category_id AND cat.hidden_from_catalog IS FALSE
            AND (cat.organization_id = c.organization_id OR EXISTS (
              -- An imported copy can retain the category of its exact source.
              SELECT 1 FROM public.courses src
              WHERE src.id = c.source_course_id AND src.category_id = cat.id
                AND src.organization_id = cat.organization_id
            ))
        ))
        AND (c.organization_id <> '4ac2c05a-d8b5-4e72-ba31-f2c743091d95'::uuid OR EXISTS (
          SELECT 1 FROM public.marketplace_courses m
          WHERE m.course_id = c.id AND m.organization_id = c.organization_id
            AND m.is_active IS TRUE AND m.is_validated IS TRUE
        ))
    ), '[]'::jsonb)
  )
  FROM public.organizations o
  CROSS JOIN LATERAL (SELECT COALESCE(NULLIF(o.branding->>'logo_url', ''), o.branding->>'logo') AS url) logo
  WHERE o.public_slug = p_slug AND o.public_slug IS NOT NULL
    AND length(p_slug) BETWEEN 1 AND 255 AND p_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
$showcase$;

REVOKE ALL ON FUNCTION public.public_organization_showcase(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_organization_showcase(text) TO anon, authenticated;
