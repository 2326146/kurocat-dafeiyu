import { drawSpriteTailMesh, getSpriteTailMesh, posePaintedTail, poseSpadeTail, type SpriteTailPose } from './spriteTailMesh';
import idleUrl from './assets/dafeiyu/notail_idle.png';
// 眨眼用的立绘是从 idle 重新合成出来的：只替换眼睛区域的像素，
// 脸颊、腮红、嘴角、明暗都保持 idle 原样，整图切换也不会「变脸」。
import blinkUrl from './assets/dafeiyu/notail_blink_soft.png';
import shyUrl from './assets/dafeiyu/notail_shy.png';
import happyUrl from './assets/dafeiyu/notail_happy2.png';
import angryUrl from './assets/dafeiyu/notail_angry.png';
import claudeIdleUrl from './assets/claude/idle.png';
import claudeBlinkUrl from './assets/claude/blink.png';
import claudeShyUrl from './assets/claude/shy.png';
import claudeHappyUrl from './assets/claude/happy.png';
import claudeAngryUrl from './assets/claude/angry.png';
import grokIdleUrl from './assets/grok/idle.png';
import grokBlinkUrl from './assets/grok/blink.png';
import grokShyUrl from './assets/grok/shy.png';
import grokHappyUrl from './assets/grok/happy.png';
import grokAngryUrl from './assets/grok/angry.png';
import grokTailUrl from './assets/grok/tail.png';
import dragonIdleUrl from './assets/gpt_dragon/idle.png';
import dragonBlinkUrl from './assets/gpt_dragon/blink.png';
import dragonShyUrl from './assets/gpt_dragon/shy.png';
import dragonHappyUrl from './assets/gpt_dragon/happy.png';
import dragonAngryUrl from './assets/gpt_dragon/angry.png';
import catIdleUrl from './assets/gemini_cat/idle.png';
import catBlinkUrl from './assets/gemini_cat/blink.png';
import catShyUrl from './assets/gemini_cat/shy.png';
import catHappyUrl from './assets/gemini_cat/happy.png';
import catAngryUrl from './assets/gemini_cat/angry.png';
import catTailUrl from './assets/gemini_cat/tail.png';
import eyeLeftSocketUrl from './assets/dafeiyu/eyes/left-socket.png';
import eyeLeftIrisUrl from './assets/dafeiyu/eyes/left-iris.png';
import eyeRightSocketUrl from './assets/dafeiyu/eyes/right-socket.png';
import eyeRightIrisUrl from './assets/dafeiyu/eyes/right-iris.png';

export interface DaFeiYuLayout {
  logicalW: number;
  kbCenterX: number;
  kbCenterY: number;
  kbSurfaceY: number;
  clipKeyboardSurface: (ctx: CanvasRenderingContext2D, includeBezel?: boolean) => void;
  kbWidth: number;
  kbHeight: number;
  kbTiltRad: number;
  mouseBtnX: number;
  mouseBtnY: number;
  mouseNX: number;
  mouseLeft: boolean;
  mouseRight: boolean;
  mouseActiveAt: number;
  mouseClickAt: number;
  petEnergy: number;
  privacyMode: boolean;
  privacyTypingAt: number;
  is108: boolean;
}

interface HandState {
  x: number;
  y: number;
  tx: number;
  ty: number;
  lastAt: number;
  squash: number;
  heldVks: Set<number>;
}

interface WaterRipple {
  x: number;
  y: number;
  r: number;
  life: number;
}

interface FloatingParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  kind: 'heart' | 'drop';
}

/** 情绪粒子：💢 怒筋 / 🎵 音符。世界坐标，生命周期用毫秒时间轴（不用 setTimeout）。 */
interface EmoParticle {
  kind: 'rage' | 'note';
  born: number;
  life: number;
  x: number;
  y: number;
  phase: number;
}

/**
 * BigFish (大肥鱼 / 鲸鱼娘) companion renderer for KuroCat.
 * Uses MIT-licensed `PC2005-cloud/dsh-pet` (via `QCYTSN/dsh-dafeiyu`) armless/tailless sprites
 * with Live2D-style eye gaze tracking toward mouse/keyboard, procedural pure-round chibi hands,
 * plump flared maid sleeves, animated ocean-blue whale tail slapping right-edge keys,
 * calm hysteresis-locked typing-speed cheek blush, 3-limb simultaneous mouse+keyboard+tail
 * support, and adorable hands-covering-eyes password privacy mode.
 */
/** 两只眼睛在 224×278 立绘坐标系里的精确轮廓，眨眼覆盖和 Live2D 眼动共用 */
const DAFEIYU_EYES: ReadonlyArray<{
  side: -1 | 1;
  ix: number;
  iy: number;
  irx: number;
  iry: number;
  pts: ReadonlyArray<readonly [number, number]>;
}> = [
  {
    side: -1,
    ix: 84.5,
    iy: 137.4,
    irx: 9.7,
    iry: 10.2,
    pts: [
      [69.8, 132.8], [76.0, 128.0], [85.0, 127.4], [93.5, 129.4], [97.2, 134.5],
      [95.5, 143.5], [89.0, 147.2], [80.0, 147.2], [72.5, 143.8], [69.8, 138.0],
    ],
  },
  {
    side: 1,
    ix: 133.5,
    iy: 137.2,
    irx: 9.8,
    iry: 10.2,
    pts: [
      [120.8, 134.5], [124.5, 129.2], [133.5, 127.2], [142.5, 128.0], [148.2, 132.8],
      [148.2, 138.0], [145.5, 143.8], [138.0, 147.2], [129.0, 147.2], [122.5, 143.5],
    ],
  },
];

/** 人形角色可替换的部分：同一套动作逻辑，不同贴图与配件。 */
export type SkinSpriteKey = 'idle' | 'blink' | 'shy' | 'happy' | 'angry';

export interface HumanoidSkin {
  id: 'dafeiyu' | 'claude' | 'grok' | 'gpt_dragon' | 'gemini_cat';
  urls: Record<SkinSpriteKey, string>;
  /** 是否有鲸尾。Claude 没有，第三只手改由小铜章执行 */
  hasTail: boolean;
  /** 是否画程序化耳机 */
  hasHeadphones: boolean;
  /** 是否用程序化 Live2D 眼动（Claude 的眼睛已画进贴图） */
  useLiveEyes: boolean;
  /** 聊天气泡锚点（224×278 立绘空间） */
  chatAnchor: { x: number; y: number };
  /** 摸头时冒出的爱心图标 */
  heartEmoji: string;
  /** 摸头时冒出的另一半图标（大肥鱼是水滴，克劳德是小花） */
  dropEmoji: string;
  /** 音乐音符的主色 */
  noteColor: string;
  /** 耳机上的点缀色 */
  headphoneAccent: string;
  /** 程序化尾巴配色与形状（给了就用函数画，优先级最高） */
  tailStyle?: {
    bodyTop: string;
    bodyBottom: string;
    outline: string;
    baseRadius: number;
    bodyAnchor: { x: number; y: number };
    restTip: { x: number; y: number };
    maxReach: number;
  };
  /**
   * 贴图尾巴。给了就画贴图尾（Grok、后续的龙娘/猫娘）；
   * 没给则沿用大肥鱼的程序化鲸尾。
   */
  tail?: {
    url: string;
    /** 贴图内尾根的像素坐标 */
    root: { x: number; y: number };
    /** 贴图内尾尖的像素坐标 */
    tip: { x: number; y: number };
    /** 贴图像素 / 逻辑单位，用于保持尾巴粗细不随距离变化 */
    pixelsPerUnit: number;
    /** 尾尖刚性段长度（贴图像素），拍键时这一段保持原比例 */
    rigidTipPx: number;
    /** 挂点（224×278 立绘坐标，可超出画布） */
    bodyAnchor: { x: number; y: number };
    /** 待机时的接触点，使用同一立绘坐标，可伸到立绘右侧。 */
    restTip: { x: number; y: number };
    profile: 'cat' | 'spade';
    maxReach: number;
    maxAcrossBody: number;
  };
  /** 袖子与手的配色 */
  sleeve: {
    top: string;
    mid: string;
    bottom: string;
    outline: string;
    paw: string;
    pawOutline: string;
  };
}

export const SKIN_DAFEIYU: HumanoidSkin = {
  id: 'dafeiyu',
  urls: { idle: idleUrl, blink: blinkUrl, shy: shyUrl, happy: happyUrl, angry: angryUrl },
  hasTail: true,
  hasHeadphones: true,
  useLiveEyes: true,
  heartEmoji: '💙',
  dropEmoji: '💧',
  noteColor: '#8fe3e6',
  headphoneAccent: '#a6c7d8',
  chatAnchor: { x: 198, y: 90 },
  sleeve: {
    top: '#1f223b', mid: '#272b4b', bottom: '#31365e',
    outline: '#181a2e', paw: '#fde7df', pawOutline: '#3d2c35',
  },
};

export const SKIN_CLAUDE: HumanoidSkin = {
  id: 'claude',
  urls: {
    idle: claudeIdleUrl, blink: claudeBlinkUrl, shy: claudeShyUrl,
    happy: claudeHappyUrl, angry: claudeAngryUrl,
  },
  hasTail: false,
  // Claude 也有耳机，点缀色换成暖铜
  hasHeadphones: true,
  useLiveEyes: false,
  heartEmoji: '🧡',
  dropEmoji: '🌼',
  noteColor: '#ffb066',
  headphoneAccent: '#c9682f',
  chatAnchor: { x: 198, y: 90 },
  sleeve: {
    top: '#f8ecd7', mid: '#f2e0c8', bottom: '#d9bea2',
    outline: '#735947', paw: '#fcf1de', pawOutline: '#826550',
  },
};

export const SKIN_GROK: HumanoidSkin = {
  id: 'grok',
  urls: {
    idle: grokIdleUrl, blink: grokBlinkUrl, shy: grokShyUrl,
    happy: grokHappyUrl, angry: grokAngryUrl,
  },
  hasTail: true,
  hasHeadphones: true,
  useLiveEyes: false,
  heartEmoji: '🖤',
  dropEmoji: '♠️',
  noteColor: '#c94a6a',
  headphoneAccent: '#87233f',
  chatAnchor: { x: 198, y: 90 },
  tail: {
    url: grokTailUrl,
    root: { x: 29, y: 183 },
    tip: { x: 413, y: 51 },
    pixelsPerUnit: 3.8,
    rigidTipPx: 72,
    bodyAnchor: { x: 155, y: 209 },
    restTip: { x: 278, y: 156 },
    profile: 'spade',
    maxReach: 162,
    maxAcrossBody: 62,
  },
  sleeve: {
    top: '#493340', mid: '#35252e', bottom: '#251922',
    outline: '#231c25', paw: '#fff3ea', pawOutline: '#99797c',
  },
};

const DRAGON_WING_WINDOWS = [
  [[0, 174], [58, 174], [58, 217], [0, 253]],
  [[166, 174], [224, 174], [224, 253], [166, 217]],
] as const;

