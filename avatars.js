// The seven owner-approved designs. Each original PNG is kept at its native size.
export const avatars = Object.freeze([
  { id: "dopahamu", name: "ドパハムちゃん", file: "01-dopahamu-64.png", size: 64, bottom: 62, group: "game" },
  { id: "buttobi", name: "ぶっとび君", file: "02-buttobi-32.png", size: 32, bottom: 31, group: "game" },
  { id: "witch", name: "魔法工房の魔女", file: "03-witch-64.png", size: 64, bottom: 62, group: "game" },
  { id: "marimo", name: "マリモ", file: "04-marimo-32.png", size: 32, bottom: 31, group: "game" },
  { id: "original16", name: "オリジナル", file: "05-warehouse-16.png", size: 16, bottom: 15, group: "original" },
  { id: "original32", name: "オリジナル", file: "06-warehouse-32.png", size: 32, bottom: 30, group: "original" },
  { id: "original64", name: "オリジナル", file: "07-warehouse-64.png", size: 64, bottom: 60, group: "original" },
]);
export const defaultAvatar = "original32";
export const avatarKey = "game-warehouse.avatar.v1";
export function getAvatar(id) {
  return avatars.find(avatar => avatar.id === id) ?? avatars.find(avatar => avatar.id === defaultAvatar);
}
export function avatarUrl(avatar) { return "./avatar-" + avatar.file; }
export function readAvatar() {
  try { return getAvatar(localStorage.getItem(avatarKey)).id; }
  catch { return defaultAvatar; }
}
export function writeAvatar(id) {
  if (!avatars.some(avatar => avatar.id === id)) return false;
  try { localStorage.setItem(avatarKey, id); return true; }
  catch { return false; }
}
