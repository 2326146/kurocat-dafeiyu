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
  // Average over adjacent columns so individual fur tufts do not steer the spine.
  const radius = Math.max(2, Math.round(joint / strips * 1.5));
  const centers = edges.map(x => {
    const column = Math.round(x - origin.x);
    let sum = 0;
    let weights = 0;
    for (let dx = -radius; dx <= radius; dx++) {
      const at = column + dx;
      if (at < 0 || at >= atlas.width || columnBottom[at] < 0) continue;
      const weight = radius + 1 - Math.abs(dx);
      sum += centerY[at] * weight;
      weights += weight;
    }
    return weights ? sum / weights : 0;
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

function smoothstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/** Bend the flexible length only. Positive bend and the first lobe of the wave face down. */
export function poseTailOnSpine(
  mesh: TailMesh,
  root: Point,
  tip: Point,
  bendOffset: number,
  waveOffset: number,
  shaftWidthScale = 1,
): SpriteTailPose {
  const dx = tip.x - root.x;
  const dy = tip.y - root.y;
  const distance = Math.hypot(dx, dy);
  const chord = distance ? { x: dx / distance, y: dy / distance } : { x: 1, y: 0 };
  const down = { x: -chord.y, y: chord.x };
  if (!distance) {
    const stations = mesh.edges.map(x => ({ ...root, t: x / mesh.length, normal: down }));
    return { mesh, stations, sections: [] };
  }

  // Align the *painted* joint-to-contact vector with the end of the path. On a
  // curved texture the joint's ink can sit well away from the atlas x axis.
  const jointIndex = mesh.edges.length - 2;
  const tipPixels = mesh.length - mesh.joint;
  const jointCenter = mesh.centers[jointIndex];
  const rigidPixels = Math.hypot(tipPixels, jointCenter);
  const cos = tipPixels / rigidPixels;
  const sin = -jointCenter / rigidPixels;
  const axis = { x: chord.x * cos - down.x * sin, y: chord.y * cos - down.y * sin };
  const normal = { x: chord.x * sin + down.x * cos, y: chord.y * sin + down.y * cos };
  const scale = Math.min(1 / mesh.pixelsPerUnit, distance / (2 * rigidPixels));
  const span = distance - rigidPixels * scale;
  const direction = down.y / Math.hypot(down.y, 0.12);
  const bend = direction * Math.max(-span * 0.32, Math.min(span * 0.32, bendOffset));
  const wave = direction * Math.max(-span * 0.21, Math.min(span * 0.21, waveOffset));

  // Compress the flexible width gently at exceptionally short reaches. The rigid
  // contact stays uniform in both axes and retains the complete original silhouette.
  const shortReach = Math.min(1, Math.sqrt(2 * span / (mesh.joint * scale)));
  const width = Math.max(0.3, Math.min(2.5, shaftWidthScale)) * shortReach;
  const sourceSlope = (jointCenter - mesh.centers[jointIndex - 1])
    / (mesh.joint - mesh.edges[jointIndex - 1]);
  const endSpeed = Math.max(0.3, cos + sin * sourceSlope);
  const joinSlope = Math.max(-0.7, Math.min(0.7, (cos * sourceSlope - sin) / endSpeed));
  const endRate = scale * endSpeed;
  const power = Math.max(5, 2 * endRate * mesh.joint / span);
  const linearSpan = (power * span - endRate * mesh.joint) / (power - 1);
  const lengths: number[] = [];
  const bends: number[] = [];
  const scales: number[] = [];
  let bendGain = 1;
  for (let i = 0; i < mesh.edges.length; i++) {
    const x = mesh.edges[i];
    let along: number;
    let offset: number;
    let across: number;
    if (i >= jointIndex) {
      along = i === jointIndex ? span : distance;
      offset = 0;
      across = scale;
    } else {
      const t = x / mesh.joint;
      along = linearSpan * t + (span - linearSpan) * Math.pow(t, power);
      const u = along / span;
      const bell = Math.sin(Math.PI * u) ** 2;
      // A short collar inherits the painted tangent, but never copies the large
      // sideways displacement of the original shaft onto a compressed pose.
      offset = bell * (bend + 1.3 * wave * Math.sin(2 * Math.PI * u))
        + joinSlope * (along - span) * smoothstep((u - 0.83) / 0.17);
      across = scale * (1 + (width - 1) * (1 - smoothstep((t - 0.74) / 0.26)));
    }
    if (i > 0) {
      // An oblique terminal joint rotates the common texture axes. Limit curvature
      // only when an adjacent pair of cross-sections would otherwise change order.
      const adverse = (offset - bends[i - 1]) * sin;
      if (adverse > 0) {
        bendGain = Math.min(bendGain, 0.5 * cos * (along - lengths[i - 1]) / adverse);
      }
    }
    lengths.push(along);
    bends.push(offset);
    scales.push(across);
  }

  const offsets: number[] = [];
  const stations = mesh.edges.map((x, i): Station => {
    const along = lengths[i];
    const offset = bends[i] * bendGain;
    offsets.push(sin * along + cos * offset - mesh.centers[i] * scales[i]);
    return {
      x: root.x + chord.x * along + down.x * offset,
      y: root.y + chord.y * along + down.y * offset,
      t: x / mesh.length,
      normal,
    };
  });

  // All ink on a source cross-section keeps the same axial coordinate. Parallel
  // cross-sections with strictly increasing axial distances cannot fold over or
  // cross, even for a broad furry texture at the inflection of an S-shaped pose.
  const sections = mesh.sections.map((section, i): PaintedSection => {
    const left = mesh.edges[i];
    const right = mesh.edges[i + 1];
    const delta = right - left;
    const first = stations[i];
    const next = stations[i + 1];
    const along = ((next.x - first.x) * axis.x + (next.y - first.y) * axis.y) / delta;
    const leftX = first.x - normal.x * mesh.centers[i] * scales[i];
    const leftY = first.y - normal.y * mesh.centers[i] * scales[i];
    // The upper triangle uses the right edge's transverse scale; the lower uses
    // the left's. Both maps agree along their shared diagonal and band boundaries.
    const matrix = (sourceY: number, transverseScale: number): StripTransform => {
      const across = (offsets[i + 1] - offsets[i] + sourceY * (scales[i + 1] - scales[i])) / delta;
      const xx = axis.x * along + normal.x * across;
      const xy = axis.y * along + normal.y * across;
      const yx = normal.x * transverseScale;
      const yy = normal.y * transverseScale;
      return {
        xx, xy, yx, yy,
        tx: leftX - left * xx + sourceY * normal.x * (scales[i] - transverseScale),
        ty: leftY - left * xy + sourceY * normal.y * (scales[i] - transverseScale),
      };
    };
    const upper = matrix(section.top, scales[i + 1]);
    const lower = scales[i] === scales[i + 1] ? undefined : matrix(section.bottom, scales[i]);
    return { ...section, left, right, upper, lower };
  });
  return { mesh, stations, sections };
}

/** Preserve the illustrated resting silhouette. A reach straightens its flexible
 * middle and rotates the rigid, painted tip into the direction of contact. */
export function posePaintedTail(
  mesh: TailMesh, root: Point, tip: Point, phase: number, sway: number,
): SpriteTailPose {
  const dx = tip.x - root.x;
  const dy = tip.y - root.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.001) return poseTailOnSpine(mesh, root, root, 0, 0);

  const reach = smoothstep(phase);
  const jointIndex = mesh.edges.length - 2;
  const tipPixels = mesh.length - mesh.joint;
  const tipAngle = Math.atan2(-mesh.centers[jointIndex], tipPixels);
  const turn = reach * tipAngle * 0.38;
  const axisAngle = Math.atan2(dy, dx) - turn;
  const axis = { x: Math.cos(axisAngle), y: Math.sin(axisAngle) };
  const normal = { x: -axis.y, y: axis.x };
  const endX = distance * Math.cos(turn);
  const endY = distance * Math.sin(turn);
  const restScale = distance / mesh.length;
  const strikeScale = Math.min(1 / mesh.pixelsPerUnit, endX / (2 * tipPixels));
  const scale = restScale + (strikeScale - restScale) * reach;
  const flexLength = endX - tipPixels * scale;
  const jointY = endY + mesh.centers[jointIndex] * scale;
  const sections: PaintedSection[] = [];
  const stations: Station[] = [];
  const power = Math.max(4, 2 * scale * mesh.joint / flexLength);
  const linear = (power * flexLength - scale * mesh.joint) / (power - 1);
  const pressArc = -Math.min(flexLength * 0.17, 20) * normal.y / Math.hypot(normal.y, 0.16);
  let lastX = 0;
  let lastShift = 0;

  for (let i = 0; i < mesh.edges.length; i++) {
    const sourceX = mesh.edges[i];
    const u = Math.min(1, sourceX / mesh.joint);
    // Join the rigid tip at its own longitudinal scale. The positive axial
    // derivative keeps adjacent cross-sections ordered even at the nearest key.
    const x = i > jointIndex ? endX : linear * u + (flexLength - linear) * u ** power;
    // The terminal band undergoes one exact similarity transform. Across the
    // flexible bands only the painted centreline shifts; the fur/scales keep their width.
    const yPainted = mesh.centers[i] * scale;
    const drift = Math.sin(Math.PI * u) ** 2;
    const shift = i >= jointIndex ? endY : (1 - reach) * endY * smoothstep(u)
      + reach * (jointY * smoothstep(u) - yPainted + drift * pressArc)
      + (1 - reach) * drift * sway;
    stations.push({
      x: root.x + axis.x * x + normal.x * (shift + yPainted),
      y: root.y + axis.y * x + normal.y * (shift + yPainted),
      t: sourceX / mesh.length, normal,
    });
    if (i) {
      const left = mesh.edges[i - 1];
      const delta = sourceX - left;
      const along = (x - lastX) / delta;
      const across = (shift - lastShift) / delta;
      const xx = axis.x * along + normal.x * across;
      const xy = axis.y * along + normal.y * across;
      sections.push({
        ...mesh.sections[i - 1], left, right: sourceX,
        upper: {
          xx, xy, yx: normal.x * scale, yy: normal.y * scale,
          tx: root.x + axis.x * lastX + normal.x * lastShift - xx * left,
          ty: root.y + axis.y * lastX + normal.y * lastShift - xy * left,
        },
      });
    }
    lastX = x;
    lastShift = shift;
  }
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
