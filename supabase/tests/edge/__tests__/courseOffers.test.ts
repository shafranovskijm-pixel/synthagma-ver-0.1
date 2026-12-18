// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const db = new PGlite();
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const a = id(1), b = id(2), platform = '4ac2c05a-d8b5-4e72-ba31-f2c743091d95';
const owner = id(3), outsider = id(4), admin = id(5), viewer = id(6), sales = id(7), expired = id(8);
const course = id(10), second = id(11), foreign = id(12);
const migration = (name: string) => readFile(new URL('../../../migrations/' + name + '.sql', import.meta.url), 'utf8');

beforeAll(async () => {
  await db.exec(
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE unrelated; CREATE SCHEMA auth;" +
    "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;" +
    "CREATE FUNCTION public.account_deletion_access_allowed() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.revoked',true) = 'no' $$;" +
    "CREATE TABLE admin_staff(user_id uuid PRIMARY KEY, role text, expires_at timestamptz);" +
    "INSERT INTO admin_staff VALUES ('" + admin + "','admin',null),('" + viewer + "','viewer',null),('" + sales + "','sales_manager',null),('" + expired + "','admin',now());" +
    "CREATE FUNCTION can_access_organization(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT $2 = 'settings.write' AND (" +
    "(auth.uid()='" + owner + "' AND $1 = '" + a + "') OR (auth.uid()='" + outsider + "' AND $1 = '" + b + "') OR EXISTS(SELECT FROM public.admin_staff WHERE user_id = auth.uid())) $$;" +
    "CREATE TABLE organizations(id uuid PRIMARY KEY, name text, public_slug text UNIQUE, description text, branding jsonb);" +
    "CREATE TABLE course_categories(id uuid,organization_id uuid,hidden_from_catalog boolean);" +
    "CREATE TABLE courses(id uuid PRIMARY KEY, organization_id uuid, title text, slug text, description text, duration text, " +
    " price numeric DEFAULT 0, cover_image_url text, accent_color text, landing_content jsonb, catalog_order int, " +
    " category_id uuid, source_course_id uuid, hidden_from_catalog boolean DEFAULT false, is_published boolean DEFAULT true);" +
    "CREATE TABLE marketplace_courses(course_id uuid,organization_id uuid,is_active boolean,is_validated boolean);" +
    "INSERT INTO organizations VALUES ('" + a + "','First','a',null,'{\"logo\":\"https://example.invalid/icon\"}')," +
    "('" + b + "','Second','b',null,null),('" + platform + "','Platform','platform',null,null);" +
    "INSERT INTO course_categories VALUES ('" + id(24) + "','" + a + "',true);" +
    "INSERT INTO courses(id,organization_id,title,price,description,duration) VALUES ('" + course + "','" + a + "','One',1200,'About','4 h')," +
    "('" + second + "','" + a + "','Two',0,null,null),('" + foreign + "','" + b + "','Other',50,null,null);" +
    "INSERT INTO courses(id,organization_id,title,is_published,hidden_from_catalog,category_id) VALUES " +
    "('" + id(20) + "','" + a + "','Draft',false,false,null),('" + id(21) + "','" + a + "','Hidden',true,true,null)," +
    "('" + id(22) + "','" + a + "','Hidden category',true,false,'" + id(24) + "');" +
    "ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon, authenticated;" +
    "ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;"
  );
  await db.exec(await migration('20261218092000_public_organization_showcase'));
  await db.exec(await migration('20261218100000_course_offers'));
}, 30_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.exec("TRUNCATE course_offers,course_quotes; UPDATE courses SET is_published = true WHERE id = '" + course + "';");
});

