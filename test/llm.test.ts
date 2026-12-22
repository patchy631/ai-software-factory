import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chat, type ChatRequest } from "../src/llm.ts";

// Matches test/fixtures/llm/65ca85b78e4d8c28.json.
const SAVED: ChatRequest = { messages: [{ role: "user", content: "Reply with the word ready." }], temperature: 0 };

const realFetch = globalThis.fetch;

before(() => {
  globalThis.fetch = () => {
    throw new Error("the LLM client must not use the network in tests");
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

test("answers from the saved fixture when LLM_FIXTURES=1, even with a key", async () => {
  const reply = await chat(SAVED, { env: { LLM_FIXTURES: "1", OPENROUTER_API_KEY: "sk-test", OPENROUTER_MODEL: "x" } });
  assert.deepEqual(reply, { content: "ready", model: "fixture" });
});

test("answers from fixtures when no API key is set", async () => {
  assert.equal((await chat(SAVED, { env: {} })).content, "ready");
});

test("fails clearly, naming the file to create, when a fixture is missing", async () => {
  await assert.rejects(
    chat({ messages: [{ role: "user", content: "Something never recorded" }] }, { env: { LLM_FIXTURES: "1" } }),
    /No LLM fixture.*test[\\/]fixtures[\\/]llm[\\/][0-9a-f]{16}\.json.*Something never recorded/,
  );
});
