export const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => Number.isFinite(value) && value >= 0;
const integer = value => finite(value) && Number.isInteger(value);
const dateTime = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
const plainKeys = value => Object.keys(value).every(key => !["__proto__", "constructor", "prototype"].includes(key));
const validMap = (value, check) => isObject(value) && Object.values(value).every(check);
const fields = (value, names, check) => names.every(name => check(value[name]));
const boardSizes = [4, 6, 8];
const stoneModes = ["normal", "hard", "heaven", "hell"];
const rockKey = "oneTapRockSaveV4";
const rockBackup = "oneTapRockSaveV2";
const iwawariKey = "iwawari-rpg:/iwawari-rpg/:save";

export function requireData(condition) {
  if (!condition) throw new Error("セーブファイルの形式を確認できませんでした。");
}

function safeJSON(value, depth = 0, maxArray = 12000) {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 16000;
  if (depth >= 16) return false;
  if (Array.isArray(value)) return value.length <= maxArray && value.every(item => safeJSON(item, depth + 1, maxArray));
  return isObject(value) && plainKeys(value) && Object.keys(value).length <= 1000
    && Object.values(value).every(item => safeJSON(item, depth + 1, maxArray));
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

function readStoneRpgForDisplay(read) {
  const raw = read(iwawariKey);
  let primary;
  let failure;
  if (raw !== null) {
    try {
      primary = JSON.parse(raw);
      return stoneRpg(primary);
    } catch (error) {
      if (primary?.version !== undefined && primary.version !== 1) throw error;
      failure = error;
    }
  }
  const previous = read(iwawariKey + ":previous");
  if (previous !== null) return stoneRpg(JSON.parse(previous));
  if (failure) throw failure;
  return null;
}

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

function duration(seconds) {
  const hours = Math.floor(seconds / 3600).toLocaleString("ja-JP");
  const pad = value => String(value).padStart(2, "0");
  return `${hours}時間${pad(Math.floor(seconds / 60) % 60)}分${pad(seconds % 60)}秒`;
}

const yokaiCount = value => Number.isSafeInteger(value) && value >= 0;
const yokaiTypes = ["bow", "rock", "lamp", "star", "match"];
const yokaiDevice = value => isObject(value) && yokaiTypes.includes(value.type)
  && yokaiCount(value.lv) && value.lv > 0
  && (value.enabled === undefined || typeof value.enabled === "boolean")
  && (value.go === undefined || (finite(value.go) && value.go <= 1));
const yokaiSave = objectSave(value => finite(value.power)
  && Array.isArray(value.board) && value.board.length === 64
  && value.board.every(item => item === null || yokaiDevice(item))
  && Array.isArray(value.stored) && value.stored.every(yokaiDevice)
  && isObject(value.stats) && yokaiCount(value.stats.total) && yokaiCount(value.stats.parades)
  && isObject(value.stats.by) && fields(value.stats.by, ["moat", "lightning", "gear"], yokaiCount)
  && Object.values(value.stats.by).reduce((sum, count) => sum + count, 0) === value.stats.total
  && Array.isArray(value.stats.species) && value.stats.species.length === 30
  && value.stats.species.every(row => isObject(row) && fields(row, ["moat", "lightning", "gear"], yokaiCount)));

const forestWeedingSave = objectSave(value => fields(value, ["round", "pulled", "bloomed", "festivalEnd"], yokaiCount)
  && ["weeds", "flowers", "cleared", "rareBlooms", "specialPots"].every(key => Array.isArray(value[key])));

const towerBattleKey = "magic-crafting-tower:battle:v1";
const towerLoadoutKey = "magic-crafting-tower:spell:loadout:v2";
const towerSetsKey = "magic-crafting-tower:spell:my-sets:v1";
const towerLastStage = (26 + 26 ** 2 + 26 ** 3) * 10 - 1;
const stageIndex = n => Number.isInteger(n) && n >= 0 && n <= towerLastStage;
const towerCounter = (n, max) => typeof n === "string" && n.length <= max && /^\d+$/.test(n);
function validateTowerBattle(value) {
  requireData(isObject(value) && plainKeys(value)
    && fields(value, ["power", "damage"], n => towerCounter(n, 54846))
    && fields(value, ["magic", "moat"], n => towerCounter(n, 400))
    && stageIndex(value.furthest) && stageIndex(value.selected) && value.selected <= value.furthest
    && (value.cleared === -1 || stageIndex(value.cleared) && value.cleared <= value.furthest)
    && isObject(value.monsters) && safeJSON(value.monsters)
    && Object.values(value.monsters).every(c => isObject(c) && fields(c, ["magic", "moat"], n => towerCounter(n, 400))));
  return value;
}
const isTowerLoadout = value => Array.isArray(value) && value.length === 5 &&
  value.every(spell => isObject(spell) && ["blue", "purple", "pink", "gold", "mint"].includes(spell.color)
    && Array.isArray(spell.modules) && spell.modules.length === 5
    && spell.modules.every(m => m === null || isObject(m) && typeof m.type === "string"
      && typeof m.amount === "number" && m.amount >= 10 && m.amount <= 100));
function validateTowerLoadout(value) {
  requireData(safeJSON(value) && isTowerLoadout(value));
  return value;
}
function validateTowerSets(value) {
  requireData(safeJSON(value) && Array.isArray(value) && value.length === 5
    && value.every(v => v === null || isTowerLoadout(v)));
  return value;
}
function formatTowerStage(stage) {
  let floor = Math.floor(stage / 10) + 1;
  let prefix = "";
  while (floor) {
    floor--;
    prefix = String.fromCharCode(65 + floor % 26) + prefix;
    floor = Math.floor(floor / 26);
  }
  return prefix + "-" + (stage % 10 + 1);
}

// Marimo Musou uses three keys, independent from the older Time Marimo.
const musouKey = "marimo.grow.v1";
const musouRewardKey = "marimo.rewards.v1";
const musouPickerKey = "marimo.mode-picker.v1";
const musouModes = ["bowl","race","brawl","strike","rpg","dragon","dungeon","platformer","business","baba","solitaire","breaker","merge2048"];
const musouStats = ["size","power","guard","speed","luck"];
function musouState(value) {
  requireData(isObject(value) && safeJSON(value, 0, 50000)
    && fields(value, musouStats, n => Number.isFinite(n) && n >= 1)
    && value.size >= 3 && finite(value.at)
    && ["adventure","dragon","dungeon","platformer","business"].every(k => isObject(value[k]))
    && Array.isArray(value.business.grid) && value.business.grid.length === 19*15
    && ["equipment","stock","shelf","buyers","chest","otherRaids"].every(k => Array.isArray(value.business[k])));
  return value;
}
function musouRewards(value) {
  requireData(Array.isArray(value) && value.length <= 50 && safeJSON(value)
    && value.every(r => isObject(r) && ["home",...musouModes].includes(r.mode)
      && typeof r.title === "string" && typeof r.detail === "string" && finite(r.at)
      && isObject(r.gained) && fields(r.gained,musouStats,finite)));
  return value;
}
function musouPicker(value) {
  requireData(isObject(value) && safeJSON(value) && ["recent","favorites"].every(k =>
    Array.isArray(value[k]) && value[k].length <= musouModes.length
      && value[k].every(m => musouModes.includes(m)) && new Set(value[k]).size === value[k].length));
  return value;
}
function musouDiameter(cm) {
  const [amount, unit] = cm >= 100000 ? [cm/100000,"km"] : cm >= 100 ? [cm/100,"m"] : [cm,"cm"];
  const digits = unit === "cm" ? 1 : unit === "m" ? 3 : 5;
  return [amount.toLocaleString("ja-JP",{maximumFractionDigits:digits}),unit];
}

export const otherSaves = new Map([
  ["marimo-musou", multiSave({
    [musouKey]: musouState,
    [musouRewardKey]: musouRewards,
    [musouPickerKey]: musouPicker,
  }, {
    readForDisplay(read) {
      const raw = read(musouKey); if (raw === null) return null;
      const value = JSON.parse(raw);
      requireData(isObject(value) && Number.isFinite(value.size) && value.size >= 3);
      return {[musouKey]: value};
    },
    summary(save) {
      if (!save[musouKey]) return [];
      const [value,unit] = musouDiameter(save[musouKey].size);
      return [["最大直径",value,unit]];
    },
  })],
  ["magic-crafting-tower", multiSave({
    [towerBattleKey]: validateTowerBattle,
    [towerLoadoutKey]: validateTowerLoadout,
    [towerSetsKey]: validateTowerSets,
  }, {
    summary: save => [["到達点", formatTowerStage(save[towerBattleKey]?.furthest ?? 0)]],
  })],
  ["forest-weeding", singleSave("forest-weeding-v1", forestWeedingSave, {
    summary: save => [["抜いた雑草の数", save.pulled, "本"]],
  })],
  ["yokai-pocchan-castle", singleSave("yokai-pocchan-castle:save:v1", yokaiSave, {
    summary: save => [["迎えた妖怪", save.stats.total, "匹"]],
  })],
  ["iwawari-rpg", multiSave({ [iwawariKey]: stoneRpg, [iwawariKey + ":previous"]: stoneRpg }, {
    lock: iwawariKey + ":player",
    readForDisplay: readStoneRpgForDisplay,
    summary: save => [["累計タップ数", BigInt(save.taps), "回"], ["倒したゴーレム数", BigInt(save.kills), "体"]],
  })],
  ["chokusen", singleSave("chokusen-kyori-log-state-v1", distanceLog, {
    summary: save => [["累計直線距離", Math.round(save.totalMeters), "m"]],
    beforeRestore(raw) {
      if (raw !== null && JSON.parse(raw).pending != null) {
        throw new Error("「直線距離ログ。」で計測中です。終了地点を記録してから復元してください。");
      }
    },
  })],
  ["yurutto2048", singleSave("yurutto2048_save_v1", puzzle, {
    summary(save) {
      const maxTile = Math.max(...boardSizes.map(size =>
        Math.max(save.stats.modes[size].maxTile, ...save.modes[size].board.flat())));
      const total = boardSizes.reduce((sum, size) => sum + save.stats.modes[size].totalScore, 0);
      return [["最大の数字", maxTile], ["合計スコア", total]];
    },
  })],
  ["chikalog", singleSave("chikalog_save_v1", objectSave(value => value.version === 1
    && fields(value, ["power", "maxFloor", "totalMinutes"], integer)
    && Array.isArray(value.logs) && value.logs.length <= 10
    && (value.adventure === null || isObject(value.adventure))), {
    summary: save => [["戦闘力", save.power], ["最大到達階層", save.maxFloor, "階"]],
  })],
  ["houchi-kouseki", singleSave("houchiOreClockSave_v1", objectSave(value => value.version === 1
    && integer(value.totalSeconds) && validMap(value.ores, integer)
    && Array.isArray(value.logs) && value.logs.length <= 3 && value.logs.every(log => typeof log === "string")), {
    summary(save) {
      const counts = Object.values(save.ores);
      const ores = counts.length ? counts.reduce((sum, value) => sum + value, 0) : null;
      return [["採掘数（合計）", ores, "個"], ["累計の放置時間", duration(save.totalSeconds)]];
    },
  })],
  ["houchi-tokei", singleSave("houchi_clock_data_v1", timer, {
    summary: save => [["累計の放置時間", duration(integer(save.totalSeconds)
      ? save.totalSeconds : Math.floor(save.totalMs / 1000))]],
  })],
  ["tashizan-clicker", singleSave("addition-clicker-save-v1", value => {
    const checked = clicker(value);
    requireData(integer(checked.totalScore) || validMap(checked.modeScores, integer));
    return checked;
  }, {
    summary(save) {
      const modes = ["addition", "reverse", "mixed"].map(mode => save.modeScores?.[mode]);
      const total = integer(save.totalScore) ? save.totalScore
        : modes.every(integer) ? modes.reduce((sum, score) => sum + score, 0) : null;
      const solved = save.stats?.solvedCount;
      return [["累計スコア", total], ["計算した回数", integer(solved) ? solved : null, "回"]];
    },
  })],
  ["ishikorotsumutsumu", singleSave("ishikoro-tsumutsumu-save-v1", stoneStack, {
    summary(save) {
      const scores = stoneModes.map(mode => save.highscores[mode]).filter(integer);
      return [["ハイスコア（全モード）", scores.length ? Math.max(...scores) : null, "個"]];
    },
  })],
  ["time-marimo", singleSave("timeMarimoSave_v1", marimo, {
    summary: save => [["まりもの大きさ", save.marimoSizeMm, "mm"], ["タップした回数", save.tapCount, "回"]],
  })],
  ["VoidPunchRPG", multiSave({ vp_kills: rpgCounter, vp_quests: rpgCounter, vp_seconds: rpgCounter }, {
    summary: save => [["倒した敵の数", save.vp_kills, "体"], ["クリアした依頼の数", save.vp_quests, "件"]],
  })],
  ["iwakudaki", multiSave({ [rockKey]: rockState, [rockBackup]: rockState }, {
    summary(save) {
      const current = save[rockKey];
      const record = current?.rocks ? current : save[rockBackup] ?? current;
      return [["壊した岩", record.rocks, "個"]];
    },
  })],
]);
