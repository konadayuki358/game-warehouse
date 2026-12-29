import { avatars, avatarUrl, readAvatar, writeAvatar } from "./avatars.js";
import { works } from "./catalog.js";
import { installRoom } from "./room.js";
import { preview } from "./settings.js";
import { version } from "./version.js";
import { encodeCode, readCode } from "./transfer-code.js";
import {
  applyRestore, backupFile, downloadFile, initializeSample, makeSave, prepareRestore,
  readFile, readRoom, readWork, recoverAtStartup, writeRoom,
} from "./save.js";

const $ = id => document.getElementById(id);
const dialog = $("console");
const closet = $("closet-dialog");
const avatarChoices = new Map();
let selectedAvatar = readAvatar();

function refreshAvatarChoices() {
  for (const [id, button] of avatarChoices) {
    const selected = id === selectedAvatar;
    button.setAttribute("aria-pressed", String(selected));
    button.querySelector(".avatar-current").hidden = !selected;
  }
}
function openCloset() {
  $("room-bubble").hidden = true;
  refreshAvatarChoices();
  closet.showModal();
  avatarChoices.get(selectedAvatar)?.focus({ preventScroll: true });
}
for (const choice of avatars) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "avatar-choice";
  button.dataset.avatarId = choice.id;
  const img = document.createElement("img");
  img.src = avatarUrl(choice);
  img.alt = "";
  img.width = choice.size;
  img.height = choice.size;
  img.draggable = false;
  const label = document.createElement("span");
  label.className = "avatar-name";
  label.textContent = choice.name;
  const size = document.createElement("span");
  size.className = "avatar-size";
  size.textContent = choice.size + " × " + choice.size;
  const current = document.createElement("span");
  current.className = "avatar-current";
  current.textContent = "選択中";
  current.hidden = true;
  button.append(img, label, size, current);
  avatarChoices.set(choice.id, button);
  $(choice.group === "game" ? "avatar-games" : "avatar-originals").append(button);
  button.addEventListener("click", () => {
    selectedAvatar = room.setAvatar(choice.id);
    const saved = writeAvatar(selectedAvatar);
    refreshAvatarChoices();
    closet.close();
    showBubble(saved ? choice.name + "に着替えたよ！" : "着替えたよ！選択の保存はできませんでした。");
  });
}
refreshAvatarChoices();
const tabs = [$("works-tab"), $("save-tab")];
const worksScroll = $("works-scroll");
const workList = $("work-list");
const orderButtons = [...$("work-order").querySelectorAll("button")];
const orderKey = "game-warehouse.work-order.v1";
const playKey = id => `game-warehouse.last-played.v1.${id}`;
const playHistory = new Map();
const savedOrder = readPreference(orderKey);
let workOrder = orderButtons.some(button => button.dataset.order === savedOrder) ? savedOrder : "newest";
const review = $("import-review");
const codeForm = $("code-form");
const codeInput = $("code-input");
const pasteButton = $("paste-code");
const clipboardButton = $("paste-clipboard");
const clipboardStatus = $("clipboard-status");
const formatter = new Intl.NumberFormat("ja-JP");
let openWork = null;
let pending = null;
let reviewAttempt = 0;
let restoring = false;
let copying = false;
let readingClipboard = false;
let bubbleTimer;

$("console-version").textContent = `倉庫 v${version}`;
if (!preview && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", { scope: "./", type: "module", updateViaCache: "none" })
    .catch(error => console.warn("倉庫のオフライン準備に失敗しました。", error));
}

$("save-description").textContent = preview
  ? "このプレビューでは試用データを使います。実際の記録を引き継ぐには、作品と同じGitHub Pages上で倉庫を開いてください。"
  : "部屋の位置と作品の記録をまとめて引き継げます。復元する前に作品を開いているタブを閉じてください。";

function textElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function showBubble(message) {
  const bubble = $("room-bubble");
  clearTimeout(bubbleTimer);
  bubble.textContent = message;
  bubble.hidden = false;
  bubbleTimer = setTimeout(() => { bubble.hidden = true; }, 3200);
}

function record(label, value) {
  const box = document.createElement("div");
  box.append(textElement("dt", label), textElement("dd", value));
  return box;
}

function recordValue(value, unit) {
  const text = typeof value === "string" ? value : formatter.format(value);
  return unit ? `${text} ${unit}` : text;
}

function readPreference(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePreference(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Keep the current order and recent plays usable in this session.
  }
}

function recordPlay(work) {
  const time = Date.now();
  playHistory.set(work.id, time);
  writePreference(playKey(work.id), String(time));
  // Let the link open before moving its row in the list.
  if (workOrder === "played") setTimeout(reorderWorks, 0);
}

