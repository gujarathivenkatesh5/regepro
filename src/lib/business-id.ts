import { z } from "zod";

/** New IDs have ten characters; existing six-character IDs remain valid forever. */
export const BUSINESS_ID_LENGTH = 10;
export const BUSINESS_ID_RE = /^(?:[A-Z0-9]{10}|[A-Z0-9]{6})$/;
export const businessIdSchema = z.string().regex(BUSINESS_ID_RE, "Enter a 10-character business ID (existing 6-character IDs also work).");
export const isBusinessId = (value: string): boolean => BUSINESS_ID_RE.test(value);
export const normalizeBusinessIdInput = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, BUSINESS_ID_LENGTH);