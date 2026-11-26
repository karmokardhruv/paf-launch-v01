// A fixed 50 Hz simulation keeps the Flash game's timing on every display.
export const STEP = 1 / 50;
export const GROUND = 350;
export const START_X = 327;
export const RADIUS = 19;
export const WALL = Object.freeze({ width: 74, height: 149 });
export const CHICKEN = Object.freeze({ width: 90, height: 98 });
export const DEFAULT_TUNING = Object.freeze({
  launchPower: 1,
  flightCurve: 1,
  groundBounce: 65,
});
const radians = (angle) => angle * Math.PI / 180;
const FLAT_KICK_MAX_ANGLE = 5;
const FLAT_KICK_STOP_SPEED = 3.5;
const FLAT_KICK_TRAVEL = 1.35;
const CHICKEN_SEGMENT_LENGTH = 1360;
const CHICKEN_MIN_OFFSET = 680;
const CHICKEN_OFFSET_RANGE = 600;
const WALL_CLEARANCE = 400;
const wallGap = (random) => 8200 + random() * 8200;

function arcStrength(speed, angle) {
  const lift = -Math.sin(radians(angle)) * speed;
  return Math.max(0, Math.min(1, (lift - 3) / 15));
}

export function createRun(random = Math.random) {
  const firstChickenX = START_X + 3000 + random() * 1400;
  return { x: START_X, y: GROUND - RADIUS, speed: 0, angle: 0, distance: 0,
    time: 0, arcStrength: 0, bounces: 0, turkeys: 0, flying: false, ended: false,
    reason: '', cooldown: 0, impact: 0, flatKick: null,
    objects: [{ x: firstChickenX, type: 'turkey', hit: false }],
    nextChickenSegment: firstChickenX + CHICKEN_MIN_OFFSET,
    nextWallX: firstChickenX + wallGap(random), random };
}

function populateObstacles(run) {
  const ahead = run.x + 1800;
  const previousCount = run.objects.length;
  // Schedule any nearby walls first so chickens can leave room around them.
  const wallLookahead = ahead + CHICKEN_MIN_OFFSET + CHICKEN_OFFSET_RANGE + WALL_CLEARANCE;
  while (run.nextWallX < wallLookahead) {
    // Leave some slots empty to keep walls occasional despite their wider spacing.
    if (run.random() < 0.55) run.objects.push({ x: run.nextWallX, type: 'wall', hit: false });
    run.nextWallX += wallGap(run.random);
  }
  while (run.nextChickenSegment < ahead) {
    if (run.random() < 0.64) {
      const x = run.nextChickenSegment + CHICKEN_MIN_OFFSET + run.random() * CHICKEN_OFFSET_RANGE;
      if (!run.objects.some((object) => object.type === 'wall' && Math.abs(x - object.x) < WALL_CLEARANCE)) {
        run.objects.push({ x, type: 'turkey', hit: false });
      }
    }
    run.nextChickenSegment += CHICKEN_SEGMENT_LENGTH;
  }
  if (run.objects.length !== previousCount) run.objects.sort((a, b) => a.x - b.x);
}

export function kick(run, dx, dy, seconds, tuning = DEFAULT_TUNING) {
  if (dx <= 0 || run.flying || run.ended) return false;
  const frameDistance = Math.hypot(dx, dy) * STEP / Math.max(0.004, seconds);
  // Desktop pointer events distribute a flick over many small movements.
  // Calibrate that velocity to the original's useful launch range (up to 220),
  // rather than dividing it again and producing mostly powerless kicks.
  run.speed = Math.min(220, frameDistance * tuning.launchPower);
  if (run.speed <= 0) return false;
  run.angle = dy < 0 ? -Math.atan2(-dy, dx) * 180 / Math.PI : 0;
  if (Math.abs(run.angle) <= FLAT_KICK_MAX_ANGLE) {
    run.flatKick = { elapsed: 0, duration: Math.min(21, 7 + Math.round(run.speed / 2)),
      height: Math.min(9, run.speed * 0.16) };
  } else {
    run.arcStrength = arcStrength(run.speed, run.angle);
  }
  run.flying = true;
  return true;
}

