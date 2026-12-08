import { works } from "./catalog.js";
import { installRoom } from "./room.js";
import { preview } from "./settings.js";
import {
  applyRestore, backupFile, downloadFile, initializeSample, makeSave, prepareRestore,
  readFile, readRoom, readWork, recoverAtStartup, writeRoom,
} from "./save.js";

const $ = id => document.getElementById(id);
const dialog = $("console");
const tabs = [$("works-tab"), $("save-tab")];
const review = $("import-review");
const formatter = new Intl.NumberFormat("ja-JP");
let selection = works[0];
let pending = null;
let restoring = false;
let bubbleTimer;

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

function selectWork(work) {
  selection = work;
  renderWorks();
  $("works-pane").scrollTop = 0;
  $("selected-title").focus({ preventScroll: true });
}

function renderWorks() {
  const selectedSave = readWork(selection);
  const heading = textElement("h3", selection.title);
  heading.id = "selected-title";
  heading.tabIndex = -1;
  const content = [heading, textElement("p", selection.description)];
  if (selectedSave.stats?.length) {
    const grid = document.createElement("dl");
    grid.className = "record-grid";
    grid.append(...selectedSave.stats.map(([label, value, unit]) => record(label, recordValue(value, unit))));
    content.push(grid);
  } else if (selectedSave.reason) {
    content.push(textElement("p", selectedSave.reason));
  }
  const action = textElement("a", selection.category === "配布" ? "配布ページを開く" : "遊ぶ", "primary-button");
  action.href = selection.url;
  if (!preview) action.target = "_blank";
  action.rel = "noopener noreferrer";
  content.push(action);
  $("work-detail").replaceChildren(...content);

  const list = works.map(work => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const icon = textElement("span", work.icon, "work-icon");
    icon.setAttribute("aria-hidden", "true");
    button.type = "button";
    button.setAttribute("aria-pressed", String(work.id === selection.id));
    const entry = document.createElement("span");
    entry.className = "work-entry";
    entry.append(textElement("span", work.title, "work-name"));
    const { stats } = work === selection ? selectedSave : readWork(work);
    if (stats?.length) {
      const records = document.createElement("span");
      records.className = "work-records";
      for (const [label, value, unit] of stats) {
        const stat = document.createElement("span");
        stat.className = "work-stat";
        stat.append(textElement("span", label), " ", textElement("strong", recordValue(value, unit)));
        records.append(stat);
      }
      entry.append(records);
    }
    button.append(icon, entry);
    button.addEventListener("click", () => selectWork(work));
    item.append(button);
    return item;
  });
  $("work-list").replaceChildren(...list);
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
      renderWorks();
      refreshBackupLink();
      activateTab(tabs[0]);
      dialog.showModal();
      $("works-pane").scrollTop = 0;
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
