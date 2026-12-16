import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { FactoryError, gitEnv } from "./factory-error.ts";

export interface CoordinatorRegistration {
  version: 1;
  commonDir: string;
  checkout: string;
  branch: string;
  registeredAt: string;
  generation: number;
}

export interface ActiveOperation {
  version: 1;
  operationId: string;
  generation: number;
  expectedRevision: string;
  ownerPid: number;
  ownerStart: string;
  childPids: number[];
  state: "active" | "handoff";
  cancelRequested: boolean;
  createdAt: string;
}

export interface CoordinatorPaths {
  commonDir: string;
  stateDir: string;
  registration: string;
  writerLock: string;
  recoveryLock: string;
  activeOperation: string;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: { ...gitEnv, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1" },
  }).trim();
}

export function coordinatorPaths(commonDir: string): CoordinatorPaths {
  const canonical = resolve(commonDir);
  const stateDir = join(canonical, "factory-coordinator");
  return {
    commonDir: canonical,
    stateDir,
    registration: join(stateDir, "registration.json"),
    writerLock: join(stateDir, "writer.lock"),
    recoveryLock: join(stateDir, "recovery.lock"),
    activeOperation: join(stateDir, "active-operation.json"),
  };
}

export function currentBranch(checkout: string): string {
  const branch = git(checkout, "symbolic-ref", "--quiet", "--short", "HEAD");
  if (!branch) throw new FactoryError("coordinator must be on a named branch", 3);
  return branch;
}

function worktreeRoots(commonDir: string): Set<string> {
  const listing = git(commonDir, "worktree", "list", "--porcelain", "-z");
  return new Set(listing.split("\0").filter((entry) => entry.startsWith("worktree "))
    .map((entry) => resolve(entry.slice("worktree ".length))));
}

function processStart(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return fields[19];
  } catch {
    return undefined;
  }
}

function identity(pid = process.pid): { pid: number; start: string } {
  const start = processStart(pid);
  if (!start) throw new FactoryError(`cannot verify process start identity for pid ${pid}`, 3);
  return { pid, start };
}

function readJson<T>(path: string): T | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    throw new FactoryError(`coordinator state is malformed: ${path}`, 3);
  }
}

function atomicWrite(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  renameSync(temporary, path);
}

function lockOwner(path: string): { pid: number; start: string; nonce: string } {
  const owner = { ...identity(), nonce: randomUUID() };
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, `${JSON.stringify(owner)}\n`);
  } finally {
    closeSync(fd);
  }
  return owner;
}

