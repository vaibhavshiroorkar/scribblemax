// The shared drawing board. Everyone renders the same op history; only the
// current drawer can add to it.
//
// The drawer paints each segment locally the moment the pen moves, and
// streams the points to the server in batches every FLUSH_MS. One message per
// pointer event would cost far more of the free-tier request budget (see
// docs/DECISIONS.md) for no visible gain.
import { useEffect, useRef, useState } from "preact/hooks";
import { BRUSH_SIZES, CANVAS_HEIGHT, CANVAS_WIDTH, type DrawOp } from "../shared/protocol";
import { drawPolyline, PAPER, renderAll, renderOp } from "./render";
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

  const ctx = () => canvasRef.current?.getContext("2d", { willReadFrequently: true }) ?? null;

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
    e.preventDefault();
    const [x, y] = toCanvas(e);
    const id = Math.random().toString(36).slice(2, 10);
    if (tool === "fill") {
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

  // If the turn ends mid-stroke, drop the stroke.
  useEffect(() => {
    if (!canDraw && stroke.current) {
      clearInterval(flushTimer.current);
      stroke.current = null;
    }
  }, [canDraw]);

  const undo = () => {
    const c = ctx();
    if (!c) return;
    send([{ k: "undo" }]);
    renderAll(c, room.getCanvas());
  };

  const clear = () => {
    const c = ctx();
    if (!c) return;
    send([{ k: "clear" }]);
    renderAll(c, room.getCanvas());
  };

  return (
    <div class="board">
      <canvas
        ref={canvasRef}
        class={`canvas ${canDraw ? `can-draw tool-${tool}` : ""}`}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        aria-label="Drawing board"
      />
      {canDraw && (
        <div class="toolbar" role="toolbar" aria-label="Drawing tools">
          <div class="palette">
            {PALETTE.map((c) => (
              <button
                key={c}
                class={`swatch ${c === color && tool !== "eraser" ? "active" : ""}`}
                style={{ background: c }}
                aria-label={`Color ${c}`}
                onClick={() => {
                  setColor(c);
                  if (tool === "eraser") setTool("brush");
                }}
              />
            ))}
          </div>
          <div class="sizes">
            {BRUSH_SIZES.map((s) => (
              <button
                key={s}
                class={`size ${s === size ? "active" : ""}`}
                aria-label={`Brush size ${s}`}
                onClick={() => setSize(s)}
              >
                <span style={{ width: `${Math.min(s, 28)}px`, height: `${Math.min(s, 28)}px` }} />
              </button>
            ))}
          </div>
          <div class="tools">
            <ToolButton label="Brush" active={tool === "brush"} onClick={() => setTool("brush")} />
            <ToolButton
              label="Eraser"
              active={tool === "eraser"}
              onClick={() => setTool("eraser")}
            />
            <ToolButton label="Fill" active={tool === "fill"} onClick={() => setTool("fill")} />
            <ToolButton label="Undo" onClick={undo} />
            <ToolButton label="Clear" onClick={clear} />
          </div>
        </div>
      )}
    </div>
  );
}

function ToolButton(props: { label: string; active?: boolean; onClick: () => void }) {
  return (
    <button class={`tool ${props.active ? "active" : ""}`} onClick={props.onClick}>
      {props.label}
    </button>
  );
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
