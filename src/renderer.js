// @ts-check

import { imageAssets } from './assets.js';
import { GROUND, RADIUS } from './physics.js';

/** @import { AnimatedImageName, LegImageName, LoadedImages, Point, RendererOptions, RenderFrame } from './game-types.js' */

const CLOUD_START_METERS = 20;
/** @param {number} value @param {number} period */
const wrap = (value, period) => ((value % period) + period) % period;
/** @param {number} x @param {number} y @param {number} seed */
const noise = (x, y, seed) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 73.9) * 43758.5453;
  return value - Math.floor(value);
};

/**
 * @param {HTMLCanvasElement} canvas
 * @param {LoadedImages} images
 * @param {RendererOptions} options
 */
export function createRenderer(canvas, images, { width: W, height: H, characterRig }) {
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const CLOUD_EDGE_CAMERA_Y = GROUND - RADIUS - CLOUD_START_METERS * 100 - H / 2;
  /** @type {HTMLCanvasElement | null} */
  let terrain = null;
  /** @type {HTMLCanvasElement | null} */
  let wallSprite = null;

  function resize() {
    const rect = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  /** @param {AnimatedImageName} name @param {number} time @param {number} x @param {number} y */
  function sprite(name, time, x, y, angle = 0) {
    const image = images[name]; if (!image) return;
    const { animation, display } = imageAssets[name];
    const { columns, rows, count, fps } = animation;
    const index = Math.floor(time * fps) % count;
    const sw = image.width / columns, sh = image.height / rows;
    // Fit the native animation cell into the requested box with one uniform scale.
    const scale = Math.min(display.width / sw, display.height / sh);
    const dw = sw * scale, dh = sh * scale;
    ctx.save(); ctx.translate(x, y + display.offsetY); ctx.rotate(angle);
    ctx.drawImage(image, (index % columns) * sw, Math.floor(index / columns) * sh, sw, sh,
      -dw / 2, -dh / 2, dw, dh); ctx.restore();
  }
  function prepareTerrain() {
    const image = images.terrain;
    if (!image) return;
    const { cropTop } = imageAssets.terrain;
    terrain = document.createElement('canvas');
    terrain.width = image.width; terrain.height = image.height - cropTop;
    const layer = /** @type {CanvasRenderingContext2D} */ (terrain.getContext('2d'));
    layer.drawImage(image, 0, cropTop, image.width, terrain.height, 0, 0, image.width, terrain.height);
    const pixels = layer.getImageData(0, 0, terrain.width, terrain.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const r = pixels.data[i], g = pixels.data[i + 1], b = pixels.data[i + 2];
      // Remove only the blue sky surrounding the green trees and wooden fence.
      if (b > r + 35 && g > r + 20 && b > g + 8) pixels.data[i + 3] = 0;
    }
    layer.putImageData(pixels, 0, 0);
  }
  function prepareWall() {
    const image = images.wall;
    if (!image) return;
    const { crop, baseStartRow, display } = imageAssets.wall;
    const baseRows = crop.height - baseStartRow;
    const verticalScale = 2;
    const seam = Math.round(display.height * baseStartRow / crop.height * verticalScale);
    wallSprite = document.createElement('canvas');
    wallSprite.width = crop.width;
    wallSprite.height = (display.height + display.baseExtension) * verticalScale;
    const layer = /** @type {CanvasRenderingContext2D} */ (wallSprite.getContext('2d'));
    // Join the sections on a whole pixel before drawing the wall at fractional camera positions.
    layer.drawImage(image, crop.x, crop.y, crop.width, baseStartRow, 0, 0, crop.width, seam);
    layer.drawImage(image, crop.x, crop.y + baseStartRow, crop.width, baseRows,
      0, seam, crop.width, wallSprite.height - seam);
  }
  /** @param {Point} camera @param {number} animationTime */
  function drawClouds(camera, animationTime) {
    if (!images.clouds || camera.y >= CLOUD_EDGE_CAMERA_Y) return;
    const { frames } = imageAssets.clouds;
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
          const rect = frames[Math.floor(noise(col, row, layer + 9) * frames.length)];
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
  /** @param {Point} camera @param {number} animationTime */
  function drawBackground(camera, animationTime) {
    const altitude = Math.min(1, Math.max(0, -camera.y / 12000));
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, `hsl(203 78% ${68 - altitude * 15}%)`);
    sky.addColorStop(1, `hsl(195 88% ${82 - altitude * 10}%)`);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    drawClouds(camera, animationTime);
    const { scaleX: terrainScaleX, scaleY: terrainScaleY, groundRow, initialOffsetX } = imageAssets.terrain;
    const top = GROUND - camera.y - 57 - groundRow * terrainScaleY;
    if (terrain && top < H) {
      const width = terrain.width * terrainScaleX;
      const height = terrain.height * terrainScaleY;
      const offset = -wrap(camera.x + initialOffsetX, width);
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
  /** @param {LegImageName} name @param {Point} hip @param {Point} toe */
  function drawLeg(name, hip, toe) {
    const image = images[name];
    if (!image) return;
    const { hip: sourceHip, toe: sourceToe, scale: artScale } = imageAssets[name];
    const sx = sourceToe.x - sourceHip.x, sy = sourceToe.y - sourceHip.y;
    const dx = toe.x - hip.x, dy = toe.y - hip.y;
    const scale = artScale * Math.hypot(dx, dy) / Math.hypot(sx, sy);
    ctx.save(); ctx.translate(hip.x, hip.y);
    ctx.rotate(Math.atan2(dy, dx) - Math.atan2(sy, sx));
    ctx.scale(scale, scale);
    ctx.drawImage(image, -sourceHip.x, -sourceHip.y); ctx.restore();
  }
  /** @param {Point} camera @param {Point} shoe @param {boolean} showGrabTarget */
  function drawCharacter(camera, shoe, showGrabTarget) {
    if (camera.x > 450) return;
    const { x, y, scale, plantedHip, plantedShoe, kickHip } = characterRig;
    ctx.save(); ctx.translate(-camera.x, -camera.y);
    ctx.translate(x, y); ctx.scale(scale, scale); ctx.translate(-plantedShoe.x, -plantedShoe.y);
    ctx.fillStyle = 'rgba(24, 52, 4, 0.57)';
    ctx.beginPath();
    ctx.ellipse(plantedShoe.x + 12, plantedShoe.y + 4, 51, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    drawLeg('plantedLeg', plantedHip, plantedShoe);
    drawLeg('kickingLeg', kickHip, shoe);
    if (images.characterBody) {
      const { x, y, width, height } = imageAssets.characterBody.display;
      ctx.drawImage(images.characterBody, x, y, width, height);
    }
    if (showGrabTarget) {
      ctx.strokeStyle = '#fff8c2'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(shoe.x, shoe.y, 25, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
  }
  /** @param {RenderFrame} frame */
  function render({ camera, flightPose, run: { objects, impact, reason }, state,
    animationTime, landingHopAt, toastUntil, paused, shoe, dragTrail }) {
    drawBackground(camera, animationTime);
    drawCharacter(camera, shoe, state === 'ready');
    for (const object of objects) {
      const x = object.x - camera.x, y = GROUND - camera.y;
      if (x < -100 || x > W + 100) continue;
      if (object.type === 'turkey') {
        sprite('turkey', animationTime, x, y, object.hit ? -0.4 : 0);
      } else if (wallSprite) {
        const { width, height, baseExtension } = imageAssets.wall.display;
        ctx.drawImage(wallSprite, x - width / 2, y - height, width, height + baseExtension);
      }
    }
    const x = flightPose.x - camera.x, y = flightPose.y - camera.y;
    if (state === 'flying' && impact <= 0) {
      sprite('dogFlying', animationTime, x, y, flightPose.angle * Math.PI / 180);
    } else if ((state === 'landing' && animationTime < landingHopAt) || state === 'flying' || reason === 'wall') {
      sprite('dogBounce', 0, x, y, reason === 'wall' ? -Math.PI / 2 : 0);
    } else {
      const landed = reason === 'rest';
      const idleTime = landed ? animationTime - landingHopAt : animationTime;
      sprite('dogIdle', idleTime, x, y);
    }
    if (dragTrail) {
      const { from, to } = dragTrail;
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

  function prepare() {
    prepareTerrain();
    prepareWall();
  }

  return { prepare, resize, render };
}
