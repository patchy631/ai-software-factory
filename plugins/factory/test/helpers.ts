import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const REPO = join(import.meta.dirname, "..", "..", "..");
export const CLI = join(import.meta.dirname, "..", "scripts", "cli.ts");

export const hasOmnigraph = spawnSync("omnigraph", ["--version"], { encoding: "utf8" }).status === 0;

export interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

function sh(cwd: string, cmd: string, args: string[]): string {
  const res = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (res.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${res.stderr}`);
  return res.stdout.trim();
}

export function git(cwd: string, ...args: string[]): string {
  return sh(cwd, "git", args);
}

/**
 * A throwaway repository with this repository's factory/ state and a
 * config for the given backend. `check` stays `true` unless overridden.
 */
export function makeRepo(opts: { backend: "files" | "omnigraph"; omnigraph?: Record<string, unknown>; check?: string }): string {
  const dir = mkdtempSync(join(tmpdir(), `factory-${opts.backend}-`));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "factory@test");
  git(dir, "config", "user.name", "factory test");
  for (const sub of ["tickets", "specs", "runs", "omnigraph"]) cpSync(join(REPO, "factory", sub), join(dir, "factory", sub), { recursive: true });
  cpSync(join(REPO, "factory", "kaizen.md"), join(dir, "factory", "kaizen.md"));
  const config = JSON.parse(readFileSync(join(REPO, "factory", "config.json"), "utf8"));
  config.commands = { setup: "true", check: opts.check ?? "true", e2e: "true", screenshot: "true" };
  config.state =
    opts.backend === "omnigraph"
      ? { backend: "omnigraph", omnigraph: { target: "factory/state.omni", ...opts.omnigraph } }
      : { backend: "files" };
  writeFileSync(join(dir, "factory", "config.json"), `${JSON.stringify(config, null, 2)}\n`);
  writeFileSync(join(dir, ".gitignore"), ".claude/worktrees/\nfactory/*.omni/\nfactory/evidence/*\n");
  writeFileSync(join(dir, "app.txt"), "base\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "init");
  return dir;
}

export function factory(cwd: string, args: string[], as?: string): Result {
  const full = as ? [...args, "--as", as] : args;
  const res = spawnSync("node", ["--no-warnings=ExperimentalWarning", CLI, ...full], { cwd, encoding: "utf8" });
  return { code: res.status ?? 1, stdout: res.stdout, stderr: res.stderr };
}

/** Starts a factory command without waiting, for races. */
export function factoryAsync(cwd: string, args: string[], as?: string): Promise<Result> {
  const full = as ? [...args, "--as", as] : args;
  return new Promise((resolve) => {
    const child = spawn("node", ["--no-warnings=ExperimentalWarning", CLI, ...full], { cwd });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

export function json<T = Record<string, unknown>>(r: Result): T {
  return JSON.parse(r.stdout) as T;
}

/** Runs omnigraph directly against a repository's local graph. */
export function omnigraph(cwd: string, args: string[]): Record<string, unknown> {
  const res = spawnSync("omnigraph", [...args, "--target", join(cwd, "factory", "state.omni"), "--json"], { cwd, encoding: "utf8" });
  return res.stdout.trim() ? (JSON.parse(res.stdout) as Record<string, unknown>) : {};
}

/** A git branch off main with one commit, for the merge queue. */
export function codeBranch(cwd: string, name: string, line: string, from = "main"): void {
  git(cwd, "checkout", "-q", "-b", name, from);
  writeFileSync(join(cwd, "app.txt"), `${readFileSync(join(cwd, "app.txt"), "utf8")}${line}\n`);
  git(cwd, "commit", "-qam", `${name} work`);
  git(cwd, "checkout", "-q", "main");
}
