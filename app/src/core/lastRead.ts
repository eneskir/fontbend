/** `read`, with the last text's answer kept: one drawn alphabet is read again at every step of History, its text the same. */
export function lastRead<T>(read: (text: string) => T): (text: string) => T {
  let last: { readonly text: string; readonly value: T } | null = null;
  return (text) => (last?.text === text ? last : (last = { text, value: read(text) })).value;
}
