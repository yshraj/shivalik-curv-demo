// Home: the cloud opening is CSS only (no WebGL, no video), so Low Power Mode cannot block it.
import { asset, footer, topbar } from "../lib/site";
import type { RouteContext } from "../lib/router";

export function renderHome({ root }: RouteContext): void {
  root.innerHTML = `
  <main id="main">
    <section class="hero" id="hero" aria-label="Introduction">
      <div class="layer sky" aria-hidden="true"><img src="${asset("media/hero/sky.webp")}" alt="" decoding="async" fetchpriority="high" /></div>
      <div class="layer cloud cloud-back" aria-hidden="true"><img src="${asset("media/hero/cloud-back.webp")}" alt="" decoding="async" /></div>
      <div class="layer tower"><img src="${asset("media/hero/tower.webp")}" alt="Concept render of Shivalik CURV, a twisting office tower" decoding="async" fetchpriority="high" /></div>
      <div class="layer cloud cloud-front" aria-hidden="true"><img src="${asset("media/hero/cloud-front.webp")}" alt="" decoding="async" /></div>
      ${topbar("/", { overHero: true })}
      <button class="skip" type="button" data-skip>Skip</button>
      <div class="hero-copy">
        <p class="label">GIFT City, under construction</p>
        <h1 class="display" style="margin-top:12px">Shivalik <span class="curv">CURV</span></h1>
      </div>
      <div class="hero-actions">
        <p class="lede">India's first twisted tower<sup><a href="#note-claim" aria-label="Footnote: developer's claim">*</a></sup></p>
        <a class="btn btn-primary" href="/explore" data-link>Explore in 3D</a>
        <a class="link-arrow" href="/walk?stop=lobby" data-enter>Look inside</a>
        <a class="link-arrow explore" href="/overview" data-link>Explore the project</a>
      </div>
    </section>

    <section class="home-intro" aria-label="About the project">
      <p class="h2">A tower that rises by turning. Start at the street, then climb.</p>
    </section>

    <nav class="tiles" aria-label="Project pages">
      <a class="tile" href="/overview" data-link>
        <span class="frame"><img src="${asset("media/stills/overview.webp")}" alt="" loading="lazy" decoding="async" width="1290" height="1612" /></span>
        <span class="caption">Overview <span>G+31 floors</span></span>
      </a>
      <a class="tile" href="/architecture" data-link>
        <span class="frame"><img src="${asset("media/stills/silhouette.webp")}" alt="" loading="lazy" decoding="async" width="1290" height="1612" /></span>
        <span class="caption">Architecture <span>Turn and frame</span></span>
      </a>
      <a class="tile" href="/life" data-link>
        <span class="frame"><img src="${asset("media/stills/work.webp")}" alt="" loading="lazy" decoding="async" width="1290" height="1612" /></span>
        <span class="caption">Life and location <span>Working day</span></span>
      </a>
    </nav>

    <p class="note" style="padding:0 20px 24px" id="note-claim">* Developer's claim, as stated on the Shivalik Group project page.</p>
  </main>
  ${footer()}`;

  // Any touch on the hero skips the opening motion (sets the final frame).
  const hero = root.querySelector<HTMLElement>("#hero")!;
  const skip = root.querySelector<HTMLButtonElement>("[data-skip]")!;
  const finish = () => {
    hero.classList.add("is-final");
    skip.hidden = true;
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) finish();
  hero.addEventListener("pointerdown", finish, { once: true, passive: true });
  skip.addEventListener("click", finish);
  // The opening runs for ~2.5 s; after that the Skip control has no purpose.
  window.setTimeout(() => { skip.hidden = true; }, 2600);
}
