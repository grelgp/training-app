// Data shapes. Sessions follow the schema in the training-data README (v1) exactly.

export type Kind = 'gym' | 'cal' | 'run' | 'box' | 'oth';
export type Unit = 'reps' | 'sec' | 'm';
export type TargetKind = 'run' | 'gym' | 'cal' | 'box';

export const KINDS: readonly Kind[] = ['gym', 'cal', 'run', 'box', 'oth'];
export const UNITS: readonly Unit[] = ['reps', 'sec', 'm'];
export const TARGET_KINDS: readonly TargetKind[] = ['run', 'gym', 'cal', 'box'];

/** The app's colour. Red is the default; coach.json or the setup link can choose another. */
export type Theme = 'red' | 'purple';
export const THEMES: readonly Theme[] = ['red', 'purple'];

/** One completed set: `{ kg?, <unit>: number }`. No kg = bodyweight; in cal sessions kg is added weight. */
export interface SetRec {
  kg?: number;
  reps?: number;
  sec?: number;
  m?: number;
}

export interface ExRec {
  name: string;
  unit: Unit;
  sets: SetRec[];
  /** This exercise's own effort (1–10, halves allowed) and note, when given during the workout. */
  rpe?: number;
  notes?: string;
}

/** For Intervals, km is one rep's distance and sec the average rep time; otherwise the whole effort. */
export interface RunRec {
  type: string;
  reps?: number;
  km: number;
  sec: number;
  hr?: number;
}

export interface Session {
  v: number;
  id: string;
  kind: Kind;
  tpl: string;
  date: string;
  min: number | null;
  rpe: number | null;
  notes: string;
  ex?: ExRec[];
  run?: RunRec;
  savedAt: string;
  /** Fields the app doesn't know are kept as they are. */
  [extra: string]: unknown;
}

// coach.json

/** [name, sets, target, rest, unit?]; unit defaults to reps. */
export type ExDef = [name: string, sets: number, target: string, rest: string, unit?: Unit];

export interface Template {
  kind: 'gym' | 'cal';
  sub: string;
  ex: ExDef[];
}

export interface PlanItem {
  t: string;
  r?: string;
}

export interface RunType {
  plan: string;
  lo?: number;
  hi?: number;
  min?: number;
  easy?: boolean;
  goal?: number;
  km?: number;
}

export type GoalType = 'runBest' | 'e1rm' | 'maxReps' | 'maxSec';

export interface Goal {
  label: string;
  type: GoalType;
  run?: string;
  exercise?: string;
  goalSec?: number;
  goalKg?: number;
  goal?: number;
}

export interface Next {
  sets?: number;
  kg?: number;
  reps?: number;
  note?: string;
}

/** The athlete, from coach.json's profile: each field only when it is a positive number. */
export interface Profile {
  age?: number;
  heightCm?: number;
  weightKg?: number;
}

export interface Coach {
  msg: string;
  updated: string;
  targets: Record<TargetKind, number>;
  /** 7 days, Monday first. */
  planDefault: PlanItem[][];
  /** One-off weeks keyed by Monday. A day that isn't an array (null) falls back to planDefault. */
  plan: Record<string, (PlanItem[] | null)[]>;
  templates: Record<string, Template>;
  runTypes: Record<string, RunType>;
  goals: Goal[];
  next: Record<string, Next>;
  profile: Profile;
  /** coach.json's colour for the app, when it sets a known one. */
  theme?: Theme;
}
