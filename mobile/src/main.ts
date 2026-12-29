import "@fontsource-variable/inter";
import "@fontsource-variable/inter/wght-italic.css";
import "./styles/main.css";
import { route, start, navigate } from "./lib/router";
import { renderHome } from "./pages/home";
import { renderOverview, renderArchitecture, renderLife } from "./pages/content";
import { startEntry } from "./entry/entry";
import { entryState } from "./lib/session";

// Content pages are in the main bundle. The walkthrough (and three.js) is imported only on /walk.
route("/", renderHome);
route("/overview", renderOverview);
route("/architecture", renderArchitecture);
route("/life", renderLife);
route("/explore", async (ctx) => {
  ctx.root.innerHTML = `<main class="walk is-loading" aria-busy="true" aria-label="3D model"><p class="walk-loading">Loading the 3D model</p></main>`;
  const mod = await import("./model/page");
  if (location.pathname !== "/explore") return;
  await mod.renderModel(ctx);
});
route("/walk", async (ctx) => {
  // Show something at once: the chunk and stops.json take a moment on a deep link.
  ctx.root.innerHTML = `<main class="walk is-loading" aria-busy="true" aria-label="Photo walkthrough"><p class="walk-loading">Loading the walkthrough</p></main>`;
  const mod = await import("./walk/page");
  const handoff = entryState.handoff;
  entryState.handoff = false;
  await mod.renderWalk(ctx, { handoff });
});

// Menu sheet and the Home entry button. Everything else is handled by the router.
document.addEventListener("click", (e) => {
  const t = e.target as Element | null;
  if (!t) return;
  const open = t.closest("[data-menu-open]");
  if (open) {
    const menu = document.getElementById("menu");
    if (menu) {
      menu.hidden = false;
      open.setAttribute("aria-expanded", "true");
      menu.querySelector<HTMLElement>("a, button")?.focus();
    }
    return;
  }
  if (t.closest("[data-menu-close]")) {
    const menu = document.getElementById("menu");
    if (menu) menu.hidden = true;
    document.querySelector("[data-menu-open]")?.setAttribute("aria-expanded", "false");
    return;
  }
  const enter = t.closest<HTMLAnchorElement>("a[data-enter]");
  if (enter && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    startEntry(enter, new URL(enter.href, location.href).searchParams.get("stop") ?? "lobby");
    return;
  }
  const walkLink = t.closest<HTMLAnchorElement>("a[data-walk-link]");
  if (walkLink) {
    e.preventDefault();
    // Close the menu first: navigate() replaces the page, which removes the menu from the DOM.
    const menu = document.getElementById("menu");
    if (menu) menu.hidden = true;
    navigate(walkLink.href);
  }
});

start();
