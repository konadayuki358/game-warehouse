import { works } from "./catalog.js";
import { isWalkable, startPosition } from "./room.js";
import { preview } from "./settings.js";
import { isObject, otherSaves, requireData, singleSave } from "./game-saves.js";

const ROOM_KEY = "game-warehouse.room.v1";
const BACKUP_KEY = "game-warehouse.before-restore.v1";
const FORMAT = "konadayuki.game-warehouse";
export const maxFileBytes = 4 * 1024 * 1024;

const chabudaiId = "chabudai-dopaa";
const chabudaiKey = "chabudai-dopaa.save.v1";
const counterFields = ["throws", "taps", "items", "distance", "scoreTotal", "scoreBest"];
const collections = ["men", "cats", "women", "students", "bikes", "ufos"];
const chabudaiFields = [...counterFields, "playMs", "records", "sound", ...collections];

const chabudai = singleSave(chabudaiKey, validateChabudai, {
  readForDisplay(read) {
    const raw = read(chabudaiKey);
    if (raw === null) return null;
    const save = JSON.parse(raw);
    validateChabudai(save, false);
    return save;
  },
  summary: save => [["累計飛距離", save.distance, "m"], ["最高得点", save.scoreBest, "点"]],
});

const adapters = new Map([[chabudaiId, chabudai], ...otherSaves]);
const worksById = new Map(works.map(work => [work.id, work]));
const roomFields = ["x", "y"];

function gameAdapter(id) {
  const adapter = adapters.get(id);
  if (!adapter) return null;
  const url = worksById.get(id).url;
  return preview || new URL(url).origin === location.origin ? adapter : null;
}

function storageKey(id, key) {
  if (!preview) return key;
  if (id === chabudaiId) return "game-warehouse.preview.chabudai.v1";
  return "game-warehouse.preview.game." + key;
}

function readGame(id, key) {
  return localStorage.getItem(storageKey(id, key));
}

function hasShape(object, allowable, required = allowable) {
  return isObject(object) && Object.keys(object).every(key => allowable.includes(key))
    && required.every(key => Object.hasOwn(object, key));
}

