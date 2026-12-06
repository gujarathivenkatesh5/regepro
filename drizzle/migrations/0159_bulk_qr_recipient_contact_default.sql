-- Sharing a QR by copy link / QR download / print records a distribution row before any recipient is known.
-- That insert omitted "contact", which had no default, so it failed with a NOT NULL violation.
-- Absent contact uses '' like the sibling name/email columns; every channel check already treats length < 5 as "no contact".
ALTER TABLE public.bulk_qr_recipients ALTER COLUMN contact SET DEFAULT '';
ALTER TABLE public.bulk_qr_recipients ALTER COLUMN channel SET DEFAULT 'copy';
COMMENT ON COLUMN public.bulk_qr_recipients.contact IS 'Recipient phone/handle; empty string when the QR was shared without a known recipient (copy link, download, print). Never a placeholder number.';