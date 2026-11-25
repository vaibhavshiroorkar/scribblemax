// The shared drawing board. Everyone renders the same op history; only the
// current drawer can add to it.
//
// The drawer paints each segment locally the moment the pen moves, and
// streams the points to the server in batches every FLUSH_MS. One message per
// pointer event would cost far more of the free-tier request budget (see
// docs/DECISIONS.md) for no visible gain.
import { useEffect, useRef, useState } from "preact/hooks";
import { BRUSH_SIZES, CANVAS_HEIGHT, CANVAS_WIDTH, type DrawOp } from "../shared/protocol";
import {
  BrushIcon,
  ClearIcon,
  EraserIcon,
  FillIcon,
  RedoIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./Icons";
import { loadRecentColors, MAX_RECENT_COLORS, saveRecentColors } from "./identity";
import { drawPolyline, PAPER, RES, renderAll, renderOp, setBoardUnits } from "./render";
import type { RoomHandle } from "./useRoom";

const FLUSH_MS = 50;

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
}

export function Canvas({ room, canDraw }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState(PALETTE[0]!);
  const [size, setSize] = useState<number>(BRUSH_SIZES[1]);
  /** Phones only: the palette is a popover behind the color button. */
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(loadRecentColors);
  /** Zoom out mode for drawer to get extra margin around canvas */
  const [zoomOut, setZoomOut] = useState(false);
  /** Stack of strokes that have been undone, for redo */
  const undoneStack = useRef<DrawOp[][]>([]);
  const [canRedo, setCanRedo] = useState(false);

  const pickColor = (c: string, close = true) => {
    setColor(c);
    if (tool === "eraser") setTool("brush"); // picking a color means "paint"; fill keeps filling
    if (close) setPaletteOpen(false);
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

  // The stroke in progress. Refs, not state: pointer events must not re-render.
  const stroke = useRef<{ id: string; pending: number[]; sentAny: boolean } | null>(null);
  const flushTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const send = room.drawLocal;

  /** Send the buffered points. Each batch starts at the last sent point, so batches join up. */
  const flush = (final: boolean) => {
    const s = stroke.current;
    if (!s) return;
    const enough = s.pending.length >= 4 || (final && !s.sentAny);
    if (enough) {
      const w = tool === "eraser" ? size * 2 : size;
      send([{ k: "line", s: s.id, c: strokeColor(), w, p: s.pending }]);
      s.sentAny = true;
      s.pending = s.pending.slice(-2);
      if (undoneStack.current.length > 0) {
        undoneStack.current = [];
        setCanRedo(false);
      }
    }
    if (final) {
      clearInterval(flushTimer.current);
      stroke.current = null;
    }
  };

  const strokeColor = () => (tool === "eraser" ? PAPER : color);

  const toCanvas = (e: PointerEvent): [number, number] => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT);
    return [clamp(x, 0, CANVAS_WIDTH - 1), clamp(y, 0, CANVAS_HEIGHT - 1)];
  };

  const onDown = (e: PointerEvent) => {
    const c = ctx();
    if (!canDraw || !c || e.button > 0) return;
    setPaletteOpen(false); // tapping the board closes the color popover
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
    canvasRef.current!.setPointerCapture(e.pointerId);
    stroke.current = { id, pending: [x, y], sentAny: false };
    drawPolyline(c, [x, y], strokeColor(), tool === "eraser" ? size * 2 : size);
    flushTimer.current = setInterval(() => flush(false), FLUSH_MS);
  };

  const onMove = (e: PointerEvent) => {
    const s = stroke.current;
    const c = ctx();
    if (!s || !c) return;
    // Coalesced events give the full-rate pen path, not one point per frame.
    for (const ev of e.getCoalescedEvents?.() ?? [e]) {
      const [x, y] = toCanvas(ev);
      const lx = s.pending.at(-2)!;
      const ly = s.pending.at(-1)!;
      if (x === lx && y === ly) continue;
      drawPolyline(c, [lx, ly, x, y], strokeColor(), tool === "eraser" ? size * 2 : size);
      s.pending.push(x, y);
    }
  };

  const onUp = () => flush(true);

  // If the turn ends mid-stroke, drop the stroke and reset redo history.
  useEffect(() => {
    undoneStack.current = [];
    setCanRedo(false);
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
    if (last && (last.k === "line" || last.k === "fill")) {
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

  // Keyboard shortcuts: Ctrl+Z (undo), Ctrl+Y (redo), B (brush), E (eraser), F (fill), 1-4 (sizes), Z (zoom)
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

      const isUndo = (e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "z" || e.key === "Z");
      const isRedo =
        ((e.ctrlKey || e.metaKey) && (e.key === "y" || e.key === "Y")) ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "z" || e.key === "Z"));

      if (isUndo) {
        e.preventDefault();
        undo();
        return;
      }
      if (isRedo) {
        e.preventDefault();
        redo();
        return;
      }

      if (e.key === "b" || e.key === "B") {
        setTool("brush");
        return;
      }
      if (e.key === "e" || e.key === "E") {
        setTool("eraser");
        return;
      }
      if (e.key === "f" || e.key === "F") {
        setTool("fill");
        return;
      }
      if (e.key >= "1" && e.key <= "4") {
        const idx = parseInt(e.key, 10) - 1;
        if (BRUSH_SIZES[idx] !== undefined) {
          setSize(BRUSH_SIZES[idx]);
        }
        return;
      }
      if ((e.key === "z" || e.key === "Z") && !e.ctrlKey && !e.metaKey) {
        setZoomOut((z) => !z);
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canDraw, canRedo]);

  // Clear cannot be undone, and the trash icon sits next to undo on a small
  // screen, so the first tap only arms it.
  const [clearArmed, setClearArmed] = useState(false);
  useEffect(() => {
    if (!clearArmed) return;
    const t = setTimeout(() => setClearArmed(false), 2500);
    return () => clearTimeout(t);
  }, [clearArmed]);

  const clear = () => {
    if (!clearArmed) return setClearArmed(true);
    setClearArmed(false);
    const c = ctx();
    if (!c) return;
    undoneStack.current = [];
    setCanRedo(false);
    send([{ k: "clear" }]);
    renderAll(c, room.getCanvas());
  };

  return (
    <div class={`board ${zoomOut ? "is-zoomed-out" : ""}`}>
      <canvas
        ref={canvasRef}
        class={`canvas ${canDraw ? `can-draw tool-${tool}` : ""}`}
        width={CANVAS_WIDTH * RES}
        height={CANVAS_HEIGHT * RES}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        aria-label="Drawing board"
      />
      {canDraw && (
        <div class="toolbar" role="toolbar" aria-label="Drawing tools">
          {/* Phones: one compact row. The color and size buttons replace the
              full palette and size row, which CSS hides on narrow screens. */}
          <button
            class="tool color-btn"
            aria-label="Choose color"
            aria-expanded={paletteOpen}
            onClick={() => setPaletteOpen((o) => !o)}
          >
            <span class="color-dot" style={{ background: tool === "eraser" ? PAPER : color }} />
          </button>
          <button
            class="tool size-cycle"
            aria-label={`Brush size ${size}, tap for next`}
            onClick={() => setSize(nextSize(size))}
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
          <div class="sizes">
            {BRUSH_SIZES.map((s) => (
              <button
                key={s}
                class={`size ${s === size ? "active" : ""}`}
                aria-label={`Brush size ${s}`}
                onClick={() => setSize(s)}
              >
                <SizeDot size={s} />
              </button>
            ))}
          </div>
          <div class="tools">
            <ToolButton
              label="Brush (B)"
              icon={<BrushIcon />}
              active={tool === "brush"}
              onClick={() => setTool("brush")}
            />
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
            <ToolButton label="Undo (Ctrl+Z)" icon={<UndoIcon />} onClick={undo} />
            <ToolButton
              label="Redo (Ctrl+Y)"
              icon={<RedoIcon />}
              disabled={!canRedo}
              onClick={redo}
            />
            <ToolButton
              label={clearArmed ? "Tap again to clear" : "Clear"}
              icon={<ClearIcon />}
              active={clearArmed}
              warn={clearArmed}
              onClick={clear}
            />
            <ToolButton
              label={zoomOut ? "Fit to screen" : "Zoom out board"}
              icon={zoomOut ? <ZoomInIcon /> : <ZoomOutIcon />}
              active={zoomOut}
              onClick={() => setZoomOut((z) => !z)}
            />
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
