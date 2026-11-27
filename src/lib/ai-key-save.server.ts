import { redactErrorText } from "./ai-hub-rules";

/** Persistence must finish before optional discovery; discovery never undoes a saved credential. */
export async function saveKeyThenDiscover<T>(save: () => Promise<T>, discover: (saved: T) => Promise<{ ok: boolean; error: string }>) {
  const saved = await save();
  try {
    const discovery = await discover(saved);
    return { saved, discovery };
  } catch (error) {
    return { saved, discovery: { ok: false, error: redactErrorText(error instanceof Error ? error.message : "Model discovery failed.") } };
  }
}