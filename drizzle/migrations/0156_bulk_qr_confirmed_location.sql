DO $migration$
DECLARE old_definition text; new_definition text;
BEGIN
  SELECT pg_get_functiondef('public.bulk_qr_activate_public(text,text,jsonb,text)'::regprocedure) INTO old_definition;
  new_definition := replace(old_definition,
    'manual_review_url,logo_url,account_status,subscription_status,demo_end_date,setup_completed)',
    'manual_review_url,logo_url,account_status,subscription_status,demo_end_date,setup_completed,country,postal_code,latitude,longitude)');
  new_definition := replace(new_definition,
    'CASE WHEN v_trial THEN current_date + s.trial_days ELSE NULL END, true)',
    'CASE WHEN v_trial THEN current_date + s.trial_days ELSE NULL END, true, left(coalesce(nullif(trim(_data->>''country''),''''),''India''),100), left(coalesce(_data->>''postalCode'',''''),30), nullif(_data->>''latitude'','''')::double precision, nullif(_data->>''longitude'','''')::double precision)');
  IF new_definition = old_definition OR position('setup_completed,country,postal_code,latitude,longitude)' in new_definition) = 0 OR position('nullif(_data->>''latitude''' in new_definition) = 0 THEN
    RAISE EXCEPTION 'Registration function changed; inspect before applying location persistence';
  END IF;
  new_definition := replace(new_definition, 'BEGIN' || chr(10) || '  IF _manage_hash',
    'BEGIN' || chr(10) || '  IF (_data->>''latitude'') IS NOT NULL AND (nullif(_data->>''latitude'','''')::double precision NOT BETWEEN -90 AND 90) THEN RAISE EXCEPTION ''Invalid latitude''; END IF;' || chr(10) || '  IF (_data->>''longitude'') IS NOT NULL AND (nullif(_data->>''longitude'','''')::double precision NOT BETWEEN -180 AND 180) THEN RAISE EXCEPTION ''Invalid longitude''; END IF;' || chr(10) || '  IF _manage_hash');
  EXECUTE new_definition;
END
$migration$;