import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGFormat, UnsignedByteType, Vector4 } from 'three';
import { RIDER } from '../bike/dimensions';
import { ROAD } from './course';
import { LANE_CENTER, letteringOf } from './lettering';
import { LETTER_FIELD, bakeLetterField, letterRegion } from './letteringField';
import { ROAD_MAP } from './roadMap';

const TITLE_LIMIT = 400;
const KEEP_BEHIND = 140;
const KILOMETRE = 1000;

export class RoadLettering {
  readonly texture: DataTexture;
  readonly place = new Vector4();

  private readonly data = new Uint8Array(LETTER_FIELD.columns * LETTER_FIELD.rows * 2);
  private wanted = -1;
  private shown = -1;

  constructor(private readonly bake: (mark: number) => Promise<Uint8Array>) {
    this.texture = new DataTexture(this.data, LETTER_FIELD.columns, LETTER_FIELD.rows, RGFormat, UnsignedByteType);
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.unpackAlignment = 1;
    this.follow(ROAD.start);
  }

  follow(s: number): void {
    const next = s < TITLE_LIMIT ? 0 : Math.max(1, Math.ceil((s - ROAD.start - KEEP_BEHIND) / KILOMETRE));
    if (next === this.wanted) return;

    this.wanted = next;

    if (next === 0) {
      bakeLetterField(letteringOf(next), this.data);
      this.paint(next);

      return;
    }

    this.bake(next).then(
      (field) => {
        if (this.wanted !== next) return;

        this.data.set(field);
        this.paint(next);
      },
      () => {
        if (this.wanted === next) this.wanted = -1;
      },
    );
  }

  ready(): boolean {
    return this.shown === this.wanted;
  }

  forget(): void {
    this.wanted = -1;
    this.shown = -1;
  }

  private paint(mark: number): void {
    const lettering = letteringOf(mark);
    const { left, near, width, length } = letterRegion(lettering);
    const from = mark === 0 ? ROAD.start - RIDER.eye.z : ROAD.start + mark * KILOMETRE;
    this.shown = mark;
    this.texture.needsUpdate = true;
    this.place.set((from + near) % ROAD_MAP.period, 1 / length, LANE_CENTER + lettering.width / 2 - left, 1 / width);
  }
}
