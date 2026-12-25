import { lerp, saturate, smoothstep } from '../../core/math';
import type { RideLoop } from '../../physics/RideLoop';
import { strikeBike } from '../feel/breakage';
import { type Blow, type Haul, type HuntWorld, type PostSpot, Struck } from './types';

export interface PostSource {
  standing(s: number, side: number, reach: number): PostSpot | null;
  uproot(id: number): void;
}

type Ride = Pick<RideLoop, 'knock' | 'uproot' | 'wear'>;

const SLOWED = {
  [Struck.Graze]: [0.02, 0.05],
  [Struck.Body]: [0.14, 0.27],
  [Struck.Part]: [0.04, 0.09],
} as const;
const SHAKEN = {
  [Struck.Graze]: 0.16,
  [Struck.Body]: 0.72,
  [Struck.Part]: 0.4,
} as const;
const SLID = 1.15;
const TWISTED = 1.05;
const CRAWLING = 3;

export class Roadside implements HuntWorld {
  private readonly posts = new Map<number, number>();

  constructor(
    private readonly source: PostSource,
    private readonly ride: Ride,
  ) {}

  post(s: number, side: number, reach: number): PostSpot | null {
    const post = this.source.standing(s, side, reach);
    if (post) this.posts.set(post.id, post.s);

    return post;
  }

  take(id: number): void {
    this.source.uproot(id);
    const s = this.posts.get(id);
    if (s !== undefined) this.ride.uproot(id, s);
    this.posts.clear();
  }

  knock(blow: Readonly<Blow>): void {
    const { ride } = this;
    const { struck, power, push } = blow;
    const [least, most] = SLOWED[struck];
    const felt = smoothstep(0.14, 0.28, power);
    ride.knock({ slow: felt * lerp(least, most, saturate(power)), push: -push.x * SLID * felt, twist: -push.x * TWISTED * felt, wobble: SHAKEN[struck] * power * felt });
    strikeBike(ride.wear, blow);
  }

  haul({ speed, drag, sag, twist, push, spin, shake }: Readonly<Haul>, dt: number): void {
    const pace = Math.max(CRAWLING, Math.abs(speed));
    this.ride.knock({ slow: 1 - Math.exp((-drag * dt) / pace), push: push * dt, twist: twist * dt, wobble: shake, sag, spin: spin * dt });
  }
}
