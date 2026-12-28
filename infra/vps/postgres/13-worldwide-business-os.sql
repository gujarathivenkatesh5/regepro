-- =============================================================================
-- ReviewGeniePro — Worldwide All-in-One Business OS Suite
-- Unified Omnichannel Inbox, Client Portal & E-Signatures, Recurring Billing &
-- Payment Links, Automation Playbooks, and Global Tax/Currency Settings.
-- Additive, idempotent, RLS tenant-isolated.
-- =============================================================================

-- 1. Global Business Settings (persisted tax regime, currency, tax ID, RTL)
CREATE TABLE IF NOT EXISTS public.business_global_settings (
  business_id text PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  country_iso text NOT NULL DEFAULT 'IN',
  currency text NOT NULL DEFAULT 'INR',
  tax_system text NOT NULL DEFAULT 'gst' CHECK (tax_system IN ('gst','vat','sales_tax','consumption_tax','none')),
  tax_label text NOT NULL DEFAULT 'GST',
  tax_rate numeric(6,2) NOT NULL DEFAULT 18 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_inclusive boolean NOT NULL DEFAULT true,
  tax_id_label text NOT NULL DEFAULT 'GSTIN',
  tax_id_value text NOT NULL DEFAULT '',
  invoice_title text NOT NULL DEFAULT 'Tax Invoice',
  default_language text NOT NULL DEFAULT 'en',
  rtl_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.business_global_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "bgs_manage" ON public.business_global_settings;
CREATE POLICY "bgs_manage" ON public.business_global_settings
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- 2. Unified Omnichannel Inbox (WhatsApp, SMS, Email, IG, FB, Web Chat, Reviews)
CREATE TABLE IF NOT EXISTS public.omnichannel_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_name text NOT NULL,
  customer_contact text NOT NULL DEFAULT '',
  channel text NOT NULL CHECK (channel IN ('whatsapp','sms','email','instagram','facebook','webchat','review')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','resolved','spam')),
  subject text NOT NULL DEFAULT '',
  assigned_to text NOT NULL DEFAULT '',
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_message_preview text NOT NULL DEFAULT '',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_omni_conv_biz_last ON public.omnichannel_conversations (business_id, last_message_at DESC);
ALTER TABLE public.omnichannel_conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "omni_conv_manage" ON public.omnichannel_conversations;
CREATE POLICY "omni_conv_manage" ON public.omnichannel_conversations
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

CREATE TABLE IF NOT EXISTS public.omnichannel_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.omnichannel_conversations(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('inbound','outbound','note')),
  sender_name text NOT NULL DEFAULT '',
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_omni_msg_conv ON public.omnichannel_messages (conversation_id, created_at ASC);
ALTER TABLE public.omnichannel_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "omni_msg_manage" ON public.omnichannel_messages;
CREATE POLICY "omni_msg_manage" ON public.omnichannel_messages
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- 3. Client Portal, Proposals, Contracts & Audit-Trailed E-Signatures
CREATE TABLE IF NOT EXISTS public.client_portal_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  doc_type text NOT NULL CHECK (doc_type IN ('proposal','contract','waiver','payment_link')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 180),
  customer_name text NOT NULL,
  customer_email text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('draft','sent','signed','paid','expired','cancelled')),
  expires_at timestamptz,
  signed_at timestamptz,
  signer_name text NOT NULL DEFAULT '',
  signer_email text NOT NULL DEFAULT '',
  signature_data text NOT NULL DEFAULT '',
  signature_sha256 text NOT NULL DEFAULT '',
  signer_ip text NOT NULL DEFAULT '',
  signer_user_agent text NOT NULL DEFAULT '',
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_portal_doc_biz ON public.client_portal_documents (business_id, created_at DESC);
ALTER TABLE public.client_portal_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "portal_doc_manage" ON public.client_portal_documents;
CREATE POLICY "portal_doc_manage" ON public.client_portal_documents
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- Public narrow token-based read (zero private table grants)
CREATE OR REPLACE FUNCTION public.get_portal_document_by_token(_token text)
RETURNS TABLE (
  id uuid,
  business_id text,
  business_name text,
  business_logo text,
  doc_type text,
  title text,
  customer_name text,
  body text,
  amount numeric,
  currency text,
  status text,
  expires_at timestamptz,
  signed_at timestamptz,
  signer_name text,
  signature_sha256 text,
  paid_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT
    d.id, d.business_id, b.name, b.logo_url,
    d.doc_type, d.title, d.customer_name, d.body,
    d.amount, d.currency, d.status, d.expires_at,
    d.signed_at, d.signer_name, d.signature_sha256, d.paid_at, d.created_at
  FROM public.client_portal_documents d
  JOIN public.businesses b ON b.id = d.business_id
  WHERE d.token = _token
    AND b.deleted_at IS NULL
    AND b.account_status NOT IN ('suspended','archived')
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_portal_document_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_portal_document_by_token(text) TO anon, authenticated, service_role;

-- Public token-based e-signature with SHA-256 audit hash
CREATE OR REPLACE FUNCTION public.sign_portal_document(
  _token text,
  _signer_name text,
  _signer_email text,
  _signature_data text,
  _signer_ip text DEFAULT '',
  _signer_ua text DEFAULT ''
)
RETURNS TABLE (ok boolean, status text, signature_sha256 text, signed_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_doc public.client_portal_documents%ROWTYPE;
  v_now timestamptz := now();
  v_hash text;
BEGIN
  IF char_length(trim(COALESCE(_signer_name,''))) < 2 THEN
    RAISE EXCEPTION 'Signer full name is required';
  END IF;
  SELECT * INTO v_doc FROM public.client_portal_documents WHERE token = _token FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE b.id = v_doc.business_id
      AND b.deleted_at IS NULL
      AND b.account_status NOT IN ('suspended', 'archived', 'inactive')
  ) THEN
    RAISE EXCEPTION 'This business is currently unavailable';
  END IF;
  IF v_doc.status IN ('signed','paid') THEN
    RAISE EXCEPTION 'This document has already been signed';
  END IF;
  IF v_doc.status IN ('expired','cancelled') OR (v_doc.expires_at IS NOT NULL AND v_doc.expires_at < v_now) THEN
    RAISE EXCEPTION 'This document has expired or been cancelled';
  END IF;

  v_hash := encode(sha256(convert_to(
    v_doc.id::text || '|' || v_doc.title || '|' || v_doc.body || '|' ||
    v_doc.amount::text || '|' || v_doc.currency || '|' ||
    trim(_signer_name) || '|' || lower(trim(COALESCE(_signer_email,''))) || '|' || v_now::text,
    'UTF8'
  )), 'hex');

  UPDATE public.client_portal_documents
  SET
    status = 'signed',
    signed_at = v_now,
    signer_name = trim(_signer_name),
    signer_email = lower(trim(COALESCE(_signer_email,''))),
    signature_data = left(COALESCE(_signature_data,''), 150000),
    signature_sha256 = v_hash,
    signer_ip = left(COALESCE(_signer_ip,''), 64),
    signer_user_agent = left(COALESCE(_signer_ua,''), 300)
  WHERE id = v_doc.id;

  RETURN QUERY SELECT true, 'signed'::text, v_hash, v_now;
END;
$$;
REVOKE ALL ON FUNCTION public.sign_portal_document(text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sign_portal_document(text, text, text, text, text, text) TO anon, authenticated, service_role;

-- 4. Recurring Billing Plans & Automated Dunning
CREATE TABLE IF NOT EXISTS public.recurring_billing_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_name text NOT NULL,
  customer_email text NOT NULL DEFAULT '',
  title text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR',
  tax_rate numeric(6,2) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  cadence text NOT NULL DEFAULT 'monthly' CHECK (cadence IN ('weekly','monthly','quarterly','yearly')),
  next_bill_date date NOT NULL,
  dunning_days integer NOT NULL DEFAULT 3 CHECK (dunning_days BETWEEN 0 AND 60),
  cycles_completed integer NOT NULL DEFAULT 0 CHECK (cycles_completed >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled')),
  last_billed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rec_bill_biz ON public.recurring_billing_plans (business_id, next_bill_date ASC);
ALTER TABLE public.recurring_billing_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rec_bill_manage" ON public.recurring_billing_plans;
CREATE POLICY "rec_bill_manage" ON public.recurring_billing_plans
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- 5. Worldwide Automation Playbooks
CREATE TABLE IF NOT EXISTS public.business_automation_playbooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  playbook_key text NOT NULL,
  title text NOT NULL,
  trigger_event text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('whatsapp','sms','email','push','internal')),
  delay_minutes integer NOT NULL DEFAULT 0 CHECK (delay_minutes >= 0 AND delay_minutes <= 525600),
  template_body text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  runs_count integer NOT NULL DEFAULT 0 CHECK (runs_count >= 0),
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, playbook_key)
);
ALTER TABLE public.business_automation_playbooks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "auto_pb_manage" ON public.business_automation_playbooks;
CREATE POLICY "auto_pb_manage" ON public.business_automation_playbooks
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

NOTIFY pgrst, 'reload schema';
