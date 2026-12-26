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
function host() {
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
        list: async () => [
          { id: "workspace", name: "project", directory: "/project" },
        ],
      },
      providers: {
        list: async () => [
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
test("issue launch maps the model and retains the link across plugin reloads", async () => {
  const { load, start, request } = host();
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
