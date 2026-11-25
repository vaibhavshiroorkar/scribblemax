// The shared drawing board. Everyone renders the same op history; only the
// current drawer can add to it.
//
// The drawer paints each segment locally the moment the pen moves, and
// streams the points to the server in batches every FLUSH_MS. One message per
// pointer event would cost far more of the free-tier request budget (see
// docs/DECISIONS.md) for no visible gain.
//
// Zoom is local to each screen: it changes how big the board looks, never
// the drawing. Everyone can pinch (phones) or Ctrl+scroll (desktop); the
// drawer also gets zoom buttons.
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { BRUSH_SIZES, CANVAS_HEIGHT, CANVAS_WIDTH, type DrawOp } from "../shared/protocol";
import {
  ClearIcon,
  EraserIcon,
  FillIcon,
  MoreIcon,
  RedoIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./Icons";
import { loadRecentColors, MAX_RECENT_COLORS, saveRecentColors } from "./identity";
import {
  drawPolyline,
  drawStrokePiece,
  PAPER,
  RES,
  renderAll,
  renderOp,
  setBoardUnits,
} from "./render";
import type { RoomHandle } from "./useRoom";

const FLUSH_MS = 50;

/**
 * A touch stroke stays local this long before it is sent. A second finger
 * landing inside this window means a pinch, not a stroke, and the stroke is
 * dropped without anyone else seeing it.
 */
const TOUCH_HOLD_MS = 90;

/** Zoom steps for the buttons. 1 is the whole board fitted to the screen. */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3] as const;
const MIN_ZOOM = ZOOM_STEPS[0];
const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;

export const PALETTE = [
  "#000000",
  "#4a4a4a",
  "#9b9b9b",
  "#ffffff",
  "#e63946",
  "#f4a261",
  "#ffd166",
  "#8ac926",
  "#2a9d8f",
  "#1982c4",
  "#6a4c93",
  "#ff70a6",
  "#8d5524",
  "#c68642",
  "#0b3d91",
  "#006d3b",
];

type Tool = "brush" | "eraser" | "fill";
type Point = [number, number];

interface Props {
  room: RoomHandle;
  canDraw: boolean;
  /** Shown on top of the board: reactions and the between-turn cards. */
  children?: ComponentChildren;
}

interface Stroke {
  id: string;
  /** Points not yet sent, flat [x, y, x, y, ...]. */
  pending: number[];
  sentAny: boolean;
  touch: boolean;
  startedAt: number;
  /** The last two points, for drawing the next smooth piece. */
  prev: Point | null;
  last: Point;
}

/** Two fingers on the board: pinch to zoom, drag to pan. */
interface Pinch {
  startDist: number;
  startZoom: number;
  /** The board point (in zoom-1 CSS pixels) under the fingers at the start. */
  anchor: Point;
}

