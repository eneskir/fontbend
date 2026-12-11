/**
 * How much of a font file has come and how long the rest will take at the speed since it was first heard of
 * (`from`: the share then, as part may have come before), for the status while a font loads on a slow line
 * (design S9 V3). Megabytes to one decimal. No time is named before the speed can be told (1.5 s and 3% more),
 * under 2 seconds or once the file is in; from two minutes on it is whole minutes.
 */
export type Arrival = { readonly got: number; readonly total: number; readonly secondsLeft: number | null };

const MB = 1_000_000;

export function arrival(bytes: number, share: number, from: number, elapsedMs: number): Arrival {
  const mb = (n: number) => Math.round(n / MB * 10) / 10;
  const got = bytes * share;
  const told = elapsedMs >= 1500 && share - from >= 0.03 && share < 1;
  const left = told ? Math.round((bytes - got) / (bytes * (share - from) / elapsedMs) / 1000) : null;
  const secondsLeft = left === null || left < 2 ? null : left >= 120 ? Math.round(left / 60) * 60 : left;
  return { got: mb(got), total: mb(bytes), secondsLeft };
}
