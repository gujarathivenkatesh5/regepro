GRANT SELECT (id, name, location, business_type, custom_business_type_name, industry_category, industry_subcategory, industry_item, custom_subcategory, google_place_id, owner_name, owner_gender, is_gender_specific, logo_url, phone, phone2, phone3, facebook, instagram, youtube, twitter, whatsapp, linkedin, maps_direction_link, manual_review_url, qr_message, setup_completed, subscription_status, demo_end_date, account_status, description, website, business_email, address, city, state, postal_code) ON TABLE public.businesses TO anon;

DROP POLICY "Visitors view public business details" ON public.businesses;

CREATE POLICY "Visitors view public business details"
ON public.businesses
FOR SELECT
TO anon
USING (setup_completed IS TRUE AND deleted_at IS NULL AND public.business_open_for_public(id));