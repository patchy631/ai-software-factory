// Small client for OpenRouter's chat completions endpoint.
//
// Tests never reach the network: with LLM_FIXTURES=1, or with no API key,
// every call is answered from test/fixtures/llm/<key>.json, where the key is
// a hash of the request. A missing fixture is an error that names the file
// to create.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
export const FIXTURES_DIR = fileURLToPath(new URL("../test/fixtures/llm/", import.meta.url));

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
}

export interface ChatResponse {
  content: string;
  model: string;
}

export interface ChatOptions {
  env?: Record<string, string | undefined>;
  fixturesDir?: string;
}

interface Fixture {
  request?: unknown;
  response: ChatResponse;
}

/**
 * Sends a chat request to OpenRouter, or answers it from a saved fixture.
 *
 * Args:
 *   request: The messages and sampling settings.
 *   options: Overrides for the environment and fixture directory, for tests.
 *
 * Returns:
 *   The reply text and the model that produced it.
 *
 * Raises:
 *   Error: If a fixture is missing, the model is not configured, or OpenRouter
 *     returns an error.
 */
export async function chat(request: ChatRequest, options: ChatOptions = {}): Promise<ChatResponse> {
  const env = options.env ?? process.env;
  if (usingFixtures(env)) return fromFixture(request, options.fixturesDir ?? FIXTURES_DIR);

  const model = env.OPENROUTER_MODEL;
  if (!model) throw new Error("OPENROUTER_MODEL is not set; add it to .env (see .env.example)");

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      messages: request.messages,
      temperature: request.temperature,
      max_tokens: request.maxTokens,
    }),
  });
  if (!res.ok) throw new Error(`OpenRouter returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { model?: string; choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("OpenRouter response has no message content");
  return { content, model: data.model ?? model };
}

/** Whether calls are answered from fixtures instead of the network. */
export function usingFixtures(env: Record<string, string | undefined> = process.env): boolean {
  return env.LLM_FIXTURES === "1" || !env.OPENROUTER_API_KEY;
}

/**
 * The fixture key for a request: a hash of its messages and settings.
 *
 * The model is left out on purpose, so a local OPENROUTER_MODEL never changes
 * which fixture a test reads.
 */
export function fixtureKey(request: ChatRequest): string {
  const canonical = JSON.stringify({
    messages: request.messages.map(({ role, content }) => ({ role, content })),
    temperature: request.temperature ?? null,
    maxTokens: request.maxTokens ?? null,
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

async function fromFixture(request: ChatRequest, dir: string): Promise<ChatResponse> {
  const path = join(dir, `${fixtureKey(request)}.json`);
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    const first = request.messages[0]?.content.slice(0, 80) ?? "";
    throw new Error(
      `No LLM fixture for this request. Create ${path} as ` +
        `{"request": <the request>, "response": {"content": "...", "model": "..."}}. ` +
        `First message: "${first}"`,
    );
  }
  return (JSON.parse(raw) as Fixture).response;
}
