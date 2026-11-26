import { guessModelType } from "./ai-hub-rules";

const CONNECTION_FIELDS = ["protocol", "base_url", "auth_header", "timeout_ms", "max_retries", "default_model", "org_id", "project_id", "region", "api_version", "chat_path", "models_path", "extra_headers"] as const;

function sameProviderValue(field: (typeof CONNECTION_FIELDS)[number], before: unknown, after: unknown): boolean {
  if (field !== "extra_headers") return (before ?? null) === (after ?? null);
  const canonical = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return JSON.stringify(value ?? {});
    return JSON.stringify(Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))));
  };
  return canonical(before) === canonical(after);
}

/** Detects changes that can alter authentication, discovery, or generation requests. */
export function providerConnectionChanged(before: Record<string, unknown>, patch: Record<string, unknown>): boolean {
  return CONNECTION_FIELDS.some((field) => patch[field] !== undefined && !sameProviderValue(field, before[field], patch[field]));
}

/** Discovery never certifies generation or overwrites an existing approval. */
export function discoveredModelRows(providerId: string, ids: readonly string[]) {
  return [...new Set(ids.filter(Boolean))].map((model_id) => ({ provider_id: providerId, model_id, model_type: guessModelType(model_id), status: "pending", test_status: "untested" }));
}

export function discoverySaveErrorMessage(error: { code?: string; message?: string }): string {
  if (error.code === "23514" && error.message?.includes("ai_models_model_type_check")) {
    return "The provider returned a model type unsupported by the AI catalogue.";
  }
  if (error.code === "23514" && error.message?.includes("ai_models_model_id_check")) {
    return "The provider returned a model ID longer than the AI catalogue allows.";
  }
  const code = error.code && /^\d{5}$/.test(error.code) ? ` (database error ${error.code})` : "";
  return `The discovered models could not be saved${code}.`;
}

export function platformAiApproved(access: { allow_platform: boolean; platform_approved_by?: string | null; platform_approved_at?: string | null; platform_approval_expires_at?: string | null }, now = Date.now()): boolean {
  return access.allow_platform && !!access.platform_approved_by && !!access.platform_approved_at
    && (!access.platform_approval_expires_at || Date.parse(access.platform_approval_expires_at) > now);
}