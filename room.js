import { avatars, avatarFrame, avatarSheetUrl, defaultAvatar, getAvatar } from "./avatars.js";

const WIDTH = 1383;
const HEIGHT = 1536;
// The new bitmap shares the original save coordinate space.
const artPoint = (x, y) => ({ x: x * WIDTH / 1347, y: 362 + y * 1200 / 1167 });
const floorStart = artPoint(143, 552);
const floorEnd = artPoint(1203, 945);
const floor = { left: floorStart.x, top: floorStart.y, right: floorEnd.x, bottom: floorEnd.y };
const SPEED = 701.25;
const EDGE_TOLERANCE = 1e-7;
const WALK_STEPS = [0, 1, 0, -1];
const STEP_FRAME_DISTANCE = 34;

export const startPosition = { x: 704, y: 1109 };
const approaches = {
  console: artPoint(353, 691),
  door: artPoint(674, 572),
  closet: artPoint(1045, 687),
};

const polygon = pairs => pairs.map(([x, y]) => ({ x, y }));
// Footprints include clearance for the character's feet. The rug is walkable.
const furniture = [
  [[186, 500], [416, 500], [416, 661], [186, 661]],
  [[927, 380], [1161, 380], [1161, 662], [927, 662]],
].map(points => points.map(([x, y]) => artPoint(x, y)));

const originalFloor = { left: 92, top: 822, right: 1284, bottom: 1248 };
const originalFurniture = [
  polygon([[58, 759], [399, 754], [409, 970], [115, 1030], [53, 989]]),
  polygon([[1052, 794], [1325, 793], [1333, 932], [1051, 931]]),
  polygon([[350, 1108], [400, 1065], [468, 1055], [536, 1108], [544, 1151], [459, 1203], [413, 1191], [350, 1155]]),
];

const cross = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

function onFloor(point, bounds, obstacles) {
  const { x, y } = point;
  return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
    && obstacles.every(vertices =>
    vertices.some((vertex, i) => cross(vertex, vertices[(i + 1) % vertices.length], point) <= EDGE_TOLERANCE));
}

const isSceneWalkable = point => onFloor(point, floor, furniture);

// Save files created in the original room remain valid in this preview.
export function isWalkable(point) {
  return isSceneWalkable(point) || onFloor(point, originalFloor, originalFurniture);
}

function fitToScene(point) {
  const x = Math.max(floor.left, Math.min(floor.right, point.x));
  const y = Math.max(floor.top, Math.min(floor.bottom, point.y));
  const candidates = [{ x, y }, ...furniture.map(shape => ({ x, y: shape[2].y + 1 }))];
  return candidates.filter(isSceneWalkable)
    .reduce((nearest, spot) => distance(spot, point) < distance(nearest, point) ? spot : nearest, startPosition);
}

function crossesFurniture(a, b, vertices) {
  // Clip the segment to the open interior, leaving the margin vertices usable by the route.
  let enters = 0;
  let exits = 1;
  for (const [index, vertex] of vertices.entries()) {
    const next = vertices[(index + 1) % vertices.length];
    const from = cross(vertex, next, a) - EDGE_TOLERANCE;
    const to = cross(vertex, next, b) - EDGE_TOLERANCE;
    if (from <= 0 && to <= 0) return false;
    if (from > 0 && to > 0) continue;
    const at = from / (from - to);
    if (from <= 0) enters = Math.max(enters, at);
    else exits = Math.min(exits, at);
    if (enters >= exits - 1e-9) return false;
  }
  return enters < exits - 1e-9;
}

export function findRoute(start, end) {
  if (!isSceneWalkable(end)) return [];
  const clear = (a, b) => furniture.every(vertices => !crossesFurniture(a, b, vertices));
  if (clear(start, end)) return [end];
  const nodes = [start, end, ...furniture.flat().filter(isSceneWalkable)];
  const costs = nodes.map(() => Infinity);
  const previous = nodes.map(() => -1);
  const pending = new Set(nodes.keys());
  costs[0] = 0;
  while (pending.size) {
    const here = [...pending].reduce((nearest, node) => costs[node] < costs[nearest] ? node : nearest);
    if (costs[here] === Infinity) return [];
    if (here === 1) {
      const route = [];
      for (let index = here; index !== 0; index = previous[index]) route.unshift(nodes[index]);
      return route;
    }
    pending.delete(here);
    for (const next of pending) {
      const cost = costs[here] + distance(nodes[here], nodes[next]);
      if (cost >= costs[next] || !clear(nodes[here], nodes[next])) continue;
      costs[next] = cost;
      previous[next] = here;
    }
  }
  return [];
}