function createWorkRow(work) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  const icon = textElement("span", work.icon, "work-icon");
  icon.setAttribute("aria-hidden", "true");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", `work-detail-${work.id}`);

  const entry = document.createElement("span");
  entry.className = "work-entry";
  const title = textElement("span", work.title, "work-name");
  title.id = `work-name-${work.id}`;
  const records = document.createElement("span");
  records.className = "work-records";
  records.hidden = true;
  entry.append(title, records);
  button.append(icon, entry);

  const detail = document.createElement("div");
  detail.className = "work-detail";
  detail.id = `work-detail-${work.id}`;
  detail.setAttribute("role", "group");
  detail.setAttribute("aria-labelledby", title.id);
  detail.hidden = true;
  const reason = document.createElement("p");
  const grid = document.createElement("dl");
  grid.className = "record-grid";
  const action = textElement("a", work.category === "配布" ? "配布ページを開く" : "遊ぶ", "primary-button");
  action.href = work.url;
  if (!preview) action.target = "_blank";
  action.rel = "noopener noreferrer";
  if (work.category !== "配布") action.addEventListener("click", () => recordPlay(work));
  detail.append(textElement("p", work.description), grid, reason, action);
  item.append(button, detail);

  const row = { work, item, button, detail, records, grid, reason };
  button.addEventListener("click", () => toggleWork(row));
  return row;
}

const workRows = works.map(createWorkRow);

function publicationOrder(oldestFirst) {
  return [...workRows].sort((a, b) => {
    const leftRank = a.work.publicationRank ?? Infinity;
    const rightRank = b.work.publicationRank ?? Infinity;
    if (leftRank !== rightRank) return oldestFirst ? leftRank - rightRank : rightRank - leftRank;
    const left = a.work.publishedAt;
    const right = b.work.publishedAt;
    // Equal or unknown dates keep the catalog order within their group.
    if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left));
    return oldestFirst ? left.localeCompare(right) : right.localeCompare(left);
  });
}

function reorderWorks() {
  const rows = publicationOrder(workOrder === "oldest");
  if (workOrder === "played") {
    const lastPlayed = new Map();
    for (const { work } of workRows) {
      const saved = Number(readPreference(playKey(work.id)));
      lastPlayed.set(work.id, Math.max(playHistory.get(work.id) ?? 0, Number.isSafeInteger(saved) ? saved : 0));
    }
    rows.sort((a, b) => lastPlayed.get(b.work.id) - lastPlayed.get(a.work.id));
  }
  const focused = document.activeElement;
  for (const [index, row] of rows.entries()) {
    const current = workList.children[index] ?? null;
    if (current !== row.item) workList.insertBefore(row.item, current);
  }
  if (workList.contains(focused) && focused !== document.activeElement) focused.focus({ preventScroll: true });
}

for (const button of orderButtons) {
  button.setAttribute("aria-pressed", String(button.dataset.order === workOrder));
  button.addEventListener("click", () => {
    if (button.dataset.order === workOrder) return;
    workOrder = button.dataset.order;
    writePreference(orderKey, workOrder);
    for (const choice of orderButtons) choice.setAttribute("aria-pressed", String(choice === button));
    reorderWorks();
    worksScroll.scrollTop = 0;
  });
}
reorderWorks();

function renderWorks() {
  for (const { work, records, grid, reason } of workRows) {
    const saved = readWork(work);
    const stats = (saved.stats ?? []).map(([label, value, unit]) => [label, recordValue(value, unit)]);
    records.replaceChildren(...stats.map(([label, value]) => {
      const stat = document.createElement("span");
      stat.className = "work-stat";
      stat.append(textElement("span", label), " ", textElement("strong", value));
      return stat;
    }));
    grid.replaceChildren(...stats.map(([label, value]) => record(label, value)));
    records.hidden = stats.length === 0;
    grid.hidden = records.hidden;
    reason.textContent = saved.reason ?? "";
    reason.hidden = !saved.reason;
  }
}

function setWorkOpen(row, expanded) {
  row.button.setAttribute("aria-expanded", String(expanded));
  row.detail.hidden = !expanded;
}

function toggleWork(row) {
  if (openWork) setWorkOpen(openWork, false);
  openWork = openWork === row ? null : row;
  if (openWork) setWorkOpen(openWork, true);

  const card = row.button.getBoundingClientRect();
  const viewport = worksScroll.getBoundingClientRect();
  if (card.top < viewport.top) {
    worksScroll.scrollTop += card.top - viewport.top;
  } else if (card.bottom > viewport.bottom && card.height <= viewport.height) {
    worksScroll.scrollTop += card.bottom - viewport.bottom;
  }
}

function activateTab(tab, focus = false) {
  for (const button of tabs) {
    const selected = tab === button;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(button.getAttribute("aria-controls")).hidden = !selected;
  }
  if (focus) tab.focus();
}

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => activateTab(tab));
  tab.addEventListener("keydown", event => {
    const key = event.key;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
    event.preventDefault();
    const next = key === "Home" ? 0 : key === "End" ? tabs.length - 1 : 1 - index;
    activateTab(tabs[next], true);
  });
}

