import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, vi } from "vitest";
import activate from "../daemon";
import type { Gomsoon } from "../sdk";
const url = "https://github.com/demo/project/issues/1";
vi.mock("../server/exec", () => ({
  realExec: async (cmd: string) => ({
    code: 0,
    stderr: "",
    stdout:
      cmd === "gh"
        ? JSON.stringify({
            data: {
              viewer: { login: "demo" },
              repository: {
                nameWithOwner: "demo/project",
                issue: {
                  number: 1,
                  url,
                  title: "Example",
                  state: "OPEN",
                  assignees: { nodes: [{ login: "demo" }] },
                },
              },
            },
          })
        : "https://github.com/demo/project.git",
  }),
}));
function host(
  providers?: unknown[],
  workspaces?: Array<{ id: string; name: string; directory: string }>,
) {
  const handlers = new Map(),
    storage = new Map(),
    agents: unknown[] = [];
  const start = vi.fn(async () => {
    const a = { id: "agent", workspaceId: "workspace", pendingPermissions: [] };
    agents.push(a);
    return a;
  });
  const load = () =>
    activate({
      storage: {
        get: async (k) => storage.get(k),
        set: async (k, v) => {
          storage.set(k, v);
        },
      },
      requests: { handle: (name, fn) => handlers.set(name, fn) },
      workspaces: {
        list: async () =>
          workspaces ?? [
            { id: "workspace", name: "project", directory: "/project" },
          ],
      },
      providers: {
        list: async () =>
          providers ?? [
            {
              id: "codex",
              name: "Codex",
              available: true,
              modes: ["full", "ask"],
              models: [{ id: "vendor/model", name: "Model", efforts: ["high"] }],
            },
          ],
      },
      agents: { list: async () => agents, start },
    } as unknown as Gomsoon);
  load();
  return {
    load,
    start,
    request: (name: string, input?: unknown) => handlers.get(name)(input),
  };
}
test("issue launch maps the model, skips linked worktrees, and retains the link across plugin reloads", async () => {
  const root = await mkdtemp(join(tmpdir(), "recado-gomsoon-"));
  try {
    const mainDir = join(root, "project");
    const wtDir = join(root, "project-wt");
    await mkdir(join(mainDir, ".git"), { recursive: true });
    await mkdir(wtDir, { recursive: true });
    await writeFile(join(wtDir, ".git"), `gitdir: ${join(mainDir, ".git", "worktrees", "project-wt")}\n`);

    const { load, start, request } = host(undefined, [
      { id: "workspace", name: "project", directory: mainDir },
      { id: "worktree", name: "feature-branch", directory: wtDir },
    ]);
    const catalog = await request("recado.catalog", {});
    expect(catalog.catalog.providers[0].defaultMode).toBe("ask");
    const input = {
      url,
      requestId: "request-1",
      shownProject: "workspace",
      projectId: null,
      model: "codex/vendor/model",
      mode: "ask",
      effort: "high",
      skills: [],
      extra: "Review",
      confirmAnother: false,
    };
    expect(
      await request("recado.start", {
        ...input,
        requestId: "request-wt",
        shownProject: null,
        projectId: "worktree",
      }),
    ).toEqual({ ok: false, error: "not_registered" });
    expect(await request("recado.start", input)).toEqual({
      ok: true,
      workspaceId: "workspace",
    });
    await request("recado.start", input);
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "workspace",
        model: "vendor/model",
        provider: "codex",
        effort: "high",
        mode: "ask",
        prompt: url + " Review",
      }),
    );
    load();
    expect(
      await request("recado.start", { ...input, confirmAnother: true }),
    ).toEqual({ ok: true, workspaceId: "workspace" });
    expect(
      await request("recado.start", { ...input, requestId: "request-2" }),
    ).toEqual({ ok: false, error: "agent_exists" });
    expect(start).toHaveBeenCalledTimes(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("concurrent filter changes cannot overwrite a newer revision", async () => {
  const { request } = host();
  const key = "settings.filters";
  const initial = await request(key);
  const save = () =>
    request(key, {
      ...initial,
      values: { repos: ["demo/project"], labels: [] },
    });
  const results = await Promise.all([save(), save()]);
  expect(results[1]).toBeNull();
  expect(await request(key)).toEqual({
    revision: 1,
    values: { repos: ["demo/project"], labels: [] },
  });
});
test("catalog uses Gomsoon modeDetails labels, order, unrestricted flags and safe defaultMode", async () => {
  const { request } = host([
    {
      id: "claude",
      name: "Claude Code",
      available: true,
      modes: ["auto", "review", "edits", "ask", "plan"],
      defaultMode: "review",
      modeDetails: [
        { id: "plan", name: "Plan", detail: "Reads and plans", unrestricted: false },
        { id: "ask", name: "Manual", detail: "Asks first", unrestricted: false },
        { id: "edits", name: "Accept edits", detail: "Edits only", unrestricted: false },
        { id: "review", name: "Auto", detail: "Safety check", unrestricted: false },
        { id: "auto", name: "Bypass permissions", detail: "Never asks", unrestricted: true },
      ],
      models: [{ id: "opus", name: "Opus", efforts: ["medium"] }],
    },
  ]);
  const res = await request("recado.catalog", {});
  const claude = res.catalog.providers[0];
  expect(claude.defaultMode).toBe("review");
  expect(claude.modes).toEqual([
    { id: "plan", label: "Plan", fullAccess: false },
    { id: "ask", label: "Manual", fullAccess: false },
    { id: "edits", label: "Accept edits", fullAccess: false },
    { id: "review", label: "Auto", fullAccess: false },
    { id: "auto", label: "Bypass permissions", fullAccess: true },
  ]);
});
test("catalog never preselects an unrestricted defaultMode and flags non-codex auto on older daemons", async () => {
  const { request } = host([
    {
      id: "claude",
      name: "Claude Code",
      available: true,
      modes: ["auto", "ask"],
      defaultMode: "auto",
      modeDetails: [
        { id: "ask", name: "Manual", detail: "Asks first", unrestricted: false },
        { id: "auto", name: "Bypass permissions", detail: "Never asks", unrestricted: true },
      ],
      models: [{ id: "opus", name: "Opus", efforts: [] }],
    },
    {
      id: "gemini",
      name: "Gemini CLI",
      available: true,
      modes: ["auto", "edits"],
      models: [{ id: "flash", name: "Flash", efforts: [] }],
    },
    {
      id: "codex",
      name: "Codex",
      available: true,
      modes: ["full", "auto"],
      models: [{ id: "gpt", name: "GPT", efforts: [] }],
    },
  ]);
  const res = await request("recado.catalog", {});
  const [claude, gemini, codex] = res.catalog.providers;
  expect(claude.defaultMode).toBe("ask");
  expect(gemini.modes).toEqual([
    { id: "auto", label: "auto", fullAccess: true },
    { id: "edits", label: "edits", fullAccess: false },
  ]);
  expect(gemini.defaultMode).toBe("edits");
  expect(codex.modes).toEqual([
    { id: "full", label: "full", fullAccess: true },
    { id: "auto", label: "auto", fullAccess: false },
  ]);
  expect(codex.defaultMode).toBe("auto");
});
