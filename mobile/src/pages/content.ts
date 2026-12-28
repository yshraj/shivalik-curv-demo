// Overview, Architecture and Life pages. Copy is written for this site; facts trace to
// research/project_facts.md and the parameter file (see mobile/docs/IMPLEMENTATION.md, "Copy sources").
import { asset, footer, nextBlock, topbar } from "../lib/site";
import type { RouteContext } from "../lib/router";

function page(path: string, body: string): string {
  return `${topbar(path)}<main id="main">${body}</main>${footer()}`;
}

export function renderOverview({ root }: RouteContext): void {
  root.innerHTML = page("/overview", `
    <section class="page-hero">
      <h1 class="display">A tower that turns</h1>
    </section>
    <figure class="media-full" style="margin-top:24px">
      <img src="${asset("media/stills/overview.webp")}" alt="Concept render of the tower in its GIFT City setting" width="1290" height="1612" decoding="async" />
    </figure>

    <section class="section stack">
      <p class="lede">Shivalik CURV is an office tower in GIFT City, Gandhinagar. Each floor plate sits a little further round than the one below it, so the building seems to turn as it climbs.</p>
      <p class="body">The architect is INI Design Studio. The developer is Shivalik Group. The tower is under construction, and this site is a concept guide to it, not a sales portal.</p>
    </section>

    <section class="section" aria-label="Key figures">
      <dl class="facts">
        <div><dt>G+31</dt><dd>floors above ground</dd></div>
        <div><dt>About 120 m</dt><dd>overall height, as published</dd></div>
        <div><dt>107 m</dt><dd>atrium, open from the level 3 terrace</dd></div>
        <div><dt>0</dt><dd>columns on the office floors; the structure sits in the core and the frame</dd></div>
      </dl>
    </section>

    <section class="section" aria-labelledby="biz">
      <h2 class="h2" id="biz">Business, done right</h2>
      <div class="cards" tabindex="0" aria-label="Three reasons to work here, swipe to read">
        <article class="card">
          <span class="num">01</span>
          <div><h3>A global address</h3><p style="margin-top:12px">A place in GIFT City, the planned financial and business district in Gandhinagar.</p></div>
        </article>
        <article class="card">
          <span class="num">02</span>
          <div><h3>A landmark form</h3><p style="margin-top:12px">A tower that reads clearly from across the district, built around a white exoskeleton frame.</p></div>
        </article>
        <article class="card">
          <span class="num">03</span>
          <div><h3>A workplace plan</h3><p style="margin-top:12px">Column-free floors, daylight from the atrium, and a green terrace on the third level.</p></div>
        </article>
      </div>
    </section>

    <section class="section">
      <div class="status" aria-label="Project status">
        <p><strong>Under construction.</strong> Registered under RERA, certificate CAA12514.</p>
        <p class="note">Concept visualisation by OblivioX. Not an official Shivalik Group portal. The number of floors built so far is not published.</p>
      </div>
    </section>

    ${nextBlock({ href: "/architecture", label: "Architecture" }, "lobby")}
  `);
}

export function renderArchitecture({ root }: RouteContext): void {
  root.innerHTML = page("/architecture", `
    <section class="page-hero">
      <p class="label">Architecture</p>
      <h1 class="display" style="margin-top:10px">The shape of the tower</h1>
    </section>

    <section class="section story" aria-label="Architecture, one feature per screen">
      <article>
        <figure class="figure" style="margin:0">
          <div class="frame"><img src="${asset("media/stills/silhouette.webp")}" alt="Silhouette of the tower, with the floor plates turning from base to top" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Silhouette</strong> The floor plates turn about 38 degrees in total, from base to top. This is an interpretation of the architect's description, not a measured per-floor figure.</figcaption>
        </figure>
      </article>

      <article>
        <figure class="figure" style="margin:0">
          <div class="frame"><img src="${asset("media/stills/exoskeleton.webp")}" alt="The white exoskeleton frame around the central core" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Exoskeleton</strong> A white frame wraps the glass. Inside it, a central service core carries the stairs and lifts.</figcaption>
        </figure>
      </article>

      <article>
        <figure class="figure" style="margin:0">
          <div class="frame"><img src="${asset("media/stills/atrium.webp")}" alt="Looking up through the atrium" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Atrium</strong> A 107 m atrium brings daylight down from above the level 3 terrace.</figcaption>
        </figure>
      </article>

      <article>
        <figure class="figure plan-figure" style="margin:0">
          <img src="${asset("media/plan/floor-plate.svg")}" alt="Plan of the floor plate at ground, mid-tower and the top level, with the atrium and two cores" loading="lazy" width="1000" height="1667" />
          <figcaption><strong>Floor plate</strong> Column-free offices. The plan shows the outline at ground, at the middle level and at the top. Outlines are estimates drawn from the project's drawings.</figcaption>
        </figure>
      </article>

      <article>
        <figure class="figure" style="margin:0">
          <div class="frame"><img src="${asset("media/stills/crown.webp")}" alt="The rooftop terrace and the louvred plant screen" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Crown</strong> The rooftop terrace has a restaurant and views across GIFT City. A louvred plant screen sits at its centre.</figcaption>
        </figure>
      </article>
    </section>

    ${nextBlock({ href: "/life", label: "Life and location" }, "rooftop")}
  `);
}

