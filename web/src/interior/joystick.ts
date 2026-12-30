/**
 * Virtual joystick for mobile touch control.
 * Positioned in bottom-left corner, provides dx/dz normalized from -1 to 1.
 */

const OUTER_SIZE = 120; // px diameter
const INNER_SIZE = 50;  // px diameter
const MAX_RADIUS = (OUTER_SIZE - INNER_SIZE) / 2; // maximum knob travel

export class VirtualJoystick {
  /** Horizontal movement: -1 (left) to 1 (right) */
  dx = 0;
  /** Vertical movement: -1 (back) to 1 (forward) */
  dz = 0;

  private readonly outer: HTMLDivElement;
  private readonly inner: HTMLDivElement;
  private touchId: number | null = null;
  private centerX = 0;
  private centerY = 0;

  private readonly onTouchStart = (e: TouchEvent) => {
    if (this.touchId !== null) return; // already tracking a touch
    const touch = e.changedTouches[0];
    if (!touch) return;
    this.touchId = touch.identifier;
    const rect = this.outer.getBoundingClientRect();
    this.centerX = rect.left + rect.width / 2;
    this.centerY = rect.top + rect.height / 2;
    this.updateFromTouch(touch);
    e.preventDefault();
  };

  private readonly onTouchMove = (e: TouchEvent) => {
    if (this.touchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.touchId) {
        this.updateFromTouch(touch);
        e.preventDefault();
        return;
      }
    }
  };

  private readonly onTouchEnd = (e: TouchEvent) => {
    if (this.touchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.touchId) {
        this.reset();
        e.preventDefault();
        return;
      }
    }
  };

  constructor() {
    // Create outer circle
    this.outer = document.createElement('div');
    this.outer.className = 'joystick-outer';

    // Create inner knob
    this.inner = document.createElement('div');
    this.inner.className = 'joystick-inner';
    this.outer.appendChild(this.inner);

    // Event listeners
    this.outer.addEventListener('touchstart', this.onTouchStart, { passive: false });
    this.outer.addEventListener('touchmove', this.onTouchMove, { passive: false });
    this.outer.addEventListener('touchend', this.onTouchEnd, { passive: false });
    this.outer.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
  }

  private updateFromTouch(touch: Touch): void {
    const rawDx = touch.clientX - this.centerX;
    const rawDy = touch.clientY - this.centerY;
    const dist = Math.hypot(rawDx, rawDy);

    // Clamp to max radius
    let clampedDx = rawDx;
    let clampedDy = rawDy;
    if (dist > MAX_RADIUS) {
      const scale = MAX_RADIUS / dist;
      clampedDx = rawDx * scale;
      clampedDy = rawDy * scale;
    }

    // Update knob position
    this.inner.style.transform = `translate(${clampedDx}px, ${clampedDy}px)`;

    // Normalize to -1 to 1 range
    this.dx = clampedDx / MAX_RADIUS;
    // Negate because screen Y increases downward but forward is negative Z
    this.dz = -clampedDy / MAX_RADIUS;
  }

  private reset(): void {
    this.touchId = null;
    this.dx = 0;
    this.dz = 0;
    this.inner.style.transform = 'translate(0, 0)';
  }

  /** Add joystick to DOM and make it visible. */
  show(): void {
    if (!this.outer.parentElement) {
      document.body.appendChild(this.outer);
    }
    this.outer.hidden = false;
  }

  /** Hide joystick from view. */
  hide(): void {
    this.outer.hidden = true;
    this.reset();
  }

  /** Remove from DOM and clean up listeners. */
  dispose(): void {
    this.outer.removeEventListener('touchstart', this.onTouchStart);
    this.outer.removeEventListener('touchmove', this.onTouchMove);
    this.outer.removeEventListener('touchend', this.onTouchEnd);
    this.outer.removeEventListener('touchcancel', this.onTouchEnd);
    this.outer.remove();
  }
}
