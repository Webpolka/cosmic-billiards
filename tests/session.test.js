import test from 'node:test';
import assert from 'node:assert/strict';

import { LEVELS } from '../src/game/levels.js';
import { GameSession } from '../src/game/session.js';
import { CANCEL_PULL_FRACTION, FIXED_DT, MAX_PULL_DISTANCE, MAX_SHOT_SPEED } from '../src/core/constants.js';

const LEVEL = LEVELS[0];

function newSession(events = []) {
  const session = new GameSession(LEVEL, { onEvent: (event) => events.push(event) });
  return { session, events };
}

function advance(session, seconds) {
  const steps = Math.ceil(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) session.update(FIXED_DT);
}

test('a new session starts ready to aim with a full timer', () => {
  const { session } = newSession();
  assert.equal(session.state, 'aiming');
  assert.equal(session.shots, 0);
  assert.equal(session.timeLeft, LEVEL.time);
  assert.equal(session.remainingBalls.length, LEVEL.balls.length);
  assert.equal(session.power, 0);
});

test('moving the mouse changes the aim direction', () => {
  const { session } = newSession();
  session.setAim({ x: session.cue.x + 100, y: session.cue.y });
  assert.ok(Math.abs(session.aimDir.x - 1) < 1e-9);
  session.setAim({ x: session.cue.x, y: session.cue.y + 100 });
  assert.ok(Math.abs(session.aimDir.y - 1) < 1e-9);
  assert.ok(session.guide, 'the guide must be produced while aiming');
});

test('charging maps pull distance to power and cancels without a shot', () => {
  const { session, events } = newSession();
  const anchor = { x: session.cue.x + 100, y: session.cue.y };
  session.setAim(anchor);
  assert.ok(session.beginCharge(anchor));
  assert.equal(session.state, 'charging');

  session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE * 0.5, y: anchor.y });
  assert.ok(Math.abs(session.power - 0.5) < 1e-6, `power was ${session.power}`);

  // Returning the mouse to the anchor removes the charge.
  session.updateCharge({ x: anchor.x, y: anchor.y });
  assert.equal(session.power, 0);
  session.releaseCharge();
  assert.equal(session.state, 'aiming');
  assert.equal(session.shots, 0);
  assert.ok(events.some((e) => e.type === 'charge-cancelled'));
});

test('a tiny pull below the cancel threshold never fires', () => {
  const { session } = newSession();
  const anchor = { x: session.cue.x + 60, y: session.cue.y };
  session.setAim(anchor);
  session.beginCharge(anchor);
  session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE * (CANCEL_PULL_FRACTION * 0.5), y: anchor.y });
  session.releaseCharge();
  assert.equal(session.shots, 0);
  assert.equal(session.state, 'aiming');
});

test('releasing a charged shot fires the cue ball', () => {
  const { session, events } = newSession();
  const anchor = { x: session.cue.x + 120, y: session.cue.y };
  session.setAim(anchor);
  session.beginCharge(anchor);
  session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE, y: anchor.y });
  session.releaseCharge();

  assert.equal(session.shots, 1);
  assert.equal(session.state, 'rolling');
  assert.ok(session.cue.speed > 1500, `cue speed was ${session.cue.speed}`);
  assert.equal(session.guide, null, 'the guide must vanish after the shot');
  assert.ok(events.some((e) => e.type === 'shot'));
});

test('a full charge is meaningfully stronger than a quarter charge', () => {
  const speeds = [0.25, 0.5, 0.75, 1].map((power) => {
    const { session } = newSession();
    const anchor = { x: session.cue.x + 100, y: session.cue.y };
    session.setAim(anchor);
    session.beginCharge(anchor);
    session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE * power, y: anchor.y });
    session.releaseCharge();
    return session.cue.speed;
  });

  for (let i = 1; i < speeds.length; i++) {
    assert.ok(speeds[i] > speeds[i - 1], `speed must grow with charge: ${speeds.join(', ')}`);
  }
  assert.ok(speeds[3] > speeds[0] * 2.5, 'a full shot must be much stronger than a quarter shot');
});