function place(element, point) {
  element.style.left = (point.x / WIDTH * 100) + "%";
  element.style.top = (point.y / HEIGHT * 100) + "%";
}

function drawAvatar(canvas, direction, step) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 30, 33);
  ctx.fillStyle = "#4a291b66";
  ctx.beginPath();
  ctx.ellipse(15, 29.5, 10, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  if (direction === "left") {
    ctx.translate(30, 0);
    ctx.scale(-1, 1);
  }
  const side = direction === "left" || direction === "right";
  const back = direction === "up";
  // Lift the swinging foot while keeping the planted sole at row 30.
  ctx.translate(0, -Math.abs(step));
  const paint = (color, x, y, width, height) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  const outline = "#38262b";
  const hair = "#664037";
  const lightHair = "#986048";
  const skin = "#ffc295";
  const shirt = "#3d8478";
  const lightShirt = "#75bc9d";
  paint(outline, 7, 18, 16, 8);
  paint(outline, 9, 24, 12, 3);
  paint(outline, 9, 26 - step, 6, 4);
  paint(outline, 16, 26 + step, 6, 4);
  paint("#6e4940", 10, 27 - step, 4, 2);
  paint("#6e4940", 17, 27 + step, 4, 2);
  paint(shirt, 8, 19, 14, 5);
  paint(shirt, 10, 24, 10, 2);
  paint(lightShirt, 10, 20, 3, 3);
  paint(lightShirt, 15, 21, 4, 2);
  paint(skin, 7, 22 + step, 2, 3);
  paint(skin, 21, 22 - step, 2, 3);
  paint(outline, 8, 5, 14, 14);
  paint(outline, 11, 2, 9, 2);
  paint(outline, 6, 7, 2, 10);
  paint(outline, 22, 7, 2, 10);
  paint(outline, 9, 4, 13, 2);
  paint(hair, 8, 7, 14, 9);
  paint(hair, 10, 5, 11, 5);
  paint(lightHair, 11, 5, 7, 2);
  paint(lightHair, 8, 8, 5, 3);
  if (back) {
    paint(hair, 8, 14, 14, 3);
    paint(hair, 10, 17, 10, 2);
    paint(lightHair, 17, 8, 4, 3);
    paint("#eacc81", 10, 15, 3, 2);
  } else {
    paint(skin, side ? 13 : 9, 11, side ? 9 : 12, 6);
    paint(skin, side ? 14 : 10, 16, side ? 7 : 10, 2);
    paint(hair, 10, 10, 4, 2);
    paint(hair, 14, 9, 3, 2);
    if (!side) paint(outline, 11, 13, 2, 2);
    paint(outline, 19, 13, 2, 2);
    paint("#e18579", side ? 17 : 14, 16, 3, 1);
    paint("#eacc81", 8, 10, 3, 2);
  }
  ctx.restore();
}

