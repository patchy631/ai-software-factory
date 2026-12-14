// /factory:init copies templates/omnigraph into a new repository, and this
// repository runs from factory/omnigraph, so the two must not drift.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { it } from "node:test";
import { REPO } from "./helpers.ts";

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();
}

it("templates/omnigraph matches factory/omnigraph", () => {
  const ours = join(REPO, "factory/omnigraph");
  const template = join(REPO, "plugins/factory/templates/omnigraph");
  assert.deepEqual(files(template), files(ours));
  for (const f of files(ours)) {
    assert.equal(readFileSync(join(template, f), "utf8"), readFileSync(join(ours, f), "utf8"), f);
  }
});
