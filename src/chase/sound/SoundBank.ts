import { FOLDERS, LOOPS, SHEET_MARK, SHEET_RATE, SHEETS, type Sheet, type Sound, type Span } from './clips';

const SEAM = 480;

const findShift = (data: Float32Array): number => {
  let place = SHEET_MARK;
  let peak = 0;

  for (let i = 0; i < SHEET_MARK * 2; i++) {
    const size = Math.abs(data[i]);

    if (size > peak) {
      peak = size;
      place = i;
    }
  }

  return peak > 0.2 ? place - SHEET_MARK : 0;
};

const cut = (data: Float32Array, start: number, length: number, looped: boolean): AudioBuffer => {
  const buffer = new AudioBuffer({ length, numberOfChannels: 1, sampleRate: SHEET_RATE });
  const out = buffer.getChannelData(0);
  out.set(data.subarray(start, start + length));

  if (looped) {
    for (let i = 0; i < SEAM; i++) {
      const share = i / SEAM;
      out[i] = data[start + length + i] * (1 - share) + out[i] * share;
    }
  }

  return buffer;
};

const loadSheet = async (name: Sheet): Promise<Float32Array> => {
  const path = `audio/${FOLDERS[name]}/${name}.mp3`;
  const response = await fetch(`${import.meta.env.BASE_URL}${path}`);
  if (!response.ok) throw new Error(path);

  const decoder = new OfflineAudioContext(1, 1, SHEET_RATE);

  return (await decoder.decodeAudioData(await response.arrayBuffer())).getChannelData(0);
};

export class SoundBank {
  private readonly clips = new Map<string, AudioBuffer[]>();
  private readonly recent = new Map<string, number[]>();

  static async load(sheets: readonly Sheet[]): Promise<SoundBank> {
    const bank = new SoundBank();

    await Promise.all(
      sheets.map(async (name) => {
        bank.add(await loadSheet(name), SHEETS[name]);
      }),
    );

    return bank;
  }

  private add(data: Float32Array, sounds: Readonly<Record<string, readonly Span[]>>): void {
    const shift = findShift(data);

    for (const [name, spans] of Object.entries(sounds)) {
      const looped = LOOPS.has(name as Sound);
      this.clips.set(name, spans.map(([start, length]) => cut(data, start + shift, length, looped)));
    }
  }

  count(sound: Sound): number {
    return this.clips.get(sound)?.length ?? 0;
  }

  placeOf(sound: Sound, buffer: AudioBuffer): number {
    return this.clips.get(sound)?.indexOf(buffer) ?? -1;
  }

  take(sound: Sound, chance: number, place?: number): AudioBuffer {
    const clips = this.clips.get(sound);
    if (!clips?.length) throw new Error(sound);
    if (place !== undefined) return clips[place % clips.length];
    if (clips.length === 1) return clips[0];

    const recent = this.recent.get(sound) ?? [];
    const fresh = clips.map((_, i) => i).filter((i) => !recent.includes(i));
    const pick = fresh[Math.min(fresh.length - 1, Math.floor(chance * fresh.length))];
    recent.push(pick);
    if (recent.length > Math.floor(clips.length / 2)) recent.shift();
    this.recent.set(sound, recent);

    return clips[pick];
  }
}
