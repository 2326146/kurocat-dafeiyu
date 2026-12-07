# 尾巴渲染交接（交给 GPT）

> 交接时间：2026-12-08
> 工程：`/Users/smithtesai/Documents/deepseek-harness/default-workspace/kurocat/app`
> 当前 HEAD：`b93de3e`
> 交接原因：DeepSeek 实现了贴图尾的**功能骨架**，但**视觉效果没调好**，
> 三个贴图尾角色的形态仍然不自然。视觉部分整体交给 GPT。

---

## 一、现在的状态（请先读这一节）

### 能正常工作、不要动的

| 角色 | 尾巴 | 状态 |
|---|---|---|
| 大肥鱼 | **程序化鲸尾**（贝塞尔 + 渐变） | ✅ 用户已确认"完全没问题"，是**参考标准** |
| 克劳德 | 无尾巴，用浮空小铜章 | ✅ 正常 |

### 需要你修正的

| 角色 | 症状（用户实机反馈，按严重度） |
|---|---|
| **Grok 娘** | 尾巴有**折角**；拍键盘时**打结**（条带翻折） |
| **Gemini 猫娘** | 尾巴末端**炸毛**（边缘毛刺）；拍键时**从身体上脱落**（根部离开腰） |
| **GPT 白龙娘** | 整条尾巴**像蝎子**（拱到背后上方再勾回来） |

DeepSeek 已修过一轮（`97c8d94`、`b93de3e`）：去掉了待机时固定的 S 形转点、
把转点距离改为按尾巴长度缩放、末端控制点改为切线连续、开启高质量平滑采样。
**用户反馈"看着还是不太行"**，但没有指出具体剩余缺陷。

**所以你的第一步应该是：把三个角色各跑一遍，指出具体哪里不对。**

---

## 二、代码地图

| 文件 | 行数 | 作用 |
|---|---|---|
| `src/catEngine.ts` | 5536 | 引擎。**尾巴运动状态机在这里**（`this.tail`），渲染器只是读状态 |
| `src/dafeiyuRenderer.ts` | 2089 | 渲染器。`drawSpriteTail()` 构建姿态，`drawWhaleTail()` 是程序鲸尾 |
| `src/spriteTailMesh.ts` | 326 | **你上一轮写的网格变形模块**（本次交接的主体） |

素材：

```
src/assets/grok/tail.png          448×256
src/assets/gpt_dragon/tail.png    448×224
src/assets/gemini_cat/tail.png    448×448
src/assets/dafeiyu/tail.png       448×256   （大肥鱼目前不用，留作参考）
```

---

## 三、数据流

```
catEngine 的按键事件
  → this.tail.slapTargetX/Y（世界坐标，按键位置）
  → this.tail.phase（0=待机，1=完全拍到键上，由状态机缓动）
  → this.tail.relX/relY（当前尾尖相对腰部锚点的偏移）
        ↓
renderer.drawSpriteTail(ctx, now, layer, layout)
  → 组装 root / first / second / tip / via
  → poseSpriteTail(mesh, ...) 得到逐段变换
  → drawSpriteTailMesh(ctx, pose) 逐段绘制
```

### 关键坐标

腰部挂点（立绘坐标 224×278）：

```ts
tailAnchor(geom)  // → 世界坐标，等价于 spritePointToWorld(0.56, 0.785)
```

### 每角色的尾巴配置（`HumanoidSkin.tail`）

```ts
tail: {
  url: string;                    // 贴图
  root: { x: number; y: number }; // 贴图内尾根像素坐标
  tip: { x: number; y: number };  // 贴图内尾尖像素坐标
  pixelsPerUnit: number;          // 贴图像素 / 逻辑单位（决定粗细）
  rigidTipPx: number;             // 尾尖刚性段长度（贴图像素，不参与拉伸）
  bodyAnchor: { x: number; y: number }; // 立绘坐标挂点
  restTip: { x: number; y: number };    // 立绘坐标的待机尾尖
}
```

**⚠️ 发现一个可疑点：三个角色的 `restTip` 全是同一个值 `(292, 128)`。**

```ts
// src/dafeiyuRenderer.ts:247, 276, 305
restTip: { x: 292, y: 128 },
```

这个值看起来是复制粘贴的默认值，不是按角色调的。
猫娘尾巴短粗、龙娘尾巴很长，待机尾尖不该相同 —— **这可能直接导致"蝎子"和"脱落"**。
建议按每个角色的贴图实际形态重新给。

素材包里原本给过参考值：

| 角色 | 素材包给出的待机触点（立绘坐标） |
|---|---|
| Grok | `restContact = (249, 158)` |
| 白龙娘 / 猫娘 | 未提供，只有 `contact`（按键触点） |

---

## 四、你上一轮的算法（`spriteTailMesh.ts`）

1. **建图**：把贴图旋转到「根→尖」水平，得到 atlas；
   逐列统计 alpha 得到 `columnTop/columnBottom/centerY`。
2. **切条**：沿根→尖轴切 N 条（`12~40` 条，按长度自适应），
   最后一条是刚性尾尖（`rigidTipPx`）。
