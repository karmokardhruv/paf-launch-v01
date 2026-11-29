export interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface AssetFile {
  file: string;
}

export type AnimatedImageName = 'dogFlying' | 'dogIdle' | 'dogBounce' | 'turkey';
export type LegImageName = 'plantedLeg' | 'kickingLeg';

interface AnimatedImage extends AssetFile {
  animation: { columns: number; rows: number; count: number; fps: number };
  display: Size & { offsetY: number };
}

interface LegImage extends AssetFile {
  hip: Point;
  toe: Point;
  scale: number;
}

export type ImageManifest = Record<AnimatedImageName, AnimatedImage> & Record<LegImageName, LegImage> & {
  terrain: AssetFile & { cropTop: number; groundRow: number; initialOffsetX: number; scaleX: number; scaleY: number };
  clouds: AssetFile & { frames: [x: number, y: number, width: number, height: number][] };
  wall: AssetFile & { crop: Point & Size; baseStartRow: number; display: Size & { baseExtension: number } };
  characterBody: AssetFile & { display: Point & Size };
};

export type LoadedImages = Partial<Record<keyof ImageManifest, HTMLImageElement>>;

export interface SoundAsset extends AssetFile {
  volume: number;
}

export interface RendererOptions extends Size {
  characterRig: Point & { scale: number; plantedHip: Point; plantedShoe: Point; kickHip: Point };
}

export interface FlightPose extends Point {
  angle: number;
}

export type GamePhase = 'loading' | 'title' | 'ready' | 'flying' | 'landing' | 'ended';

export interface RenderFrame {
  camera: Point;
  flightPose: FlightPose;
  run: {
    objects: readonly { x: number; type: string; hit: boolean }[];
    impact: number;
    reason: string;
  };
  state: GamePhase;
  animationTime: number;
  landingHopAt: number;
  toastUntil: number;
  paused: boolean;
  shoe: Point;
  dragTrail: { from: Point; to: Point } | null;
}
