export const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => Number.isFinite(value) && value >= 0;
const integer = value => finite(value) && Number.isInteger(value);
const dateTime = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
const plainKeys = value => Object.keys(value).every(key => !["__proto__", "constructor", "prototype"].includes(key));
const validMap = (value, check) => isObject(value) && Object.values(value).every(check);
const fields = (value, names, check) => names.every(name => check(value[name]));
const boardSizes = [4, 6, 8];
const stoneModes = ["normal", "hard", "heaven", "hell"];
const rockBackup = "oneTapRockSaveV2";
const iwawariKey = "iwawari-rpg:/iwawari-rpg/:save";

export function requireData(condition) {
  if (!condition) throw new Error("セーブファイルの形式を確認できませんでした。");
}

function safeJSON(value, depth = 0) {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 16000;
  if (depth >= 16) return false;
  if (Array.isArray(value)) return value.length <= 12000 && value.every(item => safeJSON(item, depth + 1));
  return isObject(value) && plainKeys(value) && Object.keys(value).length <= 1000
    && Object.values(value).every(item => safeJSON(item, depth + 1));
}

function objectSave(check) {
  return value => {
    requireData(isObject(value) && safeJSON(value) && check(value));
    return value;
  };
}

export function singleSave(key, validate, options = {}) {
  return {
    keys: [key],
    validate,
    collect: read => {
      const raw = read(key);
      return raw === null ? null : validate(JSON.parse(raw), false);
    },
    encode: value => [[key, JSON.stringify(validate(value))]],
    ...options,
  };
}

function multiSave(checks, options = {}) {
  const keys = Object.keys(checks);
  function validate(value) {
    requireData(isObject(value) && Object.keys(value).length === keys.length
      && keys.every(key => Object.hasOwn(value, key))
      && keys.some(key => value[key] !== null));
    return Object.fromEntries(keys.map(key => [key, value[key] === null ? null : checks[key](value[key])]));
  }
  return {
    keys,
    validate,
    collect(read) {
      const values = Object.fromEntries(keys.map(key => [key, JSON.parse(read(key))]));
      return keys.every(key => values[key] === null) ? null : validate(values);
    },
    encode(value) {
      const saved = validate(value);
      return keys.map(key => [key, saved[key] === null ? null : JSON.stringify(saved[key])]);
    },
    ...options,
  };
}

function distanceLog(value, complete = true) {
  requireData(isObject(value) && value.version === 1 && finite(value.totalMeters)
    && Array.isArray(value.records) && value.records.length <= 10);
  const records = value.records.map(item => {
    requireData(isObject(item) && dateTime(item.startAt) && dateTime(item.endAt) && Number.isFinite(item.meters)
      && item.meters > 10 && item.meters < 50000000);
    return { startAt: item.startAt, endAt: item.endAt, meters: item.meters };
  });
  requireData(value.totalMeters + .000001 >= records.reduce((sum, item) => sum + item.meters, 0));
  if (complete) requireData(value.pending === null && Object.keys(value).length === 4
    && value.records.every(item => Object.keys(item).length === 3));
  // Match the distance log's original transfer-code behavior, which excludes an unfinished measurement.
  return { version: 1, totalMeters: value.totalMeters, records, pending: null };
}

const rpgCounter = value => {
  requireData(integer(value));
  return value;
};
const rockState = objectSave(value => integer(value.rocks)
  && (value.drops === undefined || validMap(value.drops, integer)));

const stoneRpg = objectSave(value => value.version === 1
  && fields(value, ["taps", "damage", "kills", "hp"], n => typeof n === "string" && /^(0|[1-9]\d{0,2047})$/.test(n))
  && value.taps !== "0" && value.hp !== "0"
  && BigInt(value.hp) <= 100n + BigInt(value.kills) / 10n
  && Number.isSafeInteger(value.at) && value.at >= 0
  && integer(value.remainder) && value.remainder < 500
  && typeof value.sound === "boolean" && integer(value.volume) && value.volume <= 100
  && ["training", "idle"].includes(value.tab));

const puzzle = objectSave(value => boardSizes.includes(value.selectedSize)
  && isObject(value.modes) && boardSizes.every(size => {
    const mode = value.modes[size];
    return isObject(mode) && integer(mode.score) && Array.isArray(mode.board)
      && mode.board.length === size && mode.board.every(row => Array.isArray(row) && row.length === size && row.every(integer));
  })
  && isObject(value.stats) && integer(value.stats.playSeconds) && isObject(value.stats.modes)
  && boardSizes.every(size => isObject(value.stats.modes[size]) &&
    fields(value.stats.modes[size], ["totalScore", "maxScore", "maxTile"], integer)));

const timer = objectSave(value => typeof value.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.date)
  && (integer(value.todaySeconds) || finite(value.todayMs)) && (integer(value.totalSeconds) || finite(value.totalMs)));
const stoneStack = objectSave(value => stoneModes.includes(value.mode) && validMap(value.highscores, integer)
  && (value.modeStacks === undefined || validMap(value.modeStacks, Array.isArray)));
const clicker = objectSave(value => value.version === undefined || [1, 2].includes(value.version));
const marimo = objectSave(value => fields(value, ["elapsedSeconds", "marimoSizeMm", "tapCount"], integer)
  && value.marimoSizeMm >= 10);

export const otherSaves = new Map([
  ["iwawari-rpg", multiSave({ [iwawariKey]: stoneRpg, [iwawariKey + ":previous"]: stoneRpg },
    { lock: iwawariKey + ":player" })],
  ["chokusen", singleSave("chokusen-kyori-log-state-v1", distanceLog, {
    beforeRestore(raw) {
      if (raw !== null && JSON.parse(raw).pending != null) {
        throw new Error("「直線距離ログ。」で計測中です。終了地点を記録してから復元してください。");
      }
    },
  })],
  ["yurutto2048", singleSave("yurutto2048_save_v1", puzzle)],
  ["chikalog", singleSave("chikalog_save_v1", objectSave(value => value.version === 1
    && fields(value, ["power", "maxFloor", "totalMinutes"], integer)
    && Array.isArray(value.logs) && value.logs.length <= 10
    && (value.adventure === null || isObject(value.adventure))))],
  ["houchi-kouseki", singleSave("houchiOreClockSave_v1", objectSave(value => value.version === 1
    && integer(value.totalSeconds) && validMap(value.ores, integer)
    && Array.isArray(value.logs) && value.logs.length <= 3 && value.logs.every(log => typeof log === "string")))],
  ["houchi-tokei", singleSave("houchi_clock_data_v1", timer)],
  ["tashizan-clicker", singleSave("addition-clicker-save-v1", value => {
    const checked = clicker(value);
    requireData(integer(checked.totalScore) || validMap(checked.modeScores, integer));
    return checked;
  })],
  ["ishikorotsumutsumu", singleSave("ishikoro-tsumutsumu-save-v1", stoneStack)],
  ["time-marimo", singleSave("timeMarimoSave_v1", marimo)],
  ["VoidPunchRPG", multiSave({ vp_kills: rpgCounter, vp_quests: rpgCounter, vp_seconds: rpgCounter })],
  ["iwakudaki", multiSave({ oneTapRockSaveV4: rockState, [rockBackup]: rockState })],
]);
