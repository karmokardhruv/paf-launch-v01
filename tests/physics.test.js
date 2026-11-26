import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, kick, step, GROUND, RADIUS, START_X, WALL } from '../src/physics.js';

test('gesture speed sets power, direction sets angle, leftward swings do not launch', () => {
  const slow = createRun(), fast = createRun();
  assert.equal(kick(slow, -200, -100, 0.1), false);
  kick(slow, 100, -50, 0.2); kick(fast, 100, -50, 0.02);
  assert.equal(fast.angle, slow.angle);
  assert.ok(fast.speed > slow.speed * 9);
  const capped = createRun(); kick(capped, 10000, -10000, 0.001);
  assert.equal(capped.speed, 220);
});

test('a brisk desktop upswing delivers useful launch power and a sustained arc', () => {
  const run = createRun(() => 0.99);
  kick(run, 60, -60, 0.01);
  assert.ok(run.speed >= 160 && run.speed <= 220);
  let peak = 0;
  for (let i = 0; i < 600 && !run.ended; i++) {
    step(run);
    peak = Math.max(peak, (GROUND - RADIUS - run.y) / 100);
  }
  assert.ok(peak > 40, `Peak altitude was only ${peak} m`);
  assert.ok(run.distance > 100);
});

test('very light flat taps still rebound without gaining excessive distance', () => {
  for (const seconds of [0.23, 0.7, 6]) {
    const run = createRun(() => 0.99);
    assert.equal(kick(run, 32, 0, seconds), true);
    assert.equal(run.angle, 0);
    let peak = 0;
    while (run.flying && run.time < 0.4) {
      step(run);
      peak = Math.max(peak, GROUND - RADIUS - run.y);
    }
    assert.ok(peak >= 4.8 && peak < 10);
    assert.ok(run.distance < 0.5);
    assert.equal(run.y, GROUND - RADIUS);
    assert.equal(run.bounces, 1);
    assert.equal(run.reason, 'rest');
  }
});

test('flat kicks skim forward and lose speed over spaced ground contacts', () => {
  for (const [power, firstContact, score] of [[54, 14, 25], [71, 19, 35]]) {
    const run = createRun(() => 0.99);
    kick(run, power, 0, 0.02);
    const contacts = [];
    while (run.flying && run.time < 2) {
      const events = step(run);
      assert.ok(GROUND - RADIUS - run.y <= 22);
      if (events.includes('ground')) contacts.push({ time: run.time, distance: run.distance, speed: run.speed });
    }
    assert.equal(run.reason, 'rest');
    assert.ok(Math.abs(contacts[0].distance - firstContact) < 1);
    assert.ok(Math.abs(run.distance - score) < 1);
    assert.ok(contacts.length >= 4 && contacts.length <= 6);
    for (let i = 1; i < contacts.length; i++) {
      assert.ok(contacts[i].time - contacts[i - 1].time >= 0.14);
      assert.ok(contacts[i].distance > contacts[i - 1].distance);
      assert.ok(contacts[i].speed < contacts[i - 1].speed);
    }
  }
});

test('a medium arc lands sooner and travels farther at a comparable peak', () => {
  const run = createRun(() => 0.99);
  const launchAngle = 25 * Math.PI / 180;
  kick(run, 38 * Math.cos(launchAngle), -38 * Math.sin(launchAngle), 0.02);
  let peak = 0;
  while (!run.bounces && run.flying && run.time < 7) {
    step(run);
    peak = Math.max(peak, (GROUND - RADIUS - run.y) / 100);
  }
  assert.equal(run.bounces, 1);
  assert.ok(run.time < 5.5);
  assert.ok(peak > 10 && peak < 12);
  assert.ok(run.distance > 80);
});

test('airborne run eventually returns, bounces, and finishes without an artificial timer', () => {
  const run = createRun(() => 0.99); kick(run, 400, -250, 0.02);
  let maximumHeight = 0;
  for (let i = 0; i < 30000 && !run.ended; i++) {
    step(run); maximumHeight = Math.max(maximumHeight, GROUND - run.y);
  }
  assert.ok(maximumHeight > 100);
  assert.ok(run.bounces > 1);
  assert.equal(run.reason, 'rest');
  assert.ok(run.distance > 0);
  assert.equal(run.speed, 0);
  assert.equal(run.y, GROUND - RADIUS);
});

test('fast movement cannot tunnel through a turkey and a boost applies only once', () => {
  const run = createRun(() => 0.99);
  Object.assign(run, { x: 300, y: GROUND - RADIUS - 5, speed: 200, angle: 2, flying: true });
  run.objects.push({ x: 400, type: 'turkey', hit: false });
  assert.ok(step(run).includes('turkey'));
  assert.ok(run.speed > 400);
  assert.ok(run.angle < 0);
  step(run); assert.equal(run.turkeys, 1);
});

test('a chicken hit turns a flat kick into a normal airborne boost', () => {
  const run = createRun(() => 0.99);
  kick(run, 54, 0, 0.02);
  run.objects.push({ x: run.x + 600, type: 'turkey', hit: false });
  while (!run.turkeys && run.time < 0.42) step(run);
  assert.equal(run.turkeys, 1);
  assert.equal(run.bounces, 0);
  assert.equal(run.flatKick, null);
  for (let i = 0; i < 6; i++) step(run);
  assert.ok(GROUND - RADIUS - run.y > 100);
});

test('a wall ends the run on contact rather than throwing the dog backward', () => {
  const run = createRun(() => 0.99);
  Object.assign(run, { x: 300, y: GROUND - 50, speed: 200, angle: 0, flying: true });
  run.objects.push({ x: 400, type: 'wall', hit: false });
  assert.ok(step(run).includes('wall'));
  assert.equal(run.ended, true); assert.equal(run.reason, 'wall');
  assert.equal(run.x, 400 - WALL.width / 2 - RADIUS); assert.equal(run.speed, 0);
});

test('every run starts with a chicken between 30 and 44 meters', () => {
  for (const roll of [0, 0.5, 0.999999]) {
    const run = createRun(() => roll);
    assert.equal(run.objects.length, 1);
    assert.equal(run.objects[0].type, 'turkey');
    assert.equal(run.objects[0].x - START_X, 3000 + roll * 1400);
  }

  const run = createRun(() => 0);
  kick(run, 75, 0, 0.02);
  while (run.flying && !run.turkeys && run.time < 2) step(run);
  assert.equal(run.turkeys, 1, 'A long enough flat kick should reach the first chicken');
});

test('wall slots start well past the first chicken and leave space around walls', () => {
  const run = createRun(() => 0);
  const firstChicken = run.objects[0];
  Object.assign(run, { x: firstChicken.x + 8000, y: -1000, flying: true });
  step(run);
  const firstWall = run.objects.find((object) => object.type === 'wall');
  assert.equal(firstWall.x - firstChicken.x, 8200);

  run.x = firstWall.x + 8000;
  step(run);
  const nextWall = run.objects.find((object) => object.type === 'wall' && object.x > firstWall.x);
  assert.equal(nextWall.x - firstWall.x, 8200);
  assert.ok(run.objects.every((object) => object.type === 'wall' || Math.abs(object.x - nextWall.x) >= 400));
});

test('terrain continues beyond the old 4100 pixel cutoff and discards passed objects', () => {
  const run = createRun(() => 0.4);
  Object.assign(run, { x: 100000, y: -1000, speed: 50, angle: 0, flying: true });
  step(run);
  assert.equal(run.ended, false);
  assert.ok(run.objects.some((object) => object.x > run.x));
  assert.ok(run.objects.every((object) => object.x > run.x - 900));
});
