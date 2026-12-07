type Point = { x: number; y: number };

interface TailTexture {
  root: Point;
  tip: Point;
  pixelsPerUnit: number;
  rigidTipPx: number;
}

interface Section {
  from: number;
  to: number;
  top: number;
  bottom: number;
}

interface TailMesh {
  atlas: HTMLCanvasElement;
  // Atlas pixel (0,0) in the source root-to-contact coordinate system.
  origin: Point;
  length: number;
  joint: number;
  pixelsPerUnit: number;
  edges: number[];
  centers: number[];
  sections: Section[];
}

interface Station extends Point {
  t: number;
  normal: Point;
}

interface StripTransform {
  xx: number;
  xy: number;
  yx: number;
  yy: number;
  tx: number;
  ty: number;
}

interface PaintedSection extends Section {
  left: number;
  right: number;
  upper: StripTransform;
  lower?: StripTransform;
}

export interface SpriteTailPose {
  mesh: TailMesh;
  stations: Station[];
  sections: PaintedSection[];
}

const cache = new WeakMap<HTMLImageElement, { config: TailTexture; mesh: TailMesh }>();

/** Rotate once so a vertical atlas cut is perpendicular to the source root-contact chord. */
export function getSpriteTailMesh(image: HTMLImageElement, config: TailTexture): TailMesh {
  const cached = cache.get(image);
  if (cached && cached.config === config) return cached.mesh;

  const { root, tip } = config;
  const length = Math.max(1, Math.hypot(tip.x - root.x, tip.y - root.y));
  const cos = (tip.x - root.x) / length;
  const sin = (tip.y - root.y) / length;
  const { naturalWidth: width, naturalHeight: height } = image;
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => ({
    x: (x - root.x) * cos + (y - root.y) * sin,
    y: -(x - root.x) * sin + (y - root.y) * cos,
  }));
  const origin = {
    x: Math.floor(Math.min(...corners.map(p => p.x))) - 2,
    y: Math.floor(Math.min(...corners.map(p => p.y))) - 2,
  };
  const atlas = document.createElement('canvas');
  atlas.width = Math.ceil(Math.max(...corners.map(p => p.x))) - origin.x + 2;
  atlas.height = Math.ceil(Math.max(...corners.map(p => p.y))) - origin.y + 2;
  const ctx = atlas.getContext('2d')!;
  ctx.setTransform(
    cos, -sin, sin, cos,
    -root.x * cos - root.y * sin - origin.x,
    root.x * sin - root.y * cos - origin.y,
  );
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, atlas.width, atlas.height).data;

  // Sample coverage once to preserve thickness, skip transparent rows and keep curved
  // source tails centered on the new spine even when the left-hand keys are targeted.
  const columnTop = new Int32Array(atlas.width).fill(atlas.height);
  const columnBottom = new Int32Array(atlas.width).fill(-1);
  const centerY = new Float32Array(atlas.width);
  let first = atlas.width - 1;
  let last = 0;
  for (let x = 0; x < atlas.width; x++) {
    let weight = 0;
    let sum = 0;
    for (let y = 0; y < atlas.height; y++) {
      const alpha = pixels[(y * atlas.width + x) * 4 + 3];
      if (!alpha) continue;
      columnTop[x] = Math.min(columnTop[x], y);
      columnBottom[x] = y;
      sum += alpha * (origin.y + y + 0.5);
      weight += alpha;
    }
    if (weight) {
      centerY[x] = sum / weight;
      first = Math.min(first, x);
      last = Math.max(last, x);
    }
  }

  const joint = Math.max(1, length - Math.max(1, config.rigidTipPx));
  const strips = Math.max(12, Math.min(40, Math.ceil(joint / 12)));
  const edges = Array.from({ length: strips + 1 }, (_, index) => joint * index / strips);
  edges.push(length);
  const centers = edges.map(x => {
    const column = Math.max(0, Math.min(atlas.width - 1, Math.round(x - origin.x)));
    return centerY[column];
  });
  // Keep the registered root and contact in the public centerline.
  centers[0] = 0;
  centers[centers.length - 1] = 0;
  const sections = edges.slice(0, -1).map((left, index) => {
    // Keep every texel extending beyond the root or the contact, e.g. both flukes.
    const from = index === 0 ? origin.x + first - 1 : left;
    const to = index === strips ? origin.x + last + 2 : edges[index + 1];
    const leftColumn = Math.max(0, Math.floor(from - origin.x) - 3);
    const rightColumn = Math.min(atlas.width - 1, Math.ceil(to - origin.x) + 3);
    let top = atlas.height - 1;
    let bottom = 0;
    for (let x = leftColumn; x <= rightColumn; x++) {
      top = Math.min(top, columnTop[x]);
      bottom = Math.max(bottom, columnBottom[x]);
    }
    return {
      from, to,
      top: origin.y + Math.max(0, top - 2),
      bottom: origin.y + Math.min(atlas.height, bottom + 3),
    };
  });
  const mesh = {
    atlas, origin, length, joint, edges, centers, sections,
    pixelsPerUnit: config.pixelsPerUnit,
  };
  cache.set(image, { config, mesh });
  return mesh;
}

