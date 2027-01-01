import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Exec } from "../server/exec";
import { githubRepo, projectRepos } from "../server/repos";

describe("githubRepo", () => {
  test.each([
    "https://github.com/octo-org/widgets.git",
    "https://github.com/octo-org/widgets",
    "git@github.com:OCTO-ORG/Widgets.git",
    "ssh://git@github.com/octo-org/widgets.git",
    "ssh://git@github.com:22/octo-org/widgets.git",
    "https://GitHub.com/octo-org/widgets.GIT",
    "https://user@github.com/octo-org/widgets.git",
    "  https://github.com/octo-org/widgets/  \n",
  ])("accepts %j", (remote) => {
    expect(githubRepo(remote)).toBe("octo-org/widgets");
  });

  test.each([
    "git@github.com:someone-else/widgets.git",
    "https://github.com/octo-org/widgets-old.git",
    "https://gitlab.com/octo-org/widgets.git",
    "https://notgithub.com/octo-org/widgets",
    "https://evil.example/github.com/octo-org/widgets.git",
    "git@evil.com:github.com/octo-org/widgets",
    "https://github.com/octo-org/widgets/tree/main",
    "http://github.com/octo-org/widgets.git",
    "https://example.org?@github.com/octo-org/widgets.git",
    "https://example.org#@github.com/octo-org/widgets.git",
    "https://evil.example\\@github.com/octo-org/widgets.git",
    "",
  ])("never reads %j as octo-org/widgets", (remote) => {
    expect(githubRepo(remote)).not.toBe("octo-org/widgets");
  });

  test("other hosts and non-URLs give null", () => {
    expect(githubRepo("https://gitlab.com/octo-org/widgets.git")).toBeNull();
    expect(githubRepo("/work/sample/widgets")).toBeNull();
    expect(githubRepo("https://github.com/octo-org/widgets/tree/main")).toBeNull();
  });
});

type Call = { cmd: string; args: string[]; env?: Record<string, string | undefined> };

function fakeGit(origins: Record<string, string | null | Error>): { exec: Exec; calls: Call[] } {
  const calls: Call[] = [];
  const exec: Exec = async (cmd, args, opts) => {
    calls.push({ cmd, args, env: opts?.env });
    const dir = args[args.indexOf("-C") + 1];
    const origin = origins[dir];
    if (origin instanceof Error) throw origin;
    if (origin === null || origin === undefined) return { code: 2, stdout: "", stderr: "error: No such remote 'origin'" };
    return { code: 0, stdout: `${origin}\n`, stderr: "" };
  };
  return { exec, calls };
}