function isCounter(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function idEntries(value) {
  requireData(isObject(value));
  const entries = Object.entries(value);
  requireData(entries.length <= 256 && entries.every(([id]) =>
    /^[a-zA-Z][a-zA-Z0-9_-]{0,49}$/.test(id) && !Object.hasOwn(Object.prototype, id) && id !== "prototype"));
  return entries;
}

function validateChabudai(value, complete = true) {
  // Older saves can predate scoring and some encounter groups.
  requireData(hasShape(value, chabudaiFields, complete ? chabudaiFields : ["distance", "records"]));
  const normalized = {};
  for (const field of counterFields) {
    if (Object.hasOwn(value, field)) requireData(isCounter(value[field]));
    normalized[field] = value[field] ?? 0;
  }
  if (Object.hasOwn(value, "playMs")) {
    requireData(Number.isFinite(value.playMs) && value.playMs >= 0 && value.playMs <= Number.MAX_SAFE_INTEGER);
  }
  if (Object.hasOwn(value, "sound")) requireData(typeof value.sound === "boolean");
  normalized.playMs = value.playMs ?? 0;
  normalized.sound = value.sound ?? false;
  normalized.records = Object.fromEntries(idEntries(value.records).map(([id, record]) => {
    requireData(hasShape(record, ["count", "best"]) && isCounter(record.count) && isCounter(record.best));
    return [id, { count: record.count, best: record.best }];
  }));
  for (const group of collections) {
    const entries = Object.hasOwn(value, group) ? idEntries(value[group]) : [];
    requireData(entries.every(([, count]) => isCounter(count)));
    normalized[group] = Object.fromEntries(entries);
  }
  return normalized;
}

function validateRoom(value) {
  requireData(hasShape(value, roomFields) && roomFields.every(key => Number.isFinite(value[key]))
    && isWalkable(value));
  return { x: value.x, y: value.y };
}

function checksum(data) {
  // FNV-1a detects accidental changes even when a damaged file still parses.
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(JSON.stringify(data))) {
    hash = Math.imul(hash ^ byte, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function fileData(room, games) {
  const version = Object.keys(games).some(id => id !== chabudaiId) ? 2 : 1;
  const data = { format: FORMAT, version, savedAt: new Date().toISOString(), room, games };
  return { ...data, checksum: checksum(data) };
}

function validateFile(value) {
  requireData(hasShape(value, ["format", "version", "savedAt", "room", "games", "checksum"])
    && value.format === FORMAT && [1, 2].includes(value.version) && typeof value.savedAt === "string"
    && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.savedAt)
    && Number.isFinite(Date.parse(value.savedAt)) && isObject(value.games));
  const room = validateRoom(value.room);
  const games = Object.fromEntries(Object.entries(value.games).map(([id, raw]) => {
    const adapter = adapters.get(id);
    requireData(adapter && (value.version === 2 || id === chabudaiId));
    return [id, adapter.validate(raw)];
  }));
  const data = { format: value.format, version: value.version, savedAt: value.savedAt, room, games };
  if (checksum(data) !== value.checksum) throw new Error("セーブファイルの内容が壊れているため、復元できません。");
  return data;
}

export function writeRoom(position) {
  try {
    localStorage.setItem(ROOM_KEY, JSON.stringify(validateRoom(position)));
    return true;
  } catch {
    return false;
  }
}

export function readRoom() {
  try {
    const value = localStorage.getItem(ROOM_KEY);
    if (value !== null) return validateRoom(JSON.parse(value));
  } catch {
    // A damaged local room position can always start at the entrance.
  }
  return { ...startPosition };
}

// These games expose statistics only; they are not added to backup or restore.
const displayOnlyStats = new Map([
  ["art-is-explosion", {
    key: "art-is-explosion.jp.prototype.v1",
    summary(save) {
      const pixels = save?.stats?.pixels;
      return Number.isFinite(pixels) && pixels >= 0 ? [["爆発したピクセル数", pixels, "px"]] : [];
    },
  }],
  ["buttobi-kun", {
    key: "buttobi-kun.pwa.save.v1",
    summary(save) {
      const best = save?.best;
      if (typeof best !== "string" || !/^[0-9]{1,16000}$/.test(best)) return [];
      const mm = BigInt(best);
      const km = mm >= 1000000n;
      const unit = km ? 1000000n : 1000n;
      const precision = km ? 1000n : 100n;
      const rounded = (mm * precision + unit / 2n) / unit;
      const whole = (rounded / precision).toLocaleString("ja-JP");
      const fraction = (rounded % precision).toString().padStart(km ? 3 : 2, "0").replace(/0+$/, "");
      return [["最高飛距離", whole + (fraction ? "." + fraction : ""), km ? "km" : "m"]];
    },
  }],
]);

export function readWork(work) {
  const display = displayOnlyStats.get(work.id);
  if (display) {
    if (preview) return {};
    if (new URL(work.url).origin !== location.origin) return { reason: "作品と同じサイトで倉庫を開くと記録を表示できます。" };
    try {
      const raw = localStorage.getItem(display.key);
      return raw === null ? {} : { stats: display.summary(JSON.parse(raw)) };
    } catch {
      return { reason: "現在の保存データを読み取れませんでした。" };
    }
  }
  if (!adapters.has(work.id)) return {};
  const adapter = gameAdapter(work.id);
  if (!adapter) return { reason: "作品と同じサイトで倉庫を開くと記録を引き継げます。" };
  try {
    const read = key => readGame(work.id, key);
    const data = adapter.readForDisplay ? adapter.readForDisplay(read) : adapter.collect(read);
    if (data === null || !adapter.summary) return {};
    return { stats: adapter.summary(data).filter(([, value]) => value != null) };
  } catch {
    return { reason: "現在の保存データを読み取れませんでした。" };
  }
}

export function initializeSample() {
  if (!preview) return;
  try {
    const key = storageKey(chabudaiId, chabudai.keys[0]);
    if (localStorage.getItem(key) !== null) return;
    const sample = {
      throws: 14, playMs: 112340, taps: 46, items: 33, distance: 1234, scoreTotal: 3948, scoreBest: 560, sound: false,
      records: { table: { count: 14, best: 56 }, rice: { count: 7, best: 81 }, sticks: { count: 12, best: 92 } },
      men: { paper: 2 }, cats: { calico: 3 }, women: { pink: 1 }, students: { blackHair: 1 },
      bikes: { biker: 2 }, ufos: { beam: 1 },
    };
    localStorage.setItem(key, JSON.stringify(sample));
  } catch {
    // The room still works if browser storage is unavailable.
  }
}

export function makeSave(position) {
  const games = {};
  for (const [id] of adapters) {
    const adapter = gameAdapter(id);
    if (!adapter) continue;
    try {
      const data = adapter.collect(key => readGame(id, key));
      if (data !== null) games[id] = data;
    } catch {
      const title = worksById.get(id).title;
      throw new Error(title + "の記録を読み取れませんでした。元のデータはそのままです。");
    }
  }
  return fileData(validateRoom(position), games);
}

export async function readFile(file) {
  if (file.size > maxFileBytes) throw new Error("セーブファイルが大きすぎます。");
  let contents;
  try {
    contents = JSON.parse(await file.text());
  } catch {
    throw new Error("セーブファイルを読み取れませんでした。");
  }
  return validateFile(contents);
}

export function prepareRestore(data) {
  const changes = [{ key: ROOM_KEY, title: "ゲーム倉庫", raw: JSON.stringify(data.room) }];
  for (const [id, value] of Object.entries(data.games)) {
    const adapter = gameAdapter(id);
    if (!adapter) throw new Error("このファイルの作品を復元するには、ゲームと同じサイトで倉庫を開いてください。");
    for (const [key, raw] of adapter.encode(value)) {
      changes.push({
        key: storageKey(id, key), title: worksById.get(id).title, raw,
        beforeRestore: adapter.beforeRestore, lock: preview ? undefined : adapter.lock,
      });
    }
  }
  return changes.map(change => ({ ...change, before: localStorage.getItem(change.key) }));
}

function previousFile(snapshot) {
  const before = new Map(snapshot.map(change => [change.key, change.before]));
  const rawRoom = before.get(ROOM_KEY);
  const room = rawRoom == null ? { ...startPosition } : validateRoom(JSON.parse(rawRoom));
  const games = {};
  for (const [id] of adapters) {
    const adapter = gameAdapter(id);
    if (!adapter) continue;
    const data = adapter.collect(key => before.get(storageKey(id, key)) ?? null);
    if (data !== null) games[id] = data;
  }
  return fileData(room, games);
}

function withRestoreLock(work) {
  return navigator.locks?.request(ROOM_KEY, work) ?? Promise.resolve().then(work);
}

function getBackupRecord() {
  const raw = localStorage.getItem(BACKUP_KEY);
  return raw === null ? null : JSON.parse(raw);
}

function restoreRaw(entries) {
  for (const [key, value] of [...entries].reverse()) {
    storeRaw(key, value);
  }
}

function storeRaw(key, value) {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
}

function recoverInterruptedRestore() {
  const record = getBackupRecord();
  if (!record?.pending) return;
  const keys = new Set([ROOM_KEY]);
  for (const [id] of adapters) {
    for (const key of gameAdapter(id)?.keys ?? []) keys.add(storageKey(id, key));
  }
  requireData(Array.isArray(record.entries) && record.entries.every(entry =>
    Array.isArray(entry) && entry.length === 2 && keys.has(entry[0])
    && (entry[1] === null || typeof entry[1] === "string")));
  restoreRaw(record.entries);
  localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...record, pending: false }));
}

