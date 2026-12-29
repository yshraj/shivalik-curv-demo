// "Stepping inside": the Home button grows into a dark frame and the entry clip plays.
// This module is in the main bundle on purpose. video.play() must run inside the tap handler,
// so nothing is awaited before it. The walkthrough code is imported after that.
import { asset } from "../lib/site";
import { navigate } from "../lib/router";
import { entryState } from "../lib/session";

type Origin = { rect: DOMRect; el: HTMLElement };

function saveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return Boolean(c?.saveData || /(^|-)2g$/.test(c?.effectiveType ?? ""));
}

function reducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

let overlay: HTMLElement | null = null;

export function entryActive(): boolean {
  return overlay !== null;
}

/** Called from a click on an element with data-enter. Synchronous until video.play(). */
export function startEntry(origin: HTMLElement | null, stop = "lobby"): void {
  if (overlay) return;
  const el = document.createElement("div");
  el.className = "entry";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Entering the photo walkthrough");
  const poster = asset("media/entry/entry-poster.webp");
  const lobbyStill = asset("media/tour/lobby/still.webp");
  const skipVideo = saveData();
  el.innerHTML = `
    <img class="entry-still" src="${lobbyStill}" alt="" />
    ${skipVideo ? "" : `<video muted playsinline preload="auto" poster="${poster}" aria-hidden="true"></video>`}
    <div class="entry-progress" aria-hidden="true"><span></span></div>
    <button class="entry-skip" type="button">Skip</button>`;
  document.body.appendChild(el);
  overlay = el;
  entryState.handoff = true;

  const video = el.querySelector<HTMLVideoElement>("video");
  const skip = el.querySelector<HTMLButtonElement>(".entry-skip")!;
  let videoEnded = skipVideo; // no clip: treat it as already ended
  let viewerReady = false;
  let done = false;

  const tryFinish = () => {
    if (done || !videoEnded || !viewerReady) return;
    done = true;
    el.style.transition = "opacity 0.45s var(--ease-out)";
    el.style.opacity = "0";
    window.setTimeout(() => {
      el.remove();
      overlay = null;
      document.dispatchEvent(new CustomEvent("curv:entry-done"));
    }, 480);
  };

  let watchdog = 0;
  const showStill = () => {
    window.clearInterval(watchdog);
    el.classList.add("is-still");
    videoEnded = true;
    // Stop the download so a slow line can spend its bandwidth on the walkthrough.
    if (video?.hasAttribute("src")) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    tryFinish();
  };

  if (video) {
    video.addEventListener("ended", () => { videoEnded = true; tryFinish(); });
    video.addEventListener("error", showStill);
    video.src = asset("media/entry/entry.mp4");
    // Start in the tap itself; a rejection (Low Power Mode, autoplay policy) falls back to the still.
    const p = video.play();
    if (p && typeof p.catch === "function") p.catch(showStill);
    // A stalled download fires neither "ended" nor "error", so watch the playhead.
    const tapped = performance.now();
    let last = 0;
    let moved = tapped;
    watchdog = window.setInterval(() => {
      if (videoEnded || done) return window.clearInterval(watchdog);
      const now = performance.now();
      // Once the walkthrough can be shown, a slow clip must not hold it back.
      if (viewerReady && now - tapped > 6000) return showStill();
      if (video.currentTime > last) {
        last = video.currentTime;
        moved = now;
      } else if (last === 0 ? now - tapped > 4000 : now - moved > 2500) {
        showStill();
      }
    }, 250);
  } else {
    el.classList.add("is-still");
  }

  skip.addEventListener("click", () => {
    video?.pause();
    window.clearInterval(watchdog);
    videoEnded = true;
    tryFinish();
  });
  const onProgress = (e: Event) => {
    const v = (e as CustomEvent<number>).detail;
    const bar = el.querySelector<HTMLElement>(".entry-progress span");
    if (bar) bar.style.width = `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
  };
  const onReady = () => { viewerReady = true; tryFinish(); };
  document.addEventListener("curv:progress", onProgress);
  document.addEventListener("curv:viewer-ready", onReady, { once: true });
  document.addEventListener("curv:viewer-error", onReady, { once: true });
  document.addEventListener("curv:entry-done", () => document.removeEventListener("curv:progress", onProgress), { once: true });

  // The grow: the button's rectangle opens into the full frame.
  const rect = origin?.getBoundingClientRect();
  if (rect && !reducedMotion() && el.animate) {
    const r = 26;
    const w = window.innerWidth, h = window.innerHeight;
    const from = `inset(${rect.top}px ${Math.max(0, w - rect.right)}px ${Math.max(0, h - rect.bottom)}px ${rect.left}px round ${r}px)`;
    el.animate([{ clipPath: from }, { clipPath: "inset(0px 0px 0px 0px round 0px)" }], { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }

  navigate(`/walk?stop=${encodeURIComponent(stop)}`);
}

/** Called by the walkthrough when the entry should not wait for the viewer (for example, it failed). */
export function entryFinishNow(): void {
  document.dispatchEvent(new CustomEvent("curv:viewer-error"));
}
