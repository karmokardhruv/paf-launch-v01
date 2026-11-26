import './style.css';
import { STEP, GROUND, START_X, RADIUS, WALL, CHICKEN, createRun, kick, step } from './physics.js';

const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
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
const KICK_LEG_ART_SCALE = 1.05;
const DOG_WIDTH = 142.5;
const DOG_HEIGHT = 134.9;
const IDLE_FRAME_COUNT = 16;
const IDLE_FRAME_RATE = 30;
const LANDING_FLASH_SECONDS = 0.14;
const WALL_RENDER_HEIGHT = WALL.height + 8;
const CLOUD_START_METERS = 20;
const CLOUD_EDGE_CAMERA_Y = GROUND - RADIUS - CLOUD_START_METERS * 100 - H / 2;
// Scale around the planted foot, so the shoes stay on the ground.
const characterToWorld = (x, y) => ({
  x: CHARACTER_X + (x - 148) * CHARACTER_SCALE,
  y: CHARACTER_Y + (y - 347) * CHARACTER_SCALE,
});
const worldToCharacter = (x, y) => ({
  x: 148 + (x - CHARACTER_X) / CHARACTER_SCALE,
  y: 347 + (y - CHARACTER_Y) / CHARACTER_SCALE,
});
const restingFoot = () => characterToWorld(REST_SHOE.x, REST_SHOE.y);

function visibleShoe(point) {
  const local = worldToCharacter(point.x, point.y);
  const dx = local.x - KICK_HIP.x;
  // Keep the leg below the hip, even if the pointer crosses the torso.
  const dy = Math.max(14, local.y - KICK_HIP.y);
  const scale = KICK_LEG_LENGTH / Math.hypot(dx, dy);
  return { x: KICK_HIP.x + dx * scale, y: KICK_HIP.y + dy * scale };
}
const path = `${import.meta.env?.BASE_URL ?? '/'}reference-assets/res/raw/`;
const images = {}, sounds = {};
let terrain = null;
let wallSprite = null;
// Separate transparent cloud sprites in the APK's atlas, in native pixels.
const cloudRects = [[121,22,56,25], [402,43,46,23], [55,92,39,23],
  [243,103,47,23], [409,175,34,18], [34,201,66,30], [225,210,45,23]];
const wrap = (value, period) => ((value % period) + period) % period;
function easeToCenter(progress) {
  const t = Math.max(0, Math.min(1, progress));
  return t * t * (3 - 2 * t);
}
const noise = (x, y, seed) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 73.9) * 43758.5453;
  return value - Math.floor(value);
};
let state = 'loading', run = createRun(), muted = false, paused = false, drag = null;
let foot = restingFoot();
let lastTime = 0, accumulator = 0, animationTime = 0;
let camera = { x: 0, y: GROUND_LIFT }, toastUntil = 0;
let previousFlightPose = null;
let landingHopAt = 0;
let best = 0;
try { best = Number(localStorage.getItem('paf-classic-best') || 0); } catch {}
const names = ['background_loop', 'clouds', 'anim_dog_flying_normal', 'anim_waiting_normal_1',
  'dog_bouncing_normal', 'dog_hitting_normal', 'object_chicken', 'object_wall',
  'character_body_central', 'character_left_leg', 'character_right_leg'];

function sound(name, volume = 0.5) {
  if (muted || !sounds[name]) return;
  const audio = sounds[name].cloneNode(); audio.volume = volume; audio.play().catch(() => {});
}
function resize() {
  const rect = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
function point(event) {
  const rect = canvas.getBoundingClientRect();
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
function sprite(name, cols, rows, frame, count, x, y, width, height, angle = 0) {
  const image = images[name]; if (!image) return;
  const index = Math.floor(frame) % count, sw = image.width / cols, sh = image.height / rows;
  // Fit the native animation cell into the requested box with one uniform scale.
  const scale = Math.min(width / sw, height / sh);
  const dw = sw * scale, dh = sh * scale;
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.drawImage(image, (index % cols) * sw, Math.floor(index / cols) * sh, sw, sh,
    -dw / 2, -dh / 2, dw, dh); ctx.restore();
}
function prepareTerrain() {
  const image = images.background_loop;
  if (!image) return;
  terrain = document.createElement('canvas');
  terrain.width = image.width; terrain.height = image.height - 190;
  const layer = terrain.getContext('2d');
  layer.drawImage(image, 0, 190, image.width, terrain.height, 0, 0, image.width, terrain.height);
  const pixels = layer.getImageData(0, 0, terrain.width, terrain.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const r = pixels.data[i], g = pixels.data[i + 1], b = pixels.data[i + 2];
    // Remove only the blue sky surrounding the green trees and wooden fence.
    if (b > r + 35 && g > r + 20 && b > g + 8) pixels.data[i + 3] = 0;
  }
  layer.putImageData(pixels, 0, 0);
}
function prepareWall() {
  const image = images.object_wall;
  if (!image) return;
  const width = 61;
  const upperRows = 97, baseRows = 26;
  const verticalScale = 2;
  const seam = Math.round(WALL.height * upperRows / (upperRows + baseRows) * verticalScale);
  wallSprite = document.createElement('canvas');
  wallSprite.width = width;
  wallSprite.height = WALL_RENDER_HEIGHT * verticalScale;
  const layer = wallSprite.getContext('2d');
  // Join the sections on a whole pixel before drawing the wall at fractional camera positions.
  layer.drawImage(image, 0, 3, width, upperRows, 0, 0, width, seam);
  layer.drawImage(image, 0, 3 + upperRows, width, baseRows, 0, seam, width, wallSprite.height - seam);
}
function drawClouds() {
  if (!images.clouds || camera.y >= CLOUD_EDGE_CAMERA_Y) return;
  for (let layer = 0; layer < 3; layer++) {
    const depth = [0.08, 0.19, 0.34][layer];
    const cellW = [260, 330, 410][layer], cellH = [170, 220, 280][layer];
    const offsetX = camera.x * depth + animationTime * (2 + layer * 1.5);
    const offsetY = (camera.y - CLOUD_EDGE_CAMERA_Y) * depth;
    const left = Math.floor(offsetX / cellW), top = Math.floor(offsetY / cellH);
    const lastRow = Math.min(-1, top + Math.ceil(H / cellH) + 1);
    for (let row = top - 1; row <= lastRow; row++) {
      for (let col = left - 1; col <= left + Math.ceil(W / cellW) + 1; col++) {
        if (noise(col, row, layer + 2) < 0.28) continue;
        const rect = cloudRects[Math.floor(noise(col, row, layer + 9) * cloudRects.length)];
        const scale = [0.65, 1.05, 1.55][layer] * (0.8 + noise(col, row, 22) * 0.5);
        const width = rect[2] * scale, height = rect[3] * scale;
        const x = col * cellW + noise(col, row, 4) * (cellW - 80) - offsetX;
        const verticalJitter = noise(col, row, 8);
        // Stagger the lowest clouds just above the edge of the cloud field.
        const cloudY = row === -1 ? -height - verticalJitter * 18
          : row * cellH + verticalJitter * (cellH - 50);
        const y = cloudY - offsetY;
        if (x + width <= 0 || x >= W || y + height <= 0 || y >= H) continue;
        ctx.drawImage(images.clouds, ...rect, x, y, width, height);
      }
    }
  }
}
function background() {
  const altitude = Math.min(1, Math.max(0, -camera.y / 12000));
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, `hsl(203 78% ${68 - altitude * 15}%)`);
  sky.addColorStop(1, `hsl(195 88% ${82 - altitude * 10}%)`);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  drawClouds();
  const verticalScale = 1.32;
  const top = GROUND - camera.y - 57 - 128 * verticalScale;
  if (terrain && top < H) {
    // Frame the lawn around the middle trees and mailbox at launch.
    const width = terrain.width * 1.69;
    const height = terrain.height * verticalScale;
    const offset = -wrap(camera.x + 459, width);
    const scaleX = canvas.width / W;
    const scaleY = canvas.height / H;
    const topPixel = Math.round(top * scaleY);
    const bottomPixel = Math.round((top + height) * scaleY);
    // Round each shared boundary once in backing-store pixels so fractional
    // camera positions cannot leave the sky showing between adjacent tiles.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let x = offset - width; x < W; x += width) {
      const left = Math.round(x * scaleX);
      const right = Math.round((x + width) * scaleX);
      ctx.drawImage(terrain, left, topPixel, right - left, bottomPixel - topPixel);
      if (bottomPixel < canvas.height) {
        ctx.drawImage(terrain, 0, terrain.height - 1, terrain.width, 1,
          left, bottomPixel, right - left, canvas.height - bottomPixel);
      }
    }
    ctx.restore();
  }
}
function drawLeg(hip, toe, name, sourceHip, sourceToe, artScale = 1) {
  const image = images[name];
  if (!image) return;
  const sx = sourceToe.x - sourceHip.x, sy = sourceToe.y - sourceHip.y;
  const dx = toe.x - hip.x, dy = toe.y - hip.y;
  const scale = artScale * Math.hypot(dx, dy) / Math.hypot(sx, sy);
  ctx.save(); ctx.translate(hip.x, hip.y);
  ctx.rotate(Math.atan2(dy, dx) - Math.atan2(sy, sx));
  ctx.scale(scale, scale);
  ctx.drawImage(image, -sourceHip.x, -sourceHip.y); ctx.restore();
}
function character() {
  if (camera.x > 450) return;
  ctx.save(); ctx.translate(-camera.x, -camera.y);
  ctx.translate(CHARACTER_X, CHARACTER_Y); ctx.scale(CHARACTER_SCALE, CHARACTER_SCALE); ctx.translate(-148, -347);
  ctx.fillStyle = 'rgba(24, 52, 4, 0.57)';
  ctx.beginPath();
  ctx.ellipse(PLANTED_SHOE.x + 12, PLANTED_SHOE.y + 4, 51, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  drawLeg(PLANTED_HIP, PLANTED_SHOE, 'character_left_leg',
    { x: 13, y: 43 }, { x: 19, y: 122 });
  const localFoot = visibleShoe(foot);
  drawLeg(KICK_HIP, localFoot, 'character_right_leg',
    { x: 9, y: 59 }, { x: 71, y: 121 }, KICK_LEG_ART_SCALE);
  if (images.character_body_central) ctx.drawImage(images.character_body_central, 125, 142, 64, 128);
  if (state === 'ready') {
    ctx.strokeStyle = '#fff8c2'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(localFoot.x, localFoot.y, 25, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
}
function render(flightPose) {
  background(); character();
  for (const object of run.objects) {
    const x = object.x - camera.x, y = GROUND - camera.y;
    if (x < -100 || x > W + 100) continue;
    if (object.type === 'turkey') {
      // The feet sit near row 96 in the 128-pixel cell, below its center.
      sprite('object_chicken', 4, 8, animationTime * 19, 18,
        x, y - CHICKEN.width / 2, CHICKEN.width, CHICKEN.width * 2, object.hit ? -0.4 : 0);
    } else if (wallSprite) {
      ctx.drawImage(wallSprite, x - WALL.width / 2, y - WALL.height, WALL.width, WALL_RENDER_HEIGHT);
    }
  }
  const x = flightPose.x - camera.x, y = flightPose.y - camera.y;
  if (state === 'flying' && run.impact <= 0) sprite('anim_dog_flying_normal', 8, 4, animationTime * 20, 20, x, y, DOG_WIDTH, DOG_HEIGHT, flightPose.angle * Math.PI / 180);
  else if ((state === 'landing' && animationTime < landingHopAt) || state === 'flying' || run.reason === 'wall') {
    // The body takes up less of the impact image than of a flight cell.
    sprite('dog_bouncing_normal', 1, 1, 0, 1, x, y + 10,
      DOG_WIDTH * 2.12, DOG_HEIGHT * 2.12, run.reason === 'wall' ? -Math.PI / 2 : 0);
  } else {
    const landed = run.reason === 'rest';
    const idleTime = landed ? animationTime - landingHopAt : animationTime;
    const idleFrame = idleTime * IDLE_FRAME_RATE;
    sprite('anim_waiting_normal_1', 4, 4, idleFrame, IDLE_FRAME_COUNT,
      x, y - 15, DOG_WIDTH, DOG_HEIGHT);
  }
  if (drag) {
    const previousShoe = visibleShoe(drag.previous);
    const shoe = visibleShoe(foot);
    const from = characterToWorld(previousShoe.x, previousShoe.y);
    const to = characterToWorld(shoe.x, shoe.y);
    ctx.save(); ctx.translate(-camera.x, -camera.y);
    ctx.strokeStyle = 'rgba(20,48,63,.25)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    ctx.restore();
  }
  if (toastUntil > animationTime) {
    ctx.save(); ctx.textAlign = 'center'; ctx.font = 'bold 23px system-ui';
    ctx.lineWidth = 5; ctx.strokeStyle = '#285f39'; ctx.strokeText('TURKEY BOOST!', W / 2, 110);
    ctx.fillStyle = '#fff7bc'; ctx.fillText('TURKEY BOOST!', W / 2, 110); ctx.restore();
  }
  if (paused) {
    ctx.fillStyle = 'rgba(10,32,50,.45)'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.fillStyle = 'white'; ctx.textAlign = 'center'; ctx.font = 'bold 32px system-ui';
    ctx.fillText('PAUSED', W / 2, H / 2); ctx.restore();
  }
}
function frame(time) {
  const dt = Math.min(0.1, (time - (lastTime || time)) / 1000); lastTime = time;
  if (!paused) {
    animationTime += dt;
    if (state === 'flying') {
      accumulator += dt;
      while (accumulator >= STEP && !run.ended) {
        previousFlightPose = { x: run.x, y: run.y, angle: run.angle };
        for (const event of step(run)) {
          if (event === 'ground') sound('bounce_ground');
          if (event === 'rest') {
            if (!run.flatKick) sound('bounce_ground');
            landingHopAt = animationTime + (run.flatKick ? 0 : LANDING_FLASH_SECONDS);
            state = 'landing';
          }
          if (event === 'turkey') { sound('bounce_chicken'); toastUntil = animationTime + 1.2; }
          if (event === 'wall') sound('wall_hitting');
        }
        accumulator -= STEP;
      }
      if (run.ended && state !== 'landing') finish();
      updateHud();
    }
    if (state === 'landing' && animationTime >= landingHopAt + IDLE_FRAME_COUNT / IDLE_FRAME_RATE) finish();
  }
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
  render(flightPose); requestAnimationFrame(frame);
}
canvas.addEventListener('pointerdown', (event) => {
  if (state !== 'ready' || paused || drag) return;
  const p = point(event);
  const shoe = visibleShoe(foot);
  const grab = characterToWorld(shoe.x, shoe.y);
  if (Math.hypot(p.x - grab.x, p.y - grab.y) > 60) return;
  event.preventDefault(); canvas.setPointerCapture(event.pointerId);
  drag = { previous: p, samples: [p], raw: p, id: event.pointerId };
  $('hint').textContent = 'Swing the shoe up and right through Paf. Faster swing = more power.';
});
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
  const previous = drag.samples.at(-1);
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
    state = 'flying'; drag = null; accumulator = 0; sound('kick_dog', 0.7); $('hint').classList.add('is-hidden');
  }
}
canvas.addEventListener('pointermove', move);
canvas.addEventListener('pointerup', (event) => { move(event); drag = null; });
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('lostpointercapture', () => { drag = null; });
$('play').addEventListener('click', start); $('retry').addEventListener('click', start); $('restart').addEventListener('click', start);
$('sound').addEventListener('click', () => { muted = !muted; $('sound').textContent = `SOUND: ${muted ? 'OFF' : 'ON'}`; });
function togglePause() {
  if (state !== 'flying' && state !== 'ready') return;
  paused = !paused; drag = null; $('pause').textContent = paused ? 'RESUME' : 'PAUSE';
}
$('pause').addEventListener('click', togglePause);
window.addEventListener('keydown', (event) => {
  if (event.target?.closest('button, input, summary, textarea, select, [contenteditable]') && event.code === 'Space') return;
  if (event.key.toLowerCase() === 'r' && state !== 'loading') start();
  if (event.code === 'Space') { event.preventDefault(); togglePause(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'flying' && !paused) togglePause(); });
window.addEventListener('resize', resize);
Promise.all(names.map((name) => new Promise((resolve) => {
  const image = new Image();
  image.onload = () => { images[name] = image; resolve(); };
  image.onerror = () => { $('hint').textContent = `Missing asset: ${name}`; resolve(); };
  image.src = `${path}${name}.png`;
}))).then(() => {
  for (const name of ['kick_dog', 'bounce_ground', 'bounce_chicken', 'wall_hitting']) sounds[name] = new Audio(`${path}${name}.mp3`);
  state = 'title'; $('play').disabled = false; $('play').textContent = 'PLAY';
  prepareTerrain(); prepareWall(); resize(); updateHud(); requestAnimationFrame(frame);
});
