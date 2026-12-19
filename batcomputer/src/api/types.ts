// API types, generated from the Kinetic backend's OpenAPI schema (`npm run gen:api` reads
// ../mobile/src/api/openapi.json). Do not hand-edit shapes here: Batcomputer and Kinetic talk to
// the same backend, so both take their types from the same schema.

import type { components } from './schema';

type S = components['schemas'];

export type Athlete = S['AthleteOut'];
export type AuthResult = S['AuthOut'];
export type Session = S['Session'];
export type ReadinessSummary = S['ReadinessSummary'];
export type Routine = S['RoutineOut'];
export type RoutineItem = S['RoutineItemOut'];
export type RoutineCheck = S['RoutineCheckIn'];
export type ProfileInput = S['AthleteUpdate'];
export type NutritionDay = S['NutritionDayOut'];

// --- Batcomputer's own data -------------------------------------------------------
export type CommandDay = S['CommandDayOut'];
export type CommandBlock = S['CommandBlockOut'];
export type CommandBlockInput = S['CommandBlockIn'];
export type BlockKind = CommandBlock['kind'];
export type BlockStatus = CommandBlock['status'];
export type FixedBlock = S['FixedBlockOut'];
export type FixedBlockInput = S['FixedBlockIn'];
export type Rule = S['RuleOut'];
export type RuleInput = S['RuleIn'];
export type Debrief = S['DebriefOut'];
export type DebriefInput = S['DebriefIn'];
export type CommandHistory = S['CommandHistoryOut'];
