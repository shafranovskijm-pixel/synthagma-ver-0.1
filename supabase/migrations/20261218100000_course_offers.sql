-- The offer is a separate ordered selection. Catalog, enrollment and billing stay unchanged.
CREATE TABLE public.course_offers (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE
    CHECK (organization_id <> '4ac2c05a-d8b5-4e72-ba31-f2c743091d95'::uuid),
  course_ids uuid[] NOT NULL CHECK (cardinality(course_ids) <= 100),
  active boolean NOT NULL CHECK (NOT active OR cardinality(course_ids) > 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);
CREATE TABLE public.course_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.course_offers(organization_id) ON DELETE CASCADE,
  request_id uuid NOT NULL, revision integer NOT NULL, course_id uuid NOT NULL,
  course_title text NOT NULL, name text NOT NULL, email text NOT NULL, people integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), consent boolean NOT NULL CHECK (consent),
  handled boolean NOT NULL DEFAULT false, UNIQUE(organization_id, request_id)
);
CREATE INDEX course_quotes_inbox ON public.course_quotes (organization_id, created_at DESC);
ALTER TABLE public.course_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.course_offers, public.course_quotes FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.course_offer_require_manager(p_org uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR p_org IS NULL OR p_org = '4ac2c05a-d8b5-4e72-ba31-f2c743091d95'::uuid
    OR public.account_deletion_access_allowed() IS NOT TRUE
    OR EXISTS (SELECT 1 FROM public.admin_staff WHERE user_id = auth.uid()
      AND (role NOT IN ('admin','super_admin') OR expires_at <= now()))
    OR public.can_access_organization(p_org, 'settings.write') IS NOT TRUE THEN
    RAISE insufficient_privilege USING MESSAGE = 'course_offer_forbidden';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.course_offer_require_manager(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.course_offer_manage(p_org uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE f public.course_offers;
BEGIN
  PERFORM public.course_offer_require_manager(p_org);
  SELECT * INTO f FROM public.course_offers WHERE organization_id = p_org;
  RETURN jsonb_build_object('active', coalesce(f.active,false), 'revision', coalesce(f.revision,0),
    'course_ids', coalesce(f.course_ids,'{}'), 'requests', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id',id,'course_title',course_title,'name',name,
        'email',email,'people',people,'created_at',created_at,'handled',handled)
        ORDER BY handled, created_at DESC, id)
      FROM public.course_quotes WHERE organization_id = p_org
    ),'[]'));
END $$;

CREATE FUNCTION public.course_offer_save(p_org uuid, p_ids uuid[], p_active boolean, p_revision int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE valid_ids uuid[]; v int;
BEGIN
  PERFORM public.course_offer_require_manager(p_org);
  IF p_ids IS NULL OR p_active IS NULL OR array_ndims(p_ids) > 1 OR cardinality(p_ids) > 100
    OR (p_active AND cardinality(p_ids) = 0)
    OR cardinality(p_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_ids) id) THEN
    RAISE EXCEPTION 'course_offer_invalid';
  END IF;
  -- While switching off, silently discard selections that have since disappeared.
  SELECT ARRAY(SELECT c.id FROM public.organizations o,
    jsonb_to_recordset(public.public_organization_showcase(o.public_slug)->'courses') c(id uuid)
    WHERE o.id = p_org AND c.id = ANY(p_ids) ORDER BY array_position(p_ids,c.id)) INTO valid_ids;
  IF p_active AND cardinality(valid_ids) <> cardinality(p_ids) THEN
    RAISE EXCEPTION 'course_offer_unavailable';
  END IF;
  IF p_revision = 0 THEN
    INSERT INTO public.course_offers(organization_id,course_ids,active) VALUES (p_org,valid_ids,p_active)
      ON CONFLICT DO NOTHING RETURNING revision INTO v;
  ELSE
    UPDATE public.course_offers SET active = p_active, course_ids = valid_ids, revision = revision + 1
      WHERE organization_id = p_org AND revision = p_revision RETURNING revision INTO v;
  END IF;
  IF v IS NULL THEN RAISE EXCEPTION 'course_offer_conflict'; END IF;
  RETURN jsonb_build_object('revision',v);
END $$;

