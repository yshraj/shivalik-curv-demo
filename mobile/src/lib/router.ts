// History API router for one document. Content pages are imported statically (small).
// The walkthrough page, and with it three.js, is imported on demand.

export type RouteContext = {
  root: HTMLElement;
  url: URL;
  /** true when the visitor reached this page from inside the app (not a fresh load or deep link) */
  fromApp: boolean;
};

type Handler = (ctx: RouteContext) => void | Promise<void>;

const routes = new Map<string, Handler>();
const leaveHooks: Array<() => void> = [];
let currentPath = "";
let renderToken = 0;

/** Run once before the next page replaces this one (the walkthrough uses it to free WebGL). */
export function onLeave(fn: () => void): void {
  leaveHooks.push(fn);
}

export function route(path: string, handler: Handler): void {
  routes.set(path, handler);
}

/** Pages keyed by their path; "/walk" is matched by pathname only (the stop lives in the query). */
function resolve(pathname: string): Handler | undefined {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return routes.get(clean) ?? routes.get("*");
}

export function currentUrl(): URL {
  return new URL(location.href);
}

async function render(fromApp: boolean, restoreY?: number): Promise<void> {
  const token = ++renderToken;
  const url = currentUrl();
  const handler = resolve(url.pathname) ?? routes.get("/")!;
  const root = document.getElementById("app")!;
  const scope = url.pathname.startsWith("/walk") || url.pathname.startsWith("/explore") ? "walk" : "page";
  document.body.dataset.route = scope;
  while (leaveHooks.length) leaveHooks.pop()!();
  root.innerHTML = "";
  currentPath = url.pathname;
  await handler({ root, url, fromApp });
  if (token !== renderToken) return; // a newer navigation has started
  if (scope !== "walk") {
    window.scrollTo({ top: restoreY ?? 0, left: 0, behavior: "instant" as ScrollBehavior });
    if (restoreY !== undefined) requestAnimationFrame(() => window.scrollTo(0, restoreY));
  }
  document.title = titleFor(url.pathname);
}

function titleFor(pathname: string): string {
  const map: Record<string, string> = {
    "/": "Shivalik CURV",
    "/overview": "Overview | Shivalik CURV",
    "/architecture": "Architecture | Shivalik CURV",
    "/life": "Life and location | Shivalik CURV",
    "/walk": "Photo walkthrough | Shivalik CURV",
    "/explore": "3D model | Shivalik CURV",
  };
  return map[pathname.replace(/\/+$/, "") || "/"] ?? "Shivalik CURV";
}

/** Navigate inside the app. Hops inside the walkthrough use replaceState and do not come through here. */
export function navigate(href: string, opts: { replace?: boolean; restoreY?: number } = {}): void {
  const url = new URL(href, location.href);
  const state = { app: true, y: window.scrollY };
  if (opts.replace) history.replaceState(state, "", url);
  else {
    // Remember where the visitor was, so Back and Exit return to the same place.
    history.replaceState({ ...(history.state ?? {}), y: window.scrollY }, "");
    history.pushState(state, "", url);
  }
  void render(true, opts.restoreY);
}

export function start(): void {
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.target || a.origin !== location.origin) return;
    // A same-page #hash link: scroll in place. A real hash navigation would fire popstate with no state and re-render.
    if (a.hash && a.pathname === location.pathname && a.search === location.search) {
      const target = document.querySelector(a.hash);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ block: "start" });
        history.replaceState(history.state, "", a.hash);
      }
      return;
    }
    if (!a.hasAttribute("data-link") && !a.hasAttribute("data-walk-link") && !a.hasAttribute("data-enter")) return;
    if (a.hasAttribute("data-enter")) return; // handled by the entry module
    e.preventDefault();
    navigate(a.href);
  });
  window.addEventListener("popstate", (e) => {
    const restoreY = (e.state as { y?: number } | null)?.y;
    void render(Boolean((e.state as { app?: boolean } | null)?.app), restoreY);
  });
  void render(false);
}

export function currentRoutePath(): string {
  return currentPath;
}
