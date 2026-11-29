// @ts-check

const assetRoot = `${import.meta.env?.BASE_URL ?? '/'}reference-assets/res/raw/`;
const dogWidth = 142.5;
const dogHeight = 134.9;

/** @param {string} file */
export function assetUrl(file) {
  return `${assetRoot}${file}`;
}

// Source rectangles and pivots are in image pixels. Display dimensions are in game units.
/** @satisfies {import('./game-types.js').ImageManifest} */
export const imageAssets = {
  terrain: {
    file: 'background_loop.png',
    cropTop: 190,
    groundRow: 128,
    initialOffsetX: 459,
    scaleX: 1.69,
    scaleY: 1.32,
  },
  clouds: {
    file: 'clouds.png',
    frames: [
      [121, 22, 56, 25], [402, 43, 46, 23], [55, 92, 39, 23],
      [243, 103, 47, 23], [409, 175, 34, 18], [34, 201, 66, 30], [225, 210, 45, 23],
    ],
  },
  dogFlying: {
    file: 'anim_dog_flying_normal.png',
    animation: { columns: 8, rows: 4, count: 20, fps: 20 },
    display: { width: dogWidth, height: dogHeight, offsetY: 0 },
  },
  dogIdle: {
    file: 'anim_waiting_normal_1.png',
    animation: { columns: 4, rows: 4, count: 16, fps: 30 },
    display: { width: dogWidth, height: dogHeight, offsetY: -15 },
  },
  dogBounce: {
    file: 'dog_bouncing_normal.png',
    animation: { columns: 1, rows: 1, count: 1, fps: 0 },
    // The dog occupies less of this image than of a flight cell.
    display: { width: dogWidth * 2.12, height: dogHeight * 2.12, offsetY: 10 },
  },
  turkey: {
    file: 'object_chicken.png',
    animation: { columns: 4, rows: 8, count: 18, fps: 19 },
    // The feet sit below the center of the cell.
    display: { width: 90, height: 180, offsetY: -45 },
  },
  wall: {
    file: 'object_wall.png',
    crop: { x: 0, y: 3, width: 61, height: 123 },
    baseStartRow: 97, // Relative to the cropped image.
    display: { width: 74, height: 149, baseExtension: 8 },
  },
  characterBody: {
    file: 'character_body_central.png',
    display: { x: 125, y: 142, width: 64, height: 128 },
  },
  plantedLeg: {
    file: 'character_left_leg.png',
    hip: { x: 13, y: 43 },
    toe: { x: 19, y: 122 },
    scale: 1,
  },
  kickingLeg: {
    file: 'character_right_leg.png',
    hip: { x: 9, y: 59 },
    toe: { x: 71, y: 121 },
    scale: 1.05,
  },
};

/** @satisfies {Record<string, import('./game-types.js').SoundAsset>} */
export const soundAssets = {
  kick: { file: 'kick_dog.mp3', volume: 0.7 },
  groundBounce: { file: 'bounce_ground.mp3', volume: 0.5 },
  turkeyBounce: { file: 'bounce_chicken.mp3', volume: 0.5 },
  wallHit: { file: 'wall_hitting.mp3', volume: 0.5 },
};
