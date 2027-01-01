import type { Gomsoon, Provider, AccessMode } from "./sdk";
import { homedir } from "node:os";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  addOptions,
  createAdder,
  createFinder,
  listFolders,
  type AddDeps,
} from "./server/add";
import { readBoard } from "./server/board";
import { realExec } from "./server/exec";
import { searchAssignedIssues, searchClosedIssues } from "./server/github";
import { readIssueText } from "./server/issue-text";
import { isLinkedWorktree, projectRepos } from "./server/repos";
import { createStarter, type StartDeps } from "./server/start";
import { readStartIssue } from "./server/start-issue";
import { addOptionsRpc, addRpc, finderRpc, foldersRpc } from "./shared/add";
import { boardRpc } from "./shared/board";
import { catalogRpc } from "./shared/catalog";
import { issueTextRpc } from "./shared/issue-text";
import { knownSkillsRpc, knownSkillsSettings } from "./shared/known-skills";
import {
  addFolderSettings,
  filterSettings,
  lastStartSettings,
  recadoSettings,
} from "./shared/settings";
import { startRpc, SKILL_NAME } from "./shared/start";
import { DEFAULT_WAITING_LABEL } from "./shared/waiting";

async function skills(provider: string) {
  const found = new Map<string, string>();
  for (const base of [".agents", "." + provider]) {
    const root = join(homedir(), base, "skills");
    for (const name of await readdir(root).catch(() => [])) {
      if (!SKILL_NAME.test(name)) continue;
      try {
        const text = await readFile(join(root, name, "SKILL.md"), "utf8");
        found.set(
          name,
          (/^description:\s*(.+)$/m.exec(text)?.[1] ?? "").slice(0, 120),
        );
      } catch {}
    }
  }
  return Array.from(found, ([name, description]) => ({ name, description }));
}

