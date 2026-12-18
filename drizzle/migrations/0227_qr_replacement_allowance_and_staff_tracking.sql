CREATE OR REPLACE FUNCTION public.marketing_issuance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_limit integer; v_assignment public.business_marketing_plans; v_plan public.marketing_plans; v_count bigint;
BEGIN
 IF NEW.business_id IS NULL THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('marketing-limit:'||NEW.business_id,0));
 SELECT * INTO v_assignment FROM public.business_marketing_plans WHERE business_id=NEW.business_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 SELECT * INTO v_plan FROM public.marketing_plans WHERE id=v_assignment.marketing_plan_id;
 IF NOT FOUND OR v_assignment.status<>'active' OR v_plan.status<>'active' OR (v_assignment.expires_at IS NOT NULL AND v_assignment.expires_at<=now()) THEN RAISE EXCEPTION 'Assigned marketing plan is unavailable'; END IF;
 IF TG_TABLE_NAME='promotion_offers' THEN
   v_limit:=CASE WHEN NEW.kind='voucher' THEN v_plan.voucher_limit ELSE v_plan.coupon_limit END;
   SELECT count(*) INTO v_count FROM public.promotion_offers WHERE business_id=NEW.business_id AND kind=NEW.kind AND deleted_at IS NULL;
 ELSIF TG_TABLE_NAME='marketing_campaigns' THEN
   v_limit:=v_plan.campaign_limit;
   SELECT count(*) INTO v_count FROM public.marketing_campaigns WHERE business_id=NEW.business_id;
 ELSE
   v_limit:=v_plan.qr_limit;
   SELECT count(*) INTO v_count FROM public.review_qr_codes WHERE business_id=NEW.business_id AND deleted_at IS NULL AND archived_at IS NULL AND replaced_at IS NULL;
 END IF;
 IF v_limit IS NOT NULL AND v_count>=v_limit THEN RAISE EXCEPTION 'Marketing plan issuance limit reached'; END IF;
 RETURN NEW;
END $$;

COMMENT ON COLUMN public.growth_events.staff_id IS 'QR staff attribution: staff_members.id when present, otherwise business_team.id. Resolve the staff label through the referenced QR row; this is not a staff permission or foreign-key field.';
CREATE OR REPLACE FUNCTION public.growth_event_qr() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE src text := coalesce(NEW.source, ''); q record;
BEGIN
 IF NEW.qr_id IS NULL THEN
   IF src = '' AND NEW.draft_id IS NOT NULL THEN SELECT coalesce(source, '') INTO src FROM public.review_drafts WHERE id = NEW.draft_id; END IF;
   IF coalesce(src, '') = '' AND NEW.session_id IS NOT NULL THEN
     SELECT coalesce(draft_payload->>'source', '') INTO src FROM public.review_generation_jobs WHERE request_id = NEW.session_id;
   END IF;
   IF coalesce(src, '') = '' THEN RETURN NEW; END IF;
 END IF;
 SELECT id, kind, coalesce(staff_member_id, team_member_id) AS staff INTO q
 FROM public.review_qr_codes WHERE business_id = NEW.business_id
   AND CASE WHEN NEW.qr_id IS NOT NULL THEN id = NEW.qr_id ELSE code = src END;
 IF NOT FOUND THEN RETURN NEW; END IF;
 NEW.qr_id := q.id; NEW.qr_type := q.kind; NEW.staff_id := q.staff;
 IF NEW.session_id IS NOT NULL THEN
   UPDATE public.growth_events SET qr_id = q.id, qr_type = q.kind, staff_id = q.staff WHERE session_id = NEW.session_id AND business_id = NEW.business_id AND qr_id IS NULL;
 END IF;
 RETURN NEW;
END $$;