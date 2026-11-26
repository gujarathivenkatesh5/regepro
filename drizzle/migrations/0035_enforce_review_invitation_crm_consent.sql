CREATE OR REPLACE FUNCTION public.review_invitation_crm_consent(_business_id text, _channel text, _recipient text)
RETURNS TABLE(matched boolean, consented boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target text := trim(coalesce(_recipient, ''));
  v_target_digits text;
BEGIN
  IF NOT public.can_manage_business(_business_id) THEN
    RAISE EXCEPTION 'You cannot manage review invitations for this business';
  END IF;
  IF _channel NOT IN ('whatsapp', 'sms', 'email', 'link') THEN
    RAISE EXCEPTION 'Invalid invitation channel';
  END IF;
  v_target_digits := regexp_replace(v_target, '\D', '', 'g');
  IF length(v_target_digits) = 10 THEN v_target_digits := '91' || v_target_digits; END IF;

  RETURN QUERY
  WITH matching AS (
    SELECT
      (coalesce(c.status, '') <> 'do_not_contact' AND CASE _channel
        WHEN 'email' THEN coalesce(c.consent_email, false)
        WHEN 'sms' THEN coalesce(c.consent_sms, false)
        WHEN 'whatsapp' THEN coalesce(c.consent_whatsapp, false)
        ELSE (coalesce(c.consent_email, false) OR coalesce(c.consent_sms, false) OR coalesce(c.consent_whatsapp, false))
      END) AS allowed
    FROM public.customers c
    WHERE c.business_id = _business_id AND v_target <> '' AND (
      (_channel = 'email' AND lower(trim(coalesce(c.email, ''))) = lower(v_target))
      OR (_channel IN ('whatsapp', 'sms') AND v_target_digits <> '' AND
        (CASE WHEN length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) = 10
          THEN '91' || regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')
          ELSE regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') END) = v_target_digits)
      OR (_channel = 'link' AND (
        lower(trim(coalesce(c.email, ''))) = lower(v_target)
        OR (v_target_digits <> '' AND
          (CASE WHEN length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) = 10
            THEN '91' || regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')
            ELSE regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') END) = v_target_digits)
      ))
    )
  )
  SELECT EXISTS (SELECT 1 FROM matching), coalesce(bool_and(matching.allowed), false) FROM matching;
END;
$$;
REVOKE ALL ON FUNCTION public.review_invitation_crm_consent(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_invitation_crm_consent(text, text, text) TO authenticated, service_role;