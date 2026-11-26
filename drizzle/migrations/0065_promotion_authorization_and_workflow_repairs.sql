CREATE OR REPLACE FUNCTION public.platform_permission_ok(_perm text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT _perm IN ('businesses.view','businesses.manage','activity.view','payments.view','payments.manage','support.view','security.manage','templates.manage','ai.manage','smart_connect.manage','viewas.start','viewas.assist','admins.manage','access.manage','growth.manage','accounts.manage','accounts.access','ai_logs.view','ai_logs.delete','promotions.view','promotions.manage','promotions.approve','promotions.export') $$;

CREATE OR REPLACE FUNCTION public.has_any_business_permission(_business_id text, _permissions text[], _branch_id uuid DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT NOT public.view_as_active_for(_business_id) AND (public.can_manage_business(_business_id) OR EXISTS (
 SELECT 1 FROM public.staff_members s JOIN public.business_roles r ON r.id=s.role_id JOIN public.businesses b ON b.id=s.business_id
 WHERE s.business_id=_business_id AND r.business_id=s.business_id AND s.user_id=auth.uid() AND s.status='active' AND s.deleted_at IS NULL AND s.archived_at IS NULL
 AND r.is_active AND (s.access_expires_at IS NULL OR s.access_expires_at>now()) AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active'
 AND r.permissions && _permissions AND (r.scope='business' OR (s.branch_id IS NOT NULL AND s.branch_id=_branch_id))))
$$;

CREATE OR REPLACE FUNCTION public.my_workplaces() RETURNS TABLE (staff_id uuid, business_id text, business_name text, bid text, full_name text, job_title text, role_name text, permissions text[], role_scope text, branch_id uuid, branch_name text, shift_name text, shift_start time, shift_end time, timezone text, must_change_password boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT s.id,b.id,b.name,b.bid,s.full_name,s.job_title,r.name,CASE WHEN r.is_active THEN coalesce(r.permissions,'{}') ELSE '{}'::text[] END,coalesce(r.scope,'business'),s.branch_id,br.name,sh.name,sh.start_time,sh.end_time,b.timezone,s.must_change_password
 FROM public.staff_members s JOIN public.businesses b ON b.id=s.business_id LEFT JOIN public.business_roles r ON r.id=s.role_id AND r.business_id=s.business_id
 LEFT JOIN public.branches br ON br.id=s.branch_id AND br.deleted_at IS NULL AND br.archived_at IS NULL LEFT JOIN public.shifts sh ON sh.id=s.shift_id AND sh.is_active
 WHERE s.user_id=auth.uid() AND s.status='active' AND s.deleted_at IS NULL AND s.archived_at IS NULL AND (s.access_expires_at IS NULL OR s.access_expires_at>now())
 AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active' ORDER BY b.name
$$;

DROP POLICY IF EXISTS "Public views active public offers" ON public.promotion_offers;
CREATE POLICY "Public views active public offers" ON public.promotion_offers FOR SELECT TO anon USING (deleted_at IS NULL AND status='active' AND visibility='public' AND (starts_at IS NULL OR starts_at<=now()) AND (expires_at IS NULL OR expires_at>now()) AND (scope='platform' OR EXISTS (SELECT 1 FROM public.businesses b WHERE b.id=business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active')));
REVOKE SELECT ON public.promotion_offers FROM anon;
GRANT SELECT(id,code,kind,scope,business_id,title,description,campaign_name,discount_type,discount_value,max_discount_paise,min_purchase_paise,applicable_modules,terms,status,expires_at,used_count,max_uses) ON public.promotion_offers TO anon;
REVOKE INSERT, UPDATE, DELETE ON public.promotion_offers FROM authenticated;
GRANT INSERT(scope,business_id,kind,code,title,description,campaign_name,batch_id,discount_type,discount_value,max_discount_paise,min_purchase_paise,applicable_modules,applicable_services,stacking_policy,visibility,max_uses,per_customer_limit,assigned_customer,assigned_staff_id,terms,status,starts_at,expires_at,created_by) ON public.promotion_offers TO authenticated;
GRANT UPDATE(code,title,description,campaign_name,discount_type,discount_value,max_discount_paise,min_purchase_paise,applicable_modules,applicable_services,stacking_policy,visibility,max_uses,per_customer_limit,assigned_customer,assigned_staff_id,terms,status,starts_at,expires_at,deleted_at,updated_at) ON public.promotion_offers TO authenticated;
DROP POLICY IF EXISTS "Platform admins manage all offers" ON public.promotion_offers;
CREATE POLICY "Platform admins manage all offers" ON public.promotion_offers FOR ALL TO authenticated USING (public.has_platform_permission('promotions.manage') OR public.has_platform_permission('growth.manage') OR public.has_platform_permission('payments.manage')) WITH CHECK (public.has_platform_permission('promotions.manage') OR public.has_platform_permission('growth.manage') OR public.has_platform_permission('payments.manage'));
DROP POLICY IF EXISTS "Business users view own or public offers" ON public.promotion_offers;
CREATE POLICY "Authorized users view promotions" ON public.promotion_offers FOR SELECT TO authenticated USING (public.has_platform_permission('promotions.view') OR public.has_platform_permission('promotions.approve') OR public.has_platform_permission('promotions.export') OR (business_id IS NOT NULL AND public.has_any_business_permission(business_id,ARRAY['promotions.view','promotions.create','promotions.manage','promotions.redeem','promotions.approve','promotions.reports','loyalty.manage'])));
DROP POLICY IF EXISTS "Admins and business staff view claims" ON public.promotion_claims;
CREATE POLICY "Admins and business staff view claims" ON public.promotion_claims FOR SELECT TO authenticated USING (public.has_platform_permission('promotions.view') OR public.has_platform_permission('promotions.manage') OR public.has_platform_permission('promotions.approve') OR public.has_platform_permission('promotions.export') OR public.has_platform_permission('growth.manage') OR public.has_platform_permission('payments.manage') OR (business_id IS NOT NULL AND public.has_any_business_permission(business_id,ARRAY['promotions.view','promotions.manage','promotions.reports','loyalty.manage'])));
DROP POLICY IF EXISTS "Admins and business staff view redemptions" ON public.promotion_redemptions;
CREATE POLICY "Admins and business staff view redemptions" ON public.promotion_redemptions FOR SELECT TO authenticated USING (public.has_platform_permission('promotions.view') OR public.has_platform_permission('promotions.manage') OR public.has_platform_permission('promotions.approve') OR public.has_platform_permission('promotions.export') OR public.has_platform_permission('growth.manage') OR public.has_platform_permission('payments.view') OR (business_id IS NOT NULL AND public.has_any_business_permission(business_id,ARRAY['promotions.view','promotions.manage','promotions.redeem','promotions.reports','loyalty.manage'])));

CREATE OR REPLACE FUNCTION public.promotion_offer_validation() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF NEW.code !~ '^[A-Z0-9][A-Z0-9-]{1,59}$' THEN RAISE EXCEPTION 'Use 2–60 uppercase letters, numbers or hyphens for the code'; END IF;
 IF NEW.discount_type='percent' AND NEW.discount_value>100 THEN RAISE EXCEPTION 'Percent cannot exceed 100'; END IF;
 IF cardinality(NEW.applicable_modules)=0 OR NOT NEW.applicable_modules <@ ARRAY['subscriptions','ai_packages','shop','bookings','invoices','services','qr_nfc','marketing','loyalty','onboarding']::text[] THEN RAISE EXCEPTION 'Select valid promotion modules'; END IF;
 IF NEW.scope='business' AND NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id=NEW.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Business is unavailable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER promotion_offer_validation BEFORE INSERT OR UPDATE OF code,discount_type,discount_value,applicable_modules ON public.promotion_offers FOR EACH ROW EXECUTE FUNCTION public.promotion_offer_validation();

CREATE OR REPLACE FUNCTION public.claim_promotion_offer(_code text,_claimant_key text,_claimant_name text DEFAULT '',_claimant_contact text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_offer public.promotion_offers%rowtype; v_key text:=lower(trim(coalesce(_claimant_contact,'')));
BEGIN
 IF length(v_key)<3 OR length(v_key)>120 OR length(coalesce(_claimant_name,''))>120 THEN RETURN jsonb_build_object('ok',false,'error','Please enter a valid email or phone.'); END IF;
 SELECT * INTO v_offer FROM public.promotion_offers WHERE upper(code)=upper(trim(coalesce(_code,''))) AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR v_offer.visibility<>'public' OR v_offer.status<>'active' OR (v_offer.starts_at IS NOT NULL AND v_offer.starts_at>now()) OR (v_offer.expires_at IS NOT NULL AND v_offer.expires_at<=now()) OR (v_offer.scope='business' AND NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id=v_offer.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active')) THEN RETURN jsonb_build_object('ok',false,'error','Offer not available.'); END IF;
 IF v_offer.max_uses IS NOT NULL AND v_offer.used_count>=v_offer.max_uses THEN RETURN jsonb_build_object('ok',false,'error','Redemption limit reached.'); END IF;
 INSERT INTO public.promotion_claims(offer_id,business_id,claimant_key,claimant_name,claimant_contact) VALUES(v_offer.id,v_offer.business_id,v_key,trim(coalesce(_claimant_name,'')),v_key) ON CONFLICT DO NOTHING;
 IF FOUND THEN UPDATE public.promotion_offers SET claimed_count=claimed_count+1,updated_at=now() WHERE id=v_offer.id; END IF;
 -- Public requests never reveal whether a contact was already registered, or an existing claim identifier.
 RETURN jsonb_build_object('ok',true,'code',v_offer.code);
END $$;

CREATE OR REPLACE FUNCTION public.redeem_promotion_code(_code text,_module_key text,_order_amount_paise integer,_business_id text DEFAULT NULL,_customer_key text DEFAULT '',_idempotency_key text DEFAULT NULL,_reference text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_offer public.promotion_offers%rowtype; v_existing public.promotion_redemptions%rowtype; v_red public.promotion_redemptions%rowtype; v_discount integer:=0; v_customer text:=lower(trim(coalesce(_customer_key,''))); v_module text:=lower(trim(coalesce(_module_key,''))); v_reference text:=trim(coalesce(_reference,'')); v_key text:=nullif(trim(coalesce(_idempotency_key,'')),''); v_platform boolean; v_count integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 v_platform:=public.has_platform_permission('promotions.manage') OR public.has_platform_permission('growth.manage') OR public.has_platform_permission('payments.manage');
 IF _business_id IS NOT NULL THEN
   IF public.view_as_active_for(_business_id) OR NOT (v_platform OR public.has_any_business_permission(_business_id,ARRAY['promotions.redeem','loyalty.manage'])) THEN RAISE EXCEPTION 'Not authorized to redeem for this business' USING ERRCODE='42501'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=_business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Business is unavailable'; END IF;
 ELSIF NOT v_platform THEN RAISE EXCEPTION 'Promotion management permission required' USING ERRCODE='42501'; END IF;
 IF _order_amount_paise IS NULL OR _order_amount_paise<0 OR length(v_customer)<3 OR length(v_customer)>160 OR length(v_reference)<1 OR length(v_reference)>120 OR v_key IS NULL OR length(v_key)>120 THEN RETURN jsonb_build_object('ok',false,'error','Enter a valid sale amount, customer, sale reference and retry key.'); END IF;
 IF NOT v_module=ANY(ARRAY['subscriptions','ai_packages','shop','bookings','invoices','services','qr_nfc','marketing','loyalty','onboarding']) THEN RETURN jsonb_build_object('ok',false,'error','Unknown promotion module.'); END IF;
 -- A sale lock serializes stacking and concurrent retries; arbitrary supplied keys cannot read another tenant's result.
 PERFORM pg_advisory_xact_lock(hashtextextended('promotion-sale:'||coalesce(_business_id,'platform')||':'||v_module||':'||v_reference,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('promotion-retry:'||v_key,0));
 SELECT * INTO v_offer FROM public.promotion_offers WHERE upper(code)=upper(trim(coalesce(_code,''))) AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','Invalid coupon code.'); END IF;
 IF v_offer.scope='business' AND v_offer.business_id IS DISTINCT FROM _business_id THEN RETURN jsonb_build_object('ok',false,'error','Offer not available for this business.'); END IF;
 SELECT * INTO v_existing FROM public.promotion_redemptions WHERE idempotency_key=v_key;
 IF FOUND THEN
   IF v_existing.redeemed_by IS DISTINCT FROM auth.uid() OR v_existing.business_id IS DISTINCT FROM _business_id OR v_existing.offer_id<>v_offer.id OR v_existing.module_key<>v_module OR v_existing.order_amount_paise<>_order_amount_paise OR v_existing.customer_key<>v_customer OR v_existing.reference<>v_reference THEN RETURN jsonb_build_object('ok',false,'error','Retry key is already in use.'); END IF;
   IF v_existing.status<>'applied' THEN RETURN jsonb_build_object('ok',false,'error','This redemption was reversed. Start a new redemption.'); END IF;
   RETURN jsonb_build_object('ok',true,'idempotent',true,'redemption_id',v_existing.id,'discount_paise',v_existing.discount_paise,'final_amount_paise',v_existing.final_amount_paise);
 END IF;
 IF v_offer.status<>'active' THEN RETURN jsonb_build_object('ok',false,'error','Offer temporarily unavailable.'); END IF;
 IF v_offer.starts_at IS NOT NULL AND v_offer.starts_at>now() THEN RETURN jsonb_build_object('ok',false,'error','Offer has not started yet.'); END IF;
 IF v_offer.expires_at IS NOT NULL AND v_offer.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'error','Coupon expired.'); END IF;
 IF v_offer.visibility='invite_only' AND (v_offer.assigned_customer='' OR lower(v_offer.assigned_customer)<>v_customer) THEN RETURN jsonb_build_object('ok',false,'error','Offer not assigned to this customer.'); END IF;
 IF v_offer.assigned_customer<>'' AND lower(v_offer.assigned_customer)<>v_customer THEN RETURN jsonb_build_object('ok',false,'error','Offer not assigned to this customer.'); END IF;
 IF v_offer.assigned_staff_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.staff_members s WHERE s.id=v_offer.assigned_staff_id AND s.user_id=auth.uid() AND s.status='active') AND NOT v_platform THEN RAISE EXCEPTION 'Offer assigned to another staff member' USING ERRCODE='42501'; END IF;
 IF cardinality(v_offer.applicable_services)>0 THEN RETURN jsonb_build_object('ok',false,'error','This offer requires item-specific checkout.'); END IF;
 IF NOT v_module=ANY(v_offer.applicable_modules) THEN RETURN jsonb_build_object('ok',false,'error','Not applicable to this service.'); END IF;
 IF _order_amount_paise<v_offer.min_purchase_paise THEN RETURN jsonb_build_object('ok',false,'error','Minimum purchase requirement not met.'); END IF;
 IF v_offer.max_uses IS NOT NULL AND v_offer.used_count>=v_offer.max_uses THEN RETURN jsonb_build_object('ok',false,'error','Redemption limit reached.'); END IF;
 SELECT count(*) INTO v_count FROM public.promotion_redemptions WHERE offer_id=v_offer.id AND lower(customer_key)=v_customer AND status='applied';
 IF v_count>=v_offer.per_customer_limit THEN RETURN jsonb_build_object('ok',false,'error','Already redeemed.'); END IF;
 IF EXISTS(SELECT 1 FROM public.promotion_redemptions r JOIN public.promotion_offers o ON o.id=r.offer_id WHERE r.business_id IS NOT DISTINCT FROM _business_id AND r.module_key=v_module AND r.reference=v_reference AND r.status='applied' AND (v_offer.stacking_policy<>'stack_platform' OR o.scope<>'platform' OR o.stacking_policy='no_stack')) THEN RETURN jsonb_build_object('ok',false,'error','This offer cannot be stacked with the sale discount.'); END IF;
 IF v_offer.discount_type='percent' THEN v_discount:=floor((_order_amount_paise::bigint*least(v_offer.discount_value,100))/100)::integer; IF v_offer.max_discount_paise IS NOT NULL THEN v_discount:=least(v_discount,v_offer.max_discount_paise); END IF;
 ELSIF v_offer.discount_type IN ('fixed','cashback','wallet_credit','bundle','upgrade') THEN v_discount:=least(_order_amount_paise,v_offer.discount_value);
 ELSIF v_offer.discount_type='free_service' THEN v_discount:=_order_amount_paise;
 ELSIF v_offer.discount_type='bogo' THEN v_discount:=floor(_order_amount_paise/2)::integer; END IF;
 v_discount:=greatest(0,least(_order_amount_paise,v_discount));
 INSERT INTO public.promotion_redemptions(offer_id,business_id,module_key,customer_key,order_amount_paise,discount_paise,final_amount_paise,idempotency_key,reference,redeemed_by) VALUES(v_offer.id,_business_id,v_module,v_customer,_order_amount_paise,v_discount,_order_amount_paise-v_discount,v_key,v_reference,auth.uid()) RETURNING * INTO v_red;
 UPDATE public.promotion_offers SET used_count=used_count+1,updated_at=now() WHERE id=v_offer.id;
 UPDATE public.promotion_claims SET status='redeemed',redeemed_at=now() WHERE offer_id=v_offer.id AND lower(claimant_key)=v_customer AND status='claimed';
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),_business_id,'promotion.redeemed',jsonb_build_object('offer_id',v_offer.id,'redemption_id',v_red.id,'reference',v_reference,'discount_paise',v_discount));
 RETURN jsonb_build_object('ok',true,'idempotent',false,'redemption_id',v_red.id,'discount_paise',v_discount,'final_amount_paise',v_red.final_amount_paise);
END $$;

CREATE OR REPLACE FUNCTION public.reverse_promotion_redemption(_redemption_id uuid,_reason text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_red public.promotion_redemptions%rowtype; v_offer_id uuid; v_business text; v_platform boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 SELECT offer_id,business_id INTO v_offer_id,v_business FROM public.promotion_redemptions WHERE id=_redemption_id;
 v_platform:=public.has_platform_permission('promotions.manage') OR public.has_platform_permission('growth.manage') OR public.has_platform_permission('payments.manage');
 IF NOT FOUND OR (NOT v_platform AND (v_business IS NULL OR NOT public.has_any_business_permission(v_business,ARRAY['promotions.manage','loyalty.manage']))) OR (v_business IS NOT NULL AND public.view_as_active_for(v_business)) THEN RAISE EXCEPTION 'Not authorized to reverse this redemption' USING ERRCODE='42501'; END IF;
 -- Use the same offer-before-redemption lock order as redemption.
 PERFORM 1 FROM public.promotion_offers WHERE id=v_offer_id FOR UPDATE;
 SELECT * INTO v_red FROM public.promotion_redemptions WHERE id=_redemption_id FOR UPDATE;
 IF v_red.status='reversed' THEN RETURN jsonb_build_object('ok',true,'already_reversed',true); END IF;
 IF length(trim(coalesce(_reason,'')))=0 OR length(_reason)>240 THEN RETURN jsonb_build_object('ok',false,'error','Enter a reversal reason.'); END IF;
 UPDATE public.promotion_redemptions SET status='reversed',reversed_at=now(),reverse_reason=trim(_reason) WHERE id=v_red.id;
 UPDATE public.promotion_offers SET used_count=greatest(0,used_count-1),updated_at=now() WHERE id=v_red.offer_id;
 IF NOT EXISTS(SELECT 1 FROM public.promotion_redemptions WHERE offer_id=v_red.offer_id AND lower(customer_key)=lower(v_red.customer_key) AND status='applied') THEN UPDATE public.promotion_claims SET status='claimed',redeemed_at=NULL WHERE offer_id=v_red.offer_id AND lower(claimant_key)=lower(v_red.customer_key) AND status='redeemed'; END IF;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),v_red.business_id,'promotion.reversed',jsonb_build_object('offer_id',v_red.offer_id,'redemption_id',v_red.id,'reason',trim(_reason)));
 RETURN jsonb_build_object('ok',true,'already_reversed',false,'redemption_id',v_red.id);
END $$;
REVOKE EXECUTE ON FUNCTION public.redeem_promotion_code(text,text,integer,text,text,text,text),public.reverse_promotion_redemption(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.redeem_promotion_code(text,text,integer,text,text,text,text),public.reverse_promotion_redemption(uuid,text) TO authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.claim_promotion_offer(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_promotion_offer(text,text,text,text) TO anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.promotion_offer_validation() FROM PUBLIC,anon,authenticated;
SELECT public.apply_view_as_policies('promotion_offers');