describe("projectRepos", () => {
  test("groups projects by the GitHub repository of their origin", async () => {
    const { exec, calls } = fakeGit({
      "/work/widgets": "git@github.com:octo-org/widgets.git",
      "/work/widgets-copy": "https://github.com/Octo-Org/Widgets",
      "/work/gadgets": "https://github.com/octo-org/gadgets.git",
    });
    const repos = await projectRepos(
      [
        { id: "p1", name: "widgets", dir: "/work/widgets" },
        { id: "p2", name: "widgets-copy", dir: "/work/widgets-copy" },
        { id: "p3", name: "gadgets", dir: "/work/gadgets" },
      ],
      exec,
      async () => true,
    );
    expect(repos.incomplete).toBe(false);
    expect(Object.fromEntries(repos.byRepo)).toEqual({
      "octo-org/widgets": [
        { id: "p1", name: "widgets", dir: "/work/widgets" },
        { id: "p2", name: "widgets-copy", dir: "/work/widgets-copy" },
      ],
      "octo-org/gadgets": [{ id: "p3", name: "gadgets", dir: "/work/gadgets" }],
    });
    expect(calls[0]).toMatchObject({ cmd: "/usr/bin/git", args: ["-C", "/work/widgets", "remote", "get-url", "origin"] });
    // git must not climb out of the project folder into a checkout around it.
    expect(calls[0].env?.GIT_CEILING_DIRECTORIES).toBe("/work");
  });

  test("drops projects with no GitHub origin; a git call that could not run marks the result incomplete", async () => {
    const { exec } = fakeGit({
      "/work/no-origin": null,
      "/work/broken": Object.assign(new Error("timed out"), { code: "ETIMEDOUT" }),
      "/work/gitlab": "https://gitlab.com/octo-org/widgets.git",
      "/work/widgets": "https://github.com/octo-org/widgets.git",
    });
    const repos = await projectRepos(
      [
        { id: "a", name: "a", dir: "/work/no-origin" },
        { id: "b", name: "b", dir: "/work/broken" },
        { id: "c", name: "c", dir: "/work/gitlab" },
        { id: "d", name: "d", dir: "/work/widgets" },
      ],
      exec,
      async () => true,
    );
    expect([...repos.byRepo.keys()]).toEqual(["octo-org/widgets"]);
    expect(repos.incomplete).toBe(true);
  });
  test("skips linked git worktrees and keeps only main checkouts", async () => {
    const root = await mkdtemp(join(tmpdir(), "recado-repos-"));
    try {
      const main = join(root, "widgets");
      const worktree = join(root, "widgets-wt");
      const plain = join(root, "plain");
      await mkdir(join(main, ".git"), { recursive: true });
      await mkdir(worktree, { recursive: true });
      await writeFile(join(worktree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "widgets-wt")}\n`);
      await mkdir(plain, { recursive: true });

      const { exec, calls } = fakeGit({
        [main]: "https://github.com/octo-org/widgets.git",
        [worktree]: "https://github.com/octo-org/widgets.git",
      });
      const repos = await projectRepos(
        [
          { id: "main", name: "widgets", dir: main },
          { id: "wt", name: "widgets-wt", dir: worktree },
          { id: "plain", name: "plain", dir: plain },
        ],
        exec,
      );
      expect(repos.incomplete).toBe(false);
      expect(Object.fromEntries(repos.byRepo)).toEqual({
        "octo-org/widgets": [{ id: "main", name: "widgets", dir: main }],
      });
      // git is not invoked for the linked worktree or plain folder.
      expect(calls).toHaveLength(1);
      expect(calls[0].args).toContain(main);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("marks result incomplete when checking .git fails", async () => {
    const { exec, calls } = fakeGit({});
    const repos = await projectRepos(
      [{ id: "a", name: "a", dir: "/work/unreadable" }],
      exec,
      async () => "failed",
    );
    expect(repos.incomplete).toBe(true);
    expect(repos.byRepo.size).toBe(0);
    expect(calls).toHaveLength(0);
  });
});

test("a folder with no origin is not a failure", async () => {
  const { exec } = fakeGit({ "/work/plain": null });
  expect((await projectRepos([{ id: "a", name: "a", dir: "/work/plain" }], exec, async () => true)).incomplete).toBe(false);
});

test("a git error other than 'no origin' or 'not a checkout' leaves the folder unknown", async () => {
  const exec: Exec = async (_c, args) => {
    const dir = args[args.indexOf("-C") + 1];
    if (dir === "/work/plain") return { code: 128, stdout: "", stderr: "fatal: not a git repository (or any of the parent directories): .git" };
    if (dir === "/work/gone") return { code: 128, stdout: "", stderr: "fatal: cannot change to '/work/gone': No such file or directory" };
    return { code: 128, stdout: "", stderr: "fatal: detected dubious ownership in repository at '/work/locked'" };
  };
  const ok = await projectRepos([{ id: "a", name: "a", dir: "/work/plain" }, { id: "b", name: "b", dir: "/work/gone" }], exec, async () => true);
  expect(ok.incomplete).toBe(false);
  expect((await projectRepos([{ id: "c", name: "c", dir: "/work/locked" }], exec, async () => true)).incomplete).toBe(true);
});
