import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('held shoe contact launches; release alone does not; pause and restart work', async () => {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      textContent: '', disabled: false, listeners: {}, hidden: new Set(),
      classList: { add(name) { elements.get(id).hidden.add(name); }, remove(name) { elements.get(id).hidden.delete(name); } },
      addEventListener(name, handler) { this.listeners[name] = handler; },
    });
    return elements.get(id);
  }
  const cloudTops = [];
  let dogSprite;
  let dogSpriteFrame;
  let translatedTo;
  let flyingDogPosition;
  let lastScale;
  let kickingLegScale;
  let terrainNearBottom = false;
  let bounceSounds = 0;
  const context = new Proxy({globalAlpha: 1}, { get: (target, name) => {
    if (name === 'createLinearGradient') return () => ({addColorStop() {}});
    if (name === 'translate') return (x, y) => { translatedTo = [x, y]; };
    if (name === 'scale') return (x, y) => { lastScale = [x, y]; };
    if (name === 'drawImage') return (image, ...args) => {
      if (image.asset?.endsWith('/clouds.png')) {
        cloudTops.push(args[5]);
        assert.equal(target.globalAlpha, 1, 'Clouds should draw at full opacity as soon as they appear');
      }
      if (image.asset?.endsWith('/character_right_leg.png')) kickingLegScale = lastScale;
      if (image.asset?.endsWith('/anim_dog_flying_normal.png')) {
        dogSprite = 'anim_dog_flying_normal.png';
        flyingDogPosition = translatedTo;
      }
      if (image.asset?.endsWith('/anim_waiting_normal_1.png') || image.asset?.endsWith('/dog_bouncing_normal.png')) {
        dogSprite = image.asset.split('/').at(-1);
        dogSpriteFrame = args.slice(0, 2).join(',');
      }
      if (image.isTerrain && args.length === 4 && args[1] >= 365 && args[1] < 440) terrainNearBottom = true;
    };
    return () => {};
  } });
  const canvas = element('game');
  Object.assign(canvas, { getContext: () => context, setPointerCapture() {}, getBoundingClientRect: () => ({left:0,top:0,width:820,height:440}) });
  const globals = ['document','window','localStorage','Image','Audio','requestAnimationFrame','devicePixelRatio'];
  const prior = new Map(globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  let nextFrame;
  try {
    globalThis.document = { querySelector: () => canvas, getElementById: element, addEventListener() {},
      createElement: () => ({isTerrain: true, getContext: () => ({drawImage() {}, getImageData: () => ({data:new Uint8ClampedArray(0)}), putImageData() {}})}) };
    globalThis.window = { addEventListener() {} };
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.Image = class { width = 512; height = 512; set src(value) { this.asset = value; queueMicrotask(() => this.onload()); } };
    globalThis.Audio = class {
      constructor(src) { this.src = src; }
      cloneNode() { return this; }
      play() {
        if (this.src.endsWith('/bounce_ground.mp3')) bounceSounds++;
        return Promise.resolve();
      }
    };
    globalThis.devicePixelRatio = 1;
    globalThis.requestAnimationFrame = (callback) => { nextFrame = callback; };
    let source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
    source = source.replace("import './style.css';", '').replace("'./physics.js'", JSON.stringify(new URL('../src/physics.js', import.meta.url).href));
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    await new Promise((resolve) => setImmediate(resolve));
    element('play').listeners.click();
    const pointer = (x, y, timeStamp) => ({clientX:216 + (x - 148) * 1.08, clientY:353 + (y - 347) * 1.08 - 35, timeStamp, pointerId:1, preventDefault() {}});
    canvas.listeners.pointerdown(pointer(200,342,10));
    canvas.listeners.pointerup(pointer(200,342,30));
    nextFrame(100); nextFrame(120);
    const restingLegScale = kickingLegScale;
    assert.ok(restingLegScale, 'The original kicking leg sprite should draw');
    assert.equal(element('speed').textContent, '0 km/h');
    canvas.listeners.pointerdown(pointer(200,342,200));
    canvas.listeners.pointermove(pointer(161,267,210));
    nextFrame(125);
    assert.ok(Math.abs(kickingLegScale[0] - restingLegScale[0]) < 1e-9);
    canvas.listeners.pointermove(pointer(100,380,220));
    nextFrame(130);
    assert.ok(Math.abs(kickingLegScale[0] - restingLegScale[0]) < 1e-9);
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
    assert.ok(terrainNearBottom, 'Scenery should still draw as it passes through the old cutoff');
    assert.ok(sawHighClouds, 'Clouds should start appearing just above 20 m');
    assert.deepEqual(flyingDogPosition, [410, 220], 'The dog should reach the center during flight');
    element('restart').listeners.click();
    nextFrame(11000);
    canvas.listeners.pointerdown(pointer(200,342,12000));
    canvas.listeners.pointermove(pointer(295,342,18000));
    bounceSounds = 0;
    for (let time = 11020; time <= 11100; time += 20) nextFrame(time);
    assert.equal(bounceSounds, 0, 'The dog should skim forward before the first contact');
    assert.equal(dogSprite, 'anim_dog_flying_normal.png');
    for (let time = 11120; time <= 11160; time += 20) nextFrame(time);
    assert.equal(dogSprite, 'dog_bouncing_normal.png');
    assert.ok(element('end-card').hidden.has('is-hidden'));
    flyingDogPosition = undefined;
    nextFrame(11220);
    assert.ok(flyingDogPosition?.[1] < 294, 'The rebound should visibly lift the dog above the lawn');
    for (let time = 11240; time <= 11400; time += 20) nextFrame(time);
    assert.equal(dogSprite, 'anim_waiting_normal_1.png');
    const firstHopFrame = dogSpriteFrame;
    assert.ok(element('end-card').hidden.has('is-hidden'), 'The hop should be visible before the results');
    nextFrame(11600); nextFrame(11700);
    assert.notEqual(dogSpriteFrame, firstHopFrame);
    assert.ok(element('end-card').hidden.has('is-hidden'), 'A slow kick should still show the hop');
    nextFrame(11800); nextFrame(11900); nextFrame(12000);
    assert.equal(element('end-card').hidden.has('is-hidden'), false);
    assert.equal(bounceSounds, 1, 'Settling should not replay the impact sound');

    element('restart').listeners.click();
    canvas.listeners.pointerdown(pointer(200,342,19000));
    canvas.listeners.pointermove(pointer(295,342,19075));
    bounceSounds = 0;
    for (let time = 12020; time <= 14200; time += 20) nextFrame(time);
    assert.ok(parseInt(element('distance').textContent) >= 8);
    assert.ok(bounceSounds > 1);
    assert.equal(element('run-details').textContent, `${bounceSounds} ground bounces · 0 turkey boosts`);
    assert.equal(element('end-card').hidden.has('is-hidden'), false);
  } finally {
    for (const [name, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
