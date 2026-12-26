// @vitest-environment jsdom
import React from "react";
import { test, vi, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import activate from "../client/entry";
import { issue } from "./helpers";
import { groupByStatus } from "../shared/issues";
import type { App } from "../sdk/app";
test("compact board opens the issue and presents the launch options", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const row = issue({ number: 22, title: "Verify compact navigation" });
  let Board!: React.ComponentType;
  const values: Record<string, unknown> = {
    "recado.board": {
      ok: true,
      groups: groupByStatus([row]),
      agents: {},
      projects: { [row.repo]: [{ id: "w", name: "Demo" }] },
      shown: 1,
      total: 1,
      waiting: [],
      agentResults: [],
      fetchedAt: new Date().toISOString(),
    },
    "recado.issue-text": { ok: true, body: "Sample description", comments: [] },
    "recado.catalog": {
      ok: true,
      catalog: {
        ready: true,
        providers: [
          {
            id: "codex",
            label: "Codex",
            defaultMode: "ask",
            modes: [{ id: "ask", label: "Ask", fullAccess: false }],
            models: [
              {
                id: "codex/model",
                label: "Demo model",
                efforts: [],
                defaultEffort: null,
                folded: false,
              },
            ],
          },
        ],
      },
    },
    "recado.known-skills": { providers: {} },
    "settings.filters": { values: { repos: [], labels: [] }, revision: 0 },
    "settings.settings": { values: { skills: [] }, revision: 0 },
    "settings.known-skills": {
      values: { providers: {}, descriptions: {} },
      revision: 0,
    },
    "settings.last-start": { values: { last: null }, revision: 0 },
  };
  const stop = activate({
    screens: {
      add: ({ component }: any) => {
        Board = component;
      },
    },
    settings: { add: vi.fn() },
    request: async (name: string) => values[name],
    ui: { Markdown: ({ text }: any) => <div>{text}</div> },
  } as unknown as App);
  const view = render(<Board />);
  fireEvent.click(await screen.findByText(row.title));
  expect(await screen.findByText("Sample description")).toBeTruthy();
  fireEvent.click(await screen.findByText("Start agent"));
  expect(await screen.findByText("Demo model")).toBeTruthy();
  view.unmount();
  stop();
});
