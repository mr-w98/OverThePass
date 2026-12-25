import type { Vector3 } from 'three';

export type Key = readonly [at: number, ...values: number[]];

export class Track {
  private readonly slopes: readonly (readonly number[])[];

  constructor(private readonly keys: readonly Key[]) {
    this.slopes = keys.map((key, i) => {
      const before = keys[i - 1];
      const after = keys[i + 1];

      return key.slice(1).map((value, k) => {
        if (!before || !after) return 0;

        const left = (value - before[k + 1]) / (key[0] - before[0]);
        const right = (after[k + 1] - value) / (after[0] - key[0]);
        if (left * right <= 0) return 0;

        return (2 * left * right) / (left + right);
      });
    });
  }

  at(time: number, channel = 0): number {
    const { keys, slopes } = this;
    const last = keys.length - 1;
    if (time <= keys[0][0]) return keys[0][channel + 1];
    if (time >= keys[last][0]) return keys[last][channel + 1];

    let i = 0;
    while (time > keys[i + 1][0]) i++;

    const span = keys[i + 1][0] - keys[i][0];
    const t = (time - keys[i][0]) / span;
    const t2 = t * t;
    const t3 = t2 * t;

    return (
      (2 * t3 - 3 * t2 + 1) * keys[i][channel + 1] +
      (t3 - 2 * t2 + t) * span * slopes[i][channel] +
      (3 * t2 - 2 * t3) * keys[i + 1][channel + 1] +
      (t3 - t2) * span * slopes[i + 1][channel]
    );
  }

  into(time: number, out: Vector3, mirror = 1): Vector3 {
    return out.set(this.at(time, 0) * mirror, this.at(time, 1), this.keys[0].length > 3 ? this.at(time, 2) : 0);
  }
}