function unit(x: number, y: number, fallback: Point): Point {
  const length = Math.hypot(x, y);
  return length > 1e-5 ? { x: x / length, y: y / length } : fallback;
}

/** Build once and share between behind-body and over-keyboard passes. */
export function poseSpriteTail(
  mesh: TailMesh,
  root: Point,
  control1: Point,
  control2: Point,
  tip: Point,
  sourceCurve = 1,
  via?: { point: Point; incoming: Point; outgoing: Point },
): SpriteTailPose {
  const scale = 1 / mesh.pixelsPerUnit;
  const chord = unit(tip.x - root.x, tip.y - root.y, { x: 1, y: 0 });
  const end = unit(tip.x - control2.x, tip.y - control2.y, chord);
  // Reserve the terminal segment before distributing the shaft along its cubic.
  const rigidLength = (mesh.length - mesh.joint) * scale;
  const joint = { x: tip.x - end.x * rigidLength, y: tip.y - end.y * rigidLength };
  const handle = Math.max(1, Math.hypot(tip.x - control2.x, tip.y - control2.y) - rigidLength);
  const shaftControl = { x: joint.x - handle * end.x, y: joint.y - handle * end.y };

  type Cubic = [Point, Point, Point, Point];
  const curves: Cubic[] = via
    ? [[root, control1, via.incoming, via.point], [via.point, via.outgoing, shaftControl, joint]]
    : [[root, control1, shaftControl, joint]];
  const bezier = (position: number, tangent = false): Point => {
    const scaled = position * curves.length;
    const index = Math.min(curves.length - 1, Math.floor(scaled));
    const [p0, p1, p2, p3] = curves[index];
    const u = scaled - index;
    const v = 1 - u;
    if (tangent) {
      return unit(
        v * v * (p1.x - p0.x) + 2 * v * u * (p2.x - p1.x) + u * u * (p3.x - p2.x),
        v * v * (p1.y - p0.y) + 2 * v * u * (p2.y - p1.y) + u * u * (p3.y - p2.y),
        end,
      );
    }
    const w0 = v * v * v;
    const w1 = 3 * v * v * u;
    const w2 = 3 * v * u * u;
    const w3 = u * u * u;
    return {
      x: w0 * p0.x + w1 * p1.x + w2 * p2.x + w3 * p3.x,
      y: w0 * p0.y + w1 * p1.y + w2 * p2.y + w3 * p3.y,
    };
  };
  const steps = 48 * curves.length;
  const arc = new Float64Array(steps + 1);
  let prev = root;
  for (let i = 1; i <= steps; i++) {
    const p = bezier(i / steps);
    arc[i] = arc[i - 1] + Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }

  let index = 1;
  const stations = mesh.edges.map((x, i): Station => {
    if (x >= mesh.joint) {
      const p = x === mesh.length ? tip : joint;
      const offset = mesh.centers[i] * scale;
      return {
        t: x / mesh.length,
        x: p.x - end.y * offset,
        y: p.y + end.x * offset,
        normal: { x: -end.y, y: end.x },
      };
    }
    const fraction = x / mesh.joint;
    const distance = fraction * arc[steps];
    while (index < steps && arc[index] < distance) index++;
    const part = (distance - arc[index - 1]) / (arc[index] - arc[index - 1] || 1);
    const t = (index - 1 + part) / steps;
    const mid = bezier(t);
    const dir = bezier(t, true);
    // Retain the painted bend at rest. For a striking pose fade toward the driven
    // spine in the middle, keeping the root anchor and the rigid join continuous.
    const fade = Math.min(1, fraction / 0.12, (1 - fraction) / 0.30);
    const gain = 1 - (1 - sourceCurve) * fade * fade * (3 - 2 * fade);
    const offset = mesh.centers[i] * scale * gain;
    return {
      t: x / mesh.length,
      x: mid.x - dir.y * offset,
      y: mid.y + dir.x * offset,
      normal: { x: -dir.y, y: dir.x },
    };
  });
  const sections = mesh.sections.map((section, i): PaintedSection => {
    const start = stations[i];
    const end = stations[i + 1];
    const left = mesh.edges[i];
    const right = mesh.edges[i + 1];
    const width = right - left;
    // The two affine triangles share precisely the same cross-section with the
    // neighbouring band. This matters on tight turns, especially for a furry tail.
    const makeTransform = (y: number, normal: Point): StripTransform => {
      const startOffset = (y - mesh.centers[i]) * scale;
      const endOffset = (y - mesh.centers[i + 1]) * scale;
      const leftX = start.x + startOffset * start.normal.x;
      const leftY = start.y + startOffset * start.normal.y;
      const rightX = end.x + endOffset * end.normal.x;
      const rightY = end.y + endOffset * end.normal.y;
      const xx = (rightX - leftX) / width;
      const xy = (rightY - leftY) / width;
      const yx = normal.x * scale;
      const yy = normal.y * scale;
      return {
        xx, xy, yx, yy,
        tx: leftX - left * xx - y * yx,
        ty: leftY - left * xy - y * yy,
      };
    };
    const upper = makeTransform(section.top, end.normal);
    const parallel = Math.hypot(start.normal.x - end.normal.x, start.normal.y - end.normal.y) < 0.002;
    const lower = parallel ? undefined : makeTransform(section.bottom, start.normal);
    return { ...section, left, right, upper, lower };
  });
  return { mesh, stations, sections };
}

