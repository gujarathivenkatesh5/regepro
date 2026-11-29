ALTER TABLE public.marketing_plans ADD COLUMN voucher_limit integer,ADD COLUMN coupon_limit integer,ADD COLUMN campaign_limit integer,ADD COLUMN qr_limit integer,ADD COLUMN reach_limit integer;
CREATE FUNCTION public.marketing_plan_limits_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN IF NEW.voucher_limit<0 OR NEW.coupon_limit<0 OR NEW.campaign_limit<0 OR NEW.qr_limit<0 OR NEW.reach_limit<0 THEN RAISE EXCEPTION 'Marketing limits cannot be negative'; END IF; RETURN NEW; END $$;
CREATE TRIGGER marketing_plan_limits_guard BEFORE INSERT OR UPDATE ON public.marketing_plans FOR EACH ROW EXECUTE FUNCTION public.marketing_plan_limits_guard();
CREATE FUNCTION public.marketing_issuance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE v_limit integer; v_assignment public.business_marketing_plans; v_plan public.marketing_plans; v_count bigint; BEGIN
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
 v_limit:=v_plan.campaign_limit; SELECT count(*) INTO v_count FROM public.marketing_campaigns WHERE business_id=NEW.business_id;
 ELSE v_limit:=v_plan.qr_limit; SELECT count(*) INTO v_count FROM public.review_qr_codes WHERE business_id=NEW.business_id AND deleted_at IS NULL AND archived_at IS NULL;
 END IF;
 IF v_limit IS NOT NULL AND v_count>=v_limit THEN RAISE EXCEPTION 'Marketing plan issuance limit reached'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER marketing_issuance_guard BEFORE INSERT ON public.promotion_offers FOR EACH ROW EXECUTE FUNCTION public.marketing_issuance_guard();
CREATE TRIGGER marketing_issuance_guard BEFORE INSERT ON public.marketing_campaigns FOR EACH ROW EXECUTE FUNCTION public.marketing_issuance_guard();
CREATE TRIGGER marketing_issuance_guard BEFORE INSERT ON public.review_qr_codes FOR EACH ROW EXECUTE FUNCTION public.marketing_issuance_guard();
CREATE FUNCTION public.marketing_plan_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN INSERT INTO public.audit_logs(actor_id,action,details) VALUES(auth.uid(),'marketing_plan.'||lower(TG_OP),jsonb_build_object('record',to_jsonb(NEW),'previous',CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END)); RETURN NEW; END $$;
CREATE TRIGGER marketing_plan_audit AFTER INSERT OR UPDATE ON public.marketing_plans FOR EACH ROW EXECUTE FUNCTION public.marketing_plan_audit();
CREATE TRIGGER marketing_plan_assignment_audit AFTER INSERT OR UPDATE ON public.business_marketing_plans FOR EACH ROW EXECUTE FUNCTION public.marketing_plan_audit();