export function step(run, tuning = DEFAULT_TUNING) {
  if (!run.flying || run.ended) return [];
  const events = [];
  run.time += STEP;
  run.cooldown = Math.max(0, run.cooldown - STEP);
  run.impact = Math.max(0, run.impact - STEP);
  const oldX = run.x, oldY = run.y;
  let dx;
  if (run.flatKick) {
    const skim = run.flatKick;
    // Shallow skips carry forward speed even when the arc is too low to read as flight.
    const progress = ++skim.elapsed / skim.duration;
    run.speed *= 0.995;
    dx = run.speed * FLAT_KICK_TRAVEL;
    run.y = GROUND - RADIUS - skim.height * 4 * progress * (1 - progress);
  } else {
    // Run lofted arcs faster without adding lift.
    const pace = 1 + 0.38 * run.arcStrength;
    const forwardTravel = 1 + 0.15 * run.arcStrength;
    run.speed *= Math.pow(run.angle > 0 ? 1.003 : 0.995, pace);
    dx = Math.cos(radians(run.angle)) * run.speed * pace * forwardTravel;
    run.y += Math.sin(radians(run.angle)) * run.speed * pace;
    if (run.angle < 50) run.angle += 4 * tuning.flightCurve * pace / Math.max(run.speed, 0.001);
  }
  run.x += dx;
  run.distance += dx / 100;
  populateObstacles(run);
  // Sweep each movement segment to avoid tunnelling through obstacles at speed.
  for (const object of run.objects) {
    if (object.hit || run.cooldown > 0) continue;
    const t = Math.max(0, Math.min(1, (object.x - oldX) / Math.max(dx, 0.001)));
    const y = oldY + (run.y - oldY) * t;
    const obstacle = object.type === 'wall' ? WALL : CHICKEN;
    const halfWidth = obstacle.width / 2 + (object.type === 'wall' ? RADIUS : 0);
    const near = Math.abs(oldX + dx * t - object.x) < halfWidth;
    const top = GROUND - obstacle.height;
    if (!near || y + RADIUS < top || y - RADIUS > GROUND) continue;
    object.hit = true;
    if (object.type === 'wall') {
      run.x = object.x - halfWidth;
      run.distance = (run.x - START_X) / 100;
      run.y = Math.max(top, Math.min(GROUND - RADIUS, y));
      run.ended = true; run.reason = 'wall'; events.push('wall'); break;
    }
    run.speed = run.speed * 2 + 10;
    run.angle = -45 + Math.abs(run.angle / 5);
    run.arcStrength = arcStrength(run.speed, run.angle);
    run.flatKick = null;
    run.y = Math.min(run.y, GROUND - RADIUS - 1);
    run.turkeys++; run.cooldown = 1; run.impact = 0; events.push('turkey');
  }
  if (!run.ended && run.flatKick && run.flatKick.elapsed === run.flatKick.duration) {
    const reboundSpeed = run.speed * tuning.groundBounce / 100;
    if (run.bounces > 0 && reboundSpeed < FLAT_KICK_STOP_SPEED) {
      run.ended = true; run.reason = 'rest'; events.push('rest');
    } else {
      run.flatKick = { elapsed: 0, duration: Math.min(14, 7 + Math.round(reboundSpeed / 5)),
        height: Math.min(22, 5 + reboundSpeed * 0.45) };
      run.speed = reboundSpeed;
      run.bounces++; run.impact = 0.06; events.push('ground');
    }
  } else if (!run.ended && !run.flatKick && run.y + RADIUS >= GROUND && run.angle > 0) {
    run.y = GROUND - RADIUS;
    if (run.speed < 2) {
      run.ended = true; run.reason = 'rest'; events.push('rest');
    } else {
      run.speed *= tuning.groundBounce / 100; run.angle *= -0.7;
      run.arcStrength = arcStrength(run.speed, run.angle);
      run.bounces++; run.impact = 0.15; events.push('ground');
    }
  }
  run.objects = run.objects.filter((object) => object.x > run.x - 900);
  if (run.ended) { run.speed = 0; run.flying = false; }
  return events;
}
