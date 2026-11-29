// @ts-check

import './style.css';
import { Howl, Howler } from 'howler';
import { assetUrl, imageAssets, soundAssets } from './assets.js';
import { STEP, GROUND, START_X, RADIUS, createRun, kick, step } from './physics.js';
import { createRenderer } from './renderer.js';

/** @import { FlightPose, GamePhase, LoadedImages, Point } from './game-types.js' */
/** @typedef {Point & { time: number }} TimedPoint */
/** @typedef {{ previous: TimedPoint, samples: TimedPoint[], raw: TimedPoint, id: number }} Drag */

const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#game'));
/** @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const W = 820, H = 440;
const GROUND_LIFT = 35;
const GROUND_DOG_Y = GROUND - RADIUS - GROUND_LIFT;
const CAMERA_CENTER_TRAVEL = 400;
const CAMERA_CENTER_HEIGHT = 700;
const CHARACTER_SCALE = 1.08;
const CHARACTER_X = START_X - 111;
const CHARACTER_Y = 353;
const PLANTED_HIP = { x: 151, y: 263 };
const PLANTED_SHOE = { x: 148, y: 347 };
const KICK_HIP = { x: 169, y: 263 };
const REST_SHOE = { x: 200, y: 342 };
const KICK_LEG_LENGTH = Math.hypot(REST_SHOE.x - KICK_HIP.x, REST_SHOE.y - KICK_HIP.y);
const SHOE_GRAB_RADIUS = 60;
const TOUCH_GRAB_RADIUS_CSS_PX = 34;
const idleAnimation = imageAssets.dogIdle.animation;
const landingHopDuration = idleAnimation.count / idleAnimation.fps;
const LANDING_FLASH_SECONDS = 0.14;
// Scale around the planted foot, so the shoes stay on the ground.
/** @param {number} x @param {number} y */
const characterToWorld = (x, y) => ({
  x: CHARACTER_X + (x - 148) * CHARACTER_SCALE,
  y: CHARACTER_Y + (y - 347) * CHARACTER_SCALE,
});
/** @param {number} x @param {number} y */
const worldToCharacter = (x, y) => ({
  x: 148 + (x - CHARACTER_X) / CHARACTER_SCALE,
  y: 347 + (y - CHARACTER_Y) / CHARACTER_SCALE,
});
const restingFoot = () => characterToWorld(REST_SHOE.x, REST_SHOE.y);

