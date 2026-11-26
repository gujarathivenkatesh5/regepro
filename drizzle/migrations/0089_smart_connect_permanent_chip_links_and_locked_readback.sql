CREATE OR REPLACE FUNCTION public.nfc_chips_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE base text; c text;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.url_mode IS DISTINCT FROM OLD.url_mode OR NEW.smart_code_id IS DISTINCT FROM OLD.smart_code_id THEN RAISE EXCEPTION 'A chip''s link mode cannot change; register a new chip instead'; END IF;
  IF OLD.status='locked' AND (NEW.fixed_url IS DISTINCT FROM OLD.fixed_url OR NEW.status<>'locked' OR NEW.writable) THEN RAISE EXCEPTION 'This chip is locked and cannot be rewritten'; END IF;
 END IF;
 IF NEW.branch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.branches WHERE id=NEW.branch_id AND business_id=NEW.business_id) THEN RAISE EXCEPTION 'The branch must belong to the assigned business'; END IF;
 IF NEW.staff_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.staff_members WHERE id=NEW.staff_id AND business_id=NEW.business_id) THEN RAISE EXCEPTION 'The staff member must belong to the assigned business'; END IF;
 IF NEW.url_mode='fixed' THEN
  IF NEW.fixed_url='' THEN RAISE EXCEPTION 'Enter the web link to store on the chip'; END IF;
  NEW.target_url:=NEW.fixed_url;
 ELSIF TG_OP='UPDATE' THEN
  NEW.target_url:=OLD.target_url;
 ELSE
  SELECT code INTO c FROM public.smart_codes WHERE id=NEW.smart_code_id;
  IF c IS NULL THEN RAISE EXCEPTION 'Smart chips need a smart code'; END IF;
  SELECT base_url INTO base FROM public.smart_connect_settings WHERE id;
  IF coalesce(base,'')='' THEN RAISE EXCEPTION 'Set the website address in Configuration first'; END IF;
  NEW.target_url:=base || '/s/' || c || '?via=nfc';
 END IF;
 IF TG_OP='UPDATE' AND NEW.target_url IS DISTINCT FROM OLD.target_url AND OLD.status IN('encoded','verified') THEN NEW.status:='pending'; END IF;
 NEW.updated_at:=now(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nfc_chips_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nfc_chips_guard() TO service_role;
CREATE OR REPLACE FUNCTION public.record_nfc_encoding(_chip_id uuid,_action text,_method text,_url text,_chip_uid text,_success boolean,_detail text DEFAULT '') RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ch public.nfc_chips; ok boolean:=coalesce(_success,false); note text:=coalesce(_detail,''); uid text:=nullif(trim(coalesce(_chip_uid,'')),'');
BEGIN
 IF NOT public.has_platform_permission('smart_connect.manage') THEN RAISE EXCEPTION 'Only Smart Connect admins can encode chips'; END IF;
 IF _action NOT IN('write','verify','lock') OR _method NOT IN('web_nfc','external_writer') THEN RAISE EXCEPTION 'Unknown encoding step'; END IF;
 SELECT * INTO ch FROM public.nfc_chips WHERE id=_chip_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Chip not found'; END IF;
 IF ch.status='locked' AND _action IN('write','lock') THEN RAISE EXCEPTION 'This chip is locked and cannot be rewritten'; END IF;
 IF _action IN('write','lock') AND ch.smart_code_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.smart_codes c WHERE c.id=ch.smart_code_id AND (c.retired_at IS NOT NULL OR c.removed_at IS NOT NULL)) THEN RAISE EXCEPTION 'This chip''s smart link is archived, deleted or retired. Restore the code first or register a new chip.'; END IF;
 IF uid IS NOT NULL AND ch.chip_uid IS NOT NULL AND uid<>ch.chip_uid THEN ok:=false; note:=trim(note || ' Different chip serial number than registered.'); END IF;
 IF ok AND _action IN('write','verify') AND coalesce(_url,'')<>ch.target_url THEN ok:=false; note:=trim(note || ' Link on the chip does not match the link it should hold.'); END IF;
 IF ok AND _action='lock' AND ch.status<>'verified' THEN RAISE EXCEPTION 'Verify the chip by reading it back before locking it'; END IF;
 INSERT INTO public.nfc_encoding_logs(chip_id,action,method,url,chip_uid,success,detail,actor_id) VALUES(_chip_id,_action,_method,coalesce(_url,''),coalesce(uid,''),ok,note,auth.uid());
 IF _action='write' THEN
  UPDATE public.nfc_chips SET status=CASE WHEN ok THEN 'encoded' ELSE 'failed' END,last_written_url=CASE WHEN ok THEN ch.target_url ELSE last_written_url END,written_at=CASE WHEN ok THEN now() ELSE written_at END,chip_uid=coalesce(chip_uid,CASE WHEN ok THEN uid END) WHERE id=_chip_id;
 ELSIF _action='verify' THEN
  UPDATE public.nfc_chips SET status=CASE WHEN ch.status='locked' THEN 'locked' WHEN ok THEN 'verified' ELSE 'failed' END,verified_at=CASE WHEN ok THEN now() ELSE verified_at END,chip_uid=coalesce(chip_uid,CASE WHEN ok THEN uid END) WHERE id=_chip_id;
 ELSIF ok THEN UPDATE public.nfc_chips SET status='locked',writable=false,locked_at=now() WHERE id=_chip_id;
 END IF;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),NULL,'nfc_chip.' || _action,jsonb_build_object('chip',_chip_id,'method',_method,'success',ok));
 RETURN CASE WHEN ok THEN 'ok' ELSE note END;
END $$;
REVOKE ALL ON FUNCTION public.record_nfc_encoding(uuid,text,text,text,text,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_nfc_encoding(uuid,text,text,text,text,boolean,text) TO authenticated,service_role;