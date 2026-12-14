import { geoDistance, geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import landTopo from 'world-atlas/land-110m.json';
import { nudge, pickPin, stepPin } from './globe-pins';
import type { DrawnPin } from './globe-pins';

export interface GlobePoint {
  lat: number;
  lon: number;
  label: string;
}

/** How a city was picked: a click or tap, or the N / P keys while the globe has focus. */
export type PickSource = 'pointer' | 'key';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const topo = landTopo as any;
const land = feature(topo, topo.objects.land);
const graticule = geoGraticule10();
const RAD = Math.PI / 180;
/** How fast the route's dashes march, in CSS pixels per second (0.3 px a frame at 60 Hz). */
const MARCH_PX_PER_S = 18;
/** How fast the idle globe spins before the first result, in degrees per second (0.12° a frame at 60 Hz). */
const SPIN_DEG_PER_S = 7.2;
/**
 * The slow motions (a settled trip's marching dashes, the idle spin while the view waits for its
 * first result) need no more than about 30 frames a second, so the next one is asked for this long
 * after the last one started (less a few ms, so the request lands before the display's next
 * refresh; the frame's own timestamp can lag far behind under load, so the clock is read when the
 * frame runs). Their speed follows the clock, not the frame rate. Anything else that moves the
 * view (a drag, a key, easing) still draws every frame.
 */
const SLOW_FRAME_MS = 1000 / 30 - 4;

const cssVar = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/**
 * A draggable canvas globe: land, numbered pins and an animated route. No tiles, no network.
 *
 * It draws only when something changed (a drag, a key, an easing step, the spin, the marching
 * route, new points, a resize or new colours), so a settled view costs no frames; the slow motions
 * (the idle spin before the first result, a settled trip's marching route) draw about 30 a
 * second. Under
 * `prefers-reduced-motion` it never spins, jumps instead of easing and holds the route still.
 */
export class Globe {
  onpick?: (index: number, source: PickSource) => void;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private proj = geoOrthographic().clipAngle(90);
  private rot: [number, number] = [-100, -20];
  private target?: [number, number];
  private points: GlobePoint[] = [];
  private showRoute = false;
  private spin: boolean;
  private motion = matchMedia('(prefers-reduced-motion: reduce)');
  private dragging = false;
  private w = 0;
  private h = 0;
  /** The time of the frame being drawn (the dashes' offset follows it, whatever the frame rate). */
  private now = 0;
  private zoom = 1;
  private zoomTarget = 1;
  private colors = { ocean: '', land: '', line: '', accent: '', ink: '', text: '', bg: '' };
  /** Pins where they were last drawn (after nudging), for clicks and tests. */
  private drawn: DrawnPin[] = [];
  /** The city last picked, ringed on the globe; N / P step from it. */
  private selected?: number;
  /** Something changed that the next frame must show. */
  private dirty = true;
  /**
   * The ocean, graticule and land as last drawn, and the view they were drawn for. Projecting the
   * land is most of a frame; while only the route's dashes move it is copied instead.
   */
  private base = document.createElement('canvas');
  private baseKey = '';
  /** The pending animation frame (0: none). Frames are asked for only while there is work. */
  private frame = 0;
  /** The pending wait before the next slow frame (spin or marching dashes; 0: none). */
  private later = 0;
  /** When the last step ran (0: never), so the spin advances by the clock. */
  private spunAt = 0;
  /** On screen: not scrolled out of view (the tab's own visibility is read from `document`). */
  private visible = true;
  /**
   * The reduced-motion setting the loop last acted on. Chrome fires no `change` on a
   * MediaQueryList whose `matches` was read after the setting changed, and the loop reads it every
   * frame, so the event alone often never came: switched on mid-march, the route froze wherever
   * its dashes were. The loop compares instead; the event only wakes an idle loop.
   */
  private wasReduced: boolean;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.wasReduced = this.reduced;
    this.spin = !this.wasReduced;
    // The setting can change while the view is open: the loop stops the spin and redraws the route still.
    this.motion.addEventListener?.('change', () => this.wake());
    // With no host theme the colours follow the OS scheme, which can flip while the view is open.
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => this.refresh());
    this.refresh();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.bindPointer();
    // No frames while the globe is scrolled out of view or the tab is hidden; coming back resumes
    // whatever was moving and draws what changed meanwhile.
    new IntersectionObserver((entries) => {
      this.visible = entries[entries.length - 1].isIntersecting;
      this.wake();
    }).observe(canvas);
    document.addEventListener('visibilitychange', () => this.wake());
    this.wake();
  }

  private get reduced(): boolean {
    return this.motion.matches;
  }

  /** Something the next frame must show changed. */
  private invalidate(): void {
    this.dirty = true;
    this.wake();
  }

  /** Ask for a frame unless one is pending or the globe cannot be seen. */
  private wake(): void {
    if (!this.frame && this.visible && !document.hidden) this.frame = requestAnimationFrame(this.loop);
  }

  /**
   * One frame: advance, draw if anything changed, and ask for the next frame only while something
   * still moves. A settled view (or a settled trip under reduced motion) asks for none; every input
   * path wakes the loop through `invalidate` or `wake`.
   */
  private loop = (now: number): void => {
    this.frame = 0;
    if (!this.visible || document.hidden) return;
    const started = performance.now();
    const reduced = this.reduced;
    if (reduced !== this.wasReduced) {
      this.wasReduced = reduced;
      if (reduced) this.spin = false;
      this.dirty = true;
    }
    const moved = this.step(started);
    // Easing, a drag or a zoom step: every frame. The spin alone is slow, like the marching
    // dashes (the only animation a settled trip has).
    const fast = moved && !this.spinning;
    const marching = this.showRoute && this.points.length > 1 && !this.reduced;
    if (moved || marching || this.dirty) {
      this.now = now;
      this.draw();
      this.dirty = false;
    }
    if (fast) this.wake();
    else if ((moved || marching) && !this.later) {
      this.later = window.setTimeout(
        () => {
          this.later = 0;
          this.wake();
        },
        Math.max(0, started + SLOW_FRAME_MS - performance.now()),
      );
    }
  };

  /** Only the idle spin moves the view: no target to ease to, no zoom step, no drag. */
  private get spinning(): boolean {
    return this.spin && !this.target && !this.dragging && this.zoom === this.zoomTarget;
  }

  /** Re-read theme colours (call after the host theme changes). */
  refresh(): void {
    this.colors = {
      ocean: cssVar('--ocean', '#dcebf5'),
      land: cssVar('--land', '#a9c4a0'),
      line: cssVar('--line', '#e4e2dc'),
      accent: cssVar('--accent', '#c2410c'),
      // Text drawn on the accent fill (pin numbers); differs per theme to keep contrast.
      ink: cssVar('--accent-ink', '#ffffff'),
      text: cssVar('--fg', '#1c1b19'),
      bg: cssVar('--bg', '#ffffff'),
    };
    this.invalidate();
  }

  set(points: GlobePoint[], showRoute: boolean): void {
    this.points = points;
    this.showRoute = showRoute;
    this.selected = undefined;
    this.drawn = [];
    this.invalidate();
    if (!points.length) return;
    // Mean on the sphere, so routes that cross the antimeridian centre correctly.
    let x = 0;
    let y = 0;
    let z = 0;
    for (const p of points) {
      x += Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD);
      y += Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD);
      z += Math.sin(p.lat * RAD);
    }
    const lat0 = Math.atan2(z, Math.hypot(x, y)) / RAD;
    const lon0 = Math.atan2(y, x) / RAD;
    // Zoom so the farthest point sits at about 80% of the globe's radius on screen.
    const spread = Math.max(0, ...points.map((p) => geoDistance([p.lon, p.lat], [lon0, lat0])));
    this.zoomTarget = points.length === 1 ? 2.5 : Math.max(1, Math.min(6, 0.8 / Math.max(spread, 0.01)));
    this.focus(lat0, lon0);
  }

  focus(lat: number, lon: number): void {
    this.spin = false;
    this.target = [-lon, Math.max(-60, Math.min(60, -lat))];
    this.wake();
  }

  /** The pins as last drawn, in CSS pixels from the canvas's top left (previews and tests). */
  pins(): Array<{ index: number; label: string; x: number; y: number }> {
    return this.drawn.map(({ index, label, x, y }) => ({ index, label, x, y }));
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.invalidate();
  }

  /** Advance the easing and the spin by one frame (`now`: the clock); true when the view moved. */
  private step(now: number): boolean {
    let moved = false;
    const dz = this.zoomTarget - this.zoom;
    if (dz !== 0) {
      this.zoom = this.reduced || Math.abs(dz) < 0.001 ? this.zoomTarget : this.zoom + dz * 0.08;
      moved = true;
    }
    if (this.dragging) return moved;
    if (this.target) {
      const dx = ((this.target[0] - this.rot[0] + 540) % 360) - 180;
      const dy = this.target[1] - this.rot[1];
      if (this.reduced || (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05)) {
        // Arrive: at once for reduced motion, else after the last small step.
        this.rot = [this.rot[0] + dx, this.target[1]];
        this.target = undefined;
      } else {
        this.rot = [this.rot[0] + dx * 0.08, this.rot[1] + dy * 0.08];
      }
      moved = true;
    } else if (this.spin) {
      // By the clock, capped so a frame after a pause (a hidden tab) does not jump.
      const dt = this.spunAt ? Math.min(100, Math.max(0, now - this.spunAt)) : 0;
      this.rot = [this.rot[0] + (SPIN_DEG_PER_S * dt) / 1000, this.rot[1]];
      moved = true;
    }
    this.spunAt = now;
    return moved;
  }

  private screen(p: GlobePoint): [number, number] | null {
    const centre: [number, number] = [-this.rot[0], -this.rot[1]];
    if (geoDistance([p.lon, p.lat], centre) > Math.PI / 2 - 0.05) return null;
    return this.proj([p.lon, p.lat]);
  }

  private draw(): void {
    const { ctx, w, h, colors } = this;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    this.proj
      .translate([w / 2, h / 2])
      .scale((Math.min(w, h) / 2 - 10) * this.zoom)
      .rotate([this.rot[0], this.rot[1]]);
    const { width, height } = this.canvas;
    const key = `${width}x${height}@${dpr} ${this.rot[0]},${this.rot[1]} ${this.zoom} ${colors.ocean} ${colors.line} ${colors.land}`;
    if (key !== this.baseKey) {
      if (this.base.width !== width || this.base.height !== height) {
        this.base.width = width;
        this.base.height = height;
      }
      const b = this.base.getContext('2d')!;
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      b.clearRect(0, 0, w, h);
      const basePath = geoPath(this.proj, b);

      b.beginPath();
      basePath({ type: 'Sphere' });
      b.fillStyle = colors.ocean;
      b.fill();

      b.beginPath();
      basePath(graticule);
      b.strokeStyle = colors.line;
      b.lineWidth = 0.5;
      b.stroke();

      b.beginPath();
      basePath(land);
      b.fillStyle = colors.land;
      b.fill();
      this.baseKey = key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const path = geoPath(this.proj, ctx);

    if (this.showRoute && this.points.length > 1) {
      ctx.beginPath();
      path({ type: 'LineString', coordinates: this.points.map((p) => [p.lon, p.lat]) });
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      // The marching dashes are decoration: hold them still for reduced motion.
      ctx.lineDashOffset = this.reduced ? 0 : -((this.now * MARCH_PX_PER_S) / 1000) % 11;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const labels = this.showRoute || this.points.length <= 12;
    ctx.textBaseline = 'middle';
    const pins: DrawnPin[] = [];
    this.points.forEach((p, i) => {
      const at = this.screen(p);
      if (!at) return;
      const r = this.showRoute ? 9 : 6;
      const xy = nudge(at, pins, r);
      ctx.beginPath();
      ctx.arc(xy[0], xy[1], r, 0, Math.PI * 2);
      ctx.fillStyle = colors.accent;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors.bg;
      ctx.stroke();
      if (i === this.selected) {
        // The picked city: a ring outside the pin's own outline.
        ctx.beginPath();
        ctx.arc(xy[0], xy[1], r + 4, 0, Math.PI * 2);
        ctx.strokeStyle = colors.accent;
        ctx.stroke();
      }
      if (this.showRoute) {
        ctx.font = '700 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = colors.ink;
        ctx.fillText(String(i + 1), xy[0], xy[1] + 0.5);
      }
      pins.push({ index: i, x: xy[0], y: xy[1], r, label: p.label });
    });
    this.drawn = pins;
    if (labels) this.drawLabels(pins);
  }

  /** Put each label beside its pin, trying four sides and skipping it when all of them collide. */
  private drawLabels(pins: DrawnPin[]): void {
    const { ctx, colors } = this;
    const taken: number[][] = pins.map((p) => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]);
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    // The halo behind each label: round joins, or sharp glyph corners (the M of Madrid) throw
    // long white miter spikes across the map.
    ctx.lineJoin = 'round';
    for (const p of pins) {
      const tw = ctx.measureText(p.label).width;
      const gap = p.r + 4;
      const spots: number[][] = [
        [p.x + gap, p.y - 7],
        [p.x - gap - tw, p.y - 7],
        [p.x - tw / 2, p.y - gap - 14],
        [p.x - tw / 2, p.y + gap],
      ];
      const spot = spots.find(
        ([x, y]) => !taken.some((b) => x < b[2] + 2 && x + tw > b[0] - 2 && y < b[3] + 2 && y + 14 > b[1] - 2),
      );
      if (!spot) continue;
      taken.push([spot[0], spot[1], spot[0] + tw, spot[1] + 14]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = colors.bg;
      ctx.strokeText(p.label, spot[0], spot[1] + 7);
      ctx.fillStyle = colors.text;
      ctx.fillText(p.label, spot[0], spot[1] + 7);
    }
  }

  /** Ring a city, turn the globe to it and tell the app (the N / P keys). */
  private stepTo(dir: 1 | -1): void {
    const i = stepPin(this.selected, this.points.length, dir);
    if (i < 0) return;
    this.selected = i;
    this.invalidate();
    this.focus(this.points[i].lat, this.points[i].lon);
    this.onpick?.(i, 'key');
  }

  private bindPointer(): void {
    let lastX = 0;
    let lastY = 0;
    let moved = 0;
    const c = this.canvas;
    // Keyboard: arrows rotate, plus and minus zoom, N and P step through the cities. Keys with
    // Ctrl, Alt or Meta belong to the browser (Ctrl/Cmd + minus zooms the page, Cmd + arrow goes back).
    c.tabIndex = 0;
    c.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const step = 8 / this.zoom;
      const [lon, lat] = this.rot;
      if (e.key === 'n' || e.key === 'N') this.stepTo(1);
      else if (e.key === 'p' || e.key === 'P') this.stepTo(-1);
      else {
        if (e.key === 'ArrowLeft') this.rot = [lon + step, lat];
        else if (e.key === 'ArrowRight') this.rot = [lon - step, lat];
        else if (e.key === 'ArrowUp') this.rot = [lon, Math.max(-80, lat - step)];
        else if (e.key === 'ArrowDown') this.rot = [lon, Math.min(80, lat + step)];
        else if (e.key === '+' || e.key === '=') this.zoomTarget = Math.min(8, this.zoomTarget * 1.3);
        else if (e.key === '-' || e.key === '_') this.zoomTarget = Math.max(1, this.zoomTarget / 1.3);
        else return;
        this.target = undefined;
      }
      this.spin = false;
      this.invalidate();
      e.preventDefault();
    });
    c.addEventListener('pointerdown', (e) => {
      // Only the primary button drags. A right press opens the context menu, which on macOS takes
      // the release: the drag never ended, so the globe followed the bare mouse and ignored new
      // trips and cards (no easing while dragging) until the next click.
      if (e.button !== 0) return;
      this.dragging = true;
      this.spin = false;
      this.target = undefined;
      moved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      // The release went elsewhere (a menu, another window): the drag is over.
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        this.dragging = false;
        return;
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      const k = 0.4 / this.zoom;
      this.rot = [this.rot[0] + dx * k, Math.max(-80, Math.min(80, this.rot[1] - dy * k))];
      this.invalidate();
    });
    const end = (e: PointerEvent): void => {
      if (!this.dragging) return;
      this.dragging = false;
      if (moved >= 5 || !this.onpick) return;
      const box = c.getBoundingClientRect();
      // Hit-test the pins where they are drawn: a nudged pin is picked where it shows.
      const best = pickPin(this.drawn, e.clientX - box.left, e.clientY - box.top);
      if (best < 0) return;
      this.selected = best;
      this.invalidate();
      this.onpick(best, 'pointer');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', () => {
      this.dragging = false;
    });
  }
}
