import { Random, hash2 } from '../../core/math';
import { Biome, type CoursePlan } from '../coursePlan';
import { RoadSurvey, type Target } from './RoadSurvey';
import { type DetourPlan, buildFalseShelter, buildOldRoad } from './detourBuilder';
import { type EventDraft, draftFlood, draftRocks, draftTree, draftVan } from './hazards';
import { type RoadEvent, RoadEventKind } from './types';

interface Search {
  readonly random: Random;
  readonly hazards: readonly RoadEventKind[];
  readonly forks: readonly RoadEventKind[];
  readonly start: number;
  s: number;
  readonly places: number[] | null;
  readonly choice: number;
}

interface Choice {
  readonly kind: RoadEventKind;
  readonly from: number;
  readonly to: number;
}

const OPENING = 880;
const LEAD = 760;
const HORIZON = 620;
const STRIDE = 5;
const SCRIPT_STRIDE = 2;
const NORMAL_PACE = 18;
const QUIET = [20, 38] as const;
const CLOSEST = 362;
const RANK_WAIT = 60;
const FORK_GAP = 860;
const REST_APART = 520;
const FORK_READ = 104;
const FORK_SECONDS = 3.2;
const MOUTH_WIDE = 5.6;
const FORK_SETTLE = 52;
const SCRIPT_END = 3240;

const TREE: Choice = { kind: RoadEventKind.Tree, from: 1228, to: 1286 };
const EARLY_TREE: Choice = { kind: RoadEventKind.Tree, from: 1228, to: 1256 };
const VAN: Choice = { kind: RoadEventKind.Van, from: 1450, to: 1540 };
const FLOOD: Choice = { kind: RoadEventKind.Flood, from: 1596, to: 1660 };
const LEFT_BEND: Choice = { kind: RoadEventKind.OldRoad, from: 2036, to: 2064 };
const RIGHT_BEND: Choice = { kind: RoadEventKind.OldRoad, from: 1576, to: 1609 };
const REST: Choice = { kind: RoadEventKind.FalseShelter, from: 1790, to: 1880 };
const ROCKS: Choice = { kind: RoadEventKind.Rocks, from: 2420, to: 3224 };
const LATE_FLOOD: Choice = { kind: RoadEventKind.Flood, from: 2420, to: 3210 };

const SCRIPTS: readonly (readonly (readonly Choice[])[])[] = [
  [[TREE], [FLOOD], [LEFT_BEND], [ROCKS]],
  [[VAN], [LEFT_BEND], [ROCKS, LATE_FLOOD]],
  [[EARLY_TREE, TREE], [RIGHT_BEND], [ROCKS, LATE_FLOOD]],
  [[VAN], [REST, LEFT_BEND], [ROCKS, LATE_FLOOD]],
];

const FORKS: readonly RoadEventKind[] = [RoadEventKind.OldRoad, RoadEventKind.FalseShelter];
const FIRST: readonly RoadEventKind[] = [RoadEventKind.Tree, RoadEventKind.Van];
const HAZARDS: readonly RoadEventKind[] = [RoadEventKind.Van, RoadEventKind.Tree, RoadEventKind.Rocks, RoadEventKind.Flood];

export class EventPlan {
  readonly events: RoadEvent[] = [];

  private survey: RoadSurvey | null = null;
  private search: Search | null = null;
  private count = 0;
  private cursor = OPENING;
  private last: RoadEvent | null = null;
  private lastFork = -Infinity;
  private lastSide = 0;
  private readonly used = new Map<RoadEventKind, number>();
  private readonly script: readonly (readonly Choice[])[];

  constructor(readonly trial: number) {
    this.script = SCRIPTS[Math.floor(hash2(trial, 17, 907) * SCRIPTS.length) % SCRIPTS.length];
  }

  extend(plan: CoursePlan, reach: number): void {
    this.survey ??= new RoadSurvey(plan);

    while (this.cursor < reach + LEAD) {
      this.explore(this.survey);
    }

    if (this.cursor < reach + LEAD * 2) this.explore(this.survey);
  }

  drop(before: number): void {
    while (this.events.length > 0 && this.events[0].clear < before) {
      this.events.shift();
    }
  }

  private seedAt(salt: number): number {
    return Math.floor(hash2(this.trial, this.count * 131 + salt, 911) * 4294967295);
  }

  private explore(survey: RoadSurvey): void {
    this.search ??= this.scripted() ?? this.roaming();

    const { search } = this;
    const found = search.places ? this.tryPlace(survey, search, search.places) : this.tryNext(survey, search);
    if (found) this.admit(found);
  }

  private scripted(choice = 0): Search | null {
    const option = this.script[this.count]?.[choice];
    if (!option) return null;

    const start = Math.round(Math.max(option.from, this.last ? this.last.to + CLOSEST - 24 : option.from));
    const count = Math.floor((option.to - start) / SCRIPT_STRIDE) + 1;
    if (count < 1 || option.kind === this.last?.kind) return this.scripted(choice + 1);

    const places = Array.from({ length: count }, (_, i) => start + i * SCRIPT_STRIDE);

    return { random: new Random(this.seedAt(1 + choice * 11)), hazards: [option.kind], forks: [], start, s: option.to, places, choice };
  }

