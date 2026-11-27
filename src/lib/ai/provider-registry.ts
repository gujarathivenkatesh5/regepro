// Central AI Provider Registry: the one list of every provider the platform knows about, with honest
// integration status. "native"/"compatible" entries carry a verified endpoint preset; "listed" entries are
// directory-only (they need signing, per-account URLs or a non-chat API) and can never be called until set up.
// Pure data + rules (tested in src/test/ai-provider-registry.test.ts).

export type RegistryProtocol = "openai" | "anthropic" | "gemini";
export type RegistryCategory = "first_party" | "inference" | "cloud" | "aggregator" | "self_hosted" | "image" | "audio" | "video" | "embeddings" | "search";
export type Capability = "text" | "vision" | "image" | "audio" | "video" | "embeddings" | "search" | "reasoning" | "code";
export type Integration = "native" | "compatible" | "listed";

export type RegistryProvider = {
  slug: string; name: string; category: RegistryCategory; capabilities: Capability[];
  integration: Integration; protocol: RegistryProtocol | null; baseUrl: string;
  authHeader: "bearer" | "x-api-key" | "none"; docsUrl: string; keyHint: string; note?: string;
};

type Row = [slug: string, name: string, category: RegistryCategory, caps: Capability[], integration: Integration, protocol: RegistryProtocol | null, baseUrl: string, docsUrl: string, keyHint?: string, note?: string];
const T: Capability[] = ["text", "code"];
const TV: Capability[] = ["text", "vision", "reasoning", "code"];

