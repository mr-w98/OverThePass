import { Handling } from '../core/settings';

const DEGREE = Math.PI / 180;

export interface HandlingProfile {
  maxLean: number;
  tyre: number;
  response: number;
  fine: number;
  leanSpeed: number;
  wind: number;
  assist: number;
  absMargin: number;
  tractionMargin: number;
  brakeShare: number;
  toughness: number;
  hold: number;
  fall: number;
  slipLimit: number;
  settle: number;
}

export const HANDLING: Record<Handling, HandlingProfile> = {
  [Handling.Easy]: {
    maxLean: 47 * DEGREE,
    tyre: 1.52,
    response: 1.1,
    fine: 0.34,
    leanSpeed: 2.5,
    wind: 0.2,
    assist: 1 / 3,
    absMargin: 0.93,
    tractionMargin: 0.9,
    brakeShare: 0.1,
    toughness: 2.1,
    hold: 14.5,
    fall: 0.1,
    slipLimit: 0.95,
    settle: 1.6,
  },
  [Handling.Standard]: {
    maxLean: 44 * DEGREE,
    tyre: 1.36,
    response: 1,
    fine: 0.16,
    leanSpeed: 2.3,
    wind: 0.38,
    assist: 0,
    absMargin: 0.97,
    tractionMargin: 0.97,
    brakeShare: 0.3,
    toughness: 1.6,
    hold: 11.5,
    fall: 0.28,
    slipLimit: 0.74,
    settle: 1,
  },
  [Handling.Realistic]: {
    maxLean: 39 * DEGREE,
    tyre: 1.12,
    response: 0.86,
    fine: 0.04,
    leanSpeed: 1.8,
    wind: 0.8,
    assist: 0,
    absMargin: 1,
    tractionMargin: 1.1,
    brakeShare: 0.85,
    toughness: 1,
    hold: 7.8,
    fall: 0.7,
    slipLimit: 0.52,
    settle: 0.75,
  },
};
