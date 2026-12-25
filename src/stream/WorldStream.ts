import { clamp } from '../core/math';
import { MapId } from '../core/types';
import type { JobReply, JobRequest, JobSpan } from './jobs';

const REVIVALS = 4;
const REVIVE_AFTER = 250;

interface Pending {
  request: JobRequest;
  priority: number;
  retried: boolean;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

export class StreamCancelled extends Error {
  constructor() {
    super('stream-cancelled');
  }
}

export class WorldStream {
  private readonly workers = new Set<Worker>();
  private readonly idle: Worker[] = [];
  private readonly queue: Pending[] = [];
  private readonly active = new Map<Worker, Pending>();
  private revivals = 0;
  private reviving = 0;
  private counter = 0;
  private epoch = 0;
  private map = MapId.Storm;
  private trial = 0;

  constructor(private seed: number) {
    const threads = clamp(Math.floor((navigator.hardwareConcurrency || 4) / 2), 1, 4);

    for (let i = 0; i < threads; i++) {
      this.hire();
    }
  }

  private hire(): void {
    const worker = new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<JobReply>): void => {
      this.finish(worker, event.data);
    };
    worker.onerror = (event): void => {
      event.preventDefault();
      this.fail(worker, event.message);
    };
    this.workers.add(worker);
    this.idle.push(worker);
  }

  get load(): number {
    return this.queue.length + this.active.size;
  }

  reseed(seed: number, map = this.map, trial = 0): void {
    this.seed = seed;
    this.trial = trial;
    this.map = map;
    this.epoch++;

    for (const pending of this.queue.splice(0)) {
      pending.reject(new StreamCancelled());
    }
  }

  run<R>(kind: string, params: JobSpan, priority = 0): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      this.queue.push({
        request: { id: ++this.counter, map: this.map, epoch: this.epoch, seed: this.seed, trial: this.trial, kind, params },
        priority,
        retried: false,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.pump();
    });
  }

  private pump(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      let best = 0;

      for (let i = 1; i < this.queue.length; i++) {
        if (this.queue[i].priority < this.queue[best].priority) best = i;
      }

      const [pending] = this.queue.splice(best, 1);
      const worker = this.idle.pop() as Worker;
      this.active.set(worker, pending);
      worker.postMessage(pending.request);
    }
  }

  private finish(worker: Worker, reply: JobReply): void {
    const pending = this.active.get(worker);
    this.active.delete(worker);
    this.idle.push(worker);

    if (pending) {
      if (reply.epoch !== this.epoch || reply.map !== this.map) {
        pending.reject(new StreamCancelled());
      } else if (reply.error !== undefined) {
        pending.reject(new Error(reply.error));
      } else {
        pending.resolve(reply.result);
      }
    }

    this.pump();
  }

  private fail(worker: Worker, message?: string): void {
    const pending = this.active.get(worker);
    const at = this.idle.indexOf(worker);
    this.active.delete(worker);
    this.workers.delete(worker);
    if (at >= 0) this.idle.splice(at, 1);

    worker.terminate();

    if (pending) this.requeue(pending, message);

    if (this.revivals < REVIVALS) {
      this.revivals++;
      this.reviving++;
      window.setTimeout(() => {
        this.reviving--;
        this.hire();
        this.pump();
      }, REVIVE_AFTER * this.revivals);
    } else if (this.workers.size === 0 && this.reviving === 0) {
      for (const waiting of this.queue.splice(0)) {
        waiting.reject(new Error(message || 'world-worker'));
      }
    }

    this.pump();
  }

  private requeue(pending: Pending, message?: string): void {
    if (pending.request.epoch !== this.epoch) {
      pending.reject(new StreamCancelled());
    } else if (pending.retried) {
      pending.reject(new Error(message || 'world-worker'));
    } else {
      pending.retried = true;
      this.queue.push(pending);
    }
  }

  dispose(): void {
    for (const worker of this.workers) {
      worker.terminate();
    }
  }
}
