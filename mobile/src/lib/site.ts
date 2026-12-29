// Shared helpers: media URLs (BASE_URL aware), escaping, and the chrome shared by every page.

export const BASE = import.meta.env.BASE_URL; // always ends with "/"

/** Resolve a path under public/ (for example "media/hero/sky.webp") against the deployed base. */
export function asset(path: string): string {
  return BASE + path.replace(/^\/+/, "");
}

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const PAGES = [
  { href: "/", label: "Home" },
  { href: "/overview", label: "Overview" },
  { href: "/architecture", label: "Architecture" },
  { href: "/life", label: "Life and location" },
] as const;

/** The wordmark is text only: no logo file is used. CURV is set in italic. */
export function wordmark(): string {
  return `<a class="wordmark" href="/" data-link>Shivalik <span class="curv">CURV</span></a>`;
}

export function topbar(path: string, opts: { overHero?: boolean } = {}): string {
  return `
  <header class="topbar${opts.overHero ? " is-over-hero" : ""}" data-topbar>
    ${wordmark()}
    <button class="icon-btn" type="button" data-menu-open aria-expanded="false" aria-controls="menu">Menu</button>
  </header>
  <div class="menu" id="menu" role="dialog" aria-modal="true" aria-label="Site menu" hidden>
    <div class="topbar" style="position:static;background:transparent;border:0;padding:0">
      ${wordmark()}
      <button class="icon-btn" type="button" data-menu-close>Close</button>
    </div>
    <nav aria-label="Pages">
      ${PAGES.map((p) => `<a href="${p.href}" data-link${p.href === path ? ' aria-current="page"' : ""}>${p.label}</a>`).join("\n      ")}
      <a href="/explore" data-link>3D model</a>
      <a href="/walk?stop=lobby" data-walk-link>Photo walkthrough</a>
    </nav>
  </div>`;
}

export const DISCLAIMER = `Concept visualisation by OblivioX. This is not an official Shivalik Group portal. Renders and brand marks belong to their owners. Interiors are an artist's interpretation.`;

export function footer(): string {
  return `
  <footer class="site-footer" id="disclaimer">
    <nav aria-label="Footer">
      <a href="/" data-link>Home</a>
      <a href="/overview" data-link>Overview</a>
      <a href="/architecture" data-link>Architecture</a>
      <a href="/life" data-link>Life and location</a>
    </nav>
    <p class="disclaimer">${esc(DISCLAIMER)}</p>
    <p class="disclaimer">Map data from OpenStreetMap contributors, available under the Open Database Licence.</p>
  </footer>`;
}

/** Final block on each content page: the next page and the walkthrough. */
export function nextBlock(next: { href: string; label: string }, walkStop: string): string {
  return `
  <section class="next-block" aria-label="Continue">
    <a class="next" href="${next.href}" data-link>${esc(next.label)} <span aria-hidden="true">&rarr;</span></a>
    ${walkStop === "lobby"
      ? `<a class="btn btn-primary" href="/walk?stop=${walkStop}" data-enter>Enter 3D Walkthrough</a>`
      : `<a class="btn btn-primary" href="/walk?stop=${walkStop}" data-link>Open the walkthrough at this stop</a>`}
  </section>`;
}
