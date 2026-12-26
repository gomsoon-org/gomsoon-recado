import { app } from "./bridge";
import { Platform } from "react-native-web";
export async function openExternal(url: string) {
  app.openUrl(url);
}
// React Native Web exposes adjustable views as sliders but leaves keyboard actions to the app.
export function reorderKeys(move: (delta: number) => void) {
  if (Platform.OS !== "web") return {};
  return {
    tabIndex: 0 as const,
    onKeyDown(event: {
      key?: string;
      nativeEvent?: unknown;
      preventDefault(): void;
    }) {
      const key = event.key ?? (event.nativeEvent as { key?: string })?.key;
      if (
        key !== "ArrowLeft" &&
        key !== "ArrowRight" &&
        key !== "ArrowUp" &&
        key !== "ArrowDown"
      )
        return;
      event.preventDefault();
      move(key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1);
    },
  };
}

// Keep keyboard focus in the input while the highlighted result moves within the form.
export function revealSuggestion(row: unknown) {
  if (Platform.OS === "web") {
    (
      row as { scrollIntoView?(options: { block: "nearest" }): void } | null
    )?.scrollIntoView?.({ block: "nearest" });
  }
}
