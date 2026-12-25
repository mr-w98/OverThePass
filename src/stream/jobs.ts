import type { MapId } from '../core/types';
import type { Course } from '../road/course';

export interface JobContext {
  course: Course;
}

export interface JobSpan {
  from: number;
  to: number;
}

export interface JobOutput<R> {
  result: R;
  transfer: Transferable[];
}

export type Job<P extends JobSpan = JobSpan, R = unknown> = (context: JobContext, params: P) => JobOutput<R>;

export type JobTable = Record<string, Job<never, unknown>>;

export interface JobRequest {
  id: number;
  map: MapId;
  epoch: number;
  seed: number;
  trial: number;
  kind: string;
  params: JobSpan;
}

export interface JobReply {
  id: number;
  map: MapId;
  epoch: number;
  result?: unknown;
  error?: string;
  elapsed: number;
}
