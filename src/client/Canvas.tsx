// The shared drawing board. Everyone renders the same op history; only the
// current drawer can add to it.
//
// The drawer paints each segment locally the moment the pen moves, and
// streams the points to the server in batches every FLUSH_MS. One message per
// pointer event would cost far more of the free-tier request budget (see
// docs/DECISIONS.md) for no visible gain.
//
// The canvas is bigger than the board (see WORLD). The drawer zooms and
// scrolls over it, by buttons, pinch, Ctrl+scroll or the scrollbars, and
// everyone else follows the drawer's view, so zooming out shows them the
// extra canvas too. The view travels as a "camera" message (camera.ts).
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  BRUSH_SIZES,
  CANVAS_WIDTH,
  MAX_ZOOM,
  MIN_ZOOM,
  WORLD,
  type Camera,
  type DrawOp,
} from "../shared/protocol";
import {
  cameraAt,
  clampCamera,
  DEFAULT_CAMERA,
  roundCamera,
  sameCamera,
  scrollFor,
  worldAt,
  zoomAround,
  type Point,
} from "./camera";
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
  CANVAS_PX_H,
  CANVAS_PX_W,
  drawPolyline,
  drawStrokePiece,
  PAPER,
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

/** Zoom steps for the buttons: 1 shows the board, 0.5 the whole canvas. */
const ZOOM_STEPS = [MIN_ZOOM, 0.75, 1, 1.5, 2, MAX_ZOOM] as const;

/** The drawer sends its view at most this often while it changes. */
const CAMERA_SEND_MS = 120;