function message(text, error = false) {
  const box = $("save-message");
  box.textContent = text;
  box.classList.toggle("error", error);
  box.hidden = !text;
}

function refreshBackupLink() {
  try {
    $("download-backup").hidden = !backupFile();
  } catch {
    $("download-backup").hidden = true;
  }
}

function clearReview() {
  reviewAttempt++;
  pending = null;
  review.hidden = true;
  $("import-summary").replaceChildren();
}

function showReview(source, changes, trigger, lengthLabel) {
  pending = { source, changes, trigger, lengthLabel };
  const byTitle = new Map();
  for (const change of changes) {
    byTitle.set(change.title, byTitle.get(change.title) || change.before !== null);
  }
  const targets = [...byTitle].map(([title, hasSave]) => textElement("li",
    title + "（" + (hasSave ? "既存データを上書き" : "新規に復元") + "）"));
  $("import-summary").replaceChildren(...targets);
  $("import-code-count").textContent = lengthLabel ? `読み込んだコード：${lengthLabel}` : "";
  $("import-code-count").hidden = !lengthLabel;
  $("import-note").textContent = changes.some(change => change.before !== null)
    ? "上書き前の記録は自動でバックアップします。"
    : "復元先に上書きされる記録はありません。";
  review.hidden = false;
  $("import-title").focus();
}

async function reviewBackup(read, trigger, lengthLabel) {
  clearReview();
  message("");
  const attempt = reviewAttempt;
  try {
    const source = await read();
    if (attempt === reviewAttempt && dialog.open) showReview(source, prepareRestore(source), trigger, lengthLabel);
  } catch (error) {
    if (attempt !== reviewAttempt || !dialog.open) return;
    const reason = error instanceof DOMException ? "このブラウザの保存データを読み取れませんでした。" : error.message;
    message(lengthLabel ? `読み込んだコードは${lengthLabel}です。${reason}` : reason, true);
    $("save-message").focus();
  }
}

function closeCodeForm() {
  codeForm.hidden = true;
  pasteButton.setAttribute("aria-expanded", "false");
  codeInput.value = "";
  $("code-input-count").textContent = "";
}

function codeLength(code) {
  return `${formatter.format(code.length)}文字`;
}

let startupError = false;
try {
  await recoverAtStartup();
} catch {
  startupError = true;
}
initializeSample();
const room = installRoom({
  initial: readRoom(),
  initialAvatar: selectedAvatar,
  onStop(position) {
    if (!writeRoom(position)) showBubble("このブラウザに部屋の位置を保存できませんでした。");
  },
  onObject(object) {
    if (object === "door") showBubble("アプデを待ってね");
    if (object === "closet") openCloset();
    if (object === "console") {
      $("room-bubble").hidden = true;
      if (openWork) setWorkOpen(openWork, false);
      openWork = null;
      if (workOrder === "played") reorderWorks();
      renderWorks();
      refreshBackupLink();
      activateTab(tabs[0]);
      dialog.showModal();
      worksScroll.scrollTop = 0;
      tabs[0].focus();
    }
  },
});
if (startupError) showBubble("ブラウザの保存データを確認できませんでした。");

window.addEventListener("focus", () => {
  if (!dialog.open || restoring) return;
  if (workOrder === "played") reorderWorks();
  renderWorks();
});
window.addEventListener("storage", () => { if (dialog.open && !restoring) renderWorks(); });

$("export-save").addEventListener("click", () => {
  try {
    downloadFile(makeSave(room.position), "game-warehouse-save");
    message("引き継ぎファイルを出力しました。");
  } catch (error) {
    message(error instanceof DOMException ? "このブラウザの保存データを読み取れませんでした。" : error.message, true);
  }
});

const fileInput = $("save-file");
$("choose-save").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file || restoring) return;
  closeCodeForm();
  clipboardStatus.hidden = true;
  void reviewBackup(() => readFile(file), $("choose-save"));
});

$("copy-code").addEventListener("click", async () => {
  if (copying || restoring) return;
  copying = true;
  const status = $("code-copy-status");
  const output = $("code-output");
  $("code-export").hidden = true;
  output.value = "";
  status.hidden = false;
  status.textContent = "コードを作成しています…";
  try {
    const code = await encodeCode(makeSave(room.position));
    if (!dialog.open) return;
    output.value = code;
    $("code-output-count").textContent = codeLength(code);
    $("code-export").hidden = false;
    try {
      await navigator.clipboard.writeText(code);
      status.textContent = "引き継ぎコードをコピーしました。";
    } catch {
      status.textContent = "自動コピーできませんでした。下のコードを全選択してコピーしてください。";
      output.focus();
      output.select();
    }
  } catch (error) {
    status.textContent = error instanceof DOMException ? "コードを作成できませんでした。「ファイルで引き継ぐ」を使ってください。" : error.message;
  } finally {
    copying = false;
  }
});

