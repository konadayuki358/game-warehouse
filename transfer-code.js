import { backupBlob, maxFileBytes, readFile } from "./save.js";

const prefix = "GW1.";
const suffix = ".END";
// Allow gzip overhead while keeping both pasted and decompressed data bounded.
const maxCodeLength = Math.ceil((maxFileBytes + 4096) * 4 / 3) + prefix.length + suffix.length;
const fileHelp = "「ファイルで引き継ぐ」を使ってください。";
const invalidCode = "コードが壊れているか、途中で欠けています。コード全体をコピーし直してください。";

function toBase64Url(bytes) {
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return btoa(chunks.join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function encodeCode(data) {
  if (typeof CompressionStream !== "function") {
    throw new Error("このブラウザではコードを作成できません。" + fileHelp);
  }
  const compressed = backupBlob(data).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
  return prefix + toBase64Url(bytes) + suffix;
}

export async function readCode(text) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("このブラウザではコードを読み込めません。" + fileHelp);
  }
  const tooLarge = "コードが大きすぎます。" + fileHelp;
  if (text.length > maxCodeLength * 1.1) throw new Error(tooLarge);
  const code = text.replace(/\s/g, "");
  if (code.length > maxCodeLength) throw new Error(tooLarge);
  if (!code.startsWith(prefix)) throw new Error("この倉庫の引き継ぎコードの形式ではありません。コード全体をコピーし直してください。");
  if (!code.endsWith(suffix)) throw new Error(invalidCode);
  const payload = code.slice(prefix.length, -suffix.length);
  if (!/^[A-Za-z0-9_-]+$/.test(payload)) throw new Error(invalidCode);

  const chunks = [];
  let size = 0;
  try {
    const binary = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    if (toBase64Url(bytes) !== payload) throw new Error(invalidCode);
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxFileBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  } catch {
    throw new Error(invalidCode);
  }
  if (size > maxFileBytes) throw new Error(tooLarge);
  return readFile(new Blob(chunks));
}
