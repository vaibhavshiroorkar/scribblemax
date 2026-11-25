// Canvas history. The server and every client keep the same ordered list of
// drawing ops and update it with this one function, so an undo or clear
// lands the same way everywhere.
import { MAX_MESSAGE_BYTES, MAX_OPS_PER_MESSAGE, type DrawOp } from "./protocol";

/** Room for the message around the ops: {"t":"draw","ops":[...]}. */
const ENVELOPE_LENGTH = 40;

/**
 * Append `incoming` to `history`, resolving `undo` and `clear` in place.
 *
 * A clear stays in the history as a marker, with the ops it hid before it,
 * so undo can bring the drawing back. Only the latest clear is undoable: a
 * new clear drops everything before the previous marker, so the history
 * stays at most about twice the visible board. Beyond `cap` visible ops, new
 * strokes are dropped (undo and clear still work).
 */
export function applyOps(history: DrawOp[], incoming: DrawOp[], cap = Infinity): DrawOp[] {
  let out = history;
  for (const op of incoming) {
    if (op.k === "clear") out = [...visibleOps(out), op];
    else if (op.k === "undo") out = undoLast(out);
    else if (visibleOps(out).length < cap) out = [...out, op];
  }
  return out;
}

/** The ops on the board now: everything after the last clear marker. */
export function visibleOps(ops: readonly DrawOp[]): DrawOp[] {
  let i = ops.length - 1;
  while (i >= 0 && ops[i]!.k !== "clear") i--;
  return ops.slice(i + 1);
}

/**
 * Undo the most recent action: a clear (the hidden drawing comes back) or a
 * stroke (every op of it: a stroke spans several ops).
 */
function undoLast(ops: DrawOp[]): DrawOp[] {
  const last = ops.at(-1);
  if (!last) return ops;
  if (last.k === "clear") return ops.slice(0, -1);
  if (last.k !== "line" && last.k !== "fill") return ops;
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
