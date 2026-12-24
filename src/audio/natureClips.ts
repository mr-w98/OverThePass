import { Clip, type ClipData } from './worklet/controls';

interface ClipSource {
  clip: Clip;
  file: string;
  rate: number;
  calls: boolean;
}

const SOURCES: readonly ClipSource[] = [
  { clip: Clip.ThunderNear, file: 'thunder-near.mp3', rate: 12000, calls: false },
  { clip: Clip.ThunderFar, file: 'thunder-far.mp3', rate: 12000, calls: false },
  { clip: Clip.ThunderLong, file: 'thunder-long.mp3', rate: 12000, calls: false },
  { clip: Clip.Raven, file: 'raven.mp3', rate: 24000, calls: true },
  { clip: Clip.Stream, file: 'stream.mp3', rate: 24000, calls: false },
];

const QUIET = 0.006;

const findCalls = (data: Float32Array, rate: number): number[] => {
  const marks: number[] = [];
  const pause = Math.round(rate * 0.12);
  const margin = Math.round(rate * 0.012);
  let start = -1;
  let last = 0;

  for (let i = 0; i < data.length; i++) {
    if (Math.abs(data[i]) > QUIET) {
      if (start < 0) start = i;
      last = i;
    } else if (start >= 0 && i - last > pause) {
      if (last - start > rate * 0.08) marks.push(Math.max(0, start - margin), Math.min(data.length - 2, last + margin));
      start = -1;
    }
  }

  if (start >= 0 && last - start > rate * 0.08) marks.push(Math.max(0, start - margin), last);

  return marks;
};

const loadClip = async (source: ClipSource, base: string): Promise<ClipData> => {
  const response = await fetch(base + source.file);

  if (!response.ok) throw new Error(source.file);

  const decoder = new OfflineAudioContext(1, 1, source.rate);
  const decoded = await decoder.decodeAudioData(await response.arrayBuffer());
  const data = new Float32Array(decoded.getChannelData(0));

  return { clip: source.clip, rate: source.rate, data, marks: source.calls ? findCalls(data, source.rate) : [] };
};

export const loadNatureClips = async (deliver: (clip: ClipData) => void): Promise<void> => {
  const base = import.meta.env.BASE_URL + 'audio/';

  await Promise.all(
    SOURCES.map(async (source) => {
      try {
        deliver(await loadClip(source, base));
      } catch {
        return;
      }
    }),
  );
};