export const SKIN_GPT_DRAGON: HumanoidSkin = {
  id: 'gpt_dragon',
  urls: {
    idle: dragonIdleUrl, blink: dragonBlinkUrl, shy: dragonShyUrl,
    happy: dragonHappyUrl, angry: dragonAngryUrl,
  },
  hasTail: true,
  hasHeadphones: true,
  useLiveEyes: false,
  heartEmoji: '🤍',
  dropEmoji: '❄️',
  noteColor: '#c9a8f0',
  headphoneAccent: '#ab91ce',
  chatAnchor: { x: 198, y: 90 },
  tailStyle: {
    bodyTop: '#fbf8ff',
    bodyBottom: '#d9cbe8',
    outline: '#8d7a99',
    baseRadius: 18.5,
    bodyAnchor: { x: 158, y: 195 },
    restTip: { x: 268, y: 183 },
    maxReach: 151,
  },
  sleeve: {
    top: '#f6f2fa', mid: '#e5dcec', bottom: '#c5b4d6',
    outline: '#77667e', paw: '#f6e8e1', pawOutline: '#957d82',
  },
};

export const SKIN_GEMINI_CAT: HumanoidSkin = {
  id: 'gemini_cat',
  urls: {
    idle: catIdleUrl, blink: catBlinkUrl, shy: catShyUrl,
    happy: catHappyUrl, angry: catAngryUrl,
  },
  hasTail: true,
  hasHeadphones: true,
  useLiveEyes: false,
  heartEmoji: '💜',
  dropEmoji: '🐾',
  noteColor: '#c98ff0',
  headphoneAccent: '#b68de9',
  chatAnchor: { x: 198, y: 90 },
  tail: {
    url: catTailUrl,
    root: { x: 62, y: 90 },
    tip: { x: 571, y: 250 },
    pixelsPerUnit: 4.4,
    rigidTipPx: 70,
    bodyAnchor: { x: 166, y: 200 },
    restTip: { x: 270, y: 231 },
    profile: 'cat',
    maxReach: 146,
    maxAcrossBody: 52,
  },
  sleeve: {
    top: '#51447e', mid: '#362b67', bottom: '#2d2256',
    outline: '#32203d', paw: '#f8e5e4', pawOutline: '#98798c',
  },
};

export class DaFeiYuRenderer {
  private sprites: Record<'idle' | 'blink' | 'shy' | 'happy' | 'angry', HTMLImageElement>;
  /** 当前皮肤：决定贴图、配件开关与袖子配色 */
  private skin: HumanoidSkin = SKIN_DAFEIYU;

  /** 大肥鱼新版眼动图层：固定眼白 + 可移动虹膜，按交付说明的坐标合成 */
  private eyeLayers: Array<{
    socket: HTMLImageElement;
    iris: HTMLImageElement;
    scratch: HTMLCanvasElement;
    x: number;
    y: number;
    width: number;
    height: number;
  }> | null = null;
  private eyeLayersReady = false;
  /** 开心表情的滞回状态：避免 energy 在阈值附近逐帧横跳造成闪烁 */
  private happyLatch = false;

  private hairBangsCanvas: HTMLCanvasElement | null = null;
  private hairBangsAttempted = false;
  private headphoneLayer: HTMLCanvasElement | null = null;
  /** 贴图尾巴的图片（按皮肤加载） */
  private tailImg: HTMLImageElement | null = null;
  /** 前景与背后共用本帧已生成的贴图尾姿态。 */
  private tailSpriteDrawn = false;
  private airTap: { x: number; y: number; at: number } | null = null;
  private airAngle = 0;
  private tailPose: SpriteTailPose | null = null;

  private lastKeyAt = -10000;
  private lastKeyGazeAt = -10000;
  private lastKeyPtX = 214;
  private lastKeyPtY = 353;
  private lastMouseClickAt = -10000;
  private keyTimes: number[] = [];
  private typingHeat = 0;
  private blushLevel = 0;
  private moodTier: 0 | 1 | 2 = 0;
  private moodChangedAt = -10000;
  private nextBlinkAt = performance.now() + 3600 + Math.random() * 2600;
  private blinkUntil = 0;
  /** 本次眨眼的开始时刻，用来算闭合包络 */
  private blinkStart = 0;

  // ---- 急眼（rage）：独立的 0.8s 极短窗，与上面 2.8s 的腮红情绪完全解耦 ----
  private rageKeyTimes: number[] = [];
  private rageActive = false;
  private rageChangedAt = -10000;
  private rageEmitAt = 0;
  private rageBurstLeft = 0;

  // ---- 音乐态：外部 setMusicActive() 驱动（Rust 侧 CoreAudio 监听系统是否在出声）----
  private musicActive = false;
  private musicBlend = 0;
  private noteEmitAt = 0;

  // ---- 情绪粒子池 ----
  private emoParticles: EmoParticle[] = [];

  // Live2D eye gaze offset in native 224x278 sprite pixel coordinates
  private eyeGazeX = 0;
  private eyeGazeY = 0;

  private bodyShiftX = 0;
  private bodyShiftVel = 0;
  private bodyShiftTarget = 0;
  private bodyTilt = 0;
  private bodyTiltVel = 0;
  private bodyTiltTarget = 0;
  private bodyDiveY = 0;
  private bodyBob = 0;

  private leftHand: HandState = {
    x: 155,
    y: 312,
    tx: 155,
    ty: 312,
    lastAt: -10000,
    squash: 0,
    heldVks: new Set(),
  };
  private rightHand: HandState = {
    x: 235,
    y: 312,
    tx: 235,
    ty: 312,
    lastAt: -10000,
    squash: 0,
    heldVks: new Set(),
  };

  private tail = {
    initialized: false,
    relX: 84,
    relY: -36,
    activeWag: 0,
    slapAt: -10000,
    releaseAt: -10000,
    slapTargetX: 340,
    slapTargetY: 355,
    heldVks: new Map<number, { x: number; y: number }>(),
    squash: 0,
    phase: 0,
  };

  private ripples: WaterRipple[] = [];
  private particles: FloatingParticle[] = [];

  constructor() {
    const mk = (src: string) => {
      const img = new Image();
      img.src = src;
      return img;
    };
    this.sprites = {
      idle: mk(idleUrl),
      blink: mk(blinkUrl),
      shy: mk(shyUrl),
      happy: mk(happyUrl),
      angry: mk(angryUrl),
    };
    this.loadSkinSprites(SKIN_DAFEIYU);
  }

  /** 加载某套皮肤的尾巴贴图（没有尾巴的皮肤置空） */
  private loadSkinTail(skin: HumanoidSkin): void {
    if (!skin.tail) {
      this.tailImg = null;
      return;
    }
    const img = new Image();
    img.src = skin.tail.url;
    this.tailImg = img;
  }

  private loadSkinSprites(skin: HumanoidSkin): void {
    const mk = (src: string): HTMLImageElement => {
      const img = new Image();
      img.src = src;
      return img;
    };
    this.sprites = {
      idle: mk(skin.urls.idle),
      blink: mk(skin.urls.blink),
      shy: mk(skin.urls.shy),
      happy: mk(skin.urls.happy),
      angry: mk(skin.urls.angry),
    };
  }

  /** 切换人形皮肤，并清掉与旧皮肤绑定的缓存 */
  public setHumanoidSkin(skin: HumanoidSkin): void {
    if (this.skin.id === skin.id) return;
    this.resetTailMotion();
    this.skin = skin;
    this.loadSkinSprites(skin);
    this.hairBangsCanvas = null;
    this.hairBangsAttempted = false;
    this.headphoneLayer = null;
    this.loadSkinTail(skin);
  }

  public getSkinId(): 'dafeiyu' | 'claude' | 'grok' | 'gpt_dragon' | 'gemini_cat' {
    return this.skin.id;
  }

  public resetTailMotion(): void {
    this.airTap = null;
    this.airAngle = 0;
    this.tailPose = null;
    this.tailSpriteDrawn = false;
    this.tail.initialized = false;
    this.tail.relX = 84;
    this.tail.relY = -36;
    this.tail.heldVks.clear();
    this.tail.phase = 0;
    this.tail.slapAt = this.tail.releaseAt = -10000;
    this.tail.squash = 0;
  }

  public onPrivacyModeChanged(active: boolean): void {
    if (active) {
      this.leftHand.heldVks.clear();
      this.rightHand.heldVks.clear();
      this.resetTailMotion();
      this.ripples.length = 0;
    }
  }

  public onPrivacyTyping(): void {
    this.bodyBob = Math.min(0.65, this.bodyBob + 0.42);
  }

  public resetLeftHandForMouse(): void {
    this.leftHand.lastAt = -10000;
  }

  public onMouseAction(now: number = performance.now()): void {
    this.lastMouseClickAt = now;
  }

  public getHandBusyState(now: number): { leftHeld: number; rightHeld: number; rightBusy: boolean } {
    const leftHeld = this.leftHand.heldVks.size;
    const rightHeld = this.rightHand.heldVks.size;
    const rightBusy = rightHeld > 0 || now - this.rightHand.lastAt < 135;
    return { leftHeld, rightHeld, rightBusy };
  }

  public triggerTailPreview(pt: { x: number; y: number }, layout: DaFeiYuLayout): void {
    if (layout.privacyMode) return;
    const now = performance.now();
    if (this.startAirTapIfDistant(pt, layout, now)) return;
    this.lastKeyGazeAt = now;
    this.lastKeyPtX = pt.x;
    this.lastKeyPtY = pt.y;
    this.tail.slapAt = now;
    this.tail.releaseAt = now + 220;
    this.tail.slapTargetX = pt.x;
    this.tail.slapTargetY = pt.y;
    this.tail.squash = 1;
    this.bodyBob = Math.min(1.0, this.bodyBob + 0.55);
    const normX = Math.max(-1, Math.min(1, (pt.x - layout.kbCenterX) / (layout.kbWidth * 0.46)));
    this.bodyTiltTarget = normX * 0.065;
    this.bodyShiftTarget = normX * 8;
    this.ripples.push({ x: pt.x, y: pt.y, r: 6, life: 1 });
    this.ripples.push({ x: pt.x, y: pt.y, r: 2, life: 0.85 });
    this.spawnParticles(pt.x, pt.y - 8, 3, true);
  }

