import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";
import { ScrollView as Scroll, Text, View } from "react-native-web";
export { TextInput } from "react-native-web";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleDotDashed,
  CloudOff,
  Computer,
  Download,
  ExternalLink,
  Folder,
  FolderGit2,
  FolderPlus,
  GitFork,
  Hand,
  Hourglass,
  Inbox,
  KeyRound,
  Layers,
  ListChecks,
  Loader,
  Lock,
  MessageCircleQuestion,
  Monitor,
  PanelRight,
  Play,
  Plus,
  ShieldAlert,
  Tag,
  SquareTerminal,
  Unplug,
} from "lucide-react";
import type { App } from "../sdk/app";
import type { z } from "zod";
export let app: App;
export function connect(host: App) {
  app = host;
}
export const theme = {
  colors: {
    surface0: "#171717",
    surface1: "#262629",
    border: "#3f3f46",
    foreground: "#f3f4f6",
    foregroundMuted: "#9ca3af",
    accent: "#34d399",
    accentForeground: "#121214",
    statusWarning: "#e09f3e",
    statusSuccess: "#34d399",
    statusDanger: "#ef4444",
  },
  fontSize: { sm: 13, base: 15, lg: 16 },
};
export type PluginSurfaceProps = { theme: typeof theme };
export type PluginScreenProps = PluginSurfaceProps & {
  layout: { compact: boolean };
  host: { id: string };
  navigation: { openAgent: (a: { agentId: string; serverId: string }) => void };
};
const icons = {
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleDotDashed,
  CloudOff,
  Computer,
  Download,
  ExternalLink,
  Folder,
  FolderGit2,
  FolderPlus,
  GitFork,
  Hand,
  Hourglass,
  Inbox,
  KeyRound,
  Layers,
  ListChecks,
  Loader,
  Lock,
  MessageCircleQuestion,
  Monitor,
  PanelRight,
  Play,
  Plus,
  ShieldAlert,
  Tag,
  TerminalSquare: SquareTerminal,
  Unplug,
};
export function Icon({
  name,
  size,
  color,
}: {
  name: string;
  size?: number;
  color?: string;
}) {
  const Glyph = icons[name as keyof typeof icons] ?? Circle;
  return <Glyph size={size} color={color} style={{ flexShrink: 0 }} />;
}
export function Markdown({ children }: { children: string }) {
  return <app.ui.Markdown text={children} />;
}
export function SettingsSection({
  title,
  info,
  children,
}: {
  title: string;
  info: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: theme.colors.foreground }}>{title}</Text>
      {children}
      {info}
    </View>
  );
}
export function SettingsCard({ children }: { children: ReactNode }) {
  return <View>{children}</View>;
}
export const useToast = () => ({
  show: (message: string, _options: unknown) => app.toast(message),
});
export function Shortcut(_: { action: string }) {
  return <Text style={{ color: theme.colors.accentForeground }}>⌘ ↵</Text>;
}
export const useActionScope = (scope: string) => scope;
export function useActionHandler(
  _name: string,
  run: () => void,
  _options: unknown,
) {
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.key === "Enter" &&
        (e.ctrlKey || e.metaKey) &&
        !e.repeat &&
        !e.isComposing
      ) {
        e.preventDefault();
        run();
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [run]);
}
export function ScrollView({ refreshControl, ...props }: any) {
  const start = useRef<number | null>(null);
  return (
    <Scroll
      {...props}
      onTouchStart={(e: any) => {
        start.current =
          e.currentTarget.scrollTop <= 0 ? e.touches[0]?.clientY : null;
      }}
      onTouchEnd={(e: any) => {
        if (
          start.current !== null &&
          e.changedTouches[0]?.clientY - start.current > 80 &&
          e.currentTarget.scrollTop <= 0
        )
          refreshControl?.props.onRefresh();
        start.current = null;
      }}
    />
  );
}
export function useRpc<I extends z.ZodType, O extends z.ZodType>(rpc: {
  name: string;
  input: I;
  output: O;
}) {
  return useCallback(
    (input: z.output<I>) => app.request<z.output<O>>(rpc.name, input),
    [rpc],
  );
}
export function useSettings<S extends z.ZodType>(spec: {
  id: string;
  scope: string;
  schema: S;
}) {
  type Data = { revision: number; values: z.output<S> };
  const [data, set] = useState<Data | null>(null);
  const [error, fail] = useState(false),
    [saving, busy] = useState(false);
  const key = "settings." + spec.id;
  async function access(update?: Data): Promise<Data | null> {
    if (spec.scope !== "device") return app.request(key, update);
    const local = "gomsoon.recado." + spec.id;
    if (update) {
      const next = { ...update, revision: update.revision + 1 };
      localStorage.setItem(local, JSON.stringify(next));
      return next;
    }
    return (
      JSON.parse(localStorage.getItem(local) ?? "null") ?? {
        revision: 0,
        values: spec.schema.parse({}),
      }
    );
  }
  async function reload() {
    try {
      const next = await access();
      set((old) => (old && next && old.revision > next.revision ? old : next));
      fail(false);
    } catch {
      fail(true);
    }
  }
  useEffect(() => {
    void reload();
  }, [key]);
  async function save(values: z.output<S>, revision: number) {
    busy(true);
    try {
      const next = await access({ values, revision });
      if (next) set(next);
      else await reload();
      return !!next;
    } catch {
      return false;
    } finally {
      busy(false);
    }
  }
  return data
    ? { ...data, status: "ready" as const, reload, save, saving }
    : {
        status: (error ? "error" : "loading") as
          "error" | "invalid" | "loading",
        reload,
      };
}