3. **摆姿**：`poseSpriteTail()` 用三段贝塞尔（含一个 `via` 转点）作为脊线，
   按弧长把各条映射到脊线上，输出每条的两个仿射三角形。
4. **绘制**：`drawSpriteTailMesh()` 逐条 `drawImage` + `clip` 三角形。

### 我（DeepSeek）这一轮改的调用侧

```ts
// 待机：不套 S 弯
if (phase < 0.18) {
  const c1 = { x: root.x + dx*0.45, y: root.y + dy*0.45 + restLen*0.08 };
  const c2 = { x: tip.x - dx*0.18, y: tip.y - dy*0.18 };
  poseSpriteTail(mesh, root, c1, c2, tip, 1);
} else {
  // 拍键：转点按长度缩放 + 末段切线连续
  const turnDist = Math.min(restLen * 0.95, Math.max(70, tipDist * 0.62));
  ...
}
```

**如果这在方向上就是错的，直接推翻，不要被这段代码绑住。**

---

## 五、参考标准（"对"是什么样）

用户提供的对照图：`原版鲸尾-双朝向对照.png`（在
`/Users/smithtesai/Documents/Codex/2026-11-25/wo-2/outputs/大肥鱼鲸尾还原/`）

大肥鱼的**程序鲸尾**（`drawWhaleTail()`）是唯一被确认"完全没问题"的实现，特征：

- 根部固定，**整条尾巴有 S 形弧线**（不是直线）
- 尾鳍是两瓣宽大水滴水形，**有厚度**
- 待机：向右上翘起，尾尖在发梢外侧
- 拍键：整条尾巴弯下去压到键上，**弧线保持**，尾鳍不压扁

**建议：把三个贴图尾按这个观感做，而不是按"最短路径到达按键"。**

---

## 六、验收标准

在 65 键布局下，对三个角色分别验证：

| 场景 | 通过标准 |
|---|---|
| 待机 | 尾巴从腰后自然伸出，能看见 60% 以上；**无折角**；尾鳍形状与原画一致 |
| 待机摆动 | 尾尖轻微摆动，根部固定在腰上（**不许出现缝隙**） |
| 按 E | 尾巴沿弧线落到键帽，**不打结、不翻折**；尾鳍不被压扁 |
| 按 Tab（最左） | 能到达且不变成一根直棍；到不了时停在合理位置 |
| 按右 Shift | 同上 |
| 松开 | 沿原弧线弹回，无跳变 |
| 切换角色 | 三套尾巴互不串色、互不残留 |
| 回归 | **大肥鱼与克劳德的表现必须与现在完全一致** |

---

## 七、构建与验证

```bash
cd "/Users/smithtesai/Documents/deepseek-harness/default-workspace/kurocat"
pkill -f "KuroCat.app/Contents/MacOS/KuroCat" ; \
bash "./一键出包.sh" && \
ditto "./app/src-tauri/target/release/bundle/macos/KuroCat.app" /Applications/KuroCat.app && \
open /Applications/KuroCat.app
```

- 类型检查：`cd app && npx tsc --noEmit`
- 前端打包：`cd app && npm run build`
- 切换角色：托盘图标右键 → 角色 → 选对应角色
- 出包需要签名，由用户在本机执行

工程里还有一个**离线试玩页**可以快速迭代而不必完整出包：

```
/Users/smithtesai/Documents/Codex/2026-11-25/wo-2/outputs/大肥鱼鲸尾还原/经典鲸尾试玩.html
```

---

## 八、边界与约束

1. **不要改** `drawWhaleTail()`（大肥鱼的鲸尾）—— 它是唯一被认可的实现。
2. 克劳德没有尾巴，`hasTail: false`，不要给他加尾巴。
3. 五个角色共用同一套人形骨架（布局、双手、键盘、鼠标），
   尾巴只能通过配置差异化，不要写死某个角色。
4. 尾巴分两层绘制：
   - `back`：每帧一次，在身体之前
   - `front`：`phase > 0` 时，在键盘之后、双手之前，且用 `layout.clipKeyboardSurface()` 裁剪
5. 素材是**独立尾图**，根/尖坐标由素材包给出，不要改素材除非必要。

---

## 九、如果要改算法

允许推翻 `spriteTailMesh.ts` 的现有实现。素材包原本建议过三种方向：

- **A. 分段绘制**：沿曲线切 N 段，每段独立变换（现方案）
- **B. 脊柱变形**：把贴图贴到可变脊柱上（逐行/九宫格采样）
- **C. 重新出分段素材**：根段 / 中段 / 尾鳍三张独立 PNG，各自带锚点

若选 C，请在文档里写明需要的图片规格，由用户找画师产出。

---

## 十、交接清单

- [x] 贴图尾的功能骨架（配置驱动、五个角色共用）
- [x] 运动状态机（待机摆动、拍键过渡、松键回弹）
- [x] 前后两层分层与键盘裁剪
- [ ] **视觉形态**（折角、打结、炸毛、脱落、蝎子）← **移交给你**
- [ ] 每个角色的 `restTip` 按实际形态重新标定