  private roaming(): Search {
    const random = new Random(this.seedAt(2));
    const pause = this.count % 4 === 3 ? random.range(220, 420) : 0;
    const earliest = this.last ? this.last.to + Math.max(CLOSEST, random.range(...QUIET) * NORMAL_PACE) + pause : OPENING;
    const start = Math.round(this.count < this.script.length ? Math.max(earliest, this.cursor) : Math.max(earliest, SCRIPT_END));
    const jitter = new Map([...HAZARDS, ...FORKS].map((kind) => [kind, random.next() * 0.9]));
    const age = (kind: RoadEventKind): number => this.count - (this.used.get(kind) ?? -3) + (jitter.get(kind) ?? 0);
    const sorted = (kinds: readonly RoadEventKind[]): RoadEventKind[] => kinds.filter((kind) => kind !== this.last?.kind).sort((a, b) => age(b) - age(a));

    return { random, hazards: this.last ? sorted(HAZARDS) : sorted(FIRST), forks: this.last ? sorted(FORKS) : [], start, s: start, places: null, choice: 0 };
  }

  private tryPlace(survey: RoadSurvey, { random, hazards, s, choice }: Search, places: number[]): EventDraft | null {
    survey.extend(s + HORIZON);
    const [place] = places.splice(Math.floor(random.next() * places.length) % places.length, 1);
    const found = this.attempt(survey, hazards[0], place);
    if (!found && places.length === 0) this.search = this.scripted(choice + 1) ?? this.roaming();

    return found;
  }

  private tryNext(survey: RoadSurvey, search: Search): EventDraft | null {
    const { s, start, forks, hazards } = search;
    survey.extend(s + HORIZON);
    this.cursor = s;
    search.s = s + STRIDE;
    const due = s - this.lastFork;
    const order = due > FORK_GAP + 260 ? [...forks, ...hazards] : due > FORK_GAP ? [...hazards, ...forks] : hazards;

    for (let rank = 0; rank < order.length; rank++) {
      if (s - start < rank * RANK_WAIT) break;

      const option = this.attempt(survey, order[rank], s);
      if (option) return option;
    }

    return null;
  }

  private attempt(survey: RoadSurvey, kind: RoadEventKind, s: number): EventDraft | null {
    if (survey.nearBay(s - 40, s + 60)) return null;

    const seed = this.seedAt(100 + s);
    const random = new Random(seed);

    switch (kind) {
      case RoadEventKind.Van:
        return draftVan(survey, s, random);
      case RoadEventKind.Tree:
        return draftTree(survey, s, random);
      case RoadEventKind.Rocks:
        return draftRocks(survey, s, random);
      case RoadEventKind.Flood:
        return draftFlood(survey, s, random, seed);
      default:
        return this.fork(survey, kind, s, seed);
    }
  }

  private fork(survey: RoadSurvey, kind: RoadEventKind, s: number, seed: number): EventDraft | null {
    const built = kind === RoadEventKind.OldRoad ? this.straightOn(survey, s, seed) : this.restArea(survey, s, seed);
    if (!built) return null;

    const { path, parts, zones } = built;
    if (survey.nearBay(path.from - 40, path.to + 60)) return null;
    if (this.settled(survey, path.from - 20) || this.settled(survey, path.to + 20)) return null;
    if (survey.sharpest(path.to, path.to + 56) > 1 / 95) return null;

    const { side } = path;
    let mouth = path.from;

    while (path.outerAt(mouth) < MOUTH_WIDE) {
      mouth++;
    }

    const wanted = survey.reach(mouth, FORK_SECONDS);
    const line: Target = { s: mouth + 12, d: -1.6, lift: 0.05 };
    const post: Target = { s: mouth, d: 4.4 * side, lift: 0.8 };
    if (survey.sight(line, wanted) === 0 || survey.sight(post, wanted) === 0) return null;

    const sight = wanted;

    return {
      kind,
      side,
      cue: path.from - FORK_READ,
      from: path.from,
      to: path.to,
      clear: path.to + FORK_SETTLE,
      pass: -1.6,
      passLow: -3.62,
      passHigh: 3.62,
      sight,
      reveal: sight,
      views: [survey.view(line, wanted), survey.view(post, wanted)],
      detour: path,
      flood: null,
      stones: [],
      parts,
      zones,
    };
  }

  private settled(survey: RoadSurvey, s: number): boolean {
    return survey.biomeAt(s) === Biome.Village;
  }

  private straightOn(survey: RoadSurvey, s: number, seed: number): DetourPlan | null {
    if (Math.abs(survey.kappa(s)) > 1 / 700 || survey.sharpest(s - 46, s) > 1 / 260) return null;

    const ahead = survey.kappa(s + 34);
    if (Math.abs(ahead) < 1 / 640) return null;

    const side = -Math.sign(ahead);
    if (side === this.lastSide && this.count > 4 && survey.sharpest(s, s + 60) < 1 / 420) return null;

    return buildOldRoad(survey, s, side, seed);
  }

  private restArea(survey: RoadSurvey, s: number, seed: number): DetourPlan | null {
    const hall = s + 64;
    if (survey.nearBay(s - REST_APART, s + REST_APART)) return null;
    if (survey.sharpest(s - 20, s + 172) > 1 / 200 || survey.sharpest(hall - 14, hall + 14) > 1 / 300 || survey.steepest(hall - 16, hall + 16) > 0.024) return null;

    const preferred = this.lastSide === 0 ? (seed % 2 === 0 ? 1 : -1) : -this.lastSide;

    for (const side of [preferred, -preferred]) {
      if (Math.abs(survey.slope(hall, side)) > 0.15) continue;

      const built = buildFalseShelter(survey, hall, side, seed);
      if (built) return built;
    }

    return null;
  }

  private admit(option: EventDraft): void {
    const event: RoadEvent = { ...option, id: this.count + 1, seed: this.seedAt(7) };
    this.events.push(event);
    this.used.set(event.kind, this.count);
    this.last = event;
    this.count++;
    this.search = null;
    this.cursor = event.clear;

    if (event.detour) {
      this.lastFork = event.to;
      this.lastSide = event.side;
    }
  }
}
