// Cloud IDs from Chanukah Spin's SKIN_CATALOG and DREIDEL_CHOICES (jjcitron/dreidel).
// Keep this list in sync when the game adds choices. The client encodes ~ as --.
const ids = new Set([
  'walnut', 'olive', 'clay', 'ceramic', 'brass', 'silver', 'glass', 'neon',
  'classic--pewter', 'classic--folk', 'classic--bone', 'classic--stone',
  'cast-pewter', 'cast-pewter--walnut', 'cast-pewter--brass', 'cast-pewter--silver',
  'painted-folk-wood', 'painted-folk-wood--walnut', 'painted-folk-wood--olive',
  'granulated-conical-metal', 'granulated-conical-metal--silver',
  'red-stone-top', 'red-stone-top--clay', 'red-stone-top--ceramic',
  'roman-bone-teetotum', 'roman-bone-teetotum--ceramic', 'roman-bone-teetotum--walnut',
  'roman-bone-teetotum--clay', 'roman-bone-teetotum--silver',
  'yemenite-filigree-crown', 'yemenite-filigree-crown--brass',
  'tall-spindle-proto', 'tall-spindle-proto--olive', 'tall-spindle-proto--brass', 'tall-spindle-proto--clay',
  'yemenite-filigree-disc', 'yemenite-filigree-disc--brass',
]);

export const isDreidelSkin = (id) => ids.has(id);