  public onKeyDown(
    vk: number,
    pt: { x: number; y: number },
    layout: DaFeiYuLayout,
    repeat: boolean,
    useTail: boolean,
  ): void {
    if (layout.privacyMode || repeat) return;
    const now = performance.now();
    this.lastKeyAt = now;
    this.lastKeyGazeAt = now;
    this.lastKeyPtX = pt.x;
    this.lastKeyPtY = pt.y;
    this.keyTimes.push(now);
    this.rageKeyTimes.push(now);
    this.bodyBob = Math.min(1.1, this.bodyBob + 0.72);

    const charX = layout.is108 ? 268 : 192;
    const normX = Math.max(-1, Math.min(1, (pt.x - layout.kbCenterX) / (layout.kbWidth * 0.46)));
    const mouseBusy = layout.mouseLeft || layout.mouseRight || now - layout.mouseActiveAt < 900;
    const isLeftSide = pt.x < layout.kbCenterX - 2;

    if (useTail && this.startAirTapIfDistant(pt, layout, now)) return;
    if (useTail) {
      // Animated ocean-blue whale tail slap onto any configured/smart key!
      this.tail.slapAt = now;
      this.tail.releaseAt = -10000;
      this.tail.heldVks.set(vk, pt);
      this.tail.slapTargetX = pt.x;
      this.tail.slapTargetY = pt.y;
      this.tail.squash = 1;
      if (!mouseBusy) {
        this.bodyTiltTarget = normX >= 0 ? -0.075 : 0.055;
        this.bodyShiftTarget = normX >= 0 ? -7 : 8;
      }
      this.ripples.push({ x: pt.x, y: pt.y, r: 6, life: 1 });
      this.ripples.push({ x: pt.x, y: pt.y, r: 2, life: 0.85 });
      this.spawnParticles(pt.x, pt.y - 8, 3, true);
    } else if (mouseBusy) {
      // Simultaneous mouse + keyboard: left hand stays glued on mouse, right hand taps main keyboard!
      const shiftBase = layout.is108 ? -88 : -38;
      const curCharX = charX + shiftBase;
      const comfortX = Math.max(curCharX - 10, Math.min(curCharX + 92, pt.x));
      const comfortY = Math.min(layout.kbCenterY + 6, pt.y);
      this.rightHand.tx = comfortX;
      this.rightHand.ty = comfortY;
      this.rightHand.lastAt = now;
      this.rightHand.squash = 1;
      this.rightHand.heldVks.add(vk);
    } else {
      // Cozy two-handed typing with gentle micro-sway (±5.5°)
      this.bodyTiltTarget = normX * 0.095;
      this.bodyShiftTarget = normX * (layout.is108 ? 22 : 13);
      const comfortX =
        charX +
        this.bodyShiftTarget +
        Math.max(-76, Math.min(76, (pt.x - charX) * 0.78));
      const comfortY = Math.min(layout.kbCenterY + 10, pt.y);
      if (isLeftSide) {
        this.leftHand.tx = comfortX;
        this.leftHand.ty = comfortY;
        this.leftHand.lastAt = now;
        this.leftHand.squash = 1;
        this.leftHand.heldVks.add(vk);
      } else {
        this.rightHand.tx = comfortX;
        this.rightHand.ty = comfortY;
        this.rightHand.lastAt = now;
        this.rightHand.squash = 1;
        this.rightHand.heldVks.add(vk);
      }
    }
  }

  public onKeyUp(vk: number): void {
    const now = performance.now();
    this.leftHand.heldVks.delete(vk);
    this.rightHand.heldVks.delete(vk);
    if (this.tail.heldVks.has(vk)) {
      this.tail.heldVks.delete(vk);
      if (this.tail.heldVks.size === 0) {
        this.tail.releaseAt = now;
      } else {
        // The most recently pressed key that is still held owns the tail.
        for (const pt of this.tail.heldVks.values()) {
          this.tail.slapTargetX = pt.x;
          this.tail.slapTargetY = pt.y;
        }
      }
    }
  }