/** How wide the canvas element is, relative to the viewport, per unit of zoom. */
const WORLD_PER_BOARD = WORLD.w / CANVAS_WIDTH;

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
  /** The world point under the fingers at the start. */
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
  /** The view now. A ref: pinch and scroll update it many times a second. */
  const cam = useRef<Camera>(DEFAULT_CAMERA);
  /** Bumped to re-apply the scroll position even when the zoom is unchanged. */
  const [layoutTick, setLayoutTick] = useState(0);
  const canDrawRef = useRef(canDraw);
  canDrawRef.current = canDraw;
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

  // Camera

  /** Set when the scroll position must follow `cam` after the next layout. */
  const pendingScroll = useRef(false);
  const lastSent = useRef<Camera | null>(null);
  const sendTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const vpSize = (): [number, number] => {
    const vp = viewportRef.current;
    return vp ? [vp.clientWidth, vp.clientHeight] : [CANVAS_WIDTH, CANVAS_WIDTH];
  };

  /** Drawer only: send the view, at most every CAMERA_SEND_MS, always the latest. */
  const publish = () => {
    if (!canDrawRef.current || sendTimer.current !== undefined) return;
    sendTimer.current = setTimeout(() => {
      sendTimer.current = undefined;
      if (!canDrawRef.current) return;
      const c = roundCamera(cam.current);
      if (lastSent.current && sameCamera(lastSent.current, c)) return;
      lastSent.current = c;
      room.sendCamera(c);
    }, CAMERA_SEND_MS);
  };
  useEffect(() => () => clearTimeout(sendTimer.current), []);

  /** Show camera `c`: the zoom now, the scroll position after layout. */
  const applyCamera = (c: Camera) => {
    cam.current = clampCamera(c);
    pendingScroll.current = true;
    setZoomState(cam.current.z);
    setLayoutTick((n) => n + 1);
  };

  useLayoutEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !pendingScroll.current) return;
    pendingScroll.current = false;
    const [left, top] = scrollFor(cam.current, vp.clientWidth, vp.clientHeight);
    vp.scrollLeft = left;
    vp.scrollTop = top;
    publish();
  }, [zoom, layoutTick]);

  // Follow the server's view: the default on each new turn, the drawer's
  // view for everyone else, and our own view back after a reconnect.
  useEffect(() => {
    applyCamera(room.getCamera() ?? DEFAULT_CAMERA);
    return room.onCamera((c) => {
      lastSent.current = c;
      applyCamera(c ?? DEFAULT_CAMERA);
    });
  }, [room.onCamera, room.getCamera]);

  /** The drawer scrolled: scrollbars, the wheel, or our own scroll after a zoom. */
  const onScroll = () => {
    const vp = viewportRef.current;
    if (!vp || !canDraw || pendingScroll.current) return;
    const [vw, vh] = vpSize();
    cam.current = clampCamera(cameraAt([vp.scrollLeft, vp.scrollTop], cam.current.z, vw, vh));
    publish();
  };

  // A resized board (rotation, keyboard, window) keeps showing the same view.
  useEffect(() => {
    const vp = viewportRef.current;
    const el = canvasRef.current;
    if (!vp || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setPxPerUnit(el.clientWidth / WORLD.w);
      applyCamera(cam.current);
    });
    ro.observe(vp);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /**
   * Drawer only: zoom to `z`, keeping the world point under `screen`
   * (viewport-relative CSS pixels; default: the middle) in the same place.
   */
  const setZoom = (z: number, screen?: Point) => {
    const [vw, vh] = vpSize();
    const at: Point = screen ?? [vw / 2, vh / 2];
    applyCamera(zoomAround(z, worldAt(cam.current, at, vw, vh), at, vw, vh));
  };

  const fit = () => applyCamera(DEFAULT_CAMERA);

  const zoomStep = (dir: 1 | -1) => {
    const z = cam.current.z;
    const steps: readonly number[] = ZOOM_STEPS;
    const next =
      dir > 0 ? steps.find((s) => s > z + 0.01) : [...steps].reverse().find((s) => s < z - 0.01);
    if (next !== undefined) setZoom(next);
  };

  // Ctrl+scroll (and a trackpad pinch, which browsers send as Ctrl+scroll)
  // zooms around the cursor instead of zooming the whole page.
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (!canDrawRef.current) return;
      const r = vp.getBoundingClientRect();
      setZoom(cam.current.z * Math.exp(-e.deltaY * 0.01), [e.clientX - r.left, e.clientY - r.top]);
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

  /** The world point under the pointer. */
  const toCanvas = (e: PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = Math.round(WORLD.x0 + ((e.clientX - rect.left) / rect.width) * WORLD.w);
    const y = Math.round(WORLD.y0 + ((e.clientY - rect.top) / rect.height) * WORLD.h);
    return [clamp(x, WORLD.x0, WORLD.x0 + WORLD.w - 1), clamp(y, WORLD.y0, WORLD.y0 + WORLD.h - 1)];
  };

  const viewportPoint = (p: Point): Point => {
    const r = viewportRef.current!.getBoundingClientRect();
    return [p[0] - r.left, p[1] - r.top];
  };

  const startPinch = () => {
    const [a, b] = [...touches.current.values()];
    if (!a || !b) return;
    const [vw, vh] = vpSize();
    pinch.current = {
      startDist: Math.max(1, dist(a, b)),
      startZoom: cam.current.z,
      anchor: worldAt(cam.current, viewportPoint(mid(a, b)), vw, vh),
    };
  };

  const movePinch = () => {
    const p = pinch.current;
    const [a, b] = [...touches.current.values()];
    if (!p || !a || !b) return;
    const [vw, vh] = vpSize();
    const z = (p.startZoom * dist(a, b)) / p.startDist;
    applyCamera(zoomAround(z, p.anchor, viewportPoint(mid(a, b)), vw, vh));
  };

  const onDown = (e: PointerEvent) => {
    // Only the drawer draws, zooms and pans; everyone else follows.
    if (!canDraw) return;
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
    if (!c || e.button > 0) return;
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
      if (key === "0") return fit();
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
          class={`canvas-viewport ${canDraw && zoom > MIN_ZOOM + 0.01 ? "can-pan" : ""}`}
          onScroll={onScroll}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <canvas
            ref={canvasRef}
            class={`canvas ${canDraw ? `can-draw tool-${tool}` : ""}`}
            style={{
              width: `${zoom * WORLD_PER_BOARD * 100}%`,
              cursor:
                canDraw && tool !== "fill" ? brushCursor(strokeWidth() * pxPerUnit) : undefined,
            }}
            width={CANVAS_PX_W}
            height={CANVAS_PX_H}
            aria-label="Drawing board"
          />
        </div>
        {canDraw && Math.abs(zoom - 1) > 0.01 && (
          <button class="zoom-chip" onClick={fit} title="Back to 100%">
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
                  <button class="zoom-level" onClick={fit} title="Back to 100%">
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
