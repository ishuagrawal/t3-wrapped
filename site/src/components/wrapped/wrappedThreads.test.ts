import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type RepositoryIdentity,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { wrappedStats } from "./wrappedStats";
import {
  wrappedThreadInputs,
  type MachineThreads,
  type WrappedThreadShell,
} from "./wrappedThreads";

const LAPTOP = EnvironmentId.make("env-laptop");
const DESKTOP = EnvironmentId.make("env-desktop");
const DEVBOX = EnvironmentId.make("env-devbox");
const CLAUDE = ProviderInstanceId.make("claudeAgent");
const NO_USAGE = {
  totalTokens: 0,
  outputTokens: 0,
  uncachedInputTokens: 0,
  cachedInputTokens: 0,
  cacheCreationTokens: 0,
  reasoningTokens: 0,
  costUsd: 0,
  cacheSavingsUsd: 0,
  sessions: 0,
  daily: [],
  models: [],
  providers: [],
};

function thread(id: string, overrides: Partial<WrappedThreadShell> = {}): WrappedThreadShell {
  return {
    id: ThreadId.make(id),
    projectId: ProjectId.make("project"),
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: ThreadId.make(id) },
    providerInstanceId: CLAUDE,
    createdAt: DateTime.makeUnsafe("2026-03-01T10:00:00Z"),
    updatedAt: DateTime.makeUnsafe("2026-03-01T11:00:00Z"),
    creationSource: "web",
    title: `Thread ${id}`,
    itemCount: 10,
    modelSelection: { instanceId: CLAUDE, model: "claude-opus-5-5" },
    ...overrides,
  };
}

const subagentOf = (root: string, id: string) =>
  thread(id, {
    lineage: {
      parentThreadId: ThreadId.make(root),
      relationshipToParent: "subagent",
      rootThreadId: ThreadId.make(root),
    },
  });

function machine(
  environmentId: EnvironmentId,
  threads: readonly WrappedThreadShell[],
): MachineThreads {
  return { environmentId, label: environmentId.replace("env-", ""), threads };
}

const departed = (environmentId: EnvironmentId, threadId: string) =>
  ({
    state: "departed",
    handoffId: `handoff-${threadId}`,
    environmentId,
    label: environmentId,
    threadId: ThreadId.make(threadId),
  }) as const;

const movedCopy = (id: string, overrides: Partial<WrappedThreadShell> = {}) =>
  thread(id, {
    historyOrigin: "v1_import",
    creationSource: "mcp",
    createdAt: DateTime.makeUnsafe("2026-03-02T09:00:00Z"),
    updatedAt: DateTime.makeUnsafe("2026-03-02T12:00:00Z"),
    ...overrides,
  });

