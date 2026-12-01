import { Graphics } from 'pixi.js';
import type { MadeShape } from '../../annotations/madeDrawing';
import { ellipsePoints, rectanglePoints } from '../../annotations/shapeOutlines';
import type { Point } from '../../types/visionTypes';
import { drawDashedLine } from './wallKindLook';

export const VERTEX_HANDLE_RADIUS = 4;

/** What the wall editor shows before it is placed: the next wall of a chain, a freehand stroke, a door sliding along its wall. */
export class WallPreview {
  readonly graphics = new Graphics();

  /** Live preview state: anchor point + current cursor position */
  private anchor: { x: number; y: number } | null = null;
  private cursor: { x: number; y: number } | null = null;
  /** The preview's cursor end lies on a wall's end. */
  private joined = false;

  /** Door placement preview state */
  private door: { from: Point; to: Point; doorType: string } | null = null;

  /** Freeform drawing preview path */
  private stroke: Array<{ x: number; y: number }> = [];

  /** `accent` is the theme's accent colour, which rings a wall end the chain joins. */
  constructor(private readonly accent: () => number) {}

  /**
   * Set the anchor point for the live wall preview (the last placed vertex).
   * Pass null to clear the preview.
   */
  setAnchor(point: { x: number; y: number } | null): void {
    this.anchor = point;
    this.drawLine();
  }

  /** Update the cursor end of the live preview line. Called on pointermove; `joined` when it lies on a wall's end. */
  moveCursor(x: number, y: number, joined: boolean = false): void {
    this.cursor = { x, y };
    this.joined = joined;
    this.drawLine();
  }

  /** Clear the preview line. */
  clear(): void {
    this.anchor = null;
    this.cursor = null;
    this.joined = false;
    this.graphics.clear();
  }

  /** Start freeform preview path. */
  startStroke(x: number, y: number): void {
    this.stroke = [{ x, y }];
    this.drawStroke();
  }

  /** Add a point to the freeform preview path. */
  addStrokePoint(x: number, y: number): void {
    this.stroke.push({ x, y });
    this.drawStroke();
  }

  /** Clear freeform preview. */
  clearStroke(): void {
    this.stroke = [];
    this.graphics.clear();
  }

