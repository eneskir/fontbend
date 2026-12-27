// Vite bundles imported stylesheets; TypeScript only needs to know the import is allowed.
declare module "*.css";

// Vite reads these files as text.
declare module "*?raw" {
  const text: string;
  export default text;
}

// The tests read the catalog's fonts from the disk (core/fixtures); Node's own types would let the app use its names too.
declare module "node:fs" {
  export function readdirSync(folder: URL): string[];
  export function readFileSync(file: URL): Uint8Array;
  export function statSync(path: URL): { readonly size: number };
}
declare module "node:zlib" {
  export function inflateSync(data: Uint8Array): Uint8Array;
}
