/*
 * What a deployment's screenshot shows while demo values are on (server/demo.ts):
 * a plain drawing of a page in greys, no words, the size a real one has
 * (1280 × 800), so the preview keeps its look without showing the real site.
 */

const BLOCKS = [
  // The bar across the top: a mark, four links, a button.
  '<rect x="0" y="0" width="1280" height="72" fill="#ffffff"/>',
  '<rect x="0" y="72" width="1280" height="1" fill="#e4e4e7"/>',
  '<rect x="64" y="24" width="24" height="24" rx="4" fill="#27272a"/>',
  '<rect x="100" y="30" width="96" height="12" rx="2" fill="#a1a1aa"/>',
  ...[0, 1, 2, 3].map((i) => `<rect x="${720 + i * 104}" y="31" width="72" height="10" rx="2" fill="#d4d4d8"/>`),
  '<rect x="1136" y="20" width="80" height="32" rx="4" fill="#27272a"/>',
  // The heading, its two lines and two buttons.
  '<rect x="64" y="152" width="560" height="36" rx="3" fill="#3f3f46"/>',
  '<rect x="64" y="200" width="420" height="36" rx="3" fill="#3f3f46"/>',
  '<rect x="64" y="264" width="520" height="12" rx="2" fill="#a1a1aa"/>',
  '<rect x="64" y="288" width="460" height="12" rx="2" fill="#a1a1aa"/>',
  '<rect x="64" y="332" width="144" height="44" rx="4" fill="#27272a"/>',
  '<rect x="224" y="332" width="144" height="44" rx="4" fill="#ffffff" stroke="#d4d4d8"/>',
  // A picture beside it.
  '<rect x="720" y="136" width="496" height="264" rx="6" fill="#e4e4e7"/>',
  '<path d="M760 360 L880 248 L960 320 L1040 264 L1176 360 Z" fill="#d4d4d8"/>',
  '<circle cx="1120" cy="196" r="24" fill="#d4d4d8"/>',
  // Three cards below.
  ...[0, 1, 2].map((i) => {
    const x = 64 + i * 392
    return [
      `<rect x="${x}" y="472" width="368" height="248" rx="6" fill="#ffffff" stroke="#e4e4e7"/>`,
      `<rect x="${x + 24}" y="496" width="40" height="40" rx="4" fill="#e4e4e7"/>`,
      `<rect x="${x + 24}" y="560" width="200" height="14" rx="2" fill="#52525b"/>`,
      `<rect x="${x + 24}" y="592" width="312" height="10" rx="2" fill="#d4d4d8"/>`,
      `<rect x="${x + 24}" y="612" width="280" height="10" rx="2" fill="#d4d4d8"/>`,
      `<rect x="${x + 24}" y="632" width="240" height="10" rx="2" fill="#d4d4d8"/>`,
    ].join('')
  }),
]

export const DEMO_PAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="#f4f4f5"/>${BLOCKS.join('')}</svg>`