/** @param {Point} point */
function visibleShoe(point) {
  const local = worldToCharacter(point.x, point.y);
  const dx = local.x - KICK_HIP.x;
  // Keep the leg below the hip, even if the pointer crosses the torso.
  const dy = Math.max(14, local.y - KICK_HIP.y);
  const scale = KICK_LEG_LENGTH / Math.hypot(dx, dy);
  return { x: KICK_HIP.x + dx * scale, y: KICK_HIP.y + dy * scale };
}
/** @type {LoadedImages} */
const images = {};
const renderer = createRenderer(canvas, images, {
  width: W,
  height: H,
  characterRig: {
    x: CHARACTER_X, y: CHARACTER_Y, scale: CHARACTER_SCALE,
    plantedHip: PLANTED_HIP, plantedShoe: PLANTED_SHOE, kickHip: KICK_HIP,
  },
});
/** @type {Record<string, Howl>} */
const sounds = {};
// Preload before Play so Howler can unlock audio on the first tap.
for (const [name, { file, volume }] of Object.entries(soundAssets)) {
  sounds[name] = new Howl({
    src: [assetUrl(file)],
    volume,
    preload: true,
    onloaderror: (_id, error) => console.warn(`Could not load ${file}`, error),
    onplayerror: (_id, error) => console.warn(`Could not play ${file}`, error),
  });
}
/** @param {number} progress */
function easeToCenter(progress) {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * (3 - 2 * t);
}
/** @type {GamePhase} */
let state = 'loading';
let run = createRun(), muted = false, paused = false;
/** @type {Drag | null} */
let drag = null;
let foot = restingFoot();
let lastTime = 0, accumulator = 0, animationTime = 0;
let camera = { x: 0, y: GROUND_LIFT }, toastUntil = 0;
/** @type {FlightPose | null} */
let previousFlightPose = null;
let landingHopAt = 0;
let best = 0;
try { best = Number(localStorage.getItem('paf-classic-best') || 0); } catch {}
/** @param {keyof typeof soundAssets} name */
function sound(name) {
  if (!muted) sounds[name].play();
}
/** @param {PointerEvent} event */
function point(event, rect = canvas.getBoundingClientRect()) {
  return { x: (event.clientX - rect.left) / rect.width * W,
    y: (event.clientY - rect.top) / rect.height * H + GROUND_LIFT, time: event.timeStamp };
}
function start() {
  previousFlightPose = null;
  run = createRun(); camera = { x: 0, y: GROUND_LIFT }; foot = restingFoot();
  drag = null; accumulator = 0; paused = false; state = 'ready';
  $('pause').textContent = 'PAUSE';
  $('start-card').classList.add('is-hidden'); $('end-card').classList.add('is-hidden');
  $('hint').textContent = 'Grab the shoe. Pull back, then swing up and right into Paf.';
  $('hint').classList.remove('is-hidden'); updateHud();
}
function finish() {
  state = 'ended'; drag = null;
  const score = Math.ceil(run.distance), record = score > best;
  if (record) {
    best = score;
    try { localStorage.setItem('paf-classic-best', String(best)); } catch {}
  }
  $('end-title').textContent = run.reason === 'wall' ? 'Ouch. A wall!' : record ? 'New distance record!' : 'Great shot!';
  $('end-score').textContent = `${score.toLocaleString()} m`;
  $('run-details').textContent = `${run.bounces} ground bounces · ${run.turkeys} turkey boosts`;
  $('best-score').textContent = `${best.toLocaleString()} m`; $('end-card').classList.remove('is-hidden');
}
function updateHud() {
  $('distance').textContent = `${Math.ceil(run.distance).toLocaleString()} m`;
  const altitude = Math.max(0, GROUND - RADIUS - run.y) / 100;
  $('altitude').textContent = `${run.flatKick ? Math.floor(altitude) : Math.ceil(altitude)} m`;
  $('speed').textContent = `${Math.ceil(run.speed)} km/h`;
}
/** @param {number} time */
function frame(time) {
  const dt = Math.min(0.1, (time - (lastTime || time)) / 1000); lastTime = time;
  if (!paused) {
    animationTime += dt;
    if (state === 'flying') {
      accumulator += dt;
      while (accumulator >= STEP && !run.ended) {
        previousFlightPose = { x: run.x, y: run.y, angle: run.angle };
        for (const event of step(run)) {
          if (event === 'ground') sound('groundBounce');
          if (event === 'rest') {
            if (!run.flatKick) sound('groundBounce');
            landingHopAt = animationTime + (run.flatKick ? 0 : LANDING_FLASH_SECONDS);
            state = 'landing';
          }
          if (event === 'turkey') { sound('turkeyBounce'); toastUntil = animationTime + 1.2; }
          if (event === 'wall') sound('wallHit');
        }
        accumulator -= STEP;
      }
      if (run.ended && state !== 'landing') finish();
      updateHud();
    }
    if (state === 'landing' && animationTime >= landingHopAt + landingHopDuration) finish();
  }
  /** @type {FlightPose} */
  let flightPose = run;
  if (state === 'flying' && previousFlightPose) {
    // Draw the dog and camera from the same interpolated pose.
    const mix = accumulator / STEP;
    flightPose = {
      x: previousFlightPose.x + (run.x - previousFlightPose.x) * mix,
      y: previousFlightPose.y + (run.y - previousFlightPose.y) * mix,
      angle: previousFlightPose.angle + (run.angle - previousFlightPose.angle) * mix,
    };
  }
  if (state === 'flying' || state === 'landing' || state === 'ended') {
    const travel = flightPose.x - START_X;
    const height = GROUND - RADIUS - flightPose.y;
    const screenX = START_X + (W / 2 - START_X) * easeToCenter(travel / CAMERA_CENTER_TRAVEL);
    const screenY = GROUND_DOG_Y + (H / 2 - GROUND_DOG_Y) * easeToCenter(height / CAMERA_CENTER_HEIGHT);
    camera.x = flightPose.x - screenX;
    camera.y = run.flatKick ? GROUND_LIFT : flightPose.y - screenY;
  }
  const shoe = visibleShoe(foot);
  const previousShoe = drag && visibleShoe(drag.previous);
  const dragTrail = previousShoe && {
    from: characterToWorld(previousShoe.x, previousShoe.y),
    to: characterToWorld(shoe.x, shoe.y),
  };
  renderer.render({ camera, flightPose, run, state, animationTime, landingHopAt, toastUntil, paused, shoe, dragTrail });
  requestAnimationFrame(frame);
}
canvas.addEventListener('pointerdown', (event) => {
  if (state !== 'ready' || paused || drag) return;
  const rect = canvas.getBoundingClientRect();
  const p = point(event, rect);
  const shoe = visibleShoe(foot);
  const grab = characterToWorld(shoe.x, shoe.y);
  const dx = p.x - grab.x, dy = p.y - grab.y;
  // Keep a minimum finger target when the whole playfield shrinks on a phone.
  const withinTouchTarget = event.pointerType === 'touch' &&
    Math.hypot(dx * rect.width / W, dy * rect.height / H) <= TOUCH_GRAB_RADIUS_CSS_PX;
  if (!withinTouchTarget && Math.hypot(dx, dy) > SHOE_GRAB_RADIUS) return;
  event.preventDefault(); canvas.setPointerCapture(event.pointerId);
  drag = { previous: p, samples: [p], raw: p, id: event.pointerId };
  $('hint').textContent = 'Swing the shoe up and right through Paf. Faster swing = more power.';
});
/** @param {PointerEvent} event */
function move(event) {
  if (!drag || drag.id !== event.pointerId || state !== 'ready' || paused) return;
  const raw = point(event);
  const previousRaw = drag.raw;
  drag.raw = raw;
  const local = worldToCharacter(raw.x, raw.y);
  const bounded = { x: Math.max(70, Math.min(310, local.x)), y: Math.max(245, Math.min(405, local.y)) };
  // Keep the existing contact path separate from the fixed-length drawing.
  const reach = Math.hypot(bounded.x - KICK_HIP.x, bounded.y - KICK_HIP.y);
  const boundedReach = Math.max(45, Math.min(115, reach));
  if (reach > 0) {
    bounded.x = KICK_HIP.x + (bounded.x - KICK_HIP.x) * boundedReach / reach;
    bounded.y = KICK_HIP.y + (bounded.y - KICK_HIP.y) * boundedReach / reach;
  }
  const p = { ...characterToWorld(bounded.x, bounded.y), time: raw.time };
  const previous = /** @type {TimedPoint} */ (drag.samples.at(-1));
  drag.previous = previous;
  foot = { x: p.x, y: p.y };
  drag.samples.push(p);
  while (drag.samples.length > 2 && p.time - drag.samples[0].time > 45) drag.samples.shift();
  const dx = p.x - previous.x, dy = p.y - previous.y, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((START_X - previous.x) * dx + (GROUND - RADIUS - previous.y) * dy) / length)) : 0;
  const contact = Math.hypot(previous.x + dx * t - START_X, previous.y + dy * t - (GROUND - RADIUS)) < 39;
  // Measure the user's actual last flick, before the visual leg is constrained.
  // A bounded shoe must not also cap launch power or average away the upswing.
  if (dx > 0 && contact && p.x >= START_X - 38 && kick(run, raw.x - previousRaw.x, raw.y - previousRaw.y, (raw.time - previousRaw.time) / 1000)) {
    state = 'flying'; drag = null; accumulator = 0; sound('kick'); $('hint').classList.add('is-hidden');
  }
}
/** @param {PointerEvent} event */
function releaseDrag(event) {
  if (drag?.id === event.pointerId) drag = null;
}
canvas.addEventListener('pointermove', move);
canvas.addEventListener('pointerup', (event) => { move(event); releaseDrag(event); });
canvas.addEventListener('pointercancel', releaseDrag);
canvas.addEventListener('lostpointercapture', releaseDrag);
$('play').addEventListener('click', start); $('retry').addEventListener('click', start); $('restart').addEventListener('click', start);
$('sound').addEventListener('click', () => {
  muted = !muted;
  Howler.mute(muted);
  $('sound').textContent = `SOUND: ${muted ? 'OFF' : 'ON'}`;
});
function togglePause() {
  if (state !== 'flying' && state !== 'ready') return;
  paused = !paused; drag = null; $('pause').textContent = paused ? 'RESUME' : 'PAUSE';
}
$('pause').addEventListener('click', togglePause);
window.addEventListener('keydown', (event) => {
  if (/** @type {Element | null} */ (event.target)?.closest('button, input, summary, textarea, select, [contenteditable]') && event.code === 'Space') return;
  if (event.key.toLowerCase() === 'r' && state !== 'loading') start();
  if (event.code === 'Space') { event.preventDefault(); togglePause(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'flying' && !paused) togglePause(); });
window.addEventListener('resize', renderer.resize);
Promise.all(Object.entries(imageAssets).map(/** @returns {Promise<void>} */ ([name, { file }]) => new Promise((resolve) => {
  const image = new Image();
  image.onload = () => { images[/** @type {keyof LoadedImages} */ (name)] = image; resolve(); };
  image.onerror = () => { $('hint').textContent = `Missing asset: ${file}`; resolve(); };
  image.src = assetUrl(file);
}))).then(() => {
  state = 'title'; /** @type {HTMLButtonElement} */ ($('play')).disabled = false; $('play').textContent = 'PLAY';
  renderer.prepare(); renderer.resize(); updateHud(); requestAnimationFrame(frame);
});