function project(
  environmentId: EnvironmentId,
  id: string,
  title: string,
  repositoryIdentity: RepositoryIdentity | null,
  scratch = false,
): EnvironmentProject {
  return {
    ...(scratch ? { isScratch: true as const } : {}),
    environmentId,
    id: ProjectId.make(id),
    title,
    workspaceRoot: `/Users/me/${id}`,
    repositoryIdentity,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

const T3CODE: RepositoryIdentity = {
  canonicalKey: "github.com/pingdotgg/t3code",
  locator: {
    source: "git-remote",
    remoteName: "origin",
    remoteUrl: "git@github.com:pingdotgg/t3code.git",
  },
  name: "t3code",
};

describe("wrappedThreadInputs", () => {
  it("counts a thread moved to another machine once, as the original", () => {
    const pullRequest = {
      host: "github.com",
      repository: "pingdotgg/t3code",
      number: 7,
      url: "https://github.com/pingdotgg/t3code/pull/7",
      source: "agent",
      linkedAt: "2026-03-02T12:00:00Z",
      snapshot: null,
      stack: null,
    } as const;
    const threads = wrappedThreadInputs(
      [
        machine(LAPTOP, [
          thread("original", { handoff: departed(DESKTOP, "thread:import:moved") }),
        ]),
        machine(DESKTOP, [
          movedCopy("thread:import:moved", { itemCount: 14, pullRequests: [pullRequest] }),
          subagentOf("thread:import:moved", "helper"),
        ]),
      ],
      [],
    );

    expect(threads.map(({ id }) => id)).toEqual([`${LAPTOP}:original`, `${DESKTOP}:helper`]);
    const [original, helper] = threads;
    expect(original).toMatchObject({
      machineKey: LAPTOP,
      createdAt: "2026-03-01T10:00:00.000Z",
      updatedAt: "2026-03-02T12:00:00.000Z",
      items: 14,
      moves: [{ from: LAPTOP, to: DESKTOP }],
      imported: false,
      pullRequests: [{ key: pullRequest.url }],
    });
    expect(helper).toMatchObject({
      rootId: `${LAPTOP}:original`,
      parentId: `${LAPTOP}:original`,
    });

    const stats = wrappedStats(NO_USAGE, threads, 2026);
    expect(stats.threads).toBe(1);
    expect(stats.items).toBe(24);
    expect(stats.subagentThreads).toBe(1);
    expect(stats.pullRequests).toBe(1);
  });

  it("counts the moved copy when the original's machine is not connected", () => {
    const [moved] = wrappedThreadInputs([machine(DESKTOP, [movedCopy("thread:import:moved")])], []);
    expect(moved).toMatchObject({ id: `${DESKTOP}:thread:import:moved`, imported: true });
  });

  it("follows a thread moved twice back to where it started", () => {
    const threads = wrappedThreadInputs(
      [
        machine(DEVBOX, [movedCopy("thread:import:second", { itemCount: 30 })]),
        machine(DESKTOP, [
          movedCopy("thread:import:first", {
            itemCount: 20,
            handoff: departed(DEVBOX, "thread:import:second"),
          }),
        ]),
        machine(LAPTOP, [
          thread("original", { handoff: departed(DESKTOP, "thread:import:first") }),
        ]),
      ],
      [],
    );
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ id: `${LAPTOP}:original`, items: 30 });
  });

  it("links both legs of a thread moved away and back", () => {
    const threads = wrappedThreadInputs(
      [
        machine(LAPTOP, [
          thread("original", { handoff: departed(DESKTOP, "thread:import:away") }),
          movedCopy("thread:import:back", {
            createdAt: DateTime.makeUnsafe("2026-03-03T09:00:00Z"),
          }),
        ]),
        machine(DESKTOP, [
          thread("desktop-own"),
          movedCopy("thread:import:away", { handoff: departed(LAPTOP, "thread:import:back") }),
        ]),
      ],
      [],
    );

    const stats = wrappedStats(NO_USAGE, threads, 2026);
    expect(stats.threads).toBe(2);
    expect(stats.machines.map(({ key, threads }) => [key, threads])).toEqual([
      [LAPTOP, 1],
      [DESKTOP, 1],
    ]);
    expect(stats.machineLinks).toEqual(
      expect.arrayContaining([
        { from: LAPTOP, to: DESKTOP, threads: 1 },
        { from: DESKTOP, to: LAPTOP, threads: 1 },
      ]),
    );
    expect(stats.machineLinks).toHaveLength(2);
  });

  it("counts a thread two machines both hold once, as the copy updated last", () => {
    const threads = wrappedThreadInputs(
      [
        machine(LAPTOP, [thread("shared"), subagentOf("shared", "shared-helper")]),
        machine(DESKTOP, [
          thread("shared", {
            itemCount: 12,
            updatedAt: DateTime.makeUnsafe("2026-04-01T00:00:00Z"),
          }),
          subagentOf("shared", "shared-helper"),
        ]),
      ],
      [],
    );
    expect(threads.map(({ id }) => id).toSorted()).toEqual([
      `${DESKTOP}:shared`,
      `${LAPTOP}:shared-helper`,
    ]);
    expect(threads.find(({ id }) => id === `${DESKTOP}:shared`)?.items).toBe(12);
    expect(threads.find(({ id }) => id === `${LAPTOP}:shared-helper`)?.rootId).toBe(
      `${DESKTOP}:shared`,
    );
  });

  it("counts a project two machines both hold once", () => {
    const threads = wrappedThreadInputs(
      [
        machine(LAPTOP, [thread("here", { projectId: ProjectId.make("copied") })]),
        machine(DESKTOP, [thread("there", { projectId: ProjectId.make("copied") })]),
      ],
      [project(LAPTOP, "copied", "notes", null), project(DESKTOP, "copied", "notes", null)],
    );
    expect(wrappedStats(NO_USAGE, threads, 2026).projects).toEqual([
      expect.objectContaining({ key: `${LAPTOP}:copied`, title: "notes", threads: 2 }),
    ]);
  });

  it("counts a task delegated to another machine as the sending thread's subagent", () => {
    const delegated = thread("task", {
      delegatedFrom: { environmentId: LAPTOP, threadId: ThreadId.make("helper"), title: "Helper" },
    });
    const threads = wrappedThreadInputs(
      [
        machine(LAPTOP, [thread("lead"), subagentOf("lead", "helper")]),
        machine(DESKTOP, [delegated]),
      ],
      [],
    );
    expect(threads.find(({ id }) => id === `${DESKTOP}:task`)).toMatchObject({
      kind: "subagent",
      parentId: `${LAPTOP}:helper`,
      rootId: `${LAPTOP}:lead`,
      sentFrom: LAPTOP,
    });
    expect(wrappedStats(NO_USAGE, threads, 2026).threads).toBe(1);

    const [alone] = wrappedThreadInputs([machine(DESKTOP, [delegated])], []);
    expect(alone).toMatchObject({
      kind: "subagent",
      parentId: `${LAPTOP}:helper`,
      rootId: `${LAPTOP}:helper`,
    });
  });

  it("puts clones of one repository on different machines in one project", () => {
    const threads = wrappedThreadInputs(
      [
        machine(LAPTOP, [
          thread("on-laptop", { projectId: ProjectId.make("t3code") }),
          thread("notes", { projectId: ProjectId.make("notes") }),
          thread("loose", { projectId: ProjectId.make("scratch") }),
        ]),
        machine(DESKTOP, [
          thread("on-desktop", { projectId: ProjectId.make("code") }),
          thread("more-notes", { projectId: ProjectId.make("desk-notes") }),
          thread("also-loose", { projectId: ProjectId.make("desk-scratch") }),
        ]),
      ],
      [
        project(LAPTOP, "t3code", "t3code", T3CODE),
        project(DESKTOP, "code", "T3 Code", T3CODE),
        project(LAPTOP, "notes", "notes", null),
        project(DESKTOP, "desk-notes", "notes", null),
        project(LAPTOP, "scratch", "No project", null, true),
        project(DESKTOP, "desk-scratch", "No project", null, true),
      ],
    );
    const projectOf = new Map(threads.map(({ id, projectKey }) => [id, projectKey]));
    // Keyed by a real project, so the story can still find its icon.
    expect([`${LAPTOP}:t3code`, `${DESKTOP}:code`]).toContain(projectOf.get(`${LAPTOP}:on-laptop`));
    expect(projectOf.get(`${DESKTOP}:on-desktop`)).toBe(projectOf.get(`${LAPTOP}:on-laptop`));
    expect(projectOf.get(`${DESKTOP}:also-loose`)).toBe(projectOf.get(`${LAPTOP}:loose`));
    expect(projectOf.get(`${LAPTOP}:notes`)).not.toBe(projectOf.get(`${DESKTOP}:more-notes`));
    const { projects } = wrappedStats(NO_USAGE, threads, 2026);
    expect(projects).toHaveLength(4);
    expect(projects).toContainEqual(expect.objectContaining({ title: "No project", threads: 2 }));
    const repository = projects.find(({ key }) => key === projectOf.get(`${LAPTOP}:on-laptop`));
    expect(repository?.threads).toBe(2);
    expect(["t3code", "T3 Code"]).toContain(repository?.title);
  });
});