/** start/end use source-axis fractions, allowing precisely the same pose across both layers. */
export function drawSpriteTailMesh(
  ctx: CanvasRenderingContext2D,
  pose: SpriteTailPose,
  start = 0,
  end = 1,
) {
  const { mesh, sections } = pose;
  // 贴图大幅缩小时默认双线性采样会在边缘产生毛刺（猫尾末端尤其明显）
  const prevQuality = ctx.imageSmoothingQuality;
  ctx.imageSmoothingQuality = 'high';
  const from = start <= 0 ? -Infinity : start * mesh.length;
  const to = end >= 1 ? Infinity : end * mesh.length;
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    // Overlap by a fraction of a scene pixel to cover Canvas2D antialiasing on
    // shared edges. Each triangle samples neighbouring source pixels in the overlap.
    const bleed = Math.min(3, 0.75 / (Math.hypot(section.upper.xx, section.upper.xy) || 1));
    const x = Math.max(from, section.from - (i ? bleed : 0));
    const right = Math.min(to, section.to + (i + 1 < sections.length ? bleed : 0));
    if (right <= x || section.bottom <= section.top) continue;
    const height = section.bottom - section.top;
    const slope = height / (section.right - section.left);
    const topAtX = section.top + (x - section.left) * slope;
    const topAtRight = section.top + (right - section.left) * slope;
    const diagonalBleed = Math.min(height, Math.hypot(1, slope) * bleed);
    const paint = (matrix: StripTransform, half: 'all' | 'upper' | 'lower') => {
      ctx.save();
      ctx.transform(matrix.xx, matrix.xy, matrix.yx, matrix.yy, matrix.tx, matrix.ty);
      if (half !== 'all') {
        const side = half === 'upper' ? 1 : -1;
        const clipY = half === 'upper'
          ? Math.min(section.top, topAtX) - 2 * height
          : Math.max(section.bottom, topAtRight) + 2 * height;
        ctx.beginPath();
        ctx.moveTo(x - 1, clipY);
        ctx.lineTo(right + 1, clipY);
        ctx.lineTo(right + 1, topAtRight + slope + side * diagonalBleed);
        ctx.lineTo(x - 1, topAtX - slope + side * diagonalBleed);
        ctx.closePath();
        ctx.clip();
      }
      ctx.drawImage(
        mesh.atlas,
        x - mesh.origin.x, section.top - mesh.origin.y, right - x, height,
        x, section.top, right - x, height,
      );
      ctx.restore();
    };
    paint(section.upper, section.lower ? 'upper' : 'all');
    if (section.lower) paint(section.lower, 'lower');
  }
  ctx.imageSmoothingQuality = prevQuality;
}