export function Canvas({ room, canDraw, children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState(PALETTE[0]!);
  const [size, setSize] = useState<number>(BRUSH_SIZES[1]);
  /** Narrow toolbars only: the palette is a popover behind the color button. */
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** Narrow toolbars only: clear and zoom live in a "more" menu. */
  const [moreOpen, setMoreOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(loadRecentColors);
  const [zoom, setZoomState] = useState(1);
  const zoomRef = useRef(1);
  /** CSS pixels per board unit, for the brush-size cursor. */
  const [pxPerUnit, setPxPerUnit] = useState(1);
  /** Stack of strokes that have been undone, for redo */
  const undoneStack = useRef<DrawOp[][]>([]);
  const [canRedo, setCanRedo] = useState(false);

  const pickColor = (c: string, close = true) => {
    setColor(c);
    if (tool === "eraser") setTool("brush"); // picking a color means "paint"; fill keeps filling
    if (close) setPaletteOpen(false);
  };

  /** There is no brush button: picking a size is picking the brush. */
  const pickSize = (s: number) => {
    setSize(s);
    setTool("brush");
  };

  /** A color from the system picker: use it, and remember it as a swatch. */
  const commitCustom = (c: string) => {
    pickColor(c);
    if (PALETTE.includes(c)) return;
    const next = [c, ...recent.filter((r) => r !== c)].slice(0, MAX_RECENT_COLORS);
    setRecent(next);
    saveRecentColors(next);
  };

  const ctx = () => {
    const c = canvasRef.current?.getContext("2d", { willReadFrequently: true }) ?? null;
    if (c) setBoardUnits(c);
    return c;
  };

  // Apply ops from the server (other people's strokes, resets on new turns).
  useEffect(
    () =>
      room.onCanvas((e) => {
        const c = ctx();
        if (!c) return;
        // A reset, undo or clear changes the past, so repaint everything.
        // Plain strokes only add, so paint just the new ones.
        const rewrites =
          e.kind === "reset" || e.ops.some((op) => op.k === "undo" || op.k === "clear");
        if (rewrites) renderAll(c, room.getCanvas());
        else e.ops.forEach((op) => renderOp(c, op));
      }),
    [room.onCanvas, room.getCanvas],
  );

  // On mount, paint whatever is already drawn (e.g. joining mid-turn).
  useEffect(() => {
    const c = ctx();
    if (c) renderAll(c, room.getCanvas());
  }, [room.getCanvas]);

  // Track the board's on-screen scale for the brush cursor.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setPxPerUnit(el.clientWidth / CANVAS_WIDTH));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Zoom

  /** Where to scroll after the next layout, so a chosen board point stays put. */
  const pendingScroll = useRef<{ anchor: Point; screen: Point } | null>(null);

  /**
   * Zoom to `z`, keeping the board point under `screen` (viewport-relative
   * CSS pixels; default: the middle of the viewport) in the same place.
   */
  const setZoom = (z: number, screen?: Point) => {
    const vp = viewportRef.current;
    const next = clamp(z, MIN_ZOOM, MAX_ZOOM);
    if (vp) {
      const at: Point = screen ?? [vp.clientWidth / 2, vp.clientHeight / 2];
      const old = zoomRef.current;
      pendingScroll.current = {
        anchor: [(vp.scrollLeft + at[0]) / old, (vp.scrollTop + at[1]) / old],
        screen: at,
      };
    }
    zoomRef.current = next;
    setZoomState(next);
  };

  useLayoutEffect(() => {
    const vp = viewportRef.current;
    const p = pendingScroll.current;
    if (!vp || !p) return;
    pendingScroll.current = null;
    vp.scrollLeft = p.anchor[0] * zoom - p.screen[0];
    vp.scrollTop = p.anchor[1] * zoom - p.screen[1];
  }, [zoom]);

  const zoomStep = (dir: 1 | -1) => {
    const z = zoomRef.current;
    const steps: readonly number[] = ZOOM_STEPS;
    const next =
      dir > 0 ? steps.find((s) => s > z + 0.01) : [...steps].reverse().find((s) => s < z - 0.01);
    if (next !== undefined) setZoom(next);
  };

  // Every new turn starts with the whole board in view.
  useEffect(() => {
    zoomRef.current = 1;
    setZoomState(1);
  }, [canDraw, room.view?.drawerId, room.view?.round]);

  // Ctrl+scroll (and a trackpad pinch, which browsers send as Ctrl+scroll)
  // zooms around the cursor instead of zooming the whole page.
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      setZoom(zoomRef.current * Math.exp(-e.deltaY * 0.01), [
        e.clientX - r.left,
        e.clientY - r.top,
      ]);
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, []);

  // Drawing

  // The stroke in progress. Refs, not state: pointer events must not re-render.
  const stroke = useRef<Stroke | null>(null);
  const flushTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  /** Touch points on the board, by pointer id, for pinch detection. */
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<Pinch | null>(null);

  const send = room.drawLocal;
  const strokeColor = () => (tool === "eraser" ? PAPER : color);
  const strokeWidth = () => (tool === "eraser" ? size * 2 : size);

  /** Send the buffered points. Each batch starts at the last sent point, so batches join up. */
  const flush = (final: boolean) => {
    const s = stroke.current;
    if (!s) return;
    if (!final && s.touch && !s.sentAny && performance.now() - s.startedAt < TOUCH_HOLD_MS) return;
    const enough = s.pending.length >= 4 || (final && !s.sentAny);
    if (enough) {
      send([{ k: "line", s: s.id, c: strokeColor(), w: strokeWidth(), p: s.pending }]);
      s.sentAny = true;
      s.pending = s.pending.slice(-2);
      if (undoneStack.current.length > 0) {
        undoneStack.current = [];
        setCanRedo(false);
      }
    }
    if (final) {
      // The last straight piece, from the last midpoint to the last point.
      const c = ctx();
      if (c && s.prev)
        drawStrokePiece(c, mid(s.prev, s.last), null, s.last, strokeColor(), strokeWidth());
      clearInterval(flushTimer.current);
      stroke.current = null;
    }
  };

  /** Drop the stroke in progress. If nobody has seen it yet, wipe it locally too. */
  const cancelStroke = () => {
    const s = stroke.current;
    if (!s) return;
    if (s.sentAny) return flush(true);
    clearInterval(flushTimer.current);
    stroke.current = null;
    const c = ctx();
    if (c) renderAll(c, room.getCanvas());
  };

  const toCanvas = (e: PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT);
    return [clamp(x, 0, CANVAS_WIDTH - 1), clamp(y, 0, CANVAS_HEIGHT - 1)];
  };

  const viewportPoint = (p: Point): Point => {
    const r = viewportRef.current!.getBoundingClientRect();
    return [p[0] - r.left, p[1] - r.top];
  };

  const startPinch = () => {
    const vp = viewportRef.current;
    const [a, b] = [...touches.current.values()];
    if (!vp || !a || !b) return;
    const m = viewportPoint(mid(a, b));
    const z = zoomRef.current;
    pinch.current = {
      startDist: Math.max(1, dist(a, b)),
      startZoom: z,
      anchor: [(vp.scrollLeft + m[0]) / z, (vp.scrollTop + m[1]) / z],
    };
  };

  const movePinch = () => {
    const vp = viewportRef.current;
    const p = pinch.current;
    const [a, b] = [...touches.current.values()];
    if (!vp || !p || !a || !b) return;
    const z = clamp((p.startZoom * dist(a, b)) / p.startDist, MIN_ZOOM, MAX_ZOOM);
    pendingScroll.current = { anchor: p.anchor, screen: viewportPoint(mid(a, b)) };
    zoomRef.current = z;
    setZoomState(z);
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.current.size === 2) {
        cancelStroke();
        startPinch();
        return;
      }
      if (touches.current.size > 2) return;
    }
    const c = ctx();
    if (!canDraw || !c || e.button > 0) return;
    // Strokes start on the board itself, not in the margin around it.
    if (e.target !== canvasRef.current) return;
    setPaletteOpen(false); // tapping the board closes the popovers
    setMoreOpen(false);
    e.preventDefault();
    const [x, y] = toCanvas(e);
    const id = Math.random().toString(36).slice(2, 10);
    if (tool === "fill") {
      if (undoneStack.current.length > 0) {
        undoneStack.current = [];
        setCanRedo(false);
      }
      const op: DrawOp = { k: "fill", s: id, c: color, x, y };
      renderOp(c, op);
      send([op]);
      return;
    }
    viewportRef.current!.setPointerCapture(e.pointerId);
    stroke.current = {
      id,
      pending: [x, y],
      sentAny: false,
      touch: e.pointerType === "touch",
      startedAt: performance.now(),
      prev: null,
      last: [x, y],
    };
    drawPolyline(c, [x, y], strokeColor(), strokeWidth());
    flushTimer.current = setInterval(() => flush(false), FLUSH_MS);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "touch" && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch.current) return movePinch();
    }
    const s = stroke.current;
    const c = ctx();
    if (!s || !c) return;
    // Coalesced events give the full-rate pen path, not one point per frame.
    for (const ev of e.getCoalescedEvents?.() ?? [e]) {
      const pt = toCanvas(ev);
      if (pt[0] === s.last[0] && pt[1] === s.last[1]) continue;
      // Each piece runs from the previous midpoint to the new one, curving
      // through the last real point: the same curve drawPolyline paints.
      const from = s.prev ? mid(s.prev, s.last) : s.last;
      drawStrokePiece(
        c,
        from,
        s.prev ? s.last : null,
        mid(s.last, pt),
        strokeColor(),
        strokeWidth(),
      );
      s.prev = s.last;
      s.last = pt;
      s.pending.push(pt[0], pt[1]);
    }
  };

  const onUp = (e: PointerEvent) => {
    if (e.pointerType === "touch") {
      touches.current.delete(e.pointerId);
      if (pinch.current) {
        // Lifting one finger ends the pinch; the other finger does not draw.
        if (touches.current.size === 0) pinch.current = null;
        return;
      }
    }
    flush(true);
  };

  // If the turn ends mid-stroke, drop the stroke and reset redo history.
  useEffect(() => {
    undoneStack.current = [];
    setCanRedo(false);
    setMoreOpen(false);
    if (!canDraw && stroke.current) {
      clearInterval(flushTimer.current);
      stroke.current = null;
    }
  }, [canDraw]);

  const undo = () => {
    const c = ctx();
    if (!c) return;
    const current = room.getCanvas();
    const last = current.at(-1);
    if (last?.k === "clear") {
      undoneStack.current.push([last]);
      setCanRedo(true);
    } else if (last && (last.k === "line" || last.k === "fill")) {
      const strokeOps = current.filter((o) => (o.k === "line" || o.k === "fill") && o.s === last.s);
      if (strokeOps.length > 0) {
        undoneStack.current.push(strokeOps);
        setCanRedo(true);
      }
    }
    send([{ k: "undo" }]);
    renderAll(c, room.getCanvas());
  };

  const redo = () => {
    const c = ctx();
    if (!c || undoneStack.current.length === 0) return;
    const strokeOps = undoneStack.current.pop();
    setCanRedo(undoneStack.current.length > 0);
    if (!strokeOps || strokeOps.length === 0) return;
    send(strokeOps);
    renderAll(c, room.getCanvas());
  };

  // Keyboard shortcuts: Ctrl+Z (undo), Ctrl+Y (redo), B (brush), E (eraser),
  // F (fill), 1-4 (sizes), + and - (zoom), 0 (fit).
  useEffect(() => {
    if (!canDraw) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && !e.shiftKey && key === "z") {
        e.preventDefault();
        return undo();
      }
      if (mod && (key === "y" || (e.shiftKey && key === "z"))) {
        e.preventDefault();
        return redo();
      }
      if (mod) return;
      if (key === "b") return setTool("brush");
      if (key === "e") return setTool("eraser");
      if (key === "f") return setTool("fill");
      if (key === "+" || key === "=") return zoomStep(1);
      if (key === "-" || key === "_") return zoomStep(-1);
      if (key === "0") return setZoom(1);
      if (key >= "1" && key <= "4") {
        const s = BRUSH_SIZES[parseInt(key, 10) - 1];
        if (s !== undefined) pickSize(s);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canDraw, canRedo, tool, color, size]);

  // Clear wipes a lot at once and sits near undo, so the first tap only arms it.
  const [clearArmed, setClearArmed] = useState(false);
  useEffect(() => {
    if (!clearArmed) return;
    const t = setTimeout(() => setClearArmed(false), 2500);
    return () => clearTimeout(t);
  }, [clearArmed]);

  const clear = () => {
    if (!clearArmed) return setClearArmed(true);
    setClearArmed(false);
    setMoreOpen(false);
    const c = ctx();
    if (!c) return;
    undoneStack.current = [];
    setCanRedo(false);
    send([{ k: "clear" }]);
    renderAll(c, room.getCanvas());
  };

  // Close the popovers when tapping anywhere outside the toolbar.
  const toolbarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!paletteOpen && !moreOpen) return;
    const onDown = (e: PointerEvent) => {
      if (toolbarRef.current?.contains(e.target as Node)) return;
      setPaletteOpen(false);
      setMoreOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [paletteOpen, moreOpen]);

  const pct = `${Math.round(zoom * 100)}%`;
  const zoomOutBtn = (
    <ToolButton
      label="Zoom out (-)"
      icon={<ZoomOutIcon />}
      disabled={zoom <= MIN_ZOOM + 0.01}
      onClick={() => zoomStep(-1)}
    />
  );
  const zoomInBtn = (
    <ToolButton
      label="Zoom in (+)"
      icon={<ZoomInIcon />}
      disabled={zoom >= MAX_ZOOM - 0.01}
      onClick={() => zoomStep(1)}
    />
  );

  return (
    <div class="board">
      <div class="board-frame">
        <div
          ref={viewportRef}
          class={`canvas-viewport ${zoom > 1.01 ? "is-zoomed-in" : ""}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <canvas
            ref={canvasRef}
            class={`canvas ${canDraw ? `can-draw tool-${tool}` : ""}`}
            style={{
              width: `${zoom * 100}%`,
              cursor:
                canDraw && tool !== "fill" ? brushCursor(strokeWidth() * pxPerUnit) : undefined,
            }}
            width={CANVAS_WIDTH * RES}
            height={CANVAS_HEIGHT * RES}
            aria-label="Drawing board"
          />
        </div>
        {Math.abs(zoom - 1) > 0.01 && (
          <button class="zoom-chip" onClick={() => setZoom(1)} title="Fit the board to the screen">
            {pct} <span aria-hidden="true">x</span>
          </button>
        )}
        {children}
      </div>
      {canDraw && (
        <div class="toolbar-wrap">
          <div ref={toolbarRef} class="toolbar" role="toolbar" aria-label="Drawing tools">
            {/* Narrow toolbars: the color and size buttons stand in for the
                full palette and size row, which CSS hides. */}
            <button
              class="tool color-btn"
              aria-label="Choose color"
              aria-expanded={paletteOpen}
              onClick={() => {
                setPaletteOpen((o) => !o);
                setMoreOpen(false);
              }}
            >
              <span class="color-dot" style={{ background: tool === "eraser" ? PAPER : color }} />
            </button>
            <button
              class={`tool size-cycle ${tool === "brush" ? "active" : ""}`}
              aria-label={
                tool === "brush" ? `Brush size ${size}, tap for next` : `Brush, size ${size}`
              }
              onClick={() => (tool === "brush" ? setSize(nextSize(size)) : setTool("brush"))}
            >
              <SizeDot size={size} />
            </button>
            <div class={`palette ${paletteOpen ? "open" : ""}`}>
              {[...PALETTE, ...recent].map((c) => (
                <button
                  key={c}
                  class={`swatch ${c === color && tool !== "eraser" ? "active" : ""}`}
                  style={{ background: c }}
                  aria-label={`Color ${c}`}
                  onClick={() => pickColor(c)}
                />
              ))}
              {/* Any color: the device's own picker (iOS sheet, Android dialog).
                  The real input covers the swatch, invisible, so the tap lands
                  on it directly; iOS will not open a picker from a script. */}
              <label
                class={`swatch custom-swatch ${
                  !PALETTE.includes(color) && tool !== "eraser" ? "active" : ""
                }`}
                title="Any color"
              >
                <input
                  type="color"
                  value={color}
                  aria-label="Pick any color"
                  onInput={(e) => pickColor(e.currentTarget.value, false)}
                  onChange={(e) => commitCustom(e.currentTarget.value)}
                />
              </label>
            </div>
            <div class="tb-side">
              <div class="tb-row">
                <div class="sizes">
                  {BRUSH_SIZES.map((s) => (
                    <button
                      key={s}
                      class={`size ${s === size && tool === "brush" ? "active" : ""}`}
                      aria-label={`Brush size ${s}`}
                      aria-pressed={s === size && tool === "brush"}
                      onClick={() => pickSize(s)}
                    >
                      <SizeDot size={s} />
                    </button>
                  ))}
                </div>
                <div class="tb-group zoom-group">
                  {zoomOutBtn}
                  <span class="zoom-level">{pct}</span>
                  {zoomInBtn}
                </div>
              </div>
              <div class="tb-row">
                <div class="tb-group">
                  <ToolButton
                    label="Eraser (E)"
                    icon={<EraserIcon />}
                    active={tool === "eraser"}
                    onClick={() => setTool("eraser")}
                  />
                  <ToolButton
                    label="Fill (F)"
                    icon={<FillIcon />}
                    active={tool === "fill"}
                    onClick={() => setTool("fill")}
                  />
                </div>
                <div class="tb-group">
                  <ToolButton label="Undo (Ctrl+Z)" icon={<UndoIcon />} onClick={undo} />
                  <ToolButton
                    label="Redo (Ctrl+Y)"
                    icon={<RedoIcon />}
                    disabled={!canRedo}
                    onClick={redo}
                  />
                </div>
                <div class="tb-group clear-group">
                  <ToolButton
                    label={clearArmed ? "Tap again to clear" : "Clear"}
                    icon={<ClearIcon />}
                    active={clearArmed}
                    warn={clearArmed}
                    onClick={clear}
                  />
                </div>
              </div>
            </div>
            <button
              class="tool more-btn"
              aria-label="More tools"
              aria-expanded={moreOpen}
              onClick={() => {
                setMoreOpen((o) => !o);
                setPaletteOpen(false);
              }}
            >
              <MoreIcon />
            </button>
            {moreOpen && (
              <div class="more-menu" role="menu" aria-label="More tools">
                <div class="more-zoom">
                  {zoomOutBtn}
                  <button class="zoom-level" onClick={() => setZoom(1)} title="Fit to screen">
                    {pct}
                  </button>
                  {zoomInBtn}
                </div>
                <button class={`more-item ${clearArmed ? "warn" : ""}`} onClick={clear}>
                  <ClearIcon />
                  <span>{clearArmed ? "Tap again to clear" : "Clear board"}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Export current drawing board as PNG file */
export function exportDrawing(filename = "scribblemax-drawing.png") {
  if (typeof document === "undefined") return;
  const canvas = document.querySelector<HTMLCanvasElement>(".board .canvas");
  if (!canvas) return;
  const a = document.createElement("a");
  a.download = filename;
  a.href = canvas.toDataURL("image/png");
  a.click();
}

/** The next brush size, wrapping from the largest back to the smallest. */
function nextSize(size: number): number {
  const sizes: readonly number[] = BRUSH_SIZES;
  return sizes[(sizes.indexOf(size) + 1) % sizes.length]!;
}

/**
 * A ring the size of the brush, so you see what you will paint. Browsers
 * ignore cursors over 128px; past that, and for tiny brushes, a crosshair.
 */
function brushCursor(diameterPx: number): string {
  const d = Math.round(diameterPx);
  if (d < 6 || d > 120) return "crosshair";
  const s = d + 4;
  const c = s / 2;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">` +
    `<circle cx="${c}" cy="${c}" r="${d / 2}" fill="none" stroke="white" stroke-width="3"/>` +
    `<circle cx="${c}" cy="${c}" r="${d / 2}" fill="none" stroke="black" stroke-width="1"/>` +
    `</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${c} ${c}, crosshair`;
}

function SizeDot({ size }: { size: number }) {
  const d = `${Math.min(size, 26)}px`;
  return <span class="size-dot" style={{ width: d, height: d }} />;
}

function ToolButton(props: {
  label: string;
  icon: preact.ComponentChildren;
  active?: boolean;
  warn?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      class={`tool ${props.active ? "active" : ""} ${props.warn ? "warn" : ""}`}
      disabled={props.disabled}
      aria-label={props.label}
      aria-pressed={props.active}
      title={props.label}
      onClick={props.onClick}
    >
      {props.icon}
    </button>
  );
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