const ROWS: Row[] = [
  // Major model providers
  ["openai", "OpenAI", "first_party", [...TV, "image", "audio", "embeddings"], "native", "openai", "https://api.openai.com/v1", "https://platform.openai.com/docs/api-reference", "sk-…"],
  ["anthropic", "Anthropic", "first_party", TV, "native", "anthropic", "https://api.anthropic.com/v1", "https://docs.anthropic.com/en/api", "sk-ant-…"],
  ["gemini", "Google Gemini", "first_party", [...TV, "embeddings"], "native", "gemini", "https://generativelanguage.googleapis.com/v1beta", "https://ai.google.dev/gemini-api/docs", "AIza…", "Uses a Google AI Studio API key."],
  ["vertex-ai", "Google Vertex AI", "cloud", TV, "listed", null, "", "https://cloud.google.com/vertex-ai/docs", "", "Needs a Google Cloud service account (OAuth), not an API key."],
  ["xai", "xAI", "first_party", TV, "compatible", "openai", "https://api.x.ai/v1", "https://docs.x.ai", "xai-…"],
  ["deepseek", "DeepSeek", "first_party", ["text", "reasoning", "code"], "compatible", "openai", "https://api.deepseek.com/v1", "https://api-docs.deepseek.com", "sk-…"],
  ["mistral", "Mistral", "first_party", [...TV, "embeddings"], "compatible", "openai", "https://api.mistral.ai/v1", "https://docs.mistral.ai"],
  ["cohere", "Cohere", "first_party", [...T, "embeddings"], "compatible", "openai", "https://api.cohere.ai/compatibility/v1", "https://docs.cohere.com/docs/compatibility-api"],
  ["ai21", "AI21", "first_party", T, "compatible", "openai", "https://api.ai21.com/studio/v1", "https://docs.ai21.com"],
  ["amazon-bedrock", "Amazon Bedrock", "cloud", TV, "listed", null, "", "https://docs.aws.amazon.com/bedrock/", "", "Needs AWS request signing (SigV4)."],
  ["azure-openai", "Azure OpenAI", "cloud", TV, "listed", null, "", "https://learn.microsoft.com/azure/ai-services/openai/", "", "Each Azure resource has its own address; add it as a custom provider."],
  ["ibm-watsonx", "IBM watsonx", "cloud", T, "listed", null, "", "https://www.ibm.com/products/watsonx-ai", "", "Needs an IBM Cloud IAM token exchange."],
  // Inference providers
  ["groq", "Groq", "inference", T, "compatible", "openai", "https://api.groq.com/openai/v1", "https://console.groq.com/docs", "gsk_…"],
  ["together", "Together AI", "inference", [...T, "image", "embeddings"], "compatible", "openai", "https://api.together.xyz/v1", "https://docs.together.ai"],
  ["fireworks", "Fireworks AI", "inference", T, "compatible", "openai", "https://api.fireworks.ai/inference/v1", "https://docs.fireworks.ai", "fw_…"],
  ["cerebras", "Cerebras", "inference", T, "compatible", "openai", "https://api.cerebras.ai/v1", "https://inference-docs.cerebras.ai", "csk-…"],
  ["sambanova", "SambaNova", "inference", T, "compatible", "openai", "https://api.sambanova.ai/v1", "https://docs.sambanova.ai"],
  ["deepinfra", "DeepInfra", "inference", [...T, "embeddings"], "compatible", "openai", "https://api.deepinfra.com/v1/openai", "https://deepinfra.com/docs"],
  ["novita", "Novita AI", "inference", T, "compatible", "openai", "https://api.novita.ai/v3/openai", "https://novita.ai/docs"],
  ["nebius", "Nebius", "inference", T, "compatible", "openai", "https://api.studio.nebius.com/v1", "https://docs.nebius.com/studio"],
  ["nvidia-nim", "NVIDIA NIM", "inference", T, "compatible", "openai", "https://integrate.api.nvidia.com/v1", "https://docs.api.nvidia.com", "nvapi-…"],
  ["huggingface", "Hugging Face", "inference", T, "compatible", "openai", "https://router.huggingface.co/v1", "https://huggingface.co/docs/inference-providers", "hf_…"],
  ["replicate", "Replicate", "inference", ["text", "image", "video", "audio"], "listed", null, "", "https://replicate.com/docs", "", "Prediction API, not chat completions."],
  ["cloudflare-workers-ai", "Cloudflare Workers AI", "inference", T, "listed", null, "", "https://developers.cloudflare.com/workers-ai/", "", "The address includes your account ID; add it as a custom provider."],
  ["runpod", "RunPod", "inference", T, "listed", null, "", "https://docs.runpod.io", "", "Each endpoint has its own address; add it as a custom provider."],
  ["baseten", "Baseten", "inference", T, "listed", null, "", "https://docs.baseten.co", "", "Each model has its own address; add it as a custom provider."],
  ["modal", "Modal", "inference", T, "listed", null, "", "https://modal.com/docs", "", "Your own deployed address; add it as a custom provider."],
  // AI gateways
  ["openrouter", "OpenRouter", "aggregator", TV, "compatible", "openai", "https://openrouter.ai/api/v1", "https://openrouter.ai/docs", "sk-or-…"],
  ["vercel-ai-gateway", "Vercel AI Gateway", "aggregator", TV, "compatible", "openai", "https://ai-gateway.vercel.sh/v1", "https://vercel.com/docs/ai-gateway"],
  ["litellm", "LiteLLM", "self_hosted", TV, "listed", null, "", "https://docs.litellm.ai", "", "Self-hosted proxy; add your proxy address as a custom provider."],
  ["portkey", "Portkey", "aggregator", TV, "listed", null, "", "https://portkey.ai/docs", "", "Needs extra routing headers; add it as a custom provider."],
  ["eden-ai", "Eden AI", "aggregator", T, "listed", null, "", "https://docs.edenai.co"],
  ["unify", "Unify", "aggregator", T, "listed", null, "", "https://docs.unify.ai"],
  // Specialized providers (directory only — this platform's AI tasks generate text)
  ["openai-images", "OpenAI Images", "image", ["image"], "listed", null, "", "https://platform.openai.com/docs/guides/images"],
  ["google-imagen", "Google Imagen", "image", ["image"], "listed", null, "", "https://ai.google.dev/gemini-api/docs/imagen"],
  ["stability-ai", "Stability AI", "image", ["image"], "listed", null, "", "https://platform.stability.ai/docs"],
  ["bfl-flux", "Black Forest Labs FLUX", "image", ["image"], "listed", null, "", "https://docs.bfl.ai"],
  ["ideogram", "Ideogram", "image", ["image"], "listed", null, "", "https://developer.ideogram.ai"],
  ["recraft", "Recraft", "image", ["image"], "listed", null, "", "https://www.recraft.ai/docs"],
  ["leonardo", "Leonardo", "image", ["image"], "listed", null, "", "https://docs.leonardo.ai"],
  ["fal", "fal.ai", "image", ["image", "video", "audio"], "listed", null, "", "https://docs.fal.ai"],
  ["runway", "Runway", "video", ["video"], "listed", null, "", "https://docs.dev.runwayml.com"],
  ["google-veo", "Google Veo", "video", ["video"], "listed", null, "", "https://ai.google.dev/gemini-api/docs/video"],
  ["kling", "Kling", "video", ["video"], "listed", null, "", "https://app.klingai.com/global/dev"],
  ["luma", "Luma", "video", ["video"], "listed", null, "", "https://docs.lumalabs.ai"],
  ["pika", "Pika", "video", ["video"], "listed", null, "", "https://pika.art"],
  ["elevenlabs", "ElevenLabs", "audio", ["audio"], "listed", null, "", "https://elevenlabs.io/docs"],
  ["deepgram", "Deepgram", "audio", ["audio"], "listed", null, "", "https://developers.deepgram.com"],
  ["assemblyai", "AssemblyAI", "audio", ["audio"], "listed", null, "", "https://www.assemblyai.com/docs"],
  ["cartesia", "Cartesia", "audio", ["audio"], "listed", null, "", "https://docs.cartesia.ai"],
  ["playht", "PlayHT", "audio", ["audio"], "listed", null, "", "https://docs.play.ht"],
  ["hume", "Hume", "audio", ["audio"], "listed", null, "", "https://dev.hume.ai"],
  ["openai-audio", "OpenAI Audio", "audio", ["audio"], "listed", null, "", "https://platform.openai.com/docs/guides/audio"],
  ["google-speech", "Google Speech", "audio", ["audio"], "listed", null, "", "https://cloud.google.com/speech-to-text/docs"],
  ["azure-speech", "Azure Speech", "audio", ["audio"], "listed", null, "", "https://learn.microsoft.com/azure/ai-services/speech-service/"],
  ["voyage", "Voyage AI", "embeddings", ["embeddings"], "listed", null, "", "https://docs.voyageai.com"],
  ["jina", "Jina AI", "embeddings", ["embeddings", "search"], "listed", null, "", "https://jina.ai"],
  ["mixedbread", "Mixedbread", "embeddings", ["embeddings"], "listed", null, "", "https://www.mixedbread.com/docs"],
  ["perplexity", "Perplexity", "search", ["text", "search"], "compatible", "openai", "https://api.perplexity.ai", "https://docs.perplexity.ai", "pplx-…"],
  ["tavily", "Tavily", "search", ["search"], "listed", null, "", "https://docs.tavily.com"],
  ["exa", "Exa", "search", ["search"], "listed", null, "", "https://docs.exa.ai"],
  ["brave-search", "Brave Search", "search", ["search"], "listed", null, "", "https://api-dashboard.search.brave.com"],
  ["serpapi", "SerpAPI", "search", ["search"], "listed", null, "", "https://serpapi.com"],
];