test('a new shot is impossible while balls are moving', () => {
  const { session } = newSession();
  const anchor = { x: session.cue.x + 120, y: session.cue.y };
  session.setAim(anchor);
  session.beginCharge(anchor);
  session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE, y: anchor.y });
  session.releaseCharge();

  assert.equal(session.state, 'rolling');
  assert.equal(session.beginCharge(anchor), false);
  assert.equal(session.state, 'rolling');
});

test('aiming is restored once every ball has stopped', () => {
  const { session } = newSession();
  const anchor = { x: session.cue.x + 120, y: session.cue.y };
  session.setAim(anchor);
  session.beginCharge(anchor);
  session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE * 0.5, y: anchor.y });
  session.releaseCharge();

  advance(session, 12);
  assert.equal(session.state, 'aiming');
  assert.ok(session.world.allStopped());
  assert.ok(session.guide, 'the guide is back after the balls settle');
});

test('the timer runs while playing and freezes on pause', () => {
  const { session } = newSession();
  advance(session, 1);
  const afterOneSecond = session.timeLeft;
  assert.ok(afterOneSecond < LEVEL.time - 0.9, `timer barely moved: ${afterOneSecond}`);

  session.pause();
  assert.equal(session.state, 'paused');
  advance(session, 2);
  assert.equal(session.timeLeft, afterOneSecond, 'the timer must not move while paused');

  session.resume();
  advance(session, 1);
  assert.ok(session.timeLeft < afterOneSecond, 'the timer must resume');
});

test('the pause state restores the previous phase', () => {
  const { session } = newSession();
  const anchor = { x: session.cue.x + 120, y: session.cue.y };
  session.setAim(anchor);
  session.beginCharge(anchor);
  session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE, y: anchor.y });
  session.releaseCharge();
  assert.equal(session.state, 'rolling');

  session.pause();
  assert.equal(session.state, 'paused');
  const frozen = session.timeLeft;
  advance(session, 1);
  assert.equal(session.timeLeft, frozen);
  session.resume();
  assert.equal(session.state, 'rolling');
});

test('clearing the table wins the level and awards stars by threshold', () => {
  const { session, events } = newSession();
  for (const ball of session.objectBalls) {
    ball.state = 'pocketed';
    ball.sinkT = 1;
  }
  session.timeLeft = (LEVEL.starThresholds[0] + LEVEL.time) / 2;
  session.update(FIXED_DT);

  assert.equal(session.state, 'won');
  assert.equal(session.result.won, true);
  assert.equal(session.stars, 3);
  assert.ok(events.some((e) => e.type === 'win'));

  const second = newSession().session;
  for (const ball of second.objectBalls) {
    ball.state = 'pocketed';
    ball.sinkT = 1;
  }
  second.timeLeft = (LEVEL.starThresholds[1] + LEVEL.starThresholds[0]) / 2;
  second.update(FIXED_DT);
  assert.equal(second.stars, 2);

  const third = newSession().session;
  for (const ball of third.objectBalls) {
    ball.state = 'pocketed';
    ball.sinkT = 1;
  }
  third.timeLeft = 1;
  third.update(FIXED_DT);
  assert.equal(third.stars, 1);
});

test('running out of time loses the level', () => {
  const { session, events } = newSession();
  session.timeLeft = 0.001;
  session.update(0.05);
  assert.equal(session.state, 'lost');
  assert.equal(session.result.won, false);
  assert.equal(session.stars, 0);
  assert.ok(events.some((e) => e.type === 'lose'));
});

test('a potted cue ball returns to the table', () => {
  const { session, events } = newSession();
  session.cue.state = 'pocketed';
  session.cue.sinkT = 1;
  session.update(FIXED_DT);

  assert.equal(session.cue.state, 'active');
  assert.ok(session.isFreeSpot(session.cue, session.cue), 'the cue ball must land on a legal spot');
  assert.ok(events.some((e) => e.type === 'cue-respawn'));
});

