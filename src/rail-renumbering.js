export async function railRenumbering({ trainNum, boardingDate }) {
  if (boardingDate >= '2026-11-25') return;
  const { RAIL_RENUMBERING } = await import('./data/rail-renumbering.js');
  if (!Object.hasOwn(RAIL_RENUMBERING, trainNum)) return;
  const [train, origin, destination] = RAIL_RENUMBERING[trainNum];
  if (train !== trainNum) return { train, origin, destination };
}
