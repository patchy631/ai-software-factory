import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const decisionsRoot = path.join(repoRoot, "docs/decisions");
const configs = ["factory/config.json", "plugins/factory/templates/config.json"];
const thresholdRecords = {
  maxRounds: "001-max-rounds.md",
  maxDiffLines: "002-max-diff-lines.md",
};

function readDecision(file: string): string {
  const decision = readFileSync(path.join(decisionsRoot, file), "utf8");
  for (const field of ["Decision", "Alternatives", "Rationale", "Revisit when"]) {
    assert.ok(decision.includes(`\n- ${field}: `), `${file} needs a ${field} entry`);
  }
  return decision;
}

test("factory threshold defaults remain covered by decision records", () => {
  for (const configPath of configs) {
    const config = JSON.parse(readFileSync(path.join(repoRoot, configPath), "utf8"));
    for (const [key, file] of Object.entries(thresholdRecords)) {
      assert.ok(Number.isSafeInteger(config[key]), `${configPath} must configure an integer ${key}`);
      assert.ok(readDecision(file).includes(`\`${key}: ${config[key]}\``),
        `${configPath}: update ${file} for ${key}: ${config[key]}`);
    }
  }
});

test("station model tiers and workflow decisions remain documented", () => {
  const modelDecision = readDecision("003-model-tiers.md");
  for (const station of ["builder", "spec-writer", "evaluator", "approver"]) {
    const source = readFileSync(path.join(repoRoot, `plugins/factory/agents/${station}.md`), "utf8");
    const model = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1].match(/^model: (\S+)$/m)?.[1];
    assert.ok(model, `No model tier found for ${station}`);
    assert.ok(modelDecision.includes(`\`${station}: ${model}\``),
      `Update 003-model-tiers.md for ${station}: ${model}`);
  }
  readDecision("004-coordinator.md");
  readDecision("005-merge-and-ci.md");
});
