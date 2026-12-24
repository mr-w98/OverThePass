import { StreamCancelled } from './WorldStream';

export interface ChunkOptions<T> {
  size: number;
  behind: number;
  ahead: number;
  attachPerFrame?: number;
  load(index: number, priority: number): Promise<T>;
  attach(index: number, data: T): void;
  detach(index: number): void;
}

enum Phase {
  Loading = 0,
  Arrived = 1,
  Attached = 2,
}

interface Entry<T> {
  phase: Phase;
  data: T | null;
  token: number;
}

export class ChunkStream<T> {
  ahead: number;
  behind: number;

  private readonly entries = new Map<number, Entry<T>>();
  private center = 0;
  private token = 0;
  private failure: Error | null = null;

  constructor(private readonly options: ChunkOptions<T>) {
    this.ahead = options.ahead;
    this.behind = options.behind;
  }

  private range(s: number): [number, number] {
    const { size } = this.options;

    return [Math.max(0, Math.floor((s - this.behind) / size)), Math.floor((s + this.ahead) / size)];
  }

  update(s: number, unlimited = false): void {
    if (this.failure) throw this.failure;

    this.center = s;
    const [first, last] = this.range(s);
    const { size, detach } = this.options;

    for (const [index, entry] of this.entries) {
      if (index < first - 1 || index > last + 2) {
        this.entries.delete(index);
        if (entry.phase === Phase.Attached) detach(index);
      }
    }

    for (let index = first; index <= last; index++) {
      if (!this.entries.has(index)) this.request(index, Math.abs((index + 0.5) * size - s));
    }

    let budget = unlimited ? Infinity : (this.options.attachPerFrame ?? 1);

    for (let index = first; index <= last && budget > 0; index++) {
      const entry = this.entries.get(index);

      if (entry?.phase === Phase.Arrived) {
        this.options.attach(index, entry.data as T);
        entry.phase = Phase.Attached;
        entry.data = null;
        budget--;
      }
    }
  }

  private request(index: number, priority: number): void {
    const entry: Entry<T> = { phase: Phase.Loading, data: null, token: ++this.token };
    const { token } = entry;
    this.entries.set(index, entry);

    this.options.load(index, priority).then(
      (data) => {
        const current = this.entries.get(index);

        if (current?.token === token) {
          current.phase = Phase.Arrived;
          current.data = data;
        }
      },
      (error: unknown) => {
        if (this.entries.get(index)?.token === token) this.entries.delete(index);
        if (!(error instanceof StreamCancelled)) this.failure = error instanceof Error ? error : new Error(String(error));
      },
    );
  }

  ready(reach = this.ahead): boolean {
    const { size } = this.options;
    const first = Math.max(0, Math.floor((this.center - this.behind) / size));
    const last = Math.floor((this.center + reach) / size);

    for (let index = first; index <= last; index++) {
      if (this.entries.get(index)?.phase !== Phase.Attached) return false;
    }

    return true;
  }

  has(index: number): boolean {
    return this.entries.get(index)?.phase === Phase.Attached;
  }

  clear(): void {
    for (const [index, entry] of this.entries) {
      if (entry.phase === Phase.Attached) this.options.detach(index);
    }

    this.entries.clear();
    this.failure = null;
  }
}