type Actor = string | null;
function call(actor: Actor, fn: string, args: unknown[], revoked = false) {
  return db.transaction(async tx => {
    await tx.query("SELECT set_config('test.actor',$1,true), set_config('test.revoked',$2,true)", [actor ?? '', revoked ? 'yes' : 'no']);
    await tx.exec(actor ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon');
    const sql = 'SELECT public.' + fn + '(' + args.map((_,i) => '$' + (i+1)).join(',') + ') AS data';
    return (await tx.query<{data: unknown}>(sql, args)).rows[0].data;
  });
}
const manage = (org = a, actor: Actor = owner) => call(actor, 'course_offer_manage', [org]);
const save = (ids = [course], revision = 0, active = true, org = a, actor: Actor = owner) =>
  call(actor, 'course_offer_save', [org, '{' + ids.join(',') + '}', active, revision]);
const view = (slug = 'a', actor: Actor = null) => call(actor, 'public_course_offer', [slug]);
const defaults = { slug: 'a', course, revision: 1, name: ' Анна ', email: ' TEST@example.invalid ', people: 20, key: id(50), consent: true };
const submit = (partial: Partial<typeof defaults> = {}, actor: Actor = null) =>
  call(actor, 'submit_course_quote', Object.values({ ...defaults, ...partial }));

describe('Isolated guest course offers', () => {
  it('keeps private tables and the guard inaccessible, restricts RPCs by role', async () => {
    const result = await db.query(
      "SELECT rolname,relname FROM pg_roles CROSS JOIN pg_class WHERE rolname IN ('anon','authenticated','unrelated') " +
      "AND relname IN ('course_offers','course_quotes') AND has_table_privilege(rolname,pg_class.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')");
    expect(result.rows).toEqual([]);
    const grants = await db.query(
      "SELECT rolname,proname FROM pg_roles CROSS JOIN pg_proc WHERE rolname IN ('anon','authenticated','unrelated') " +
      "AND proname IN ('course_offer_require_manager','course_offer_manage','course_offer_mark','course_offer_save','public_course_offer','submit_course_quote') " +
      "AND has_function_privilege(rolname,pg_proc.oid,'EXECUTE') ORDER BY 1,2");
    expect(grants.rows).toEqual([
      ...['public_course_offer','submit_course_quote'].map(proname => ({rolname:'anon',proname})),
      ...['course_offer_manage','course_offer_mark','course_offer_save','public_course_offer','submit_course_quote'].map(proname => ({rolname:'authenticated',proname})),
    ]);
  });

  it('denies foreign, revoked, limited and expired actors on management actions, excludes platform', async () => {
    expect(await manage()).toEqual({course_ids: [], revision:0, active:false, requests:[]});
    expect(await manage(a, admin)).toEqual(await manage());
    await expect(manage(a,null)).rejects.toMatchObject({code:'42501'});
    await expect(manage(platform,admin)).rejects.toThrow('course_offer_forbidden');
    await expect(save([],0,false,platform,admin)).rejects.toThrow('course_offer_forbidden');
    await expect(call(owner,'course_offer_manage',[a],true)).rejects.toThrow('course_offer_forbidden');
    for (const actor of [outsider, viewer, sales, expired]) {
      await expect(manage(a,actor)).rejects.toThrow('course_offer_forbidden');
      await expect(save([course],0,true,a,actor)).rejects.toThrow('course_offer_forbidden');
      await expect(call(actor,'course_offer_mark',[a,id(51),true])).rejects.toThrow('course_offer_forbidden');
    }
    expect(await view('platform')).toBeNull();
  });

  it('exposes only the current selected public cards, in the configured order', async () => {
    expect(await view()).toBeNull();
    expect(await save([second,course])).toEqual({revision:1});
    const data = {public_slug:'a',name:'First',logo_url:'https://example.invalid/icon',revision:1,courses:[
      {id:second,title:'Two',duration:null,description:null},{id:course,title:'One',description:'About',duration:'4 h'},
    ]};
    expect(await view()).toEqual(data);
    expect(await view('a',outsider)).toEqual(data);
    expect(await view('a%')).toBeNull();
    expect(await view('b')).toBeNull();
    await expect(save([course])).rejects.toThrow('course_offer_conflict');
    expect(await save([second],1)).toEqual({revision:2});
    await expect(save([],1,false)).rejects.toThrow('course_offer_conflict');
    await expect(submit({course:second})).rejects.toThrow('course_offer_unavailable');
    await expect(submit({revision:2})).rejects.toThrow('course_offer_unavailable');
    expect(await save([],2,false)).toEqual({revision:3});
    expect(await view()).toBeNull();
    await expect(submit({revision:3})).rejects.toThrow('course_offer_unavailable');
  });

  it('rejects invalid and nonpublic selections, checks visibility again before each request and allows closing', async () => {
    for (const ids of [[], [course,course], Array.from({length:101},(_,i)=>id(100+i))]) {
      await expect(save(ids)).rejects.toThrow('course_offer_invalid');
    }
    for (const c of [foreign,id(20),id(21),id(22),id(23)]) {
      await expect(save([course,c])).rejects.toThrow('course_offer_unavailable');
    }
    await save([course,second]);
    await db.query('UPDATE courses SET is_published=false WHERE id=$1', [course]);
    expect(await view()).toMatchObject({courses:[{id:second}]});
    await expect(submit()).rejects.toThrow('course_offer_unavailable');
    expect(await save([course,second],1,false)).toEqual({revision:2});
    expect(await manage()).toMatchObject({active:false,course_ids:[second]});
    expect(await view()).toBeNull();
  });

  it('deduplicates retries, protects contacts and isolates handling by tenant', async () => {
    await save();
    await save([foreign],0,true,b,outsider);
    const before = await view();
    expect(await submit()).toBe(true);
    expect(await submit({},outsider)).toBe(true);
    await expect(submit({people:21})).rejects.toThrow('course_quote_conflict');
    await expect(submit({slug:'b'})).rejects.toThrow('course_offer_unavailable');
    expect(await view()).toEqual(before);
    expect(await manage(b,outsider)).toMatchObject({requests:[]});
    const state = await manage() as {requests:{id:string}[]};
    expect(state.requests).toEqual([{id:expect.any(String),course_title:'One',name:'Анна',email:'test@example.invalid',
      people:20,created_at:expect.any(String),handled:false}]);
    const request = state.requests[0].id;
    expect(request).not.toEqual(defaults.key);
    expect(await call(outsider,'course_offer_mark',[b,request,true])).toBe(false);
    expect(await call(owner,'course_offer_mark',[a,request,true])).toBe(true);
    expect(await manage()).toMatchObject({requests:[{handled:true}]});
  });

  it('requires explicit consent, valid recipient details and a bounded group size', async () => {
    await save();
    for(const fields of [{consent:false},{name:'x'},{name:'x'.repeat(101)},{name:'aa\n\r'},{email:'bad'},{email:'test@bad domain.local'},
      {email:'a'.repeat(195)+'@b.com'},{people:0},{people:10001}]) {
      await expect(submit(fields)).rejects.toThrow('course_quote_invalid');
    }
    expect(await submit({name:'АБ',people:1,email:'a'.repeat(194)+'@b.com'})).toBe(true);
    expect(await submit({key:id(51),name:'Ю'.repeat(100),people:10000})).toBe(true);
  });

  it('limits new contacts per email and per center without breaking exact retries', async () => {
    await save();
    for(let n=50;n<55;n++) expect(await submit({key:id(n)})).toBe(true);
    await expect(submit({key:id(55),email:'test@example.invalid'})).rejects.toThrow('course_quote_throttled');
    expect(await submit()).toBe(true);
    await db.query("INSERT INTO course_quotes(organization_id,request_id,revision,course_id,course_title,name,email,people,consent) " +
      "SELECT $1,gen_random_uuid(),1,$2,'One','Test','x@example.invalid',2,true FROM generate_series(1,195)", [a,course]);
    await expect(submit({key:id(55),email:'other@example.invalid'})).rejects.toThrow('course_quote_throttled');
    expect(await submit()).toBe(true);
  });
});