  /** Preview a wall gesture in progress (`line`, `pen`, `rectangle`, or `ellipse`). */
  showShape(shape: MadeShape | null, joined: boolean = false): void {
    this.graphics.clear();
    if (!shape || shape.points.length === 0) return;
    const g = this.graphics;
    const color = 0xffffff;
    if (shape.mode === 'pen') {
      this.stroke = [...shape.points];
      this.drawStroke();
      return;
    }
    if (shape.mode === 'line') {
      const pts = shape.points;
      const lastIdx = pts.length - 1;
      for (let i = 0; i < lastIdx; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (i < lastIdx - 1 || shape.closed) {
          g.moveTo(a.x, a.y);
          g.lineTo(b.x, b.y);
          g.stroke({ width: 2.5, color, alpha: 0.9 });
        } else {
          drawDashedLine(g, a.x, a.y, b.x, b.y, color, 2, 6, 4);
        }
      }
      if (shape.closed && pts.length >= 2) {
        const last = pts[lastIdx]!;
        const first = pts[0]!;
        drawDashedLine(g, last.x, last.y, first.x, first.y, color, 2, 6, 4);
      }
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        if (i < lastIdx || shape.closed) {
          g.circle(p.x, p.y, VERTEX_HANDLE_RADIUS + 1);
          g.fill({ color, alpha: 0.9 });
        }
      }
      const cursor = shape.closed ? pts[0]! : pts[lastIdx]!;
      g.circle(cursor.x, cursor.y, VERTEX_HANDLE_RADIUS);
      g.stroke({ width: 1.5, color, alpha: 0.7 });
      if (joined || shape.closed) {
        g.circle(cursor.x, cursor.y, VERTEX_HANDLE_RADIUS * 2);
        g.stroke({ width: 2, color: this.accent(), alpha: 0.9 });
      }
      return;
    }
    if (shape.points.length < 2) return;
    const [from, to] = [shape.points[0]!, shape.points[1]!];
    const outline = shape.mode === 'rectangle' ? rectanglePoints(from, to) : ellipsePoints(from, to);
    if (outline.length < 2) return;
    g.moveTo(outline[0]!.x, outline[0]!.y);
    for (let i = 1; i < outline.length; i++) {
      g.lineTo(outline[i]!.x, outline[i]!.y);
    }
    g.stroke({ width: 2.5, color, alpha: 0.85 });
    g.circle(from.x, from.y, VERTEX_HANDLE_RADIUS + 1);
    g.fill({ color, alpha: 0.9 });
    g.circle(to.x, to.y, VERTEX_HANDLE_RADIUS);
    g.stroke({ width: 1.5, color, alpha: 0.7 });
  }

  private drawStroke(): void {
    this.graphics.clear();
    if (this.stroke.length < 2) {
      // Single point — just show the anchor dot
      if (this.stroke.length === 1) {
        const p = this.stroke[0]!;
        this.graphics.circle(p.x, p.y, VERTEX_HANDLE_RADIUS + 1);
        this.graphics.fill({ color: 0xffffff, alpha: 0.9 });
      }
      return;
    }

    const g = this.graphics;

    // Draw the path as a continuous line
    g.moveTo(this.stroke[0]!.x, this.stroke[0]!.y);
    for (let i = 1; i < this.stroke.length; i++) {
      g.lineTo(this.stroke[i]!.x, this.stroke[i]!.y);
    }
    g.stroke({ width: 3, color: 0xffffff, alpha: 0.7 });

    // Start point
    const first = this.stroke[0]!;
    g.circle(first.x, first.y, VERTEX_HANDLE_RADIUS + 1);
    g.fill({ color: 0xffffff, alpha: 0.9 });

    // Current point
    const last = this.stroke[this.stroke.length - 1]!;
    g.circle(last.x, last.y, VERTEX_HANDLE_RADIUS);
    g.stroke({ width: 1.5, color: 0xffffff, alpha: 0.7 });
  }

  /** Show the door a click places, from `from` to `to`, sliding along its wall. */
  showDoor(from: Point, to: Point, doorType: string): void {
    this.door = { from, to, doorType };
    this.drawDoor();
  }

  clearDoor(): void {
    this.door = null;
    this.graphics.clear();
  }

  private drawDoor(): void {
    this.graphics.clear();
    if (!this.door) return;

    const { from, to, doorType } = this.door;
    const g = this.graphics;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;

    const color = doorType === 'secret-door' ? 0xff8844 : 0x44aaff;

    // Door segment preview line
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.stroke({ width: 4, color, alpha: 0.8 });

    // Door leaf preview at the midpoint, turned across the wall. Graphics.setTransform does not
    // move drawing commands in PIXI 8, so the corners are rotated by hand.
    const along = { x: dx / (len || 1), y: dy / (len || 1) };
    const across = { x: -along.y, y: along.x };
    const corner = (u: number, v: number): number[] => [midX + along.x * u + across.x * v, midY + along.y * u + across.y * v];
    g.poly([...corner(-10, -8), ...corner(10, -8), ...corner(10, 8), ...corner(-10, 8)]);
    g.fill({ color, alpha: 0.6 });
    g.stroke({ width: 1.5, color: 0xffffff, alpha: 0.8 });

    // Endpoint markers
    g.circle(from.x, from.y, 3);
    g.fill({ color: 0xffffff, alpha: 0.8 });
    g.circle(to.x, to.y, 3);
    g.fill({ color: 0xffffff, alpha: 0.8 });
  }

  private drawLine(): void {
    this.graphics.clear();
    if (!this.anchor || !this.cursor) return;

    const g = this.graphics;
    const color = 0xffffff;

    // Anchor point: filled circle
    g.circle(this.anchor.x, this.anchor.y, VERTEX_HANDLE_RADIUS + 1);
    g.fill({ color, alpha: 0.9 });

    // Preview line: dashed to show it's not placed yet
    drawDashedLine(
      g,
      this.anchor.x, this.anchor.y,
      this.cursor.x, this.cursor.y,
      color, 2, 6, 4,
    );

    // Cursor point: hollow circle, ringed where it joins a wall's end
    g.circle(this.cursor.x, this.cursor.y, VERTEX_HANDLE_RADIUS);
    g.stroke({ width: 1.5, color, alpha: 0.7 });
    if (this.joined) {
      g.circle(this.cursor.x, this.cursor.y, VERTEX_HANDLE_RADIUS * 2);
      g.stroke({ width: 2, color: this.accent(), alpha: 0.9 });
    }
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