  private spawnParticles(x: number, y: number, count: number, onlyDrop: boolean): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * (onlyDrop ? 28 : 48),
        y: y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * (onlyDrop ? 2.2 : 0.8),
        vy: -1.1 - Math.random() * 1.2,
        life: 1,
        kind: onlyDrop ? 'drop' : Math.random() > 0.45 ? 'heart' : 'drop',
      });
    }
  }

  public update(dt: number, now: number, layout: DaFeiYuLayout): void {
    this.bodyBob *= Math.exp(-12 * dt);

    const isHappy = this.computeHappy(layout.petEnergy, layout.privacyMode);
    const isTyping =
      !layout.privacyMode &&
      (now - this.lastKeyAt < 550 ||
        this.tail.heldVks.size > 0 ||
        this.leftHand.heldVks.size > 0 ||
        this.rightHand.heldVks.size > 0);
    const mouseMode =
      !layout.privacyMode &&
      !isHappy &&
      (layout.mouseLeft || layout.mouseRight || now - layout.mouseActiveAt < 900);

    // 1) Calm 2.8s typing-speed window + hysteresis-locked blush mood (min 2.2s dwell, zero flicker!)
    while (this.keyTimes.length && now - this.keyTimes[0] > 2800) {
      this.keyTimes.shift();
    }
    const typingCPS = this.keyTimes.length / 2.8;
    const heatTarget = layout.privacyMode
      ? 0
      : Math.min(1, Math.max(0, (typingCPS - 2.4) / 5.4));
    if (heatTarget > this.typingHeat) {
      this.typingHeat += (heatTarget - this.typingHeat) * (1 - Math.exp(-2.2 * dt));
    } else {
      this.typingHeat += (heatTarget - this.typingHeat) * (1 - Math.exp(-0.65 * dt));
    }

    const dwell = now - this.moodChangedAt;
    if (this.moodTier === 0) {
      if (this.typingHeat >= 0.40 && dwell >= 1400) {
        this.moodTier = 1;
        this.moodChangedAt = now;
      }
    } else if (this.moodTier === 1) {
      if (this.typingHeat >= 0.78 && dwell >= 1800) {
        this.moodTier = 2;
        this.moodChangedAt = now;
      } else if (this.typingHeat < 0.22 && dwell >= 2200) {
        this.moodTier = 0;
        this.moodChangedAt = now;
      }
    } else if (this.moodTier === 2) {
      if (this.typingHeat < 0.55 && dwell >= 2200) {
        this.moodTier = 1;
        this.moodChangedAt = now;
      }
    }

    // 1b) 急眼（rage）—— 注意：这里刻意不复用上面的 moodTier / typingHeat。
    // 上面那套是 2.8 秒滑动平均，专为"持续打字的腮红"设计；
    // 用户狂按 1 秒敲 15 下时，平均值只有 15/2.8≈5.4 CPS，永远够不到 tier 2 的阈值。
    // 所以要抓"突发暴走"，必须单独开一条 0.8 秒的极短窗。
    while (this.rageKeyTimes.length && now - this.rageKeyTimes[0] > 800) {
      this.rageKeyTimes.shift();
    }
    const burstCount = this.rageKeyTimes.length;
    const rageDwell = now - this.rageChangedAt;

    if (layout.privacyMode) {
      if (this.rageActive) {
        this.rageActive = false;
        this.rageChangedAt = now;
      }
    } else if (!this.rageActive) {
      if (burstCount >= 7) {
        this.rageActive = true;
        this.rageChangedAt = now;
        this.rageEmitAt = now;
        this.rageBurstLeft = 2; // 开场连喷 3 个：0ms / 150ms / 300ms
      }
    } else if (burstCount <= 3 && rageDwell >= 2000) {
      // 滞回退出：必须真的停下来（窗口内 ≤3 次）且已气满 2 秒
      this.rageActive = false;
      this.rageChangedAt = now;
    }

    // 1c) 音乐态平滑（150ms 淡入 / 300ms 淡出）
    this.musicBlend +=
      ((this.musicActive ? 1 : 0) - this.musicBlend) *
      (1 - Math.exp(-(this.musicActive ? 6.7 : 3.3) * dt));

    // 1d) 发射 💢 / 🎵（统一在 now 时间轴上算，不用 setTimeout/setInterval）
    if (this.rageActive || this.musicBlend > 0.05) {
      const gEmit = this.computeGeom(now, layout);
      if (this.rageActive && now >= this.rageEmitAt) {
        const sx = (Math.random() < 0.5 ? 0.285 : 0.715) + (Math.random() - 0.5) * 0.05;
        const sy = 0.072 + Math.random() * 0.03;
        const wp = gEmit.spritePointToWorld(sx, sy);
        this.spawnEmo(now, 'rage', wp.x, wp.y);
        if (this.rageBurstLeft > 0) {
          this.rageBurstLeft--;
          this.rageEmitAt = now + 150;
        } else {
          this.rageEmitAt = now + 1500; // 气还没消就每 1.5s 补一个
        }
      }
      if (this.musicBlend > 0.5 && now >= this.noteEmitAt) {
        const nx = 0.20 + Math.random() * 0.60;
        const ny = 0.16 + Math.random() * 0.08;
        const wp = gEmit.spritePointToWorld(nx, ny);
        this.spawnEmo(now, 'note', wp.x, wp.y);
        this.noteEmitAt = now + 700;
      }
    }

    // 清理过期情绪粒子
    for (let i = this.emoParticles.length - 1; i >= 0; i--) {
      if (now - this.emoParticles[i].born >= this.emoParticles[i].life) {
        this.emoParticles.splice(i, 1);
      }
    }

    // 急眼时腮红直接用贴图里画好的那层，不再叠加程序腮红（否则会红到发黑）
    const targetBlush = this.rageActive
      ? 0
      : Math.max(
          this.typingHeat * 0.92,
          isHappy ? 0.45 : 0,
          layout.privacyMode ? 0.46 : 0,
          this.moodTier === 1 ? 0.55 : this.moodTier === 2 ? 0.85 : 0,
        );
    this.blushLevel += (targetBlush - this.blushLevel) * (1 - Math.exp(-3.2 * dt));

    // Natural calm blinking every 4.5 - 7.2s（气头上不眨眼，否则会闪）
    if (now >= this.nextBlinkAt) {
      if (this.rageActive) {
        this.nextBlinkAt = now + 600;
      } else {
        this.blinkUntil = now + 135;
        this.blinkStart = now;
        this.nextBlinkAt = now + 4500 + Math.random() * 2700;
      }
    }

    const charX = layout.is108 ? 268 : 192;
    if (isHappy && Math.random() < 0.06) {
      this.spawnParticles(charX + this.bodyShiftX, 120, 1, false);
    } else if (!layout.privacyMode && this.moodTier === 2 && Math.random() < 0.025) {
      this.spawnParticles(charX + this.bodyShiftX, 124, 1, false);
    }

    // 2) Body spring physics
    if (layout.privacyMode) {
      this.bodyShiftTarget = 0;
      const shySway =
        Math.sin(now * 0.0042) * 0.032 +
        (now - layout.privacyTypingAt < 240 ? Math.sin(now * 0.04) * 0.024 : 0);
      this.bodyTiltTarget = shySway;
      this.bodyDiveY *= Math.exp(-9 * dt);
    } else if (mouseMode) {
      const baseShift = layout.is108 ? -125 : -38;
      this.bodyShiftTarget = baseShift + (layout.mouseNX - 0.5) * 12;
      this.bodyTiltTarget = -0.10;
      this.bodyDiveY += (8 - this.bodyDiveY) * (1 - Math.exp(-10 * dt));
    } else if (!isTyping) {
      this.bodyShiftTarget = 0;
      this.bodyTiltTarget = 0;
      this.bodyDiveY *= Math.exp(-9 * dt);
    } else {
      this.bodyDiveY *= Math.exp(-9 * dt);
    }

    const shiftAcc = (this.bodyShiftTarget - this.bodyShiftX) * 160 - this.bodyShiftVel * 18;
    this.bodyShiftVel += shiftAcc * dt;
    this.bodyShiftX += this.bodyShiftVel * dt;

    const tiltAcc = (this.bodyTiltTarget - this.bodyTilt) * 180 - this.bodyTiltVel * 17;
    this.bodyTiltVel += tiltAcc * dt;
    this.bodyTilt += this.bodyTiltVel * dt;

    // 2a) Live2D eye gaze tracking toward active mouse click / keyboard key / whale-tail slap!
    const lastClickTs = Math.max(this.lastMouseClickAt, layout.mouseClickAt || -10000);
    const activeMouseClick =
      !layout.privacyMode &&
      !isHappy &&
      (layout.mouseLeft || layout.mouseRight || now - lastClickTs < 950);
    const activeKeyGaze =
      !layout.privacyMode &&
      !isHappy &&
      (now - this.lastKeyGazeAt < 950 ||
        this.leftHand.heldVks.size > 0 ||
        this.rightHand.heldVks.size > 0 ||
        this.tail.heldVks.size > 0);

    let gazeTx = 0;
    let gazeTy = 0;
    let hasActiveLookTarget = false;
    let targetWX = 0;
    let targetWY = 0;

    if (activeMouseClick && (!activeKeyGaze || lastClickTs >= this.lastKeyGazeAt)) {
      hasActiveLookTarget = true;
      targetWX = layout.mouseBtnX;
      targetWY = layout.mouseBtnY;
    } else if (activeKeyGaze) {
      hasActiveLookTarget = true;
      targetWX = this.lastKeyPtX;
      targetWY = this.lastKeyPtY;
    } else if (mouseMode) {
      hasActiveLookTarget = true;
      targetWX = layout.mouseBtnX;
      targetWY = layout.mouseBtnY;
    }

    if (hasActiveLookTarget) {
      const g = this.computeGeom(now, layout);
      const eyeWorld = g.spritePointToWorld(0.49, 0.495);
      const wdx = targetWX - eyeWorld.x;
      const wdy = targetWY - eyeWorld.y;
      const c = Math.cos(-this.bodyTilt);
      const s = Math.sin(-this.bodyTilt);
      const localDx = wdx * c - wdy * s;
      const localDy = wdx * s + wdy * c;
      gazeTx = Math.max(-4.6, Math.min(4.6, localDx / 21));
      gazeTy = Math.max(0.0, Math.min(4.3, localDy / 29));
    }

    const gazeRate = hasActiveLookTarget ? 24 : 8.5;
    const gazeLerp = 1 - Math.exp(-gazeRate * dt);
    this.eyeGazeX += (gazeTx - this.eyeGazeX) * gazeLerp;
    this.eyeGazeY += (gazeTy - this.eyeGazeY) * gazeLerp;

    // 2b) Whale tail physics (relative to waist anchor so rapid body shifts NEVER detach the tail!)
    const gTail = this.computeGeom(now, layout);
    const tailRoot = this.tailAnchor(gTail);
    const wagSpeed = isHappy
      ? 0.015
      : this.typingHeat > 0.45
        ? 0.014
        : isTyping
          ? 0.0082
          : 0.0042;
    const idleWag = Math.sin(now * wagSpeed) * (isHappy ? 0.34 : 0.16 + this.typingHeat * 0.16);
    const tailAge = Math.max(0, now - this.tail.slapAt);
    const tailGeometry = this.skin.tailStyle ?? this.skin.tail;
    const holdingSlap =
      !layout.privacyMode &&
      (this.tail.heldVks.size > 0 || (this.tail.slapAt > 0 && tailAge < 260));
    let targetPhase = 0;
    if (holdingSlap) {
      targetPhase = Math.min(1, tailAge / 65);
      if (tailGeometry) targetPhase = Math.max(this.tail.phase, targetPhase);
    } else if (!layout.privacyMode && this.tail.slapAt > 0) {
      const holdEnd = Math.max(this.tail.slapAt + 260, this.tail.releaseAt);
      const retElapsed = Math.max(0, now - holdEnd);
      targetPhase = Math.max(0, 1 - retElapsed / 220);
    }
    const spriteTail = this.skin.tail;
    let flick = 0;
    if (spriteTail && this.airTap) {
      const age = now - this.airTap.at;
      if (age >= 330 || layout.privacyMode) this.airTap = null;
      else flick = Math.max(0, Math.min(1, age / 85, (330 - age) / 165));
    }
    targetPhase = Math.max(targetPhase, flick);
    this.tail.phase += (targetPhase - this.tail.phase) * (1 - Math.exp(-34 * dt));
    if (this.tail.phase < 0.002 && targetPhase === 0) this.tail.phase = 0;

    let slapOffX = this.tail.slapTargetX - tailRoot.x;
    let slapOffY = this.tail.slapTargetY - tailRoot.y;
    if (spriteTail) {
      // Finish returning towards the last flick target even after its timer expires.
      // When another key is held, blend back towards that key instead.
      if (this.airTap) {
        const weight = this.tail.heldVks.size ? flick : 1;
        slapOffX += (this.airTap.x - tailRoot.x - slapOffX) * weight;
        slapOffY += (this.airTap.y - tailRoot.y - slapOffY) * weight;
      }
      // Allow the small recoil of the torso after key-down. A held nearby key
      // stays under the tail tip while the pet settles into its typing pose.
      const recoilRoom = this.tail.heldVks.size && !this.airTap ? 14 : 0;
      slapOffX = Math.max(-spriteTail.maxAcrossBody - recoilRoom, slapOffX);
      const length = Math.hypot(slapOffX, slapOffY);
      const reach = spriteTail.maxReach + recoilRoom;
      if (length > reach) {
        slapOffX *= reach / length;
        slapOffY *= reach / length;
      }
    }
    const phase = this.tail.phase;
    let targetRelX: number;
    let targetRelY: number;
    let tLerp = 1 - Math.exp(-36 * dt);

    if (tailGeometry) {
      const rest = tailGeometry.restTip;
      const restWorld = gTail.spritePointToWorld(rest.x / 224, rest.y / 278);
      const idleOffX = Math.min(layout.logicalW - 14, restWorld.x) - tailRoot.x + Math.sin(now * wagSpeed) * 4;
      const idleOffY = restWorld.y - tailRoot.y + Math.cos(now * wagSpeed) * 3;
      const surfaceOffY = slapOffY + layout.kbSurfaceY - layout.kbCenterY;
      const v = 1 - phase;
      const sideX = Math.min(layout.logicalW - 14 - tailRoot.x, Math.max(idleOffX * 0.96, slapOffX + 10));
      const edgeOffY = layout.kbSurfaceY - layout.kbHeight / 2 - tailRoot.y;
      targetRelX = v ** 3 * idleOffX + 3 * v * v * phase * idleOffX
        + 3 * v * phase * phase * sideX + phase ** 3 * slapOffX;
      targetRelY = v ** 3 * idleOffY + 3 * v * v * phase * (edgeOffY + 7)
        + 3 * v * phase * phase * (surfaceOffY + 19) + phase ** 3 * surfaceOffY;
      if (!this.tail.initialized) tLerp = 1;
    } else {
      // The classic fluke supplies the curvature itself. Its contact point
      // travels straight from the short resting pose to the selected key.
      const maxIdleOffX = Math.max(54, Math.min(86, layout.logicalW - 26 - tailRoot.x));
      const idleOffX = maxIdleOffX + Math.sin(now * wagSpeed) * 9;
      const idleOffY = -36 + Math.cos(now * wagSpeed * 1.15) * 7;
      targetRelX = idleOffX + (slapOffX - idleOffX) * phase;
      targetRelY = idleOffY + (slapOffY - idleOffY) * phase;
    }
    const style = this.skin.tailStyle;
    if (style) {
      const factor = Math.min(1, style.maxReach / Math.max(1, Math.hypot(targetRelX, targetRelY)));
      targetRelX *= factor;
      targetRelY *= factor;
      if (this.airTap && now - this.airTap.at >= 235) this.airTap = null;
      let turn = 0;
      if (this.airTap) {
        const toward = Math.atan2(this.airTap.y - tailRoot.y, this.airTap.x - tailRoot.x);
        // Swing low enough to read in front of the desk even for a distant side key.
        const length = Math.max(1, Math.hypot(targetRelX, targetRelY));
        const clearance = layout.kbSurfaceY - layout.kbHeight / 2 + 18 - tailRoot.y;
        const minimumDip = Math.asin(Math.max(0, Math.min(.85, clearance / length)));
        const heading = Math.max(minimumDip, Math.min(Math.PI - minimumDip, toward));
        const angle = heading - Math.atan2(targetRelY, targetRelX);
        turn = Math.atan2(Math.sin(angle), Math.cos(angle));
      }
      // An air tap swings the existing silhouette around the waist at unit scale.
      this.airAngle += (turn - this.airAngle) * (1 - Math.exp(-18 * dt));
      if (!this.airTap && Math.abs(this.airAngle) < .001) this.airAngle = 0;
    }
    this.tail.initialized = true;
    this.tail.relX += (targetRelX - this.tail.relX) * tLerp;
    this.tail.relY += (targetRelY - this.tail.relY) * tLerp;
    this.tail.squash *= Math.exp(-11 * dt);
    this.tail.activeWag = idleWag * (1 - this.tail.phase) + -0.08 * this.tail.phase;

    // 3) Ripples & particles
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += 58 * dt;
      rp.life -= 2.2 * dt;
      if (rp.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.022 * (dt * 60);
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  private tailAnchor(g: ReturnType<DaFeiYuRenderer['computeGeom']>) {
    const anchor = (this.skin.tailStyle ?? this.skin.tail)?.bodyAnchor;
    return anchor ? g.spritePointToWorld(anchor.x / 224, anchor.y / 278) : g.spritePointToWorld(0.56, 0.785);
  }

  private computeGeom(now: number, layout: DaFeiYuLayout) {
    const charX = layout.is108 ? 268 : 192;
    const baseCharY = layout.is108 ? 366 : 364;
    const breath = Math.sin(now * 0.0034) * 2.2 + this.bodyBob * 3.8 + this.bodyDiveY;
    const charCenterX = charX + this.bodyShiftX;
    const charBaseY = baseCharY + breath;
    const drawW = layout.is108 ? 268 : 262;
    const drawH = drawW * (278 / 224);
    const pivotOff = 48;
    const pivotY = charBaseY - pivotOff;

    const spritePointToWorld = (normX: number, normY: number) => {
      const lx = (normX - 0.5) * drawW;
      const ly = normY * drawH - drawH + pivotOff;
      const c = Math.cos(this.bodyTilt);
      const s = Math.sin(this.bodyTilt);
      return {
        x: charCenterX + lx * c - ly * s,
        y: pivotY + lx * s + ly * c,
      };
    };

    return {
      charCenterX,
      charBaseY,
      drawW,
      drawH,
      pivotOff,
      pivotY,
      spritePointToWorld,
    };
  }

  /**
   * 开心用滞回判断：高于 0.28 才开心，低于 0.22 才收起来。
   * 原来直接用 petEnergy > 0.25，能量在阈值附近抖动时表情会逐帧反复切换。
   */
  private computeHappy(energy: number, privacy: boolean): boolean {
    if (privacy) {
      this.happyLatch = false;
      return false;
    }
    if (this.happyLatch) {
      if (energy < 0.22) this.happyLatch = false;
    } else if (energy > 0.28) {
      this.happyLatch = true;
    }
    return this.happyLatch;
  }

  private ensureHairBangsCanvas(img: HTMLImageElement): HTMLCanvasElement | null {
    if (this.hairBangsAttempted) return this.hairBangsCanvas;
    if (!img.complete || img.naturalWidth <= 0) return null;
    this.hairBangsAttempted = true;
    try {
      const cropX = 60;
      const cropY = 105;
      const cropW = 102;
      const cropH = 42;
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = 224;
      srcCanvas.height = 278;
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (!sctx) return null;
      sctx.drawImage(img, 0, 0, 224, 278);
      const idata = sctx.getImageData(cropX, cropY, cropW, cropH);
      const d = idata.data;
      for (let ly = 0; ly < cropH; ly++) {
        const y = cropY + ly;
        for (let lx = 0; lx < cropW; lx++) {
          const x = cropX + lx;
          const idx = (ly * cropW + lx) * 4;
          const r = d[idx];
          const g = d[idx + 1];
          const b = d[idx + 2];
          const a = d[idx + 3];
          const inCenterBangs =
            (x >= 96 && x <= 122 && y <= 137) || (x >= 100 && x <= 118 && y <= 141);
          const inOuterHair = (x <= 69 || x >= 149) && y <= 145;
          const isHairPixel =
            a > 90 && ((r < 175 && b >= r - 6) || (r < 125 && g < 120 && b < 165));
          if (!((inCenterBangs || inOuterHair) && isHairPixel)) {
            d[idx + 3] = 0;
          }
        }
      }
      const out = document.createElement('canvas');
      out.width = cropW;
      out.height = cropH;
      const octx = out.getContext('2d');
      if (!octx) return null;
      octx.putImageData(idata, 0, 0);
      this.hairBangsCanvas = out;
      return out;
    } catch {
      return null;
    }
  }

  private traceClosedSpline(
    ctx: CanvasRenderingContext2D,
    pts: ReadonlyArray<readonly [number, number]>,
  ): void {
    const n = pts.length;
    if (n < 3) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
      const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
      const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
      const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2[0], p2[1]);
    }
    ctx.closePath();
  }

  /**
   * Draws Live2D-style moving sapphire eyes in native 224x278 sprite space when looking toward mouse/keyboard.
   * Smoothly crossfades to 100% original untouched sprite pixels when looking straight ahead at rest.
   */
  /** 预建左右眼白 + 虹膜的临时画布（各一次） */
  private ensureEyeLayers(): typeof this.eyeLayers {
    if (this.eyeLayersReady) return this.eyeLayers;
    const mk = (src: string): HTMLImageElement => {
      const img = new Image();
      img.src = src;
      return img;
    };
    const socketL = mk(eyeLeftSocketUrl);
    const irisL = mk(eyeLeftIrisUrl);
    const socketR = mk(eyeRightSocketUrl);
    const irisR = mk(eyeRightIrisUrl);
    if (![socketL, irisL, socketR, irisR].every((i) => i.complete && i.naturalWidth > 0)) {
      return null; // 还没解码完，下一帧再试
    }
    const makeScratch = (img: HTMLImageElement): HTMLCanvasElement => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      return c;
    };
    this.eyeLayers = [
      { socket: socketL, iris: irisL, scratch: makeScratch(socketL), x: 65, y: 120, width: 38, height: 32 },
      { socket: socketR, iris: irisR, scratch: makeScratch(socketR), x: 115, y: 119, width: 39, height: 33 },
    ];
    this.eyeLayersReady = true;
    return this.eyeLayers;
  }

  private renderLiveEyes(
    ctx: CanvasRenderingContext2D,
    gazeX: number,
    gazeY: number,
    idleImg: HTMLImageElement,
  ): void {
    if (!this.skin.useLiveEyes) return;

    // 大肥鱼改用交付的眼动图层：固定眼白 + 移动虹膜，保留原画质感。
    // Claude 的五官已画进贴图，useLiveEyes 为 false，走不到这里。
    if (this.skin.id === 'dafeiyu') {
      const layers = this.ensureEyeLayers();
      if (layers) {
        const dx = gazeX * 0.6;
        const dy = gazeY * 0.5;
        const blend = Math.min(1, Math.hypot(dx, dy) / 0.6);
        if (blend > 0.005) {
          ctx.save();
          ctx.globalAlpha *= blend;
          for (const eye of layers) {
            const local = eye.scratch.getContext('2d');
            if (!local) continue;
            local.globalCompositeOperation = 'source-over';
            local.clearRect(0, 0, eye.scratch.width, eye.scratch.height);
            local.drawImage(eye.socket, 0, 0);
            local.globalCompositeOperation = 'source-atop';
            local.drawImage(eye.iris, dx * 4, dy * 4);
            ctx.drawImage(eye.scratch, eye.x, eye.y, eye.width, eye.height);
          }
          ctx.restore();
        }
        // 跳过旧的几何虹膜与刘海重贴，避免盖住新眼睛
        return;
      }
    }

    const gazeMag = Math.hypot(gazeX, gazeY);
    const alpha = Math.min(1, gazeMag / 0.55);
    if (alpha <= 0.02) return;

    const eyes = DAFEIYU_EYES;

    ctx.save();
    ctx.globalAlpha = alpha;

    for (const e of eyes) {
      ctx.save();
      this.traceClosedSpline(ctx, e.pts);
      ctx.clip();

      // 1) Warm anime sclera + cool-lavender upper-lash cast shadow
      const scleraGrad = ctx.createLinearGradient(0, 127, 0, 146);
      scleraGrad.addColorStop(0.0, '#c0b4c8');
      scleraGrad.addColorStop(0.28, '#e8dce2');
      scleraGrad.addColorStop(0.58, '#f6ecf0');
      scleraGrad.addColorStop(1.0, '#faf3f5');
      ctx.fillStyle = scleraGrad;
      ctx.fillRect(e.ix - 18, 125, 36, 25);

      // 2) Moving ocean-sapphire iris (matched 1:1 to notail_idle.png)
      const icx = e.ix + gazeX;
      const icy = e.iy + gazeY;
      const irx = e.irx;
      const iry = e.iry;

      ctx.fillStyle = '#1a2446';
      ctx.beginPath();
      ctx.ellipse(icx, icy, irx, iry, 0, 0, Math.PI * 2);
      ctx.fill();

      const irisGrad = ctx.createLinearGradient(icx, icy - iry * 0.92, icx, icy + iry * 0.92);
      irisGrad.addColorStop(0.0, '#162654');
      irisGrad.addColorStop(0.36, '#28407c');
      irisGrad.addColorStop(0.66, '#5898ca');
      irisGrad.addColorStop(0.88, '#b6e4f6');
      irisGrad.addColorStop(1.0, '#90b8cc');
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(icx, icy, irx * 0.91, iry * 0.91, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(164, 226, 248, 0.62)';
      ctx.beginPath();
      ctx.ellipse(icx, icy + iry * 0.44, irx * 0.62, iry * 0.30, 0, 0, Math.PI * 2);
      ctx.fill();

      // Deep central pupil with subtle gaze parallax
      const pcx = icx + gazeX * 0.22;
      const pcy = icy + gazeY * 0.22 - 0.4;
      const prx = irx * 0.42;
      const pry = iry * 0.46;
      ctx.fillStyle = 'rgba(10, 30, 74, 0.92)';
      ctx.beginPath();
      ctx.ellipse(pcx, pcy, prx, pry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(4, 18, 52, 0.96)';
      ctx.beginPath();
      ctx.ellipse(pcx, pcy, prx * 0.52, pry * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();

      // Soft upper-lash shadow across top of iris
      ctx.fillStyle = 'rgba(18, 28, 64, 0.40)';
      ctx.beginPath();
      ctx.ellipse(icx, icy - iry * 0.72, irx * 0.95, iry * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glossy starlight catchlights
      const hlX = icx + (e.side === -1 ? 0.6 : -0.3);
      const hlY = icy - iry * 0.50;
      ctx.fillStyle = 'rgba(244, 250, 255, 0.97)';
      ctx.beginPath();
      ctx.arc(hlX, hlY, 2.1, 0, Math.PI * 2);
      ctx.fill();

      const hl2X = icx + (e.side === -1 ? -3.4 : 3.4);
      const hl2Y = icy + iry * 0.30;
      ctx.fillStyle = 'rgba(235, 250, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(hl2X, hl2Y, 0.85, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // Re-composite exact center bangs & outer side hair ON TOP of eye sockets!
    const bangs = this.ensureHairBangsCanvas(idleImg);
    if (bangs) {
      ctx.drawImage(bangs, 60, 105);
    }

    ctx.restore();
  }

  /** Layer 1 (drawn BEFORE keyboard & mouse): waist-anchored whale tail + BigFish sprite + Live2D eyes + soft blush. */
  public renderBody(ctx: CanvasRenderingContext2D, now: number, layout: DaFeiYuLayout): void {
    const g = this.computeGeom(now, layout);
    const isHappy = this.computeHappy(layout.petEnergy, layout.privacyMode);
    const isBlinking = now < this.blinkUntil;

    // Draw whale tail behind body sprite & keyboard so its root emerges naturally from her waist
    // and NEVER floats on top of the keyboard or detaches when shifting left for mouseMode (Fixes #11).
    const tailRoot = this.tailAnchor(g);
    const tipX = tailRoot.x + this.tail.relX;
    const tipY = tailRoot.y + this.tail.relY;
    this.tailSpriteDrawn = false;
    if (this.skin.tailStyle) {
      this.drawProceduralTail(ctx, tailRoot, { x: tipX, y: tipY }, this.tail.phase);
    } else if (this.skin.tail) {
      this.tailSpriteDrawn = this.drawSpriteTail(ctx, now, 'back', layout);
    } else {
      this.drawWhaleTail(
        ctx,
        tailRoot.x,
        tailRoot.y,
        tipX,
        tipY,
        this.tail.phase,
        this.tail.activeWag,
        layout.logicalW,
        'back',
      );
    }

    let exprKey: 'idle' | 'blink' | 'shy' | 'happy' | 'angry' = 'idle';
    if (layout.privacyMode) exprKey = 'blink';
    else if (this.rageActive) exprKey = 'angry'; // 急眼优先级最高：盖过开心与害羞
    else if (isHappy || this.moodTier === 2) exprKey = 'happy';
    else if (this.moodTier === 1) exprKey = 'shy';
    else if (isBlinking) exprKey = 'blink';

    const img = this.sprites[exprKey] || this.sprites.idle;
    if (img && img.complete && img.naturalWidth > 0) {
      const stretchX = 1 + this.bodyBob * 0.022;
      const stretchY = 1 - this.bodyBob * 0.018;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, layout.logicalW, layout.kbCenterY - layout.kbHeight * 0.36);
      if (this.skin.id === 'gpt_dragon') {
        // Add only the two outer wings, in their moving sprite coordinates, to the fixed desk clip.
        // The tapered lower edges run through the transparent gaps between the wing tips and skirt.
        const pivotY = 1 - g.pivotOff / g.drawH;
        const wingPoint = (x: number, y: number) => g.spritePointToWorld(
          0.5 + (x / 224 - 0.5) * stretchX,
          pivotY + (y / 278 - pivotY) * stretchY,
        );
        for (const corners of DRAGON_WING_WINDOWS) {
          corners.forEach(([x, y], i) => {
            const p = wingPoint(x, y);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.closePath();
        }
      }
      ctx.clip();
      ctx.translate(g.charCenterX, g.pivotY);
      ctx.rotate(this.bodyTilt);
      ctx.scale(stretchX, stretchY);
      ctx.drawImage(img, -g.drawW * 0.5, -g.drawH + g.pivotOff, g.drawW, g.drawH);

      // Live2D eye gaze toward mouse/keyboard when eyes are open
      if (exprKey === 'idle') {
        ctx.save();
        ctx.translate(-g.drawW * 0.5, -g.drawH + g.pivotOff);
        ctx.scale(g.drawW / 224, g.drawH / 278);
        this.renderLiveEyes(ctx, this.eyeGazeX, this.eyeGazeY, this.sprites.idle);
        ctx.restore();
      }

      // Soft natural watercolor cheek blush strictly BELOW her eyes
      if (this.blushLevel > 0.08) {
        const cheeks = [
          { x: (0.372 - 0.5) * g.drawW, y: 0.562 * g.drawH - g.drawH + g.pivotOff },
          { x: (0.616 - 0.5) * g.drawW, y: 0.562 * g.drawH - g.drawH + g.pivotOff },
        ];
        for (const ch of cheeks) {
          const rX = 11.5 + this.blushLevel * 4.5;
          const rY = 6.2 + this.blushLevel * 2.2;
          const grad = ctx.createRadialGradient(ch.x, ch.y, 1, ch.x, ch.y, rX);
          grad.addColorStop(0, `rgba(255, 110, 148, ${(this.blushLevel * 0.46).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(255, 138, 170, ${(this.blushLevel * 0.22).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 140, 170, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(ch.x, ch.y, rX, rY, 0, 0, Math.PI * 2);
          ctx.fill();

          if (this.blushLevel > 0.52) {
            const lineA = Math.min(1, (this.blushLevel - 0.52) / 0.40) * 0.36;
            ctx.strokeStyle = `rgba(235, 88, 132, ${lineA.toFixed(3)})`;
            ctx.lineWidth = 1.05;
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (const ox of [-3.4, 0, 3.4]) {
              ctx.moveTo(ch.x + ox - 0.9, ch.y + 1.8);
              ctx.lineTo(ch.x + ox + 1.0, ch.y - 1.5);
            }
            ctx.stroke();
          }
        }
      }

      // 耳机：音乐播放时淡入。程序化绘制，比例可控 —— 耳罩正好压在她两侧的鱼鳍耳上
      if (this.musicBlend > 0.02) {
        ctx.save();
        ctx.translate(-g.drawW * 0.5, -g.drawH + g.pivotOff);
        ctx.scale(g.drawW / 224, g.drawH / 278);
        this.drawHeadphone(ctx, now, Math.min(1, this.musicBlend));
        ctx.restore();
      }
      ctx.restore();
    }

    // While reaching, the tail rounds the lower costume before crossing the
    // keyboard. Paint that short bridge here so the cap does not cut the tail off.
    if (this.tailSpriteDrawn && this.tailPose && this.tail.phase > 0) {
      const tip = this.tailPose.stations[this.tailPose.stations.length - 1];
      const edge = layout.kbSurfaceY - layout.kbHeight / 2;
      const forward = Math.max(0, Math.min(1, (tip.y - edge + 20) / 24));
      if (forward > 0) {
        ctx.save();
        ctx.globalAlpha *= forward * forward * (3 - 2 * forward);
        const hemY = Math.max(tailRoot.y + 8, edge - 6);
        ctx.beginPath();
        ctx.moveTo(-2, hemY + 17);
        ctx.lineTo(tailRoot.x - 32, hemY + 17);
        ctx.quadraticCurveTo(tailRoot.x, hemY + 16, tailRoot.x + 16, hemY - 6);
        ctx.lineTo(layout.logicalW + 2, hemY - 6);
        ctx.lineTo(layout.logicalW + 2, layout.kbCenterY + layout.kbHeight);
        ctx.lineTo(-2, layout.kbCenterY + layout.kbHeight);
        ctx.closePath();
        ctx.clip();
        drawSpriteTailMesh(ctx, this.tailPose);
        ctx.restore();
      }
    }
  }

  /** Layer 2 (drawn AFTER keyboard & mouse): water ripples, animated whale tail, plump round hands, particles. */
  public renderForeground(
    ctx: CanvasRenderingContext2D,
    dt: number,
    now: number,
    layout: DaFeiYuLayout,
  ): void {
    const g = this.computeGeom(now, layout);
    const shL = g.spritePointToWorld(0.39, 0.653);
    const shR = g.spritePointToWorld(0.61, 0.653);
    const tailRoot = this.tailAnchor(g);

    const isHappy = this.computeHappy(layout.petEnergy, layout.privacyMode);
    const mouseMode =
      !layout.privacyMode &&
      !isHappy &&
      (layout.mouseLeft || layout.mouseRight || now - layout.mouseActiveAt < 900);

    // 1) Water slap ripples on keyboard
    for (const rp of this.ripples) {
      ctx.save();
      ctx.globalAlpha = rp.life * 0.82;
      ctx.strokeStyle = '#67d8ff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2) Only draw the arching front half & fluke of the whale tail in foreground while slapping a key,
    // keeping the waist root strictly behind her body & keyboard bezel!
    if (this.skin.tailStyle) {
      if (this.tail.phase > 0.08 || Math.abs(this.airAngle) > 0.015) {
        const anchorPt = this.tailAnchor(g);
        const tipPt = {
          x: anchorPt.x + this.tail.relX,
          y: anchorPt.y + this.tail.relY,
        };
        ctx.save();
        layout.clipKeyboardSurface(ctx, true);
        this.drawProceduralTail(ctx, anchorPt, tipPt, this.tail.phase);
        ctx.restore();
      }
    } else if (this.tail.phase > 0 && this.tailSpriteDrawn) {
      this.drawSpriteTail(ctx, now, 'front', layout);
    }
    if (this.tail.phase > 0.12 && !this.skin.tailStyle && !this.tailSpriteDrawn) {
      const tipX = tailRoot.x + this.tail.relX;
      const tipY = tailRoot.y + this.tail.relY;
      this.drawWhaleTail(
        ctx,
        tailRoot.x,
        tailRoot.y,
        tipX,
        tipY,
        this.tail.phase,
        this.tail.activeWag,
        layout.logicalW,
        'front',
      );
    }

    // 3) Pure round chibi hands (covering closed eyes in privacyMode!)
    const leftTyping =
      !layout.privacyMode &&
      !mouseMode &&
      (now - this.leftHand.lastAt < 380 || this.leftHand.heldVks.size > 0);
    const rightTyping =
      !layout.privacyMode &&
      (now - this.rightHand.lastAt < 380 || this.rightHand.heldVks.size > 0);

    let lTargetX: number;
    let lTargetY: number;
    let rTargetX: number;
    let rTargetY: number;
    if (layout.privacyMode) {
      const eyeL = g.spritePointToWorld(0.390, 0.476);
      const eyeR = g.spritePointToWorld(0.598, 0.476);
      const shyBob = Math.sin(now * 0.008) * 1.4;
      lTargetX = eyeL.x;
      lTargetY = eyeL.y + shyBob;
      rTargetX = eyeR.x;
      rTargetY = eyeR.y - shyBob;
    } else if (isHappy) {
      const cheer = Math.sin(now * 0.016) * 5.0;
      lTargetX = shL.x - 14;
      lTargetY = shL.y + 4 + cheer;
      rTargetX = shR.x + 14;
      rTargetY = shR.y + 4 - cheer;
    } else {
      if (mouseMode) {
        const pressOff = layout.mouseLeft || layout.mouseRight ? 2.5 : 0;
        lTargetX = layout.mouseBtnX;
        lTargetY = layout.mouseBtnY + pressOff;
      } else if (leftTyping) {
        lTargetX = this.leftHand.tx;
        lTargetY = this.leftHand.ty;
      } else {
        lTargetX = shL.x - 15;
        lTargetY = shL.y + 34;
      }
      if (rightTyping) {
        rTargetX = this.rightHand.tx;
        rTargetY = this.rightHand.ty;
      } else {
        rTargetX = shR.x + 15;
        rTargetY = shR.y + 34;
      }
    }

    const hLerp = 1 - Math.exp(-26 * dt);
    this.leftHand.x += (lTargetX - this.leftHand.x) * hLerp;
    this.leftHand.y += (lTargetY - this.leftHand.y) * hLerp;
    this.rightHand.x += (rTargetX - this.rightHand.x) * hLerp;
    this.rightHand.y += (rTargetY - this.rightHand.y) * hLerp;
    this.leftHand.squash *= Math.exp(-14 * dt);
    this.rightHand.squash *= Math.exp(-14 * dt);

    const maxMouseReach = layout.is108 ? 96 : 88;
    this.drawChubbyArm(
      ctx,
      shL.x,
      shL.y,
      this.leftHand.x,
      this.leftHand.y,
      'left',
      this.leftHand.squash,
      mouseMode ? maxMouseReach : 72,
    );
    this.drawChubbyArm(
      ctx,
      shR.x,
      shR.y,
      this.rightHand.x,
      this.rightHand.y,
      'right',
      this.rightHand.squash,
      mouseMode ? 86 : 72,
    );

    // 4) Water droplets & hearts
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.font = '14px sans-serif';
      ctx.fillText(p.kind === 'heart' ? this.skin.heartEmoji : this.skin.dropEmoji, p.x, p.y);
      ctx.restore();
    }

    // 5) 情绪粒子：💢 怒筋（急眼） / 🎵 音符（音乐中）
    this.drawEmoParticles(ctx, now);
  }

  // ==================== 急眼 / 音乐 相关 API 与绘制 ====================

  /** 由外部驱动：系统正在出声 → true；静音/停播 → false。🎵 与耳机自动跟随。 */
  public setMusicActive(active: boolean): void {
    this.musicActive = active;
    if (active) this.noteEmitAt = 0; // 立刻喷第一个音符
  }

  public isRaging(): boolean {
    return this.rageActive;
  }

  /**
   * 聊天气泡锚点：右额角外侧（精灵坐标 198, 90）。
   * 返回**场景逻辑坐标**，由 catEngine 再换算成 DOM 客户端坐标。
   * 已计入头部平移、转角与呼吸起伏 —— 气泡因此会跟着她晃动。
   */
  public getChatAnchorLogical(now: number, layout: DaFeiYuLayout): { x: number; y: number } {
    const a = this.skin.chatAnchor;
    return this.computeGeom(now, layout).spritePointToWorld(a.x / 224, a.y / 278);
  }

  private spawnEmo(now: number, kind: 'rage' | 'note', x: number, y: number): void {
    if (this.emoParticles.length > 24) this.emoParticles.shift();
    this.emoParticles.push({
      kind,
      born: now,
      life: kind === 'rage' ? 900 : 2200,
      x,
      y,
      phase: Math.random() * Math.PI * 2,
    });
  }

  private drawEmoParticles(ctx: CanvasRenderingContext2D, now: number): void {
    for (const p of this.emoParticles) {
      const age = now - p.born;
      if (age < 0 || age >= p.life) continue;
      const t = age / p.life;

      if (p.kind === 'rage') {
        // 弹出：0.60 → 1.15 → 1.00（前 220ms 带回弹），整段向上飘 18px
        let scale: number;
        if (age < 130) scale = 0.6 + 0.55 * (age / 130);
        else if (age < 220) scale = 1.15 - 0.15 * ((age - 130) / 90);
        else scale = 1.0;
        const alpha = age > p.life - 200 ? (p.life - age) / 200 : 1;
        this.drawRageMark(ctx, p.x, p.y - t * 18, 14 * scale, alpha);
      } else {
        // 🎵：向上飘 40px + 正弦横摆 6px；淡入 12% / 停留 / 淡出 22%
        const wobble = Math.sin(t * Math.PI * 2.4 + p.phase) * 6;
        const alpha = t < 0.12 ? t / 0.12 : t > 0.78 ? (1 - t) / 0.22 : 1;
        this.drawNote(
          ctx,
          p.x + wobble,
          p.y - t * 40,
          0.85 + Math.sin(t * Math.PI) * 0.25,
          Math.max(0, alpha),
        );
      }
    }
  }

  /**
   * The headset stays in sprite space. Its upper band is concealed by the
   * headdress; the visible padded ends meet telescoping rails at each ear.
   */
  private createHeadphoneLayer(): HTMLCanvasElement {
    const layer = document.createElement('canvas');
    // Crop to the hardware. Oversampling keeps the little hinges smooth on Retina.
    layer.width = (206 - 20) * 3;
    layer.height = (151 - 72) * 3;
    const ctx = layer.getContext('2d')!;
    ctx.scale(3, 3);
    ctx.translate(-20, -72);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const ink = '#292a42';
    const gradient = (x0: number, y0: number, x1: number, y1: number, colors: string[]) => {
      const paint = ctx.createLinearGradient(x0, y0, x1, y1);
      colors.forEach((color, i) => paint.addColorStop(i / (colors.length - 1), color));
      return paint;
    };
    const shape = (outline: string, paint: string | CanvasGradient, weight = 0) => {
      const path = new Path2D(outline);
      ctx.fillStyle = paint;
      ctx.fill(path);
      if (weight > 0) {
        ctx.lineWidth = weight;
        ctx.strokeStyle = ink;
        ctx.stroke(path);
      }
    };
    const line = (outline: string, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(new Path2D(outline));
    };

    // The padded ends run down the sides of the head. The silver rail slides
    // out of each cuff and meets the fork directly at its pivot.
    const strap = gradient(30, 83, 45, 92, ['#252940', '#424965', '#252a45']);
    shape('M41 81 Q43 80 46 82 Q39.5 92 37.2 102 L32.5 101 Q34.5 90 41 81Z', strap, 1);
    shape('M179 74 Q182 73 184 76 Q191 83 193.5 94 L188 95.7 Q186 85 179 74Z', strap, 1);
    const alloy = ['#928c93', '#fff7e9', '#acaab1'];
    shape('M33.5 100.5 L37.1 101.3 Q34.6 110 33.6 118 L30.6 117 Q31 108 33.5 100.5Z',
      gradient(31, 105, 35, 106, alloy), 0.8);
    shape('M188.7 94.8 L192.9 93.7 Q196.2 105.6 196.2 116.2 L192.6 116.5 Q192.5 106.8 188.7 94.8Z',
      gradient(191, 100, 196, 100, alloy), 0.85);

    // Shapes use an ear-local coordinate system, with +x toward the outside.
    // The near ivory cap has a broader face; the far cup mostly shows its pad.
    const cup = (x: number, y: number, far: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(far ? -0.13 : 0.10);
      ctx.scale(far ? -1 : 1, 1);
      const pad = gradient(-9, -5, 3, 8, ['#484c6a', '#353951', '#202037']);
      shape('M-1 -17 C4 -17.8 7 -12 7 -2 C7 9 4.5 16.4 0 17.5 C-4 18.2 -8.8 14 -9.5 6 C-10.8 -3 -8.6 -12 -5.6 -15.4 Q-3.7 -17.2 -1 -17Z', pad, 1.15);
      line('M-4.5 -13.9 C-8.5 -9 -9 1 -7.5 8.5', '#61627e', 0.75);

      const rim = gradient(0, -12, 5, 13, ['#dad2c7', '#a9a5aa', '#716d7c']);
      shape('M-2.3 -15 C0.7 -17 4 -17 6 -15 C11 -12.8 12 9.8 6 15.4 Q2.8 18 -1.4 15.5 C-6.1 13.5 -6.7 -10.3 -2.3 -15Z', rim, 0.95);
      ctx.save();
      ctx.translate(far ? 4.7 : 5.3, 0);
      ctx.scale(far ? 0.61 : 1, 1);
      const pearl = gradient(-4, -12, 6, 13, ['#fffbef', '#f2ecdf', '#d5cfc8', '#aca9b0']);
      const shell = 'M-1.5 -15.5 C2.6 -17 6.4 -12.4 7 -4.8 C8 4.6 6 13.8 2 15.6 C-1.6 17.4 -5.3 11.8 -5.8 4 C-6.4 -4.5 -5.1 -13.6 -1.5 -15.5Z';
      shape(shell, pearl, 0.8);
      const sheen = ctx.createRadialGradient(-2.4, -8, 0.4, -2.4, -8, 11.5);
      sheen.addColorStop(0, 'rgba(255, 253, 244, 0.87)');
      sheen.addColorStop(1, 'rgba(255, 253, 244, 0)');
      shape(shell, sheen);
      line('M-3.8 -6.2 Q-3.3 -12.2 -0.7 -13.6', '#fffaf0', 0.95);
      ctx.restore();

      const fork = gradient(0, -10, 5, -7, ['#a19fa8', '#faf2e3', '#b9b5b8']);
      shape('M1.7 -17.2 Q2.6 -18.5 4.6 -17.3 Q6.5 -16.5 5.4 -14.2 C3.4 -10.8 2.9 -7.8 2.8 -4 Q2.7 -2.5 1.2 -2.5 Q-0.2 -2.8 0 -4.6 Q0.2 -12.4 1.7 -17.2Z', fork, 0.8);
      ctx.beginPath();
      ctx.ellipse(3.4, -16, 2.15, 2.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = `${this.skin.headphoneAccent}`;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.restore();
    };
    cup(35.8, 132, true);
    cup(190, 129.5, false);

    // Let the original scallops, the blue ribbon and the nearer fringe show
    // through. Erasing only this offscreen layer preserves each expression.
    ctx.globalCompositeOperation = 'destination-out';
    shape('M25 72 H52 V91 L42 90 Q40 92 38.2 96 Q35.8 94.6 36.6 89.6 L26 89Z', '#000');
    shape('M165 72 H181 Q184.8 73.5 184.8 79 Q184.8 83 187.2 84 Q190 88 187.6 92.8 Q186.9 94 188 96.5 Q188 100 184.8 102 L165 100Z', '#000');
    shape('M172.3 101 Q174 97 178.4 100 Q182.6 101 185.1 104 Q188.9 100.3 194.7 99 Q198.3 98 198.4 102 Q199.2 108.5 197.6 114.4 L192.8 112.9 L195.5 117 L190.8 117.9 L185.1 111 L179 117.6 L175.7 116.8 L176.7 113 Q172.5 115.2 172.3 111Z', '#000');
    shape('M46 105 L54 107 L55 152 L43.6 150 Q40 142 40.2 133 Q39.7 120 46 105Z', '#000');
    return layer;
  }

  private drawHeadphone(ctx: CanvasRenderingContext2D, _now: number, alpha: number): void {
    if (!this.skin.hasHeadphones) return;
    if (alpha <= 0) return;
    this.headphoneLayer ??= this.createHeadphoneLayer();
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(this.headphoneLayer, 20, 72, 186, 79);
    ctx.restore();
  }

  /**
   * 日漫「怒筋」💢
   * 直接用系统 emoji 渲染（与项目里 💙/💧 粒子同一套写法）：
   * 形状就是标准款 —— 四枚 1/4 弧长的新月，凸对凸拼合，尖角不重叠。
   * 手绘贝塞尔试过两版都对不齐，emoji 最稳。
   */
  private drawRageMark(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    alpha: number,
  ): void {
    if (alpha <= 0 || r <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(r * 2.35)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    // 白色光晕打底，深色桌面上也能看清
    ctx.shadowColor = 'rgba(255,255,255,0.95)';
    ctx.shadowBlur = Math.max(2.5, r * 0.34);
    ctx.fillText('💢', cx, cy);
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.fillText('💢', cx, cy);
    ctx.restore();
  }

  /** 🎵 八分音符（纯矢量绘制，不额外占素材文件） */
  private drawNote(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
    alpha: number,
  ): void {
    if (alpha <= 0 || scale <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const passes: Array<[number, string]> = [
      [3.4, 'rgba(255,255,255,0.92)'],
      [1.6, `${this.skin.noteColor}`],
    ];
    for (const [w, style] of passes) {
      ctx.strokeStyle = style;
      ctx.fillStyle = style;
      ctx.lineWidth = w;
      // 符头
      ctx.beginPath();
      ctx.ellipse(-3.5, 6, 4.2, 3.1, -0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 符干
      ctx.beginPath();
      ctx.moveTo(0.55, 5.4);
      ctx.lineTo(0.55, -8.2);
      ctx.stroke();
      // 符尾
      ctx.beginPath();
      ctx.moveTo(0.55, -8.2);
      ctx.quadraticCurveTo(7.2, -6.0, 6.4, 0.6);
      ctx.stroke();
    }
    ctx.restore();
  }

  private startAirTapIfDistant(pt: { x: number; y: number }, layout: DaFeiYuLayout, now: number): boolean {
    const spriteTail = this.skin.tail;
    const style = this.skin.tailStyle ?? spriteTail;
    if (!style) return false;
    const root = this.tailAnchor(this.computeGeom(now, layout));
    const dx = pt.x - root.x;
    const dy = pt.y + layout.kbSurfaceY - layout.kbCenterY - root.y;
    if (Math.hypot(dx, dy) <= style.maxReach && (!spriteTail || dx >= -spriteTail.maxAcrossBody)) {
      this.airTap = null;
      return false;
    }
    this.airTap = { ...pt, at: now };
    if (spriteTail && !this.tail.heldVks.size) {
      this.tail.slapTargetX = pt.x;
      this.tail.slapTargetY = pt.y;
    }
    return true;
  }

  private drawSpriteTail(
    ctx: CanvasRenderingContext2D,
    now: number,
    layer: 'back' | 'front',
    layout: DaFeiYuLayout,
  ): boolean {
    if (layer === 'front') {
      if (!this.tailPose) return false;
      ctx.save();
      layout.clipKeyboardSurface(ctx, true);
      drawSpriteTailMesh(ctx, this.tailPose);
      ctx.restore();
      return true;
    }

    const config = this.skin.tail;
    const image = this.tailImg;
    if (!config || !image?.complete || !image.naturalWidth) {
      this.tailPose = null;
      return false;
    }
    const root = this.tailAnchor(this.computeGeom(now, layout));
    const dx = this.tail.relX;
    const dy = this.tail.relY;
    const tip = { x: root.x + dx, y: root.y + dy };
    const phase = this.tail.phase;
    const mesh = getSpriteTailMesh(image, config);
    if (config.profile === 'cat') {
      this.tailPose = posePaintedTail(mesh, root, tip, phase, Math.sin(now * 0.0027) * 2);
    } else {
      this.tailPose = poseSpadeTail(mesh, root, tip, phase, Math.sin(now * 0.0027));
    }
    drawSpriteTailMesh(ctx, this.tailPose);
    return true;
  }

  /** 两层共用同一条腰部到接触点的曲线。每段宽度按皮肤设定，独立于键距。 */
  private drawProceduralTail(
    ctx: CanvasRenderingContext2D, root: { x: number; y: number },
    tip: { x: number; y: number }, phase: number,
  ): void {
    const style = this.skin.tailStyle!;
    const dx = tip.x - root.x;
    const dy = tip.y - root.y;
    const lift = Math.sin(Math.PI * phase) * 9;
    // 第一段从裙后绕向身体外侧，末段待机向上卷、拍下时从键帽上方落下。
    const c1x = 44 + (35 - 75 * Math.max(0, Math.min(1, -dx / 95))) * phase;
    const c1y = 29 - 24 * phase - lift;
    const c2x = dx + 3 + 17 * phase;
    const c2y = dy + 60 - 86 * phase - lift;
    const at = (t: number, side: number) => {
      const u = 1 - t;
      const x = 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * dx;
      const y = 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * dy;
      const tx = u * u * c1x + 2 * u * t * (c2x - c1x) + t * t * (dx - c2x);
      const ty = u * u * c1y + 2 * u * t * (c2y - c1y) + t * t * (dy - c2y);
      const speed = Math.max(1, Math.hypot(tx,ty));
      const radius = style.baseRadius * (0.94 + 0.36 * Math.sin(Math.PI*t)) * Math.pow(u, 0.64);
      return { x: x - side * ty / speed * radius, y: y + side * tx / speed * radius };
    };
    const line = (t: number, side: number) => {
      const p = at(t,side);
      ctx.lineTo(p.x,p.y);
    };
    ctx.save();
    ctx.translate(root.x,root.y);
    ctx.rotate(this.airAngle);
    ctx.beginPath();
    ctx.moveTo(at(0,-1).x,at(0,-1).y);
    for (let i=1; i<=32; i++) line(i/32,-1);
    for (let i=31; i>=0; i--) line(i/32,1);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0,Math.min(-10,dy-8),0,Math.max(29,dy));
    fill.addColorStop(0,style.bodyTop);
    fill.addColorStop(0.53,'#eee8f8');
    fill.addColorStop(1,style.bodyBottom);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.45;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = style.outline;
    ctx.stroke();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(at(0,.56).x,at(0,.56).y);
    for (let i=1;i<=32;i++) line(i/32,.56);
    for (let i=31;i>=0;i--) line(i/32,1);
    ctx.fillStyle='rgba(148,129,185,.15)';
    ctx.fill();
    ctx.strokeStyle='rgba(146,123,169,.48)';
    ctx.lineWidth=.72;
    ctx.beginPath();
    for (let row = 0; row < 3; row++) {
      const side=-.83+row*.57;
      for (let j = 0; j < 9; j++) {
        const t=(j+(row%2)*.5)/9;
        if(t+.105>.98) continue;
        const start=at(t,side), middle=at(t+.056,side+.70), end=at(t+.105,side+.04);
        ctx.moveTo(start.x,start.y);
        ctx.quadraticCurveTo(middle.x,middle.y,end.x,end.y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawWhaleTail(
    ctx: CanvasRenderingContext2D,
    rootX: number,
    rootY: number,
    tipX: number,
    tipY: number,
    slapPhase: number,
    wagAngle: number,
    logicalW: number,
    layer: 'back' | 'front',
  ): void {
    if (!this.skin.hasTail || this.skin.tail) return;
    const idleCtrlX = rootX + 52;
    const idleCtrlY = rootY - 6;
    // Smoothly wrap around the right hip and sweep over the keyboard deck when slapping far-left keys
    // so the whale tail never cuts across her torso or face!
    const crossLeft = Math.max(0, Math.min(1, (rootX + 24 - tipX) / 145));
    const nearSlapCtrlX = Math.min(logicalW - 18, Math.max(rootX + 94, tipX + 42));
    const nearSlapCtrlY = Math.min(rootY - 42, (rootY + tipY) * 0.5 - 64);
    const farSlapCtrlX = Math.min(logicalW - 16, rootX + 104);
    const farSlapCtrlY = Math.max(rootY + 28, tipY - 14);
    const slapCtrlX = nearSlapCtrlX + (farSlapCtrlX - nearSlapCtrlX) * crossLeft;
    const slapCtrlY = nearSlapCtrlY + (farSlapCtrlY - nearSlapCtrlY) * crossLeft;

    const ctrlX = idleCtrlX + (slapCtrlX - idleCtrlX) * slapPhase;
    const ctrlY = idleCtrlY + (slapCtrlY - idleCtrlY) * slapPhase;

    const steps = 14;
    const pts: Array<{ x: number; y: number; nx: number; ny: number; r: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * 0.90;
      const omt = 1 - t;
      const x = omt * omt * rootX + 2 * omt * t * ctrlX + t * t * tipX;
      const y = omt * omt * rootY + 2 * omt * t * ctrlY + t * t * tipY;
      const tx = 2 * omt * (ctrlX - rootX) + 2 * t * (tipX - ctrlX);
      const ty = 2 * omt * (ctrlY - rootY) + 2 * t * (tipY - ctrlY);
      const len = Math.max(0.001, Math.hypot(tx, ty));
      const nx = -ty / len;
      const ny = tx / len;
      const r = t < 0.14 ? 7.2 + (t / 0.14) * 2.8 : 10.0 * (1 - ((t - 0.14) / 0.86) * 0.56);
      pts.push({ x, y, nx, ny, r });
    }

    const startIdx = layer === 'front' ? Math.floor(steps * 0.42) : 0;
    const drawFluke = layer === 'front' ? true : slapPhase <= 0.12;
    const tipAng = Math.atan2(tipY - ctrlY, tipX - ctrlX) + wagAngle;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (layer === 'front' && slapPhase > 0.25) {
      ctx.save();
      ctx.shadowColor = 'rgba(7, 16, 40, 0.45)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = 'rgba(20, 40, 88, 0.25)';
      ctx.beginPath();
      ctx.ellipse(tipX, tipY + 4, 20, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const stemGrad = ctx.createLinearGradient(rootX, rootY, tipX, tipY);
    stemGrad.addColorStop(0, 'rgba(24, 34, 68, 0.92)');
    stemGrad.addColorStop(0.18, '#1d3269');
    stemGrad.addColorStop(0.55, '#2957a4');
    stemGrad.addColorStop(1, '#52b2eb');

    ctx.beginPath();
    ctx.moveTo(
      pts[startIdx].x + pts[startIdx].nx * pts[startIdx].r,
      pts[startIdx].y + pts[startIdx].ny * pts[startIdx].r,
    );
    for (let i = startIdx + 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x + pts[i].nx * pts[i].r, pts[i].y + pts[i].ny * pts[i].r);
    }
    for (let i = pts.length - 1; i >= startIdx; i--) {
      ctx.lineTo(pts[i].x - pts[i].nx * pts[i].r, pts[i].y - pts[i].ny * pts[i].r);
    }
    ctx.closePath();
    ctx.fillStyle = stemGrad;
    ctx.fill();

    const edgeStart = Math.max(1, startIdx);
    ctx.strokeStyle = '#16203d';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = edgeStart; i < pts.length; i++) {
      const px = pts[i].x + pts[i].nx * pts[i].r;
      const py = pts[i].y + pts[i].ny * pts[i].r;
      if (i === edgeStart) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.beginPath();
    for (let i = edgeStart; i < pts.length; i++) {
      const px = pts[i].x - pts[i].nx * pts[i].r;
      const py = pts[i].y - pts[i].ny * pts[i].r;
      if (i === edgeStart) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    const hlStart = Math.max(2, startIdx);
    ctx.strokeStyle = 'rgba(170, 232, 255, 0.48)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    for (let i = hlStart; i < pts.length; i++) {
      const hx = pts[i].x + pts[i].nx * (pts[i].r * 0.35);
      const hy = pts[i].y + pts[i].ny * (pts[i].r * 0.35);
      if (i === hlStart) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.stroke();

    if (!drawFluke) {
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(tipAng);
    const sq = this.tail.squash;
    const scaleMult = 1.05 + slapPhase * 0.10;
    ctx.scale(scaleMult * (1 + sq * 0.16), scaleMult * (1 - sq * 0.10));

    const flukeGrad = ctx.createRadialGradient(-6, 0, 2, 4, 0, 28);
    flukeGrad.addColorStop(0, '#96ecff');
    flukeGrad.addColorStop(0.38, '#4ba8e6');
    flukeGrad.addColorStop(0.78, '#26539e');
    flukeGrad.addColorStop(1, '#182f68');

    ctx.fillStyle = flukeGrad;
    ctx.strokeStyle = '#151f3b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-13, -4);
    ctx.bezierCurveTo(-8, -19, 8, -30, 19, -23);
    ctx.bezierCurveTo(22, -14, 14, -4, 3, 0);
    ctx.bezierCurveTo(14, 4, 22, 14, 19, 23);
    ctx.bezierCurveTo(8, 30, -8, 19, -13, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(215, 248, 255, 0.65)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-8, -2);
    ctx.quadraticCurveTo(2, -11, 13, -17);
    ctx.moveTo(-8, 2);
    ctx.quadraticCurveTo(2, 11, 13, 17);
    ctx.moveTo(-6, -1);
    ctx.quadraticCurveTo(1, -6, 8, -9);
    ctx.moveTo(-6, 1);
    ctx.quadraticCurveTo(1, 6, 8, 9);
    ctx.stroke();

    ctx.fillStyle = 'rgba(230, 252, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(-4, -7, 4.2, 2.2, -0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  private drawChubbyArm(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    targetX: number,
    targetY: number,
    side: 'left' | 'right',
    squash: number,
    maxLen: number,
  ): void {
    const dx = targetX - sx;
    const dy = targetY - sy;
    const rawLen = Math.max(1, Math.hypot(dx, dy));
    const len = Math.min(rawLen, maxLen);
    const ux = dx / rawLen;
    const uy = dy / rawLen;
    const px = sx + ux * len;
    const py = sy + uy * len;
    const nx = -uy;
    const ny = ux;
    const ang = Math.atan2(dy, dx);
    const sgn = side === 'left' ? -1 : 1;

    const wristDist = Math.max(14, len - 9);
    const wx = sx + ux * wristDist;
    const wy = sy + uy * wristDist;
    const rSh = 9.2;
    const rCuff = 12.0;
    const midX = (sx + wx) * 0.5 + nx * (sgn * 2.5);
    const midY = (sy + wy) * 0.5 + ny * (sgn * 2.5);

    ctx.save();
    const grad = ctx.createLinearGradient(sx, sy, wx, wy);
    grad.addColorStop(0, `${this.skin.sleeve.top}`);
    grad.addColorStop(0.65, `${this.skin.sleeve.mid}`);
    grad.addColorStop(1, `${this.skin.sleeve.bottom}`);

    ctx.beginPath();
    ctx.moveTo(sx + nx * rSh, sy + ny * rSh);
    ctx.quadraticCurveTo(midX + nx * 11.0, midY + ny * 11.0, wx + nx * rCuff, wy + ny * rCuff);
    ctx.lineTo(wx - nx * rCuff, wy - ny * rCuff);
    ctx.quadraticCurveTo(midX - nx * 11.0, midY - ny * 11.0, sx - nx * rSh, sy - ny * rSh);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx, sy, rSh, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `${this.skin.sleeve.outline}`;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx + nx * rSh, sy + ny * rSh);
    ctx.quadraticCurveTo(midX + nx * 11.0, midY + ny * 11.0, wx + nx * rCuff, wy + ny * rCuff);
    ctx.moveTo(sx - nx * rSh, sy - ny * rSh);
    ctx.quadraticCurveTo(midX - nx * 11.0, midY - ny * 11.0, wx - nx * rCuff, wy - ny * rCuff);
    ctx.stroke();

    const trimDist = Math.max(8, wristDist - 5.5);
    ctx.save();
    ctx.translate(sx + ux * trimDist, sy + uy * trimDist);
    ctx.rotate(ang + Math.PI / 2);
    ctx.strokeStyle = 'rgba(205, 212, 232, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-rCuff + 2, 0);
    ctx.lineTo(rCuff - 2, 0);
    ctx.stroke();
    ctx.fillStyle = '#e7c67b';
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(ang + Math.PI / 2);
    ctx.fillStyle = '#f8f9fe';
    ctx.strokeStyle = '#252844';
    ctx.lineWidth = 1.8;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.arc(i * 4.4, 0, 4.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 10.2, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Pure round chibi hand (zero thumb!)
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = `${this.skin.sleeve.paw}`;
    ctx.strokeStyle = `${this.skin.sleeve.pawOutline}`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.4 * (1 + squash * 0.14), 8.2 * (1 - squash * 0.10), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.beginPath();
    ctx.arc(-2.2, -2.2, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }
}