test('an inactive session ignores further updates', () => {
  const { session } = newSession();
  session.finish(false);
  const frozen = session.timeLeft;
  session.update(0.5);
  assert.equal(session.timeLeft, frozen);
});

test('object balls can be potted through the real shot pipeline', () => {
  // Every ball is lined up with its nearest pocket from a clear spot and
  // struck through the same charge/release path the mouse uses.
  const template = new GameSession(LEVEL, {});
  const pockets = template.table.pockets;
  let potted = 0;
  let attempted = 0;

  for (const definition of LEVEL.balls) {
    const probe = new GameSession(LEVEL, {});
    const target = probe.objectBalls.find((b) => b.number === definition.number);
    for (const other of probe.objectBalls) {
      if (other !== target) {
        other.state = 'pocketed';
        other.sinkT = 1;
      }
    }

    let best = null;
    for (const pocket of pockets) {
      const d = Math.hypot(pocket.x - target.x, pocket.y - target.y);
      if (!best || d < best.d) best = { pocket, d };
    }
    const dx = target.x - best.pocket.x;
    const dy = target.y - best.pocket.y;
    const len = Math.hypot(dx, dy);
    const cueSpot = { x: target.x + (dx / len) * 110, y: target.y + (dy / len) * 110 };
    if (!probe.isFreeSpot(cueSpot, probe.cue)) continue;
    attempted += 1;

    probe.cue.x = cueSpot.x;
    probe.cue.y = cueSpot.y;
    probe.cue.stop();

    probe.setAim({ x: target.x, y: target.y });
    probe.beginCharge({ x: target.x, y: target.y });
    const aimX = target.x - cueSpot.x;
    const aimY = target.y - cueSpot.y;
    const aimLen = Math.hypot(aimX, aimY);
    probe.updateCharge({
      x: target.x - (aimX / aimLen) * MAX_PULL_DISTANCE * 0.85,
      y: target.y - (aimY / aimLen) * MAX_PULL_DISTANCE * 0.85,
    });
    probe.releaseCharge();
    assert.equal(probe.state, 'rolling', 'the probe shot must actually fire');

    advance(probe, 10);
    if (target.state === 'pocketed') potted += 1;
  }

  assert.ok(attempted >= 8, `only ${attempted} balls had a clear straight line`);
  assert.ok(potted >= attempted * 0.7, `only ${potted}/${attempted} balls were potted`);
});

test('a full charge fires at twice the previous top speed, a tap stays gentle', () => {
  const fire = (power) => {
    const { session } = newSession();
    const anchor = { x: session.cue.x + 100, y: session.cue.y };
    session.setAim(anchor);
    session.beginCharge(anchor);
    session.updateCharge({ x: anchor.x - MAX_PULL_DISTANCE * power, y: anchor.y });
    session.releaseCharge();
    return session.cue.speed;
  };

  const full = fire(1);
  assert.ok(Math.abs(full - MAX_SHOT_SPEED) < 1e-6, `a full charge must reach ${MAX_SHOT_SPEED}, got ${full}`);
  assert.equal(MAX_SHOT_SPEED, 4300, 'the top speed is twice the original 2150');

  const tap = fire(0.15);
  assert.ok(tap > 200 && tap < 1100, `a light tap must stay gentle, got ${tap}`);
  assert.ok(tap < full * 0.3, 'light shots must stay far below full power');

  // The whole pull range still resolves into distinct speeds.
  const speeds = [0.1, 0.25, 0.5, 0.75, 1].map(fire);
  for (let i = 1; i < speeds.length; i++) {
    assert.ok(speeds[i] > speeds[i - 1], `speed must grow with charge: ${speeds.join(', ')}`);
  }
});
