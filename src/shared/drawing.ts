// Canvas history. The server and every client keep the same ordered list of
// drawing ops and update it with this one function, so an undo or clear
// lands the same way everywhere.
import { MAX_MESSAGE_BYTES, MAX_OPS_PER_MESSAGE, type DrawOp } from "./protocol";

/** Room for the message around the ops: {"t":"draw","ops":[...]}. */
const ENVELOPE_LENGTH = 40;

/**
 * Append `incoming` to `history`, resolving `undo` and `clear` in place.
 * The result holds only `line` and `fill` ops. Beyond `cap` ops, new
 * strokes are dropped (undo and clear still work).
 */
export function applyOps(history: DrawOp[], incoming: DrawOp[], cap = Infinity): DrawOp[] {
  let out = history;
  for (const op of incoming) {
    if (op.k === "clear") out = [];
    else if (op.k === "undo") out = undoLastStroke(out);
    else if (out.length < cap) out = [...out, op];
  }
  return out;
}

/** Remove every op of the most recent stroke (a stroke spans several ops). */
export function undoLastStroke(ops: DrawOp[]): DrawOp[] {
  const last = ops.at(-1);
  if (!last || (last.k !== "line" && last.k !== "fill")) return ops;
  return ops.filter((o) => !((o.k === "line" || o.k === "fill") && o.s === last.s));
}

/** Split ops into batches that each fit the server's message limits, in order. */
export function splitOps(ops: DrawOp[]): DrawOp[][] {
  const batches: DrawOp[][] = [];
  let batch: DrawOp[] = [];
  let length = ENVELOPE_LENGTH;
  for (const op of ops) {
    const opLength = JSON.stringify(op).length + 1; // plus the comma
    const full = batch.length >= MAX_OPS_PER_MESSAGE || length + opLength > MAX_MESSAGE_BYTES;
    if (full && batch.length > 0) {
      batches.push(batch);
      batch = [];
      length = ENVELOPE_LENGTH;
    }
    batch.push(op);
    length += opLength;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}