export function withWriterLock<T>(commonDir: string, action: () => T): T {
  const paths = coordinatorPaths(commonDir);
  let owner: ReturnType<typeof lockOwner>;
  try {
    owner = lockOwner(paths.writerLock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new FactoryError("coordinator writer lock is busy", 3);
    throw error;
  }
  try {
    return action();
  } finally {
    const current = readJson<typeof owner>(paths.writerLock);
    if (!current || current.nonce !== owner.nonce) {
      throw new FactoryError("writer lock ownership changed while held", 3);
    }
    rmSync(paths.writerLock);
  }
}

export function readRegistration(commonDir: string): CoordinatorRegistration | undefined {
  return readJson<CoordinatorRegistration>(coordinatorPaths(commonDir).registration);
}

export function registerCoordinator(commonDir: string, checkout: string, expectedBranch: string,
  options: { reRegister?: boolean; reconciledHead?: string } = {}): CoordinatorRegistration {
  const paths = coordinatorPaths(commonDir);
  const canonicalCommon = resolve(git(checkout, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  const canonicalCheckout = resolve(git(checkout, "rev-parse", "--show-toplevel"));
  const branch = currentBranch(canonicalCheckout);
  if (canonicalCommon !== paths.commonDir) throw new FactoryError("checkout does not belong to this Git common directory", 3);
  if (branch !== expectedBranch) throw new FactoryError(`expected branch ${expectedBranch}, found ${branch}`, 3);
  if (!worktreeRoots(paths.commonDir).has(canonicalCheckout)) throw new FactoryError("checkout is not registered in Git's worktree list", 3);
  return withWriterLock(paths.commonDir, () => {
    const existing = readRegistration(paths.commonDir);
    const active = readJson<ActiveOperation>(paths.activeOperation);
    if (active) throw new FactoryError("cannot register while an operation is active or awaiting continuation", 3);
    if (existing && !active) {
      if (existing.checkout !== canonicalCheckout && options.reconciledHead !== git(canonicalCheckout, "rev-parse", "HEAD")) {
        throw new FactoryError(`coordinator already registered at ${existing.checkout}; pass its reconciled HEAD for explicit handover`, 3);
      }
      if (existing.checkout === canonicalCheckout && !options.reRegister) {
        throw new FactoryError("coordinator is already registered; use explicit re-registration only while idle", 3);
      }
    }
    const registration: CoordinatorRegistration = {
      version: 1,
      commonDir: paths.commonDir,
      checkout: canonicalCheckout,
      branch,
      registeredAt: new Date().toISOString(),
      generation: (existing?.generation ?? 0) + 1,
    };
    atomicWrite(paths.registration, registration);
    return registration;
  });
}

export function validateCoordinator(commonDir: string, checkout: string, expectedBranch: string): CoordinatorRegistration {
  const paths = coordinatorPaths(commonDir);
  const registration = readRegistration(paths.commonDir);
  if (!registration) throw new FactoryError(`coordinator is not registered; register the designated checkout first (${paths.registration})`, 3);
  const canonicalCheckout = resolve(git(checkout, "rev-parse", "--show-toplevel"));
  const currentCommon = resolve(git(canonicalCheckout, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  if (registration.version !== 1 || registration.commonDir !== paths.commonDir || currentCommon !== paths.commonDir) {
    throw new FactoryError("coordinator registration has a conflicting repository identity", 3);
  }
  if (registration.checkout !== canonicalCheckout || registration.branch !== expectedBranch) {
    throw new FactoryError(`registered coordinator is ${registration.checkout} on ${registration.branch}; writes must run there`, 3);
  }
  if (currentBranch(canonicalCheckout) !== registration.branch || !worktreeRoots(paths.commonDir).has(registration.checkout)) {
    throw new FactoryError("registered coordinator moved, changed branch, or left Git's worktree list; explicit idle re-registration required", 3);
  }
  return registration;
}

export function readActiveOperation(commonDir: string): ActiveOperation | undefined {
  return readJson<ActiveOperation>(coordinatorPaths(commonDir).activeOperation);
}

export function reserveOperation(commonDir: string, expectedRevision: string, childPids: number[] = []): ActiveOperation {
  const paths = coordinatorPaths(commonDir);
  return withWriterLock(paths.commonDir, () => {
    const existing = readActiveOperation(paths.commonDir);
    if (existing) throw new FactoryError(`coordinator busy with operation ${existing.operationId}`, 3);
    const owner = identity();
    const operation: ActiveOperation = {
      version: 1, operationId: randomUUID(), generation: 1, expectedRevision,
      ownerPid: owner.pid, ownerStart: owner.start, childPids: [...new Set(childPids)],
      state: "active", cancelRequested: false, createdAt: new Date().toISOString(),
    };
    atomicWrite(paths.activeOperation, operation);
    return operation;
  });
}

export function handoffOperation(commonDir: string, operationId: string, generation: number, expectedRevision: string,
  childPids: number[]): ActiveOperation {
  const owner = identity();
  return updateOperation(commonDir, operationId, generation, expectedRevision, (current) => {
    if (childPids.length || current.childPids.length) throw new FactoryError("cannot hand off while workers are still registered as active", 3);
    return { ...current, state: "handoff", ownerPid: owner.pid, ownerStart: owner.start, childPids: [] };
  })!;
}

export function requestCancellation(commonDir: string, operationId: string, generation: number,
  expectedRevision: string): ActiveOperation {
  return updateOperation(commonDir, operationId, generation, expectedRevision,
    (current) => ({ ...current, cancelRequested: true }))!;
}

export function resumeOperation(commonDir: string, operationId: string, generation: number, expectedRevision: string,
  checkout: string): ActiveOperation {
  const actualRevision = git(checkout, "rev-parse", "HEAD");
  if (actualRevision !== expectedRevision) throw new FactoryError(`coordinator revision changed: expected ${expectedRevision}, found ${actualRevision}`, 3);
  return updateOperation(commonDir, operationId, generation, expectedRevision, (current) => {
    if (current.state !== "handoff") throw new FactoryError("operation is not at a durable human handoff", 3);
    const owner = identity();
    return { ...current, generation: current.generation + 1, ownerPid: owner.pid, ownerStart: owner.start, state: "active" };
  })!;
}

export function updateOperation(commonDir: string, operationId: string, generation: number,
  expectedRevision: string, update: (current: ActiveOperation) => ActiveOperation | undefined): ActiveOperation | undefined {
  const paths = coordinatorPaths(commonDir);
  return withWriterLock(paths.commonDir, () => {
    const current = readActiveOperation(paths.commonDir);
    if (!current || current.operationId !== operationId || current.generation !== generation || current.expectedRevision !== expectedRevision) {
      throw new FactoryError("stale operation completion: operation ID, generation, or expected revision changed", 3);
    }
    const next = update(current);
    if (next) atomicWrite(paths.activeOperation, next);
    else rmSync(paths.activeOperation);
    return next;
  });
}

export function recoverOperation(commonDir: string): void {
  const paths = coordinatorPaths(commonDir);
  const recovery = lockOwner(paths.recoveryLock);
  try {
    const writer = readJson<{ pid: number; start: string; nonce: string }>(paths.writerLock);
    if (writer) {
      const liveStart = processStart(writer.pid);
      if (!liveStart || liveStart !== writer.start) rmSync(paths.writerLock);
      else throw new FactoryError("writer lock owner is alive; recovery refused", 3);
    }
    const active = readActiveOperation(paths.commonDir);
    if (!active) return;
    const parentStart = processStart(active.ownerPid);
    if (parentStart && parentStart === active.ownerStart) throw new FactoryError("active operation owner is alive; recovery refused", 3);
    for (const pid of active.childPids) {
      if (processStart(pid)) throw new FactoryError(`active operation child ${pid} may still be alive; recovery refused`, 3);
    }
    rmSync(paths.activeOperation);
  } finally {
    const current = readJson<typeof recovery>(paths.recoveryLock);
    if (current?.nonce === recovery.nonce) rmSync(paths.recoveryLock);
  }
}
