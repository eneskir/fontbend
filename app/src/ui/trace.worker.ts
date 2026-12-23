import type { Gray } from "../core/handwriting";
import type { Pt } from "../core/svg";
import { boxAround, inkIn, letterAt, shapesIn, type Ink, type Part, type Place } from "../core/trace";
import type { Found } from "./backdrop";

/** A picture to read, or a place in the last one read whose letter is wanted. */
export type TraceJob = { read: Gray } | { at: Pt; reach: number; place: Place };
export type TraceReply = { id: number; parts: readonly Part[] } | { id: number; found: Found | null } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let ink: Ink | null = null;
scope.onmessage = (e: MessageEvent<TraceJob & { id: number }>) => {
  const job = e.data, { id } = job, answer = (reply: TraceReply) => scope.postMessage(reply);
  try {
    if ("read" in job) {
      ink = inkIn(job.read);
      return answer({ id, parts: ink?.parts ?? [] });
    }
    const which = ink ? letterAt(ink, job.at, job.reach) : [];
    answer({ id, found: ink && which.length ? { shapes: shapesIn(ink, which, job.place), box: boxAround(ink, which) } : null });
  } catch (err) {
    answer({ id, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
};
