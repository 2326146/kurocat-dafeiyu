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
  private holding = false;
  private releasedPending = false;

  constructor(private readonly anchors: TailAnimAnchors) {}

  /** 素材自身的朝向（尾根→尾尖），用于把旋转对齐到目标方向 */
  get artAngle(): number {
    const { root, tip } = this.anchors;
    return Math.atan2(tip.y - root.y, tip.x - root.x);
  }

  get config(): TailAnimAnchors {
    return this.anchors;
  }

  get isPlaying(): boolean {
    return this.segment !== 'idle';
  }

  /** 引擎每帧调用；holding 表示当前有分配给尾巴的键按住 */
  update(dtMs: number, holding: boolean): void {
    if (holding && !this.holding) {
      // 开始拍键：先抬尾再拍下
      this.segment = 'lift';
      this.frame = 0;
      this.acc = 0;
      this.releasedPending = false;
    } else if (!holding && this.holding) {
      this.releasedPending = true;
    }
    this.holding = holding;

    const frameMs = 1000 / this.anchors.fps;
    this.acc += dtMs;
    while (this.acc >= frameMs) {
      this.acc -= frameMs;
      this.advance();
    }
  }

  private advance(): void {
    const frames = this.sets[this.segment];
    if (!frames.length) return;

    if (this.segment === 'idle') {
      this.frame = (this.frame + 1) % frames.length;
      return;
    }
    if (this.frame < frames.length - 1) {
      this.frame++;
      return;
    }
    // 段末
    if (this.segment === 'lift') {
      this.segment = 'strike';
      this.frame = 0;
    } else if (this.segment === 'strike') {
      // 一直停在触键后的最后一帧，直到松手
      if (this.releasedPending) {
        this.segment = 'settle';
        this.frame = 0;
        this.releasedPending = false;
      }
    } else if (this.segment === 'settle') {
      this.segment = 'idle';
      this.frame = 0;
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
