/** An app on the home screen can stay open for weeks: notice when the server has a newer one. */
import { useEffect, useState } from "react";

const CHECK_MS = 10 * 60_000;
const TRIED = "updated-to";

/** The script a page starts with. Its name changes with every build. */
export const entryOf = (html: string) => /<script[^>]*\ssrc="([^"]+)"/.exec(html)?.[1] ?? null;

async function newerEntry(): Promise<string | null> {
  const running = document.querySelector<HTMLScriptElement>("script[type=module][src]")?.getAttribute("src");
  const response = await fetch("/", { cache: "no-store" });
  // The service worker answers with its copy when the server is out of reach.
  if (!running || !response.ok || response.headers.has("X-From-Cache")) return null;
  const served = entryOf(await response.text());
  return served === running ? null : served;
}

/** Reload into the new version, but only while nothing is being typed or photographed. */
export function useUpdate(idle: boolean) {
  const [newer, setNewer] = useState<string | null>(null);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") newerEntry().then(setNewer, () => undefined);
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  useEffect(() => {
    if (!newer || !idle) return;
    try {
      // Once per version: if the old one comes back anyway, do not go round in circles.
      if (sessionStorage.getItem(TRIED) === newer) return;
      sessionStorage.setItem(TRIED, newer);
    } catch {
      return;
    }
    location.reload();
  }, [newer, idle]);
}