export const PROVIDER_REGISTRY: RegistryProvider[] = ROWS.map(([slug, name, category, capabilities, integration, protocol, baseUrl, docsUrl, keyHint, note]) => ({
  slug, name, category, capabilities, integration, protocol, baseUrl, docsUrl, keyHint: keyHint ?? "",
  authHeader: protocol === "anthropic" ? "x-api-key" : "bearer", ...(note ? { note } : {}),
}));

export function registryEntry(slug: string | null | undefined): RegistryProvider | null {
  return PROVIDER_REGISTRY.find((p) => p.slug === slug) ?? null;
}

/** True when the platform can call this provider's chat endpoint directly with a key. */
export function isCallable(p: Pick<RegistryProvider, "integration" | "protocol">): boolean {
  return p.integration !== "listed" && p.protocol !== null;
}

/**
 * Catches address/protocol combinations that can never authenticate, before a key is wasted on them —
 * e.g. Google's native Gemini address used with OpenAI-style "Bearer" sign-in returns
 * "Expected OAuth 2 access token". Returns a fix-it message, or null when the pair is consistent.
 */
export function endpointProblem(protocol: string, baseUrl: string): string | null {
  let url: URL;
  try { url = new URL(baseUrl); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, "");
  if (host === "generativelanguage.googleapis.com") {
    if ((protocol === "openai" || protocol === "custom") && !/\/openai$/.test(path)) return "This Google address needs the Gemini protocol. Choose \"Gemini\", or use https://generativelanguage.googleapis.com/v1beta/openai for OpenAI style.";
    if (protocol === "gemini" && /\/openai$/.test(path)) return "This is Google's OpenAI-style address. Choose the \"OpenAI compatible\" protocol, or remove /openai from the address.";
    if (protocol === "anthropic") return "Google Gemini does not use the Anthropic protocol. Choose \"Gemini\".";
  }
  if (host === "api.anthropic.com" && protocol !== "anthropic") return "Anthropic requires the Anthropic protocol and x-api-key authentication. Choose \"Anthropic\".";
  if (host === "api.openai.com" && protocol !== "openai" && protocol !== "custom") return "OpenAI uses the OpenAI protocol.";
  return null;
}

export type RegistryFilter = { search?: string; category?: string; integration?: string; capability?: string };

export function filterRegistry(list: RegistryProvider[], f: RegistryFilter): RegistryProvider[] {
  const q = (f.search ?? "").trim().toLowerCase();
  return list.filter((p) =>
    (!q || p.name.toLowerCase().includes(q) || p.slug.includes(q)) &&
    (!f.category || p.category === f.category) &&
    (!f.integration || p.integration === f.integration) &&
    (!f.capability || p.capabilities.includes(f.capability as Capability)));
}