export function renderLife({ root }: RouteContext): void {
  root.innerHTML = page("/life", `
    <section class="page-hero">
      <h1 class="display">Life and location</h1>
      <p class="lede" style="margin-top:16px">The building is for offices. This is the working day, and where each part of it sits in the tower.</p>
    </section>

    <section class="section scene-list" aria-label="Scenes">
      <article class="scene">
        <figure class="figure" style="margin:0"><div class="frame"><img src="${asset("media/stills/arrive.webp")}" alt="The plaza and drop-off at street level" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Arrive</strong> A plaza and drop-off at street level, with the entrance portal and sculpture.</figcaption></figure>
        <a class="link-arrow" href="/walk?stop=arrival" data-link>Stand here</a>
      </article>
      <article class="scene">
        <figure class="figure" style="margin:0"><div class="frame"><img src="${asset("media/stills/pause.webp")}" alt="The green terrace on level 3" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Pause</strong> A green terrace on level 3, opening into the atrium.</figcaption></figure>
        <a class="link-arrow" href="/walk?stop=terrace" data-link>Stand here</a>
      </article>
      <article class="scene">
        <figure class="figure" style="margin:0"><div class="frame"><img src="${asset("media/stills/work.webp")}" alt="A typical office floor" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Work</strong> A typical office floor. The plate has no columns, and the facade sits on one side.</figcaption></figure>
        <a class="link-arrow" href="/walk?stop=office" data-link>Stand here</a>
      </article>
      <article class="scene">
        <figure class="figure" style="margin:0"><div class="frame"><img src="${asset("media/stills/meet.webp")}" alt="The rooftop restaurant terrace" loading="lazy" decoding="async" width="1290" height="1612" /></div>
          <figcaption><strong>Meet and dine</strong> A rooftop restaurant and terrace, with views over GIFT City.</figcaption></figure>
        <a class="link-arrow" href="/walk?stop=rooftop" data-link>Stand here</a>
      </article>
    </section>

    <section class="section services" aria-label="Building services">
      <div>
        <h3>Move</h3>
        <ul><li>Drop-off at the entrance</li><li>Two service cores with stairs, lifts and toilets</li></ul>
      </div>
      <div>
        <h3>Meet</h3>
        <ul><li>Green terrace on level 3</li><li>Rooftop restaurant and terrace</li></ul>
      </div>
      <div>
        <h3>Sustain</h3>
        <ul><li>Daylight through the atrium</li><li>Energy-efficient cooling</li><li>Solar panels</li><li>Rainwater harvesting</li></ul>
      </div>
    </section>

    <section class="section map-figure" aria-labelledby="city">
      <h2 class="h2" id="city">GIFT City</h2>
      <p class="body" style="margin:12px 0 20px">The roads around GIFT City, drawn from OpenStreetMap data.</p>
      <img src="${asset("media/map/gift-city.svg")}" alt="Road map of the GIFT City area, north up" loading="lazy" width="1000" height="1435" />
      <p class="note" style="margin-top:12px">Map data &copy; OpenStreetMap contributors, Open Database Licence.</p>
    </section>

    ${nextBlock({ href: "/", label: "Back to the start" }, "arrival")}
  `);
}
