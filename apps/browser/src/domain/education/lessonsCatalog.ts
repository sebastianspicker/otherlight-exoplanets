/**
 * Defines the main Education lesson catalog.
 */
import type { LessonSpec } from "../model/types";
import { PRESET_LESSONS } from "./lessonsPresetCatalog";
import { BINARY_LESSONS } from "./lessonsBinaryCatalog";
import { PHASE_CURVE_LESSON } from "./lessonsPhaseCurve";

export const LESSONS: LessonSpec[] = [...PRESET_LESSONS, PHASE_CURVE_LESSON, ...BINARY_LESSONS];
