import { works } from "./catalog.js";
import { installRoom } from "./room.js";
import { preview } from "./settings.js";
import { version } from "./version.js";
import {
  applyRestore, backupFile, downloadFile, initializeSample, makeSave, prepareRestore,
  readFile, readRoom, readWork, recoverAtStartup, writeRoom,
} from "./save.js";

const $ = id => document.getElementById(id);
const dialog = $("console");
const tabs = [$("works-tab"), $("save-tab")];
const worksPane = $("works-pane");
const workList = $("work-list");
const review = $("import-review");
const formatter = new Intl.NumberFormat("ja-JP");
let openWork = null;
let spaceBefore = 0;
let spaceAfter = 0;
let pending = null;
let restoring = false;
let bubbleTimer;

$("console-version").textContent = `倉庫 v${version}`;
if (!preview && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", { scope: "./", type: "module", updateViaCache: "none" })
    .catch(error => console.warn("倉庫のオフライン準備に失敗しました。", error));
}

$("save-description").textContent = preview
  ? "このプレビューでは試用データを使います。実際の記録を引き継ぐには、作品と同じGitHub Pages上で倉庫を開いてください。"
  : "部屋の位置と、ブラウザに記録がある作品のデータを1つのファイルにまとめます。復元する前に作品を開いているタブを閉じてください。";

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
  detail.append(textElement("p", work.description), grid, reason, action);
  item.append(button, detail);

  const row = { work, item, button, detail, records, grid, reason };
  button.addEventListener("click", () => toggleWork(row));
  return row;
}

const workRows = works.map(createWorkRow);
workList.append(...workRows.map(row => row.item));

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

function setWorksScroll(position) {
  // Keep room to preserve the tapped heading even at either end of the list.
  const style = getComputedStyle(worksPane);
  const height = workList.getBoundingClientRect().height + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const before = Math.max(0, -position);
  const after = position > 0 ? Math.max(0, Math.ceil(position + worksPane.clientHeight - height)) : 0;
  if (before !== spaceBefore) worksPane.style.setProperty("--works-space-before", `${before}px`);
  if (after !== spaceAfter) worksPane.style.setProperty("--works-space-after", `${after}px`);
  spaceBefore = before;
  spaceAfter = after;
  worksPane.scrollTop = Math.max(0, position);
}

function toggleWork(row) {
  const top = row.button.getBoundingClientRect().top;
  if (openWork) setWorkOpen(openWork, false);
  openWork = openWork === row ? null : row;
  if (openWork) setWorkOpen(openWork, true);
  const movement = row.button.getBoundingClientRect().top - top;
  setWorksScroll(worksPane.scrollTop + movement - spaceBefore);
}

worksPane.addEventListener("scroll", () => {
  if (dialog.open && !worksPane.hidden && (spaceBefore || spaceAfter)) {
    setWorksScroll(worksPane.scrollTop - spaceBefore);
  }
}, { passive: true });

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
  pending = null;
  review.hidden = true;
  $("import-summary").replaceChildren();
}

function showReview(source, changes) {
  pending = { source, changes };
  const byTitle = new Map();
  for (const change of changes) {
    byTitle.set(change.title, byTitle.get(change.title) || change.before !== null);
  }
  const targets = [...byTitle].map(([title, hasSave]) => textElement("li",
    title + "（" + (hasSave ? "既存データを上書き" : "新規に復元") + "）"));
  $("import-summary").replaceChildren(...targets);
  $("import-note").textContent = changes.some(change => change.before !== null)
    ? "上書き前の記録は自動でバックアップします。"
    : "復元先に上書きされる記録はありません。";
  review.hidden = false;
  $("import-title").focus();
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
  onStop(position) {
    if (!writeRoom(position)) showBubble("このブラウザに部屋の位置を保存できませんでした。");
  },
  onObject(object) {
    if (object === "door") showBubble("アプデを待ってね");
    if (object === "closet") showBubble("準備中");
    if (object === "console") {
      $("room-bubble").hidden = true;
      if (openWork) setWorkOpen(openWork, false);
      openWork = null;
      renderWorks();
      refreshBackupLink();
      activateTab(tabs[0]);
      dialog.showModal();
      setWorksScroll(0);
      tabs[0].focus();
    }
  },
});
if (startupError) showBubble("ブラウザの保存データを確認できませんでした。");

window.addEventListener("focus", () => { if (dialog.open && !restoring) renderWorks(); });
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
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file || restoring) return;
  clearReview();
  message("");
  $("choose-save").disabled = true;
  try {
    const source = await readFile(file);
    if (dialog.open) showReview(source, prepareRestore(source));
  } catch (error) {
    message(error instanceof DOMException ? "このブラウザの保存データを読み取れませんでした。" : error.message, true);
  } finally {
    $("choose-save").disabled = false;
  }
});

$("cancel-load").addEventListener("click", () => {
  clearReview();
  $("choose-save").focus();
});
dialog.addEventListener("cancel", event => {
  if (restoring) {
    event.preventDefault();
  } else if (pending) {
    event.preventDefault();
    clearReview();
    $("choose-save").focus();
  }
});
dialog.addEventListener("close", () => {
  clearReview();
  message("");
});

$("apply-save").addEventListener("click", async () => {
  if (!pending || restoring) return;
  const request = pending;
  const buttons = [
    $("apply-save"), $("cancel-load"), $("choose-save"), $("export-save"), dialog.querySelector(".close-button"),
  ];
  restoring = true;
  for (const button of buttons) button.disabled = true;
  try {
    const applied = await applyRestore(request.changes);
    if (!applied) {
      showReview(request.source, prepareRestore(request.source));
      message("確認後に記録が更新されました。復元する内容をもう一度確認してください。", true);
      return;
    }
    room.setPosition(request.source.room);
    clearReview();
    renderWorks();
    message("復元しました。");
    $("choose-save").focus();
  } catch (error) {
    clearReview();
    message(error instanceof DOMException ? "保存中に問題が起きました。復元は完了していません。" : error.message, true);
  } finally {
    restoring = false;
    for (const button of buttons) button.disabled = false;
    refreshBackupLink();
    if (review.hidden) $("choose-save").focus();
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
