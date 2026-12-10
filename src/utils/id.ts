let counter = 0;

/**
 * Short unique id such as `clip-lq3k2a-7f-1`. Not crypto.randomUUID(): that throws outside secure
 * contexts (e.g. the dev server opened over a LAN IP), and ids only need to be unique per session.
 */
export function createId(prefix: string): string {
  counter += 1;
  const time = Date.now().toString(36);
  const random = Math.floor(Math.random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0');
  return `${prefix}-${time}-${random}${counter.toString(36)}`;
}