export default function activate(g: Gomsoon) {
  function handle<I extends z.ZodType, O extends z.ZodType>(
    rpc: { name: string; input: I; output: O },
    fn: (input: z.output<I>) => unknown,
  ) {
    g.requests.handle(rpc.name, async (raw) =>
      rpc.output.parse(await fn(rpc.input.parse(raw))),
    );
  }
  let queue = Promise.resolve();
  function lock<T>(fn: () => Promise<T>) {
    const next = queue.then(fn);
    queue = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  function register<S extends z.ZodType>(spec: { id: string; schema: S }) {
    const read = async () =>
      (await g.storage.get<{ values: z.output<S>; revision: number }>(
        spec.id,
      )) ?? { values: spec.schema.parse({}), revision: 0 };
    g.requests.handle("settings." + spec.id, (raw) =>
      lock(async () => {
        const current = await read();
        if (raw == null) return current;
        const next = z
          .object({ revision: z.number(), values: z.unknown() })
          .parse(raw);
        if (next.revision !== current.revision) return null;
        const saved = {
          revision: next.revision + 1,
          values: spec.schema.parse(next.values),
        };
        await g.storage.set(spec.id, saved);
        return saved;
      }),
    );
    return read;
  }
  const settings = register(recadoSettings),
    folder = register(addFolderSettings);
  register(filterSettings);
  register(lastStartSettings);
  register(knownSkillsSettings);
  const projects = async () =>
    projectRepos(
      (await g.workspaces.list()).map((w) => ({
        id: w.id,
        name: w.name,
        dir: w.directory,
      })),
      realExec,
    );
  const agents = async () => {
    const links = (await g.storage.get<Record<string, string>>("links")) ?? {};
    return (await g.agents.list()).map((a) => ({
      ...a,
      archivedAt: null,
      labels: { issue: links[a.id] ?? "" },
      pending: a.pendingPermissions.map((p) => ({
        id: p.id,
        name: p.tool,
        title: p.summary,
        kind: null,
        question: null,
      })),
    }));
  };
  const catalog = async () => ({
    ready: true,
    providers: (await g.providers.list())
      .filter((p) => p.available)
      .map((p) => {
        const modes =
          p.modeDetails && p.modeDetails.length > 0
            ? p.modeDetails.map((m) => ({
                id: m.id,
                label: m.name,
                fullAccess: m.unrestricted,
              }))
            : p.modes.map((id) => ({
                id,
                label: id,
                // Fallback for older Gomsoon daemons that predate `modeDetails`.
                fullAccess: id === "full" || (id === "auto" && p.id !== "codex"),
              }));
        const safeDefault = (id?: string) => {
          const own = modes.find((m) => m.id === id);
          if (own && !own.fullAccess) return own.id;
          return modes.find((m) => !m.fullAccess)?.id ?? null;
        };
        const defaultMode = safeDefault(p.defaultMode ?? "ask");
        return {
          id: p.id,
          label: p.name,
          defaultModel: null,
          defaultMode,
          modes,
          models: p.models.map((m) => ({
            id: p.id + "/" + m.id,
            label: m.name,
            folded: false,
            defaultEffort: null,
            efforts: m.efforts.map((id) => ({ id, label: id })),
          })),
        };
      }),
  });
  const issue = (url: string) => readStartIssue(realExec, url);
  const deps: StartDeps = {
    issue,
    projects,
    catalog,
    agents,
    skills: async () => (await settings()).values.skills,
    now: Date.now,
    createWorkspace: async ({ agent, projectId, idempotencyKey }) => {
      // Gomsoon creates a new session for every start, even after a lost reply.
      // Reserve this attempt before sending and never repeat an ambiguous launch.
      type Attempt = { id: string; at: number; workspaceId?: string };
      const previous = await lock(async () => {
        const recent = (
          (await g.storage.get<Attempt[]>("attempts")) ?? []
        ).filter((a) => Date.now() - a.at < 86400000);
        const existing = recent.find((a) => a.id === idempotencyKey);
        if (!existing)
          await g.storage.set("attempts", [
            ...recent,
            { id: idempotencyKey, at: Date.now() },
          ]);
        return existing;
      });
      if (previous) {
        if (!previous.workspaceId)
          throw new Error("Check the workspace for an earlier launch");
        return { workspaceId: previous.workspaceId };
      }
      const { provider, thinkingOptionId, modeId } = agent.config;
      const [id, ...model] = provider.split("/");
      const chat = await g.agents.start({
        workspaceId: projectId,
        provider: id as Provider,
        model: model.join("/"),
        effort: thinkingOptionId,
        mode: modeId as AccessMode,
        prompt: agent.prompt,
        title: agent.title.slice(0, 160).replace(/[\uD800-\uDBFF]$/, ""),
      });
      await lock(async () =>
        g.storage.set("links", {
          ...(await g.storage.get<Record<string, string>>("links")),
          [chat.id]: agent.labels.issue,
        }),
      );
      await lock(async () => {
        const attempts = (await g.storage.get<Attempt[]>("attempts")) ?? [];
        await g.storage.set(
          "attempts",
          attempts.map((a) =>
            a.id === idempotencyKey
              ? { ...a, workspaceId: chat.workspaceId }
              : a,
          ),
        );
      });
      return { workspaceId: chat.workspaceId };
    },
  };
  const start = createStarter();
  handle(startRpc, (input) => start(input, deps));
  handle(boardRpc, () =>
    readBoard({
      search: () => searchAssignedIssues(realExec),
      searchClosed: () => searchClosedIssues(realExec),
      listAgents: agents,
      listProjects: projects,
      waitingLabel: async () =>
        (await settings()).values.waitingLabel.trim() || DEFAULT_WAITING_LABEL,
      now: () => new Date(),
    }),
  );
  handle(issueTextRpc, ({ url }) => readIssueText(realExec, url));
  handle(catalogRpc, async () => ({ ok: true, catalog: await catalog() }));
  handle(knownSkillsRpc, async () => ({
    providers: Object.fromEntries(
      await Promise.all(
        (await g.providers.list())
          .filter((p) => p.available)
          .map(async (p) => [p.id, await skills(p.id)]),
      ),
    ),
  }));
  const add = createAdder(),
    finder = createFinder();
  const addDeps: AddDeps = {
    issue,
    exec: realExec,
    home: homedir(),
    platform: process.platform,
    projectRoots: async () => {
      const dirs = (await g.workspaces.list()).map((w) => w.directory);
      const kept = await Promise.all(
        dirs.map(async (dir) => ((await isLinkedWorktree(dir)) ? null : dir)),
      );
      return kept.filter((dir): dir is string => dir !== null);
    },
    open: async (directory) => {
      await g.workspaces.add({ directory });
    },
    lastParent: async () => (await folder()).values.lastParent,
  };
  handle(addOptionsRpc, ({ url }) => addOptions(url, addDeps));
  handle(foldersRpc, ({ dir }) => listFolders(dir, homedir()));
  handle(addRpc, (input) => add(input, addDeps));
  handle(finderRpc, (input) => finder(input, addDeps));
}
