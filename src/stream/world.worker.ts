import { MapId } from '../core/types';
import { Course } from '../road/course';
import { roadJobs } from '../road/roadJobs';
import { propJobs } from '../world/props/propJobs';
import { ridgeJobs } from '../world/ridge/ridgeJobs';
import { terrainJobs } from '../world/terrain/terrainJobs';
import { vegetationJobs } from '../world/vegetation/vegetationJobs';
import type { Job, JobOutput, JobReply, JobRequest, JobSpan } from './jobs';

type AnyJob = Job<JobSpan, unknown>;

const roads = { ...roadJobs, ...terrainJobs, ...propJobs, ...vegetationJobs } as unknown as Record<string, AnyJob>;
const ridges = ridgeJobs as unknown as Record<string, (seed: number, params: JobSpan) => JobOutput<unknown>>;

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<JobRequest>) => void) | null;
  postMessage(message: JobReply, transfer: Transferable[]): void;
};

let course: Course | null = null;

const travel = (seed: number, trial: number, kind: string, params: JobSpan): JobOutput<unknown> => {
  course ??= new Course(seed, trial);
  if (course.seed !== seed || course.trial !== trial) course.reset(seed, trial);

  course.ensure(Math.max(0, params.from - 700), params.to + 900);

  return roads[kind]({ course }, params);
};

scope.onmessage = (event): void => {
  const { id, map, epoch, seed, trial, kind, params } = event.data;
  const began = performance.now();

  try {
    const { result, transfer } = map === MapId.Ridge ? ridges[kind](seed, params) : travel(seed, trial, kind, params);
    scope.postMessage({ id, map, epoch, result, elapsed: performance.now() - began }, transfer);
  } catch (error) {
    scope.postMessage({ id, map, epoch, error: kind + ': ' + (error instanceof Error ? error.message : String(error)), elapsed: performance.now() - began }, []);
  }
};
