CREATE OR REPLACE FUNCTION public.bulk_qr_visit(_qr text, _hash text, _visitor text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE q public.bulk_qr_inventory; BEGIN
 SELECT * INTO q FROM public.bulk_qr_inventory WHERE qr_id=_qr AND token_hash=_hash AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR q.status IN('revoked','deleted','suspended','recalled') THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM public.bulk_qr_events WHERE qr_id=q.id AND event='link_open' AND visitor_hash=_visitor AND created_at>now()-interval '5 minutes') THEN RETURN false; END IF;
 INSERT INTO public.bulk_qr_events(qr_id,event,visitor_hash) VALUES(q.id,'link_open',left(_visitor,100));
 UPDATE public.bulk_qr_inventory SET status='opened' WHERE id=q.id AND status IN('available','shared');
 RETURN true; END $function$;