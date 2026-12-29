// The seven owner-approved designs. Each original PNG is kept at its native size.
export const avatars = Object.freeze([
  { id: "dopahamu", name: "ドパハムちゃん", file: "01-dopahamu-64.png", sheet: "avatar-01-directions.png", size: 64, bottoms: [62, 62, 62, 62], group: "game" },
  { id: "buttobi", name: "ぶっとび君", file: "02-buttobi-32.png", sheet: "avatar-02-directions.png", size: 32, bottoms: [31, 31, 31, 31], group: "game" },
  { id: "witch", name: "魔法工房の魔女", file: "03-witch-64.png", sheet: "avatar-03-directions.png", size: 64, bottoms: [62, 62, 62, 62], group: "game" },
  { id: "marimo", name: "マリモ", file: "04-marimo-32.png", sheet: "avatar-04-directions.png", size: 32, bottoms: [31, 31, 31, 31], group: "game" },
  { id: "original16", name: "オリジナル", file: "05-warehouse-16.png", sheet: "avatar-05-directions.png", size: 16, bottoms: [15, 15, 15, 15], group: "original" },
  { id: "original32", name: "オリジナル", file: "06-warehouse-32.png", sheet: "avatar-06-directions.png", size: 32, bottoms: [30, 30, 30, 30], group: "original" },
  { id: "original64", name: "オリジナル", file: "07-warehouse-64.png", sheet: "avatar-07-directions.png", size: 64, bottoms: [60, 60, 60, 60], group: "original" },
]);
export const defaultAvatar = "original32";
export const avatarKey = "game-warehouse.avatar.v1";
export function getAvatar(id) {
  return avatars.find(avatar => avatar.id === id) ?? avatars.find(avatar => avatar.id === defaultAvatar);
}
export function avatarUrl(avatar) { return "./avatar-" + avatar.file; }
export function avatarSheetUrl(avatar) { return "./" + avatar.sheet; }
// Each sheet is [front, back, right, left]; room directions follow screen coordinates.
export function avatarFrame(avatar, direction) {
  const index = ({ down: 0, up: 1, right: 2, left: 3 })[direction] ?? 0;
  return { x: index * avatar.size, size: avatar.size, bottom: avatar.bottoms[index], index };
}
export function readAvatar() {
  try { return getAvatar(localStorage.getItem(avatarKey)).id; }
  catch { return defaultAvatar; }
}
export function writeAvatar(id) {
  if (!avatars.some(avatar => avatar.id === id)) return false;
  try { localStorage.setItem(avatarKey, id); return true; }
  catch { return false; }
}