CREATE FUNCTION public.course_offer_mark(p_org uuid, p_id uuid, p_handled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.course_offer_require_manager(p_org);
  UPDATE public.course_quotes SET handled = p_handled
    WHERE organization_id = p_org AND id = p_id AND p_handled IS NOT NULL;
  RETURN FOUND;
END $$;

CREATE FUNCTION public.public_course_offer(p_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH live AS MATERIALIZED (
    SELECT f.course_ids, f.revision, public.public_organization_showcase(o.public_slug) AS s
    FROM public.course_offers f JOIN public.organizations o ON o.id = f.organization_id
    WHERE f.active AND o.public_slug = p_slug
  )
  SELECT jsonb_build_object('public_slug',p_slug,'name',s->'name','logo_url',s->'logo_url',
    'revision',revision,'courses',coalesce((
      SELECT jsonb_agg(to_jsonb(c) ORDER BY array_position(course_ids,c.id))
      FROM jsonb_to_recordset(s->'courses') c(id uuid, title text, description text, duration text)
      WHERE c.id = ANY(course_ids)
    ),'[]'))
  FROM live WHERE s->'is_platform' = 'false'::jsonb AND s->>'public_slug' = p_slug
$$;

CREATE FUNCTION public.submit_course_quote(p_slug text, p_course uuid, p_revision int,
  p_name text, p_email text, p_people int, p_request_id uuid, p_consent boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE org uuid; title text; prior public.course_quotes;
BEGIN
  p_name := btrim(p_name);
  p_email := lower(btrim(p_email));
  IF p_consent IS NOT TRUE OR p_request_id IS NULL OR coalesce(p_people,0) NOT BETWEEN 1 AND 10000
    OR coalesce(length(p_name),0) NOT BETWEEN 2 AND 100 OR p_name ~ '[[:cntrl:]]'
    OR p_email IS NULL OR length(p_email) > 200
    OR p_email !~ '^[^[:space:][:cntrl:]@<>]+@[^[:space:][:cntrl:]@<>.]+([.][^[:space:][:cntrl:]@<>.]+)+$' THEN
    RAISE EXCEPTION 'course_quote_invalid';
  END IF;
  -- Serialize per school for revisions, retries and the rolling limits.
  SELECT f.organization_id INTO org FROM public.course_offers f
    JOIN public.organizations o ON o.id = f.organization_id
    WHERE o.public_slug = p_slug AND f.active AND f.revision = p_revision FOR UPDATE OF f FOR SHARE OF o;
  IF NOT FOUND THEN RAISE EXCEPTION 'course_offer_unavailable'; END IF;
  SELECT c->>'title' INTO title FROM jsonb_array_elements(public.public_course_offer(p_slug)->'courses') c
    WHERE c->>'id' = p_course::text;
  IF title IS NULL THEN RAISE EXCEPTION 'course_offer_unavailable'; END IF;
  SELECT * INTO prior FROM public.course_quotes WHERE organization_id = org AND request_id = p_request_id;
  IF FOUND THEN
    IF (prior.course_id,prior.revision,prior.name,prior.email,prior.people)
      IS DISTINCT FROM (p_course,p_revision,p_name,p_email,p_people) THEN
      RAISE EXCEPTION 'course_quote_conflict';
    END IF;
    RETURN true;
  END IF;
  IF (SELECT count(*) >= 200 OR count(*) FILTER (WHERE email = p_email) >= 5
      FROM public.course_quotes WHERE organization_id = org AND created_at > now() - interval '1 hour') THEN
    RAISE EXCEPTION 'course_quote_throttled';
  END IF;
  INSERT INTO public.course_quotes(organization_id,request_id,revision,course_id,course_title,name,email,people,consent)
    VALUES (org,p_request_id,p_revision,p_course,title,p_name,p_email,p_people,true);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.course_offer_manage(uuid), public.course_offer_save(uuid,uuid[],boolean,int),
  public.course_offer_mark(uuid,uuid,boolean), public.public_course_offer(text),
  public.submit_course_quote(text,uuid,int,text,text,int,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.course_offer_manage(uuid), public.course_offer_save(uuid,uuid[],boolean,int),
  public.course_offer_mark(uuid,uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.public_course_offer(text),
  public.submit_course_quote(text,uuid,int,text,text,int,uuid,boolean) TO anon, authenticated;
