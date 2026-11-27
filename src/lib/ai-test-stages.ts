export function modelTestStages(ok: boolean, kind: string | null, discoveryStatus: string | null | undefined) {
  return {
    auth: ok ? "ok" : kind === "auth" ? "failed" : "untested",
    discovery: discoveryStatus === "ok" ? "ok" : discoveryStatus === "failed" ? "failed" : "untested",
    modelAccess: ok ? "ok" : kind === "model" || kind === "blocked" ? "failed" : "untested",
    generation: ok ? "ok" : "failed",
  } as const;
}