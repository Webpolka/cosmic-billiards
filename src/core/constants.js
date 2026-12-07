/**
 * Shared simulation constants.
 * Every subsystem imports these, so physics, prediction and rendering
 * can never disagree about scale or timestep.
 */

/** Ball radius in world units. */
export const BALL_RADIUS = 12;

/** Ball mass in kilograms (arbitrary but consistent). */
export const BALL_MASS = 1;

/** Fixed physics timestep (seconds). Rendering frame rate never affects this. */
export const FIXED_DT = 1 / 120;

/** Hard cap on adaptive substeps per fixed step. */
export const MAX_SUBSTEPS = 32;

/** Maximum distance a ball may travel per substep, as a fraction of its radius. */
export const SUBSTEP_TRAVEL_RATIO = 0.35;

/** Normal restitution between two balls. */
export const BALL_RESTITUTION = 0.96;

/** Normal restitution against cushions / obstacles. */
export const WALL_RESTITUTION = 0.82;

/** Tangential friction applied on cushion contacts. */
export const WALL_TANGENT_FRICTION = 0.06;

/** Velocity-proportional damping (1/s). */
export const ROLLING_DAMPING = 1.05;

/** Constant rolling deceleration (world units / s^2). */
export const ROLLING_DECELERATION = 34;

/** Below this speed a ball is considered stopped. */
export const REST_SPEED = 6.5;

/** Cue ball speed for a minimal tap. */
export const MIN_SHOT_SPEED = 250;

/** Cue ball speed for a fully charged shot. Twice the original 2150 so a full charge breaks like a real power shot. */
export const MAX_SHOT_SPEED = 4300;

/** Pull distance (world units) that maps to 100% charge. */
export const MAX_PULL_DISTANCE = 230;

/** Fraction of the stored pull below which the shot is cancelled. */
export const CANCEL_PULL_FRACTION = 0.12;
