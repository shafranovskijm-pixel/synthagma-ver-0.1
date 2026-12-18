// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Synthetic PostgreSQL database. Neither browser credentials nor a live tenant are needed.
const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const school = id(1), source = id(2), empty = id(3);
const platform = '4ac2c05a-d8b5-4e72-ba31-f2c743091d95';
const edition = { version: 1, previous_course_id: id(80), previous_marketplace_id: id(81) };
const migration = new URL('../../../migrations/20261218092000_public_organization_showcase.sql', import.meta.url);

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE unrelated;
    CREATE TABLE public.organizations (
      id uuid PRIMARY KEY, public_slug text UNIQUE, name text NOT NULL, description text,
      branding jsonb, login_slug text, email text NOT NULL DEFAULT 'internal@example.invalid'
    );
    CREATE TABLE public.course_categories (
      id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations, hidden_from_catalog boolean NOT NULL
    );
    CREATE TABLE public.courses (
      id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations,
      title text NOT NULL, category_id uuid REFERENCES course_categories, source_course_id uuid REFERENCES courses,
      slug text UNIQUE, description text, duration text, price numeric NOT NULL DEFAULT 0,
      cover_image_url text, accent_color text, is_published boolean NOT NULL DEFAULT true,
      hidden_from_catalog boolean NOT NULL DEFAULT false, catalog_order integer NOT NULL DEFAULT 0,
      landing_content jsonb DEFAULT '{"private":"internal","platform_edition":{"private":"internal"}}'
    );
    CREATE TABLE public.marketplace_courses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid NOT NULL UNIQUE REFERENCES courses,
      organization_id uuid REFERENCES organizations, is_active boolean NOT NULL, is_validated boolean NOT NULL
    );
    ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
    ALTER TABLE course_categories ENABLE ROW LEVEL SECURITY;
    ALTER TABLE marketplace_courses ENABLE ROW LEVEL SECURITY;

    INSERT INTO organizations (id,public_slug,name,description,branding,login_slug) VALUES
      ('${school}','school-1','School','Public overview','{"logo_url":"https://example.invalid/logo.png","private":"internal"}','login-only'),
      ('${source}','source','Source',NULL,NULL,NULL),
      ('${empty}','empty','Empty',NULL,'{"logo_url":"https://example.invalid/logo.png?secret=internal"}',NULL),
      ('${platform}','platform','Platform',NULL,'{"logo":"https://example.invalid/legacy.png"}',NULL);
    INSERT INTO course_categories VALUES
      ('${id(10)}','${school}',false), ('${id(11)}','${school}',true),
      ('${id(12)}','${source}',false), ('${id(13)}','${source}',false), ('${id(14)}','${source}',true);

    INSERT INTO courses (id,organization_id,title,category_id,source_course_id,is_published,hidden_from_catalog,catalog_order) VALUES
      ('${id(20)}','${source}','Source','${id(12)}',NULL,true,false,0),
      ('${id(21)}','${source}','Hidden source category','${id(14)}',NULL,true,false,0),
      ('${id(22)}','${platform}','Wrong source owner','${id(12)}',NULL,true,false,0),
      ('${id(30)}','${school}','No category',NULL,NULL,true,false,2),
      ('${id(31)}','${school}','Own category','${id(10)}',NULL,true,false,1),
      ('${id(32)}','${school}','Copy','${id(12)}','${id(20)}',true,false,2),
      ('${id(33)}','${school}','Draft',NULL,NULL,false,false,0),
      ('${id(34)}','${school}','Hidden',NULL,NULL,true,true,0),
      ('${id(35)}','${school}','Own hidden category','${id(11)}',NULL,true,false,0),
      ('${id(36)}','${school}','Foreign category','${id(12)}',NULL,true,false,0),
      ('${id(37)}','${school}','Different source category','${id(13)}','${id(20)}',true,false,0),
      ('${id(38)}','${school}','Wrong source owner','${id(12)}','${id(22)}',true,false,0),
      ('${id(39)}','${school}','Hidden copy category','${id(14)}','${id(21)}',true,false,0),
      ('${id(40)}','${empty}','Unpublished',NULL,NULL,false,false,0);
    UPDATE courses SET slug='own', description='Overview', duration='18 h', price=1450.50,
      cover_image_url='https://example.invalid/cover.jpg', accent_color='#123456' WHERE id='${id(31)}';

    INSERT INTO courses (id,organization_id,title,landing_content) VALUES
      ('${id(50)}','${platform}','Current','{"private":"internal","platform_edition":${JSON.stringify({ ...edition, private: 'internal' })}}'),
      ('${id(51)}','${platform}','Inactive',NULL),
      ('${id(52)}','${platform}','Unvalidated',NULL),
      ('${id(53)}','${platform}','Wrong listing owner',NULL),
      ('${id(54)}','${platform}','No listing',NULL);
    INSERT INTO marketplace_courses (course_id,organization_id,is_active,is_validated) VALUES
      ('${id(50)}','${platform}',true,true), ('${id(51)}','${platform}',false,true),
      ('${id(52)}','${platform}',true,false), ('${id(53)}','${source}',true,true),
      ('${id(20)}','${platform}',true,true);
  `);
  await db.exec(await readFile(migration, 'utf8'));
}, 30_000);

afterAll(async () => { await db.close(); });

function showcase(slug: string | null, role: 'anon' | 'authenticated' | 'unrelated' = 'anon') {
  return db.transaction(async tx => {
    await tx.exec(`SET LOCAL ROLE ${role}`);
    const result = await tx.query<{ data: unknown }>(
      'SELECT public.public_organization_showcase($1::text) AS data', [slug],
    );
    return result.rows[0].data;
  });
}

const card = (n: number, title: string) => ({
  id: id(n), title, slug: null, description: null, duration: null, price: 0,
  cover_image_url: null, accent_color: null,
});

describe('public_organization_showcase', () => {
  it.each(['anon', 'authenticated'] as const)('exposes only visible cards in catalog order to %s', async role => {
    expect(await showcase('school-1', role)).toEqual({
      name: 'School', public_slug: 'school-1', description: 'Public overview',
      logo_url: 'https://example.invalid/logo.png', is_platform: false,
      courses: [
        { ...card(31, 'Own category'), slug: 'own', description: 'Overview', duration: '18 h',
          price: 1450.50, cover_image_url: 'https://example.invalid/cover.jpg', accent_color: '#123456' },
        card(30, 'No category'), card(32, 'Copy'),
      ],
    });
  });

  it('returns null for unknown, login-only, partial, wildcard, malformed and null slugs', async () => {
    for (const slug of ['absent', 'login-only', 'school', 'school-%', 'school-_', 'SCHOOL-1', 'school-1 ', '', null]) {
      expect(await showcase(slug), String(slug)).toBeNull();
    }
  });

  it('distinguishes an empty storefront and suppresses a logo URL with a query', async () => {
    expect(await showcase('empty')).toEqual({
      name: 'Empty', public_slug: 'empty', description: null, logo_url: null, is_platform: false, courses: [],
    });
  });

  it('checks both platform owners, validation and activation and limits the edition marker', async () => {
    expect(await showcase('platform')).toEqual({
      name: 'Platform', public_slug: 'platform', description: null, is_platform: true,
      logo_url: 'https://example.invalid/legacy.png',
      courses: [{ ...card(50, 'Current'), platform_edition: edition }],
    });
  });

  it('grants neither PUBLIC execution nor direct table privileges', async () => {
    await expect(showcase('school-1', 'unrelated')).rejects.toMatchObject({ code: '42501' });
    const { rows } = await db.query(`
      SELECT rolname, relname FROM pg_roles CROSS JOIN pg_class
      WHERE rolname IN ('anon','authenticated','unrelated') AND relnamespace='public'::regnamespace
        AND relname IN ('organizations','courses','course_categories','marketplace_courses')
        AND (has_any_column_privilege(rolname,pg_class.oid,'SELECT,INSERT,UPDATE,REFERENCES')
          OR has_table_privilege(rolname,pg_class.oid,'DELETE,TRUNCATE,TRIGGER'))
    `);
    expect(rows).toEqual([]);
  });
});
