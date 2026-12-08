/**
 * 逐帧尾巴动画播放器。
 *
 * 思路来自参考项目（Codex&GPT桌宠数据中心）：尾巴不用实时变形，
 * 而是播放预先画好的帧序列。这样体积、透视、跟随延迟都是画出来的，
 * 不会出现折角、打结、炸毛、脱落。
 *
 * 四段素材（白龙娘）：
 *   idle   24 帧循环 —— 待机轻微摆动
 *   lift    4 帧      —— 从待机抬尾
 *   strike  8 帧      —— 拍下，第 4 帧触键
 *   settle  7 帧      —— 从回弹收回待机
 */

export type TailAnimSegment = 'idle' | 'lift' | 'strike' | 'settle';

export interface TailAnimAnchors {
  /** 素材画布尺寸 */
  canvas: { w: number; h: number };
  /** 尾根在素材中的像素坐标（所有帧一致） */
  root: { x: number; y: number };
  /** 待机第 0 帧的尾尖坐标，用来推算素材本身的朝向 */
  tip: { x: number; y: number };
  contact: { x: number; y: number };
  /** 素材像素 → 逻辑像素 */
  logicalScale: number;
  /** 播放帧率 */
  fps: number;
}

const SOURCES = import.meta.glob('./assets/gpt_dragon/tail/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

function loadSegment(name: TailAnimSegment): HTMLImageElement[] {
  const entries = Object.entries(SOURCES)
    .filter(([path]) => path.includes(`/tail/${name}-`))
    .sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([, url]) => {
    const img = new Image();
    img.src = url;
    return img;
  });
}

export class TailAnimPlayer {
  private sets: Record<TailAnimSegment, HTMLImageElement[]> = {
    idle: loadSegment('idle'),
    lift: loadSegment('lift'),
    strike: loadSegment('strike'),
    settle: loadSegment('settle'),
  };

  private segment: TailAnimSegment = 'idle';
  private frame = 0;
  private acc = 0;
  constructor(readonly config: TailAnimAnchors) {}

  get aimWeight(): number {
    let p = 0;
    // 抬尾阶段就要基本对准目标，否则身体一歪尾巴就跟着歪走
    if (this.segment === 'lift') p = (this.frame + 2) / 4;
    if (this.segment === 'strike') p = Math.min(1, (this.frame + 3) / 5);
    if (this.segment === 'settle') p = (6 - this.frame) / 7;
    return Math.max(0, Math.min(1, p * p * (3 - 2 * p)));
  }

  reset(): void {
    this.segment = 'idle';
    this.frame = this.acc = 0;
  }

  trigger(): boolean {
    if (this.segment !== 'idle') return false;
    this.segment = 'lift';
    this.frame = this.acc = 0;
    return true;
  }

  private holding = false;

  /**
   * @param holding 是否还按着那个键。按住时拍到键面就停住，
   *                松开后才接着播 settle，回到待机。
   */
  update(dtMs: number, holding = false): void {
    this.holding = holding;
    const frameMs = 1000 / this.config.fps;
    this.acc += Math.max(0, dtMs);
    while (this.acc >= frameMs) {
      this.acc -= frameMs;
      const len = this.sets[this.segment].length;
      const atEnd = this.frame >= len - 1;
      // 拍在键面上，只要还按着就停在这一帧
      if (atEnd && this.segment === 'strike' && this.holding) {
        this.frame = len - 1;
        continue;
      }
      if (!atEnd) {
        this.frame++;
        continue;
      }
      this.frame = 0;
      if (this.segment === 'lift') this.segment = 'strike';
      else if (this.segment === 'strike') this.segment = 'settle';
      else this.segment = 'idle';
    }
  }

  /** 当前帧图片；还没解码好时返回 null */
  currentImage(): HTMLImageElement | null {
    const img = this.sets[this.segment][this.frame];
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  /** 当前段是否为拍击段（用于决定是否画在键盘上方） */
  get overKeyboard(): boolean {
    return this.segment === 'strike' || this.segment === 'settle';
  }
}
