CREATE TABLE public.review_generation_jobs (
 request_id uuid PRIMARY KEY, business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 visitor_hash text NOT NULL, input_hash text NOT NULL, user_id uuid,
 status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','generated','succeeded','failed','unknown')),
 provider text NOT NULL DEFAULT '', draft_payload jsonb, result jsonb, error text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.review_generation_jobs TO service_role;
ALTER TABLE public.review_generation_jobs ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX review_generation_one_active_visitor ON public.review_generation_jobs(business_id,visitor_hash) WHERE status IN ('running','generated','unknown');
ALTER TABLE public.review_drafts ADD COLUMN generation_request_id uuid;
CREATE UNIQUE INDEX review_draft_one_per_request ON public.review_drafts(generation_request_id) WHERE generation_request_id IS NOT NULL;
CREATE OR REPLACE FUNCTION public.claim_review_generation(_request_id uuid,_business_id text,_visitor_hash text,_input_hash text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 INSERT INTO public.review_generation_jobs(request_id,business_id,visitor_hash,input_hash) VALUES(_request_id,_business_id,_visitor_hash,_input_hash) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.claim_review_generation(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_review_generation(uuid,text,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.finish_review_generation(_request_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.review_generation_jobs; d public.review_drafts; p jsonb; r jsonb;
BEGIN
 SELECT * INTO j FROM public.review_generation_jobs WHERE request_id=_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
 IF j.status='succeeded' THEN RETURN j.result; END IF;
 IF j.status<>'generated' OR j.draft_payload IS NULL THEN RAISE EXCEPTION 'No complete answer to save'; END IF;
 p:=j.draft_payload;
 INSERT INTO public.review_drafts(id,client_token,business_id,rating,services,sub_services,staff_name,language,tone,length,experience,checklist,similarity,draft,source,answers,generation_request_id)
 VALUES((p->>'id')::uuid,(p->>'client_token')::uuid,j.business_id,(p->>'rating')::int,ARRAY(SELECT jsonb_array_elements_text(p->'services')),ARRAY(SELECT jsonb_array_elements_text(p->'sub_services')),p->>'staff_name',p->>'language',p->>'tone',p->>'length',p->>'experience',ARRAY(SELECT jsonb_array_elements_text(p->'checklist')),(p->>'similarity')::real,p->>'draft',p->>'source',p->'answers',j.request_id)
 ON CONFLICT(generation_request_id) WHERE generation_request_id IS NOT NULL DO NOTHING;
 SELECT * INTO STRICT d FROM public.review_drafts WHERE generation_request_id=j.request_id AND business_id=j.business_id;
 r:=jsonb_build_object('generation_request_id',j.request_id,'review_id',d.id,'business_id',d.business_id,'user_id',j.user_id,'generated_review',d.draft,'language',d.language,'tone',d.tone,'provider',j.provider,'status','succeeded','created_at',d.created_at,'review',d.draft,'draftId',d.id,'token',d.client_token);
 UPDATE public.review_generation_jobs SET status='succeeded',result=r,error=NULL,updated_at=now() WHERE request_id=j.request_id;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.finish_review_generation(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_review_generation(uuid) TO service_role;