export const crests = [
  ["dragon", "Imperial Dragon", "🐉", "#07b590"],
  ["strawhat", "Straw Hat Pirates", "🏴‍☠️", "#d95229"],
  ["phoenix", "Blazing Phoenix", "🔥", "#f44016"],
  ["crown", "Royal Sovereign", "👑", "#a14cec"],
  ["lightning", "Thunder Strike", "⚡", "#3864ff"],
  ["samurai", "Cyber Samurai", "👹", "#da1854"],
  ["jedi_blue", "Galactic Order", "💠", "#009ae7"],
  ["wolf", "Iron Wolf", "🐺", "#5876b3"],
  ["shield", "Golden Aegis", "🛡️", "#bc6b04"],
  ["skull", "Shadow Skull", "💀", "#7944d5"],
  ["star", "Celestial Star", "⭐", "#2c80ff"],
  ["jedi_grey", "Grey Guardian", "⚔️", "#668398"],
].map(([id, name, symbol, color]) => ({id, name, symbol, color}));

export function findCrest(flag?: string | null) {
  const key = flag?.trim().toLowerCase().replaceAll("\ufe0f", "");
  return crests.find(c => c.id === key || c.symbol.replaceAll("\ufe0f", "") === key);
}
