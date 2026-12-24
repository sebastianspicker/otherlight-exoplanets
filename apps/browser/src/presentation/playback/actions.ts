/**
 * Provides the frame-delta, run-state, slider-mirror, and time-speed actions.
 */
import { clamp, toFiniteNumber } from "../../domain/model/units";
import { setText } from "../shell/dom";
import type { NoiseState } from "../../application/runtime/noise";
import { resetNoiseStateWithSeed } from "../../application/runtime/noise";

/** Frame delta in seconds, clamped to [0, 0.1] for tab-switch / lag spikes. */
export function computeFrameDt(now: number, last: number): number {
  return clamp((now - last) / 1000, 0, 0.1);
}

export function setRunningState(
  next: boolean,
  btnStart: HTMLButtonElement,
): { running: boolean; last: number } {
  const running = next;
  btnStart.textContent = running ? "Pause" : "Start";
  btnStart.setAttribute("aria-pressed", String(running));
  return { running, last: performance.now() };
}

export function resetNoiseState(noise: NoiseState): NoiseState {
  return { ...noise, noiseState: resetNoiseStateWithSeed(noise.noiseSeed) };
}

export function syncSliderMirrorsFromInputs(): void {
  const root = document.getElementById("paramForm") ?? document.getElementById("main");
  if (!root) return;
  const nums = Array.from(root.querySelectorAll("input[type='number']")) as HTMLInputElement[];
  for (const num of nums) {
    num.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/** Seconds in which the plotted window should play at the speed offered first. */
const COMFORTABLE_PLAY_SEC = 45;

/** Offers the smallest speed boost that plays the window in reasonable time, unless the learner chose one. */
export function offerSpeedBoost(
  refs: { timeSpeed?: HTMLInputElement; timeSpeedMultiplier?: HTMLSelectElement | null },
  windowSec: number,
): void {
  const select = refs.timeSpeedMultiplier;
  const speed = toFiniteNumber(refs.timeSpeed?.value, 0);
  if (!select?.options || select.dataset.chosen !== undefined || !(speed > 0)) return;
  const boosts = Array.from(select.options, (option) => Number(option.value));
  const needed = windowSec / speed / COMFORTABLE_PLAY_SEC;
  select.value = String(boosts.find((boost) => boost >= needed) ?? Math.max(...boosts));
}

export function readTimeSpeed(
  timeSpeed: HTMLInputElement,
  timeSpeedVal?: HTMLElement | null,
  timeSpeedMultiplier?: HTMLSelectElement | null,
): number {
  const v = toFiniteNumber(timeSpeed.value, 1);
  const multiplierRaw = toFiniteNumber(timeSpeedMultiplier?.value ?? "1", 1);
  const multiplier = clamp(multiplierRaw, 1, 1024);
  const speed = clamp(v, 0, 100_000);
  const effectiveSpeed = clamp(speed * multiplier, 0, 100_000_000);
  if (timeSpeedVal) setText(timeSpeedVal, `${Math.round(effectiveSpeed)}`);
  return effectiveSpeed;
}
