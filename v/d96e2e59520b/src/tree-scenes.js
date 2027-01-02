// Stable keys for the C39 picker. The eighth cell is unused.
export const scenes = Object.freeze({
  forest: 'Měsíční hvozd', stars: 'Vzhůru ke hvězdám', travel: 'Kolem světa',
  ice: 'Ledové štíty', hearts: 'Srdíčka', gym: 'Gym', culture: 'Kultura',
});
export function sceneKey(key) {
  return typeof key === 'string' && Object.hasOwn(scenes, key) ? key : 'forest';
}
