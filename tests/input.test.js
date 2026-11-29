import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assetUrl, imageAssets, soundAssets } from '../src/assets.js';

const imageNames = new Map(Object.entries(imageAssets).map(([name, { file }]) => [assetUrl(file), name]));
const soundNames = new Map(Object.entries(soundAssets).map(([name, { file }]) => [assetUrl(file), name]));
const pointer = (x, y, timeStamp) => ({
  clientX: 216 + (x - 148) * 1.08,
  clientY: 353 + (y - 347) * 1.08 - 35,
  timeStamp,
  pointerId: 1,
  preventDefault() {},
});

function touchPointer(rect, x, y, time, pointerId = 1) {
  const event = pointer(x, y, time);
  return {
    ...event,
    clientX: rect.left + event.clientX * rect.width / 820,
    clientY: rect.top + event.clientY * rect.height / 440,
    pointerType: 'touch',
    pointerId,
  };
}

let moduleInstance = 0;

async function withGame(check) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      textContent: '', disabled: false, listeners: {}, hidden: new Set(),
      classList: { add(name) { elements.get(id).hidden.add(name); }, remove(name) { elements.get(id).hidden.delete(name); } },
      addEventListener(name, handler) { this.listeners[name] = handler; },
    });
    return elements.get(id);
  }
  const drawn = { cloudTops: [] };
  const playedSounds = [];
  const preloadedSounds = [];
  const muteChanges = [];
  let translatedTo;
  let lastScale;
  const context = new Proxy({globalAlpha: 1}, { get: (target, name) => {
    if (name === 'createLinearGradient') return () => ({addColorStop() {}});
    if (name === 'translate') return (x, y) => { translatedTo = [x, y]; };
    if (name === 'scale') return (x, y) => { lastScale = [x, y]; };
    if (name === 'drawImage') return (image, ...args) => {
      const imageName = imageNames.get(image.asset);
      if (imageName === 'clouds') {
        drawn.cloudTops.push(args[5]);
        assert.equal(target.globalAlpha, 1, 'Clouds should draw at full opacity as soon as they appear');
      }
      if (imageName === 'kickingLeg') drawn.kickingLegScale = lastScale;
      if (imageName === 'dogFlying') {
        drawn.dogSprite = imageName;
        drawn.flyingDogPosition = translatedTo;
      }
      if (imageName === 'dogIdle' || imageName === 'dogBounce') {
        drawn.dogSprite = imageName;
        drawn.dogSpriteFrame = args.slice(0, 2).join(',');
      }
      if (image.isTerrain && args.length === 4 && args[1] >= 365 && args[1] < 440) drawn.terrainNearBottom = true;
    };
    return () => {};
  } });
  const canvas = element('game');
  Object.assign(canvas, { getContext: () => context, setPointerCapture() {}, getBoundingClientRect: () => ({left:0,top:0,width:820,height:440}) });
  const globals = ['document','window','localStorage','Image','Howl','Howler','requestAnimationFrame','devicePixelRatio'];
  const prior = new Map(globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  let nextFrame;
  try {
    globalThis.document = { querySelector: () => canvas, getElementById: element, addEventListener() {},
      createElement: () => ({isTerrain: true, getContext: () => ({drawImage() {}, getImageData: () => ({data:new Uint8ClampedArray(0)}), putImageData() {}})}) };
    globalThis.window = { addEventListener() {} };
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.Image = class { width = 512; height = 512; set src(value) { this.asset = value; queueMicrotask(() => this.onload()); } };
    globalThis.Howl = class {
      constructor({ src, volume, preload }) {
        this.name = soundNames.get(src[0]);
        preloadedSounds.push({ name: this.name, volume, preload });
      }
      play() {
        playedSounds.push(this.name);
      }
    };
    globalThis.Howler = { mute: (value) => muteChanges.push(value) };
    globalThis.devicePixelRatio = 1;
    globalThis.requestAnimationFrame = (callback) => { nextFrame = callback; };
    let source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
    source = source.replace("import './style.css';", '')
      .replace("import { Howl, Howler } from 'howler';", '')
      .replace("'./physics.js'", JSON.stringify(new URL('../src/physics.js', import.meta.url).href))
      .replace("'./assets.js'", JSON.stringify(new URL('../src/assets.js', import.meta.url).href))
      .replace("'./renderer.js'", JSON.stringify(new URL('../src/renderer.js', import.meta.url).href));
    // Each test gets its own instance of the game module and its event handlers.
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}#${moduleInstance++}`);
    await new Promise((resolve) => setImmediate(resolve));
    await check({ canvas, element, drawn, playedSounds, preloadedSounds, muteChanges, frame: (time) => nextFrame(time) });
  } finally {
    for (const [name, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

test('held shoe contact launches; release alone does not; pause and restart work', () =>
  withGame(({ canvas, element, drawn, playedSounds, frame: nextFrame }) => {
    const { cloudTops } = drawn;
    const bounceSounds = () => playedSounds.filter((name) => name === 'groundBounce').length;
    element('play').listeners.click();
    canvas.listeners.pointerdown(pointer(200,342,10));
    canvas.listeners.pointerup(pointer(200,342,30));
    nextFrame(100); nextFrame(120);
    const restingLegScale = drawn.kickingLegScale;
    assert.ok(restingLegScale, 'The kicking leg sprite should draw');
    assert.equal(element('speed').textContent, '0 km/h');
    canvas.listeners.pointerdown(pointer(200,342,200));
    canvas.listeners.pointermove(pointer(161,267,210));
    nextFrame(125);
    assert.ok(Math.abs(drawn.kickingLegScale[0] - restingLegScale[0]) < 1e-9);
    canvas.listeners.pointermove(pointer(100,380,220));
    nextFrame(130);
    assert.ok(Math.abs(drawn.kickingLegScale[0] - restingLegScale[0]) < 1e-9);
    canvas.listeners.pointermove(pointer(200,350,240));
    canvas.listeners.pointermove(pointer(290,300,250));
    nextFrame(140); nextFrame(160);
    assert.notEqual(element('speed').textContent, '0 km/h');
    assert.ok(parseInt(element('speed').textContent) >= 100, 'A quick flick should launch strongly');
    assert.ok(element('hint').hidden.has('is-hidden'));
    element('pause').listeners.click();
    const speed = element('speed').textContent;
    nextFrame(180); nextFrame(200);
    assert.equal(element('pause').textContent, 'RESUME');
    assert.equal(element('speed').textContent, speed);
    element('restart').listeners.click();
    assert.equal(element('speed').textContent, '0 km/h');
    assert.equal(element('distance').textContent, '0 m');
    assert.equal(element('pause').textContent, 'PAUSE');
    canvas.listeners.pointerdown(pointer(200,342,300));
    canvas.listeners.pointermove(pointer(100,380,320));
    canvas.listeners.pointermove(pointer(200,380,340));
    canvas.listeners.pointermove(pointer(290,290,350));
    let sawHighClouds = false;
    for (let i = 0; i < 1000; i++) {
      cloudTops.length = 0; nextFrame(220 + i * 10);
      const altitude = parseInt(element('altitude').textContent);
      if (altitude <= 20) assert.equal(cloudTops.length, 0, 'Clouds must stay hidden through 20 m');
      if (altitude > 20 && altitude <= 25 && cloudTops.length > 0) {
        assert.ok(cloudTops.every((y) => y < 0), 'The first clouds should be entering through the top edge');
        sawHighClouds = true;
        break;
      }
    }
    assert.ok(drawn.terrainNearBottom, 'Scenery should still draw as it passes through the old cutoff');
    assert.ok(sawHighClouds, 'Clouds should start appearing just above 20 m');
    assert.deepEqual(drawn.flyingDogPosition, [410, 220], 'The dog should reach the center during flight');
    element('restart').listeners.click();
    nextFrame(11000);
    canvas.listeners.pointerdown(pointer(200,342,12000));
    canvas.listeners.pointermove(pointer(295,342,18000));
    playedSounds.length = 0;
    for (let time = 11020; time <= 11100; time += 20) nextFrame(time);
    assert.equal(bounceSounds(), 0, 'The dog should skim forward before the first contact');
    assert.equal(drawn.dogSprite, 'dogFlying');
    for (let time = 11120; time <= 11160; time += 20) nextFrame(time);
    assert.equal(drawn.dogSprite, 'dogBounce');
    assert.ok(element('end-card').hidden.has('is-hidden'));
    drawn.flyingDogPosition = undefined;
    nextFrame(11220);
    assert.ok(drawn.flyingDogPosition?.[1] < 294, 'The rebound should visibly lift the dog above the lawn');
    for (let time = 11240; time <= 11400; time += 20) nextFrame(time);
    assert.equal(drawn.dogSprite, 'dogIdle');
    const firstHopFrame = drawn.dogSpriteFrame;
    assert.ok(element('end-card').hidden.has('is-hidden'), 'The hop should be visible before the results');
    nextFrame(11600); nextFrame(11700);
    assert.notEqual(drawn.dogSpriteFrame, firstHopFrame);
    assert.ok(element('end-card').hidden.has('is-hidden'), 'A slow kick should still show the hop');
    nextFrame(11800); nextFrame(11900); nextFrame(12000);
    assert.equal(element('end-card').hidden.has('is-hidden'), false);
    assert.equal(bounceSounds(), 1, 'Settling should not replay the impact sound');

    element('restart').listeners.click();
    canvas.listeners.pointerdown(pointer(200,342,19000));
    canvas.listeners.pointermove(pointer(295,342,19075));
    playedSounds.length = 0;
    for (let time = 12020; time <= 14200; time += 20) nextFrame(time);
    assert.ok(parseInt(element('distance').textContent) >= 8);
    assert.ok(bounceSounds() > 1);
    assert.equal(element('run-details').textContent, `${bounceSounds()} ground bounces · 0 turkey boosts`);
    assert.equal(element('end-card').hidden.has('is-hidden'), false);
  }));

test('adds room around the shoe for touch on a narrow canvas', () =>
  withGame(({ canvas, element, playedSounds }) => {
    const rect = { left: 3, top: 280, width: 360, height: 440 * 360 / 820 };
    canvas.getBoundingClientRect = () => rect;
    const captures = [];
    canvas.setPointerCapture = (id) => captures.push(id);
    element('play').listeners.click();

    const shoe = touchPointer(rect, 200, 342, 1000);
    const near = { ...shoe, clientX: shoe.clientX - 32 };
    const far = { ...shoe, clientX: shoe.clientX - 38 };
    canvas.listeners.pointerdown(far);
    canvas.listeners.pointerdown({ ...near, pointerType: 'mouse' });
    assert.deepEqual(captures, []);

    canvas.listeners.pointerdown(near);
    assert.deepEqual(captures, [1]);
    canvas.listeners.pointerup({ ...near, timeStamp: 1050 });
    assert.deepEqual(playedSounds, [], 'Tapping the expanded area should not launch');

    canvas.listeners.pointerdown({ ...near, timeStamp: 1100 });
    canvas.listeners.pointermove(touchPointer(rect, 200, 342, 1150));
    canvas.listeners.pointermove(touchPointer(rect, 295, 342, 1250));
    assert.deepEqual(playedSounds, ['kick']);
  }));

test('retains the wider target in landscape and keeps the first finger in control', () =>
  withGame(({ canvas, element, playedSounds }) => {
    const rect = { left: 20, top: 12, width: 780, height: 440 * 780 / 820 };
    canvas.getBoundingClientRect = () => rect;
    const captures = [];
    canvas.setPointerCapture = (id) => captures.push(id);
    element('play').listeners.click();

    const shoe = touchPointer(rect, 200, 342, 1000);
    canvas.listeners.pointerdown({ ...shoe, clientX: shoe.clientX - 45 });
    const otherFinger = touchPointer(rect, 200, 342, 1050, 2);
    canvas.listeners.pointerdown(otherFinger);
    canvas.listeners.pointerup(otherFinger);
    canvas.listeners.pointercancel(otherFinger);
    canvas.listeners.lostpointercapture(otherFinger);
    assert.deepEqual(captures, [1]);

    canvas.listeners.pointermove(touchPointer(rect, 200, 342, 1100));
    canvas.listeners.pointermove(touchPointer(rect, 295, 342, 1200));
    assert.deepEqual(playedSounds, ['kick']);
  }));

test('preloads each sound once and mutes playback until sound is turned back on', () =>
  withGame(({ canvas, element, frame, playedSounds, preloadedSounds, muteChanges }) => {
    assert.deepEqual(preloadedSounds, Object.entries(soundAssets).map(([name, { volume }]) => ({
      name, volume, preload: true,
    })));
    element('play').listeners.click();
    frame(1000);

    element('sound').listeners.click();
    assert.equal(element('sound').textContent, 'SOUND: OFF');
    canvas.listeners.pointerdown(pointer(200, 342, 1000));
    canvas.listeners.pointermove(pointer(295, 342, 1100));
    for (let time = 1110; time <= 2400; time += 10) frame(time);
    assert.ok(Number.parseInt(element('distance').textContent, 10) > 0);
    assert.deepEqual(playedSounds, []);

    element('sound').listeners.click();
    assert.equal(element('sound').textContent, 'SOUND: ON');
    element('restart').listeners.click();
    canvas.listeners.pointerdown(pointer(200, 342, 2500));
    canvas.listeners.pointermove(pointer(295, 342, 2600));
    assert.deepEqual(playedSounds, ['kick']);
    assert.deepEqual(muteChanges, [true, false]);
    assert.equal(preloadedSounds.length, Object.keys(soundAssets).length);
  }));

// Coordinates are relative to the character and timestamps are milliseconds into the drag.
// Each seed replays the normal obstacle generator from the start of the run.
const kickPresets = [
  {
    name: 'slow horizontal kick',
    seed: 7,
    drag: [[200, 342, 0], [295, 342, 100]],
    expected: {
      peakMeters: 0,
      landings: [{ elapsedMs: 340, meters: 5 }, { elapsedMs: 520, meters: 6 }],
      totalMeters: 8,
      bounces: 3,
      turkeyBoosts: 0,
      obstacleSounds: [],
      landingHop: true,
      centeredDuringFlight: false,
    },
  },
  {
    name: 'medium arc',
    seed: 7,
    drag: [[200, 342, 0], [290, 300, 30]],
    expected: {
      peakMeters: 29,
      landings: [{ elapsedMs: 7120, meters: 199 }, { elapsedMs: 11340, meters: 257 }],
      totalMeters: 282,
      bounces: 7,
      turkeyBoosts: 0,
      obstacleSounds: [],
      landingHop: true,
      centeredDuringFlight: true,
    },
  },
  {
    name: 'hard launch',
    seed: 113,
    drag: [[200, 342, 0], [100, 380, 20], [200, 380, 40], [290, 290, 50]],
    expected: {
      peakMeters: 250,
      landings: [{ elapsedMs: 17200, meters: 639 }, { elapsedMs: 26420, meters: 863 }],
      totalMeters: 1062,
      bounces: 3,
      turkeyBoosts: 1,
      obstacleSounds: ['turkeyBounce', 'wallHit'],
      landingHop: false,
      centeredDuringFlight: true,
    },
  },
];

function replayKick({ canvas, element, drawn, playedSounds, frame }, drag) {
  const readMeters = (id) => Number.parseInt(element(id).textContent.replaceAll(',', ''), 10);
  const startTime = 1000;
  const [[startX, startY, startMs], ...moves] = drag;
  frame(startTime);
  canvas.listeners.pointerdown(pointer(startX, startY, startTime + startMs));
  for (const [x, y, time] of moves) {
    frame(startTime + time);
    canvas.listeners.pointermove(pointer(x, y, startTime + time));
  }
  const launchTime = startTime + moves.at(-1)[2];
  assert.deepEqual(playedSounds, ['kick'], 'The drag should launch exactly once');

  const landings = [];
  const landingFrames = new Set();
  let peakMeters = 0;
  let centeredDuringFlight = false;
  let soundIndex = playedSounds.length;
  const resultsHidden = () => element('end-card').hidden.has('is-hidden');

  for (let elapsedMs = 10; elapsedMs <= 60000 && resultsHidden(); elapsedMs += 10) {
    frame(launchTime + elapsedMs);
    peakMeters = Math.max(peakMeters, readMeters('altitude'));
    if (playedSounds.slice(soundIndex).includes('groundBounce') && landings.length < 2) {
      landings.push({ elapsedMs, meters: readMeters('distance') });
    }
    soundIndex = playedSounds.length;
    if (drawn.dogSprite === 'dogIdle' && resultsHidden()) {
      landingFrames.add(drawn.dogSpriteFrame);
    }
    if (drawn.dogSprite === 'dogFlying') {
      const [x, y] = drawn.flyingDogPosition;
      centeredDuringFlight ||= x === 410 && y === 220;
    }
  }

  assert.ok(!resultsHidden(), 'The replay should reach the results screen within 60 simulated seconds');
  const { groups } = element('run-details').textContent.match(/^(?<bounces>\d+) ground bounces · (?<boosts>\d+) turkey boosts$/);
  return {
    peakMeters,
    landings,
    totalMeters: readMeters('end-score'),
    bounces: Number(groups.bounces),
    turkeyBoosts: Number(groups.boosts),
    obstacleSounds: playedSounds.filter((name) => name === 'turkeyBounce' || name === 'wallHit'),
    landingHop: landingFrames.size > 1,
    centeredDuringFlight,
  };
}

for (const { name, seed, drag, expected } of kickPresets) {
  test(`replays the ${name} against its baseline`, (t) =>
    withGame((game) => {
      let randomState = seed;
      t.mock.method(Math, 'random', () => {
        randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
        return randomState / 2 ** 32;
      });
      game.element('play').listeners.click();
      assert.deepEqual(replayKick(game, drag), expected);
    }));
}
