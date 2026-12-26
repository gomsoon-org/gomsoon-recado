import { useState, useRef, useLayoutEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { App } from "../sdk/app";
import { Home } from "./home";
import { RecadoSettings } from "./settings";
import { connect, theme } from "./bridge";

export default function activate(app: App) {
  connect(app);
  const query = new QueryClient();
  function Board() {
    const root = useRef<HTMLDivElement>(null);
    const [compact, set] = useState(true);
    useLayoutEffect(() => {
      const observer = new ResizeObserver(([entry]) =>
        set(entry.contentRect.width < 760),
      );
      observer.observe(root.current!);
      return () => observer.disconnect();
    }, []);
    return (
      <div
        ref={root}
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100%",
          minHeight: 0,
          flex: 1,
        }}
      >
        <QueryClientProvider client={query}>
          <Home
            theme={theme}
            layout={{ compact }}
            host={{ id: "local" }}
            navigation={{ openAgent: ({ agentId }) => app.openChat(agentId) }}
          />
        </QueryClientProvider>
      </div>
    );
  }
  app.screens.add({ id: "main", title: "Recado", component: Board });
  app.settings.add(() => <RecadoSettings theme={theme} />);
  return () => query.clear();
}