pasteButton.addEventListener("click", () => {
  clearReview();
  message("");
  clipboardStatus.hidden = true;
  if (!codeForm.hidden) {
    closeCodeForm();
    return;
  }
  codeForm.hidden = false;
  pasteButton.setAttribute("aria-expanded", "true");
  codeInput.focus();
});

clipboardButton.addEventListener("click", async () => {
  if (readingClipboard || restoring) return;
  clearReview();
  message("");
  clipboardStatus.hidden = true;
  codeInput.blur();

  const alternatives = "「コードを貼り付ける」から手動で貼り付けられます。長いコードは「ファイルで引き継ぐ」を使ってください。";
  if (typeof navigator.clipboard?.readText !== "function") {
    clipboardStatus.textContent = "このブラウザはクリップボードの直接読み取りに対応していません。" + alternatives;
    clipboardStatus.hidden = false;
    return;
  }

  readingClipboard = true;
  const attempt = reviewAttempt;
  let text;
  try {
    text = await navigator.clipboard.readText();
  } catch (error) {
    if (attempt !== reviewAttempt || !dialog.open) return;
    const reason = error.name === "NotAllowedError" ? "クリップボードの読み取りが許可されませんでした。" : "クリップボードを読み取れませんでした。";
    clipboardStatus.textContent = reason + alternatives;
    clipboardStatus.hidden = false;
    return;
  } finally {
    readingClipboard = false;
  }
  if (attempt !== reviewAttempt || !dialog.open) return;
  const lengthLabel = codeLength(text);
  if (!text.trim()) {
    clipboardStatus.textContent = `クリップボードに引き継ぎコードがありません（${lengthLabel}）。コードをコピーしてからもう一度お試しください。`;
    clipboardStatus.hidden = false;
    return;
  }
  closeCodeForm();
  void reviewBackup(() => readCode(text), clipboardButton, lengthLabel);
});

codeInput.addEventListener("input", () => {
  clearReview();
  message("");
  $("code-input-count").textContent = codeLength(codeInput.value);
});

function reviewEnteredCode() {
  if (restoring || codeForm.hidden || !dialog.open) return;
  const text = codeInput.value;
  if (!text.trim()) {
    message("引き継ぎコードを貼り付けてください。", true);
    codeInput.focus();
    return;
  }
  void reviewBackup(() => readCode(text), pasteButton);
}

codeInput.addEventListener("paste", () => requestAnimationFrame(reviewEnteredCode));
codeForm.addEventListener("submit", event => {
  event.preventDefault();
  reviewEnteredCode();
});

function dismissReview() {
  const trigger = pending?.trigger;
  clearReview();
  trigger?.focus();
}

$("cancel-load").addEventListener("click", dismissReview);
dialog.addEventListener("cancel", event => {
  if (restoring) {
    event.preventDefault();
  } else if (pending) {
    event.preventDefault();
    dismissReview();
  }
});
dialog.addEventListener("close", () => {
  clearReview();
  closeCodeForm();
  $("code-export").hidden = true;
  $("code-output").value = "";
  $("code-copy-status").hidden = true;
  clipboardStatus.hidden = true;
  message("");
});

$("apply-save").addEventListener("click", async () => {
  if (!pending || restoring) return;
  const request = pending;
  const buttons = [
    $("apply-save"), $("cancel-load"), $("choose-save"), $("export-save"),
    $("copy-code"), pasteButton, clipboardButton, $("check-code"), codeInput, dialog.querySelector(".close-button"),
  ];
  restoring = true;
  for (const button of buttons) button.disabled = true;
  try {
    const applied = await applyRestore(request.changes);
    if (!applied) {
      showReview(request.source, prepareRestore(request.source), request.trigger, request.lengthLabel);
      message("確認後に記録が更新されました。復元する内容をもう一度確認してください。", true);
      return;
    }
    room.setPosition(request.source.room);
    clearReview();
    closeCodeForm();
    renderWorks();
    message("復元しました。");
  } catch (error) {
    clearReview();
    message(error instanceof DOMException ? "保存中に問題が起きました。復元は完了していません。" : error.message, true);
  } finally {
    restoring = false;
    for (const button of buttons) button.disabled = false;
    refreshBackupLink();
    if (review.hidden) request.trigger.focus();
  }
});

$("download-backup").addEventListener("click", () => {
  try {
    const data = backupFile();
    if (data) downloadFile(data, "game-warehouse-before-restore");
  } catch {
    message("復元前のバックアップを読み取れませんでした。", true);
  }
});