export function installRoom({ initial, initialAvatar = defaultAvatar, onStop, onObject }) {
  const layer = document.querySelector("#room-layer");
  const avatar = document.querySelector("#avatar");
  const target = document.querySelector("#target-ring");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let position = fitToScene(initial);
  let direction = "down";
  let route = [];
  let object = null;
  let frame = 0;
  let lastFrame = 0;
  let footBeat = 0;
  let selectedAvatar = getAvatar(initialAvatar);
  const sprites = new Map();
  function loadSprite(definition) {
    if (!sprites.has(definition.id)) {
      const image = new Image();
      sprites.set(definition.id, image);
      image.onload = () => { if (selectedAvatar.id === definition.id) render(); };
      image.src = avatarSheetUrl(definition);
    }
    return sprites.get(definition.id);
  }
  function canvasSize(width, height) {
    if (avatar.width !== width || avatar.height !== height) {
      avatar.width = width;
      avatar.height = height;
    }
    const foot = height === 33 ? 30 : 64;
    avatar.style.aspectRatio = width + " / " + height;
    avatar.style.transform = "translate(-50%, -" + (100 * foot / height) + "%)";
  }
  function drawSelected(step) {
    const image = loadSprite(selectedAvatar);
    if (!image.complete || image.naturalWidth !== selectedAvatar.size * 4 || image.naturalHeight !== selectedAvatar.size) {
      canvasSize(30, 33);
      drawAvatar(avatar, direction, step);
      return;
    }
    // The new PNGs retain their native pixel grid. Keep the same floor anchor.
    canvasSize(64, 70);
    const ctx = avatar.getContext("2d");
    ctx.clearRect(0, 0, 64, 70);
    ctx.fillStyle = "#4a291b66";
    ctx.beginPath();
    ctx.ellipse(32, 64, 21, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.imageSmoothingEnabled = false;
    const frame = avatarFrame(selectedAvatar, direction);
    const bottom = frame.bottom * 64 / frame.size;
    ctx.drawImage(image, frame.x, 0, frame.size, frame.size,
      0, 64 - bottom - Math.abs(step) * 2, 64, 64);
    avatar.dataset.avatarId = selectedAvatar.id;
    avatar.dataset.direction = direction;
    avatar.dataset.spriteFrame = String(frame.index);
  }
  function setAvatar(id) {
    selectedAvatar = getAvatar(id);
    direction = "down";
    render();
    return selectedAvatar.id;
  }

  function render() {
    place(avatar, position);
    const walking = route.length > 0 && !reduce.matches;
    const step = walking ? WALK_STEPS[Math.floor(footBeat / STEP_FRAME_DISTANCE) % WALK_STEPS.length] : 0;
    drawSelected(step);
  }

  function setPosition(next) {
    cancelAnimationFrame(frame);
    frame = 0;
    route = [];
    object = null;
    position = fitToScene(next);
    target.hidden = true;
    render();
  }

  function animate(now) {
    const dt = lastFrame ? Math.min(now - lastFrame, 45) : 16;
    lastFrame = now;
    let remaining = dt * SPEED / 1000;
    while (remaining > 0 && route.length) {
      const next = route[0];
      const dx = next.x - position.x;
      const dy = next.y - position.y;
      const gap = Math.hypot(dx, dy);
      if (gap > .01) direction = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : (dy < 0 ? "up" : "down");
      if (gap <= remaining) {
        position = next;
        route.shift();
        remaining -= gap;
        footBeat += gap;
      } else {
        position = { x: position.x + dx / gap * remaining, y: position.y + dy / gap * remaining };
        footBeat += remaining;
        remaining = 0;
      }
    }
    if (route.length) {
      render();
      frame = requestAnimationFrame(animate);
      return;
    }
    frame = 0;
    target.hidden = true;
    const arrivedAt = object;
    object = null;
    if (arrivedAt) direction = "up";
    render();
    onStop(position);
    if (arrivedAt) onObject(arrivedAt);
  }

  function walkTo(point, interaction = null) {
    const planned = findRoute(position, point);
    if (!planned.length) return;
    route = planned;
    object = interaction;
    place(target, point);
    target.hidden = false;
    if (!frame) {
      lastFrame = 0;
      frame = requestAnimationFrame(animate);
    }
  }

  document.querySelector("#room").addEventListener("click", event => {
    const hotspot = event.target.closest("[data-object]");
    if (hotspot) {
      const name = hotspot.dataset.object;
      walkTo(approaches[name], name);
      return;
    }
    const bounds = layer.getBoundingClientRect();
    walkTo({
      x: (event.clientX - bounds.left) * WIDTH / bounds.width,
      y: (event.clientY - bounds.top) * HEIGHT / bounds.height,
    });
  });
  for (const definition of avatars) loadSprite(definition);
  render();
  return { setPosition, setAvatar, get avatarId() { return selectedAvatar.id; }, get position() { return { ...position }; } };
}
