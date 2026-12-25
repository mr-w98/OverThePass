export enum Ch {
  PelvisR = 0,
  PelvisU = 1,
  PelvisF = 2,
  HipYaw = 3,
  HipRoll = 4,
  HipPitch = 5,
  HipTwist = 6,
  ChestYaw = 7,
  ChestRoll = 8,
  ChestPitch = 9,
  ChestTwist = 10,
  Curl = 11,
  HeadR = 12,
  HeadU = 13,
  HeadF = 14,
  HeadTilt = 15,
  HeadNod = 16,
  HeadTurn = 17,
  HeadBound = 18,
  Crane = 19,
  HandR = 20,
  HandU = 21,
  HandF = 22,
  ElbowR = 23,
  ElbowU = 24,
  ElbowF = 25,
  PalmR = 26,
  PalmU = 27,
  PalmF = 28,
  Wrist = 29,
  HandFree = 30,
  LeftR = 31,
  LeftU = 32,
  LeftF = 33,
  LeftHeel = 34,
  LeftFree = 35,
  RightR = 36,
  RightU = 37,
  RightF = 38,
  RightHeel = 39,
  RightFree = 40,
  KneeOut = 41,
  Bound = 42,
  ShortR = 43,
  ShortU = 44,
  ShortF = 45,
  ShortOpen = 46,
  Jaw = 47,
  Snarl = 48,
  Lid = 49,
  Strain = 50,
  Press = 51,
  Grip = 52,
  Tense = 53,
  Count = 54,
}

export type Pose = Float64Array;

export const createPose = (): Pose => new Float64Array(Ch.Count);

export const mix = (out: Pose, other: Pose, share: number): void => {
  if (share <= 0) return;

  for (let i = 0; i < Ch.Count; i++) {
    out[i] += (other[i] - out[i]) * share;
  }
};

export const set3 = (pose: Pose, at: Ch, r: number, u: number, f: number): void => {
  pose[at] = r;
  pose[at + 1] = u;
  pose[at + 2] = f;
};