export function recoverAtStartup() {
  return withRestoreLock(recoverInterruptedRestore);
}

export function applyRestore(changes) {
  const apply = () => {
    recoverInterruptedRestore();
    const edited = changes.some(change => localStorage.getItem(change.key) !== change.before);
    if (edited) return false;
    try {
      previousFile(changes);
    } catch {
      throw new Error("復元前のデータを検証できなかったため、上書きは中止しました。");
    }
    for (const change of changes) change.beforeRestore?.(change.before);
    const backup = { pending: true, entries: changes.map(change => [change.key, change.before]) };
    try {
      localStorage.setItem(BACKUP_KEY, JSON.stringify(backup));
    } catch {
      throw new Error("バックアップを作れなかったため、復元は中止しました。");
    }
    const written = [];
    try {
      for (const change of changes) {
        storeRaw(change.key, change.raw);
        written.push([change.key, change.before]);
      }
      localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...backup, pending: false }));
    } catch (error) {
      restoreRaw(written);
      localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...backup, pending: false }));
      throw new Error("復元できなかったため、元のデータに戻しました。", { cause: error });
    }
    return true;
  };
  return withRestoreLock(() => {
    const game = changes.find(change => change.lock);
    if (!game || !navigator.locks?.request) return apply();
    return navigator.locks.request(game.lock, { ifAvailable: true }, lock => {
      if (!lock) throw new Error("「" + game.title + "」を閉じてから復元してください。");
      return apply();
    });
  });
}

export function backupFile() {
  const record = getBackupRecord();
  if (!record || record.pending || !record.entries.some(([, raw]) => raw !== null)) return null;
  return previousFile(record.entries.map(([key, before]) => ({ key, before })));
}

export function backupBlob(data) {
  const blob = new Blob([JSON.stringify(data) + "\n"], { type: "application/json" });
  if (blob.size > maxFileBytes) throw new Error("セーブデータが大きすぎます。");
  return blob;
}

export function downloadFile(data, prefix) {
  const blob = backupBlob(data);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = prefix + "-" + data.savedAt.replace(/[:.]/g, "-") + ".json";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
