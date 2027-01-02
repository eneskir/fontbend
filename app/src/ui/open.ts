/**
 * Opening a font file, chosen from My fonts' New font menu or dropped on the canvas. The file is read
 * on this computer (core/open); a font whose license Fontbend can't tell opens only after the user
 * says they may change it.
 */
import { BLANK_FAMILY, BLANK_SHA256, blankFont } from "../core/blank";
import type { Catalog, CatalogFont } from "../core/catalog";
import { PROJECT_EXTENSION, readProject, type Project } from "../core/project";
import { COLLECTION, OPEN_MAX, type OpenProblem } from "../core/open";
import { makeZip, type ZipEntry } from "../core/zip";
import { t } from "../i18n";
import { h } from "./dom";
import { addFont, readFile, type ReadFile } from "./opened";

export const MB = (n: number) => t("unit.mb", { n: Math.round(n / 1024 / 1024) });

/** What the notice says for each file Fontbend can't open, and its code where it is an error. */
function explain(problem: OpenProblem, name: string): { title: string; body: string; code: string | null } {
  switch (problem.kind) {
    case "too-big": return { title: t("open.tooBig", { file: name, size: MB(problem.bytes) }), body: t("open.tooBigBody", { max: MB(problem.max ?? OPEN_MAX) }), code: "FB-OPEN-03" };
    case "broken": return { title: t("open.broken", { file: name }), body: t(problem.why === COLLECTION ? "open.collection" : "open.brokenBody"), code: "FB-OPEN-02" };
    case "outlines": return { title: t("open.outlines", { file: name }), body: t("open.outlinesBody"), code: "FB-OPEN-04" };
  }
}

/**
 * `opened` gets each font once it is open and allowed. `status` follows the file: read, can't open
 * and why, or the license question; it is empty and hidden otherwise. `show` brings My fonts, where
 * `status` sits, forward for a file dropped on the canvas while the font list is showing.
 */
export function fileOpener(catalog: Catalog, opened: (font: CatalogFont) => void, show: () => void, project: (p: Project, font: CatalogFont | null) => void, faults: { readonly left: () => Promise<number>; readonly show: () => void }) {
  const FONTS = ".ttf,.otf,.woff,.woff2,.zip,.ufoz,.glyphs,.pfb,.pfa,.afm,.pfm";
  const input = h("input", { type: "file", accept: `${FONTS},${PROJECT_EXTENSION}`, multiple: true, hidden: true });
  const status = h("div", { class: "open-status", hidden: true });
  /** Takes the chosen file's font instead of `opened`; forgotten if another file is opened another way. */
  let after: ((font: CatalogFont) => void) | null = null;
  const choose = (then?: (font: CatalogFont) => void) => { after = then ?? null; input.accept = then ? FONTS : `${FONTS},${PROJECT_EXTENSION}`; input.value = ""; input.click(); };
  const chooseButton = (label: string, primary: boolean) =>
    h("button", { class: primary ? "primary-button is-wide" : "text-button", type: "button", onclick: () => choose(after ?? undefined) }, label);

  let job = 0;
  // A newer file, or Close, makes a file still being read stop counting.
  const clear = () => { job++; status.hidden = true; status.replaceChildren(); };
  const say = (name: string, closable: boolean, ...rest: Node[]) => {
    const close = h("button", { class: "icon-button", type: "button", "aria-label": t("common.close"), onclick: clear }, h("span", { class: "icon icon-close", "aria-hidden": "true" }));
    status.replaceChildren(h("div", { class: "open-file" }, h("span", { class: "file-name" }, name), ...(closable ? [close] : [])), ...rest);
    status.hidden = false;
    show();
    if (closable) status.scrollIntoView({ block: "nearest" });
  };

  const failed = (problem: OpenProblem, name: string) => {
    const { title, body, code } = explain(problem, name);
    say(name, true,
      h("div", { class: "notice", role: "alert" }, h("p", { class: code ? "label notice-title" : "label" }, title), h("p", { class: "meta" }, body),
        ...(code ? [h("p", { class: "meta notice-code" }, t("common.code", { code }))] : [])),
      chooseButton(t("open.chooseAnother"), true));
  };

  // Fontbend can't tell the license: the user says they may change the font before it opens.
  const ask = (read: Extract<ReadFile, { ok: true }>, then: (font: CatalogFont) => void, others: readonly File[], unread: readonly string[]) => {
    const allowed = h("input", { type: "checkbox", class: "check", onchange: () => { open.disabled = !allowed.checked; } });
    const open = h("button", { class: "primary-button is-wide", type: "button", disabled: true, onclick: () => finish(read, then, others, unread) }, t("open.open"));
    say(read.fileName, true,
      h("div", { class: "open-question" }, h("p", { class: "label" }, t("open.question")),
        h("p", { class: "meta" }, t(read.file.license === "personal" ? "open.questionPersonal" : "open.questionBody", { file: read.fileName }))),
      h("label", { class: "open-allowed" }, allowed, t("open.allowed")),
      open, chooseButton(t("open.chooseAnother"), false));
  };

  /** Puts the other files chosen with one that opened among the opened files; `apart` are those that need opening on their own, for a reason or a question of theirs. */
  const addOthers = async (others: readonly File[], unread: readonly string[]) => {
    const also: string[] = [], apart = [...unread];
    for (const file of others) {
      const read = file.name.toLowerCase().endsWith(PROJECT_EXTENSION) ? null : await readFile(file);
      if (!read?.ok || asks(read)) { apart.push(file.name); continue; }
      addFont(read, catalog);
      also.push(read.fileName);
    }
    return [...(also.length ? [t("open.also", { files: also.join(", ") })] : []), ...(apart.length ? [t("open.apart", { files: apart.join(", ") })] : [])];
  };

  const finish = (read: Extract<ReadFile, { ok: true }>, then: (font: CatalogFont) => void, others: readonly File[] = [], unread: readonly string[] = []) => {
    clear();
    then(addFont(read, catalog));
    const { picked } = read.file;
    let faulty = 0;
    const notes = !picked ? [] : [...(picked.of > 1 ? [t("open.picked", { name: picked.name, n: picked.of })] : []), ...(picked.features ? [t("open.noFeatures")] : []), ...(picked.unpaired ? [t("open.unpaired")] : [])];
    const tell = (left: number) => { faulty = left; say(read.fileName, true, h("div", { class: "notice", role: "status" },
      ...notes.map((note) => h("p", { class: "meta" }, note)),
      ...(left ? [h("p", { class: "meta" }, t("doctor.opened", { n: left })), h("button", { class: "text-button", type: "button", onclick: () => { if (notes.length) tell(0); else clear(); faults.show(); } }, t("doctor.see"))] : []))); };
    if (notes.length) tell(0);
    const id = job;
    if (others.length || unread.length) void addOthers(others, unread).then((more) => { notes.push(...more); if (id === job) tell(faulty); });
    // The check runs once the font is on screen; a file opened meanwhile has a note of its own.
    setTimeout(() => void faults.left().then((left) => { if (left && id === job) tell(left); }, () => {}), 300);
  };

  /**
   * Opens a font file, then hands the font to `then`; a project file opens its own font file first, if it has one.
   * `others` were chosen with it: the first that can be read opens, the rest join the opened files.
   */
  const openFile = async (file: File, then: (font: CatalogFont) => void = opened, others: readonly File[] = [], unread: readonly string[] = []): Promise<void> => {
    const id = ++job;
    say(file.name, false, h("p", { class: "meta", role: "status" }, t("open.reading")));
    if (file.name.toLowerCase().endsWith(PROJECT_EXTENSION)) {
      if (file.size > PROJECT_MAX) return failed({ kind: "too-big", bytes: file.size, max: PROJECT_MAX }, file.name);
      const p = readProject(await file.text());
      if (id !== job) return;
      if (!p) return failed({ kind: "broken", why: "not a Fontbend project file" }, file.name);
      // An alphabet of the user's own stands on the blank one, which has no license to ask about.
      if (p.link.includes(BLANK_SHA256)) { const font = await addBlank(); if (id === job) { clear(); project(p, font); } return; }
      if (!p.font) { clear(); return project(p, null); }
      return void openFile(new File([p.font.bytes as BlobPart], p.font.fileName), (font) => project(p, font));
    }
    const read = await readFile(file);
    if (id !== job) return;
    if (!read.ok) return others.length ? openFile(others[0]!, then, others.slice(1), [...unread, file.name]) : failed(read.problem, read.fileName);
    if (asks(read)) ask(read, then, others, unread);
    else finish(read, then, others, unread);
  };
  const openFolder = async (folder: FileSystemDirectoryEntry) => {
    const id = ++job;
    say(folder.name, false, h("p", { class: "meta", role: "status" }, t("open.reading")));
    const file = await zipFolder(folder).catch(() => null);
    if (id !== job) return;
    if (file instanceof File) return openFile(file);
    failed(file === null ? { kind: "broken", why: "the folder couldn't be read" } : { kind: "too-big", bytes: file, max: FOLDER_MAX }, folder.name);
  };
  input.addEventListener("change", () => {
    const id = ++job, next = after;
    void together([...(input.files ?? [])]).then(([f, ...others]) => { if (f && id === job) void openFile(f, next ? (font) => { after = null; next(font); } : opened, others); });
  });

  /** The blank alphabet (core/blank), made and opened as a file of the user's own, so no license question. */
  const addBlank = async (): Promise<CatalogFont> => {
    const read = await readFile(new File([blankFont() as BlobPart], `${BLANK_FAMILY}.ttf`));
    if (!read.ok) throw new Error(`the blank alphabet did not open: ${read.problem.kind}`);
    return addFont(read, catalog);
  };

  // Some browsers open the file picker only for an input in the page.
  document.body.append(input);
  return {
    status, choose, addBlank,
    openFile: (file: File, others: readonly File[] = []) => { after = null; return openFile(file, opened, others); },
    openFolder: (folder: FileSystemDirectoryEntry) => { after = null; return openFolder(folder); },
    /** Says something about the file just opened, where its other notes stand. */
    tell: (name: string, text: string) => { job++; say(name, true, h("div", { class: "notice", role: "status" }, h("p", { class: "meta" }, text))); },
  };
}

/** Whether the user has to say they may change the font before it opens. */
const asks = (read: Extract<ReadFile, { ok: true }>) => ["unknown", "personal"].includes(read.file.license);

/** Several files opened at once: a Type 1 font keeps its pairs in a file beside it, so the two go in as one. */
export async function together(files: readonly File[]): Promise<readonly File[]> {
  const font = files.find((f) => /\.pf[ab]$/i.test(f.name));
  return font && files.length > 1 && files.reduce((n, f) => n + f.size, 0) <= OPEN_MAX ? [await zipped(files.map((file) => ({ name: file.name, file })), font.name)] : font ? [font, ...files.filter((f) => f !== font)] : files;
}

async function zipped(files: { name: string; file: File }[], name: string): Promise<File> {
  files.sort((a, b) => (a.name < b.name ? -1 : 1));
  const entries = await Promise.all(files.map(async (f): Promise<ZipEntry> => ({ name: f.name, bytes: new Uint8Array(await f.file.arrayBuffer()) })));
  return new File([(await makeZip(entries, new Date(2000, 0, 1))) as BlobPart], name);
}

/** The largest project file read: its font file, written as text, and the letters drawn. */
const PROJECT_MAX = OPEN_MAX * 2;
/** The most a dropped folder may hold, unpacked: a large family's sources. */
const FOLDER_MAX = OPEN_MAX * 5;

/** A dropped folder, a UFO or one with fonts in it, as one zip file; the same folder always gives the same file. Its size alone where that is over FOLDER_MAX. */
async function zipFolder(folder: FileSystemDirectoryEntry): Promise<File | number> {
  const files: { name: string; file: File }[] = [];
  const walk = async (at: FileSystemDirectoryEntry, path: string): Promise<void> => {
    const reader = at.createReader();
    // A reader gives a folder's entries in parts, and an empty part at the end.
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
      if (!part.length) return;
      await Promise.all(part.map(async (e) => {
        if (e.isDirectory) return walk(e as FileSystemDirectoryEntry, `${path}${e.name}/`);
        files.push({ name: `${path}${e.name}`, file: await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)) });
      }));
    }
  };
  await walk(folder, `${folder.name}/`);
  const size = files.reduce((n, f) => n + f.file.size, 0);
  return size > FOLDER_MAX ? size : zipped(files, folder.name);
}

/** Lets a font file or a folder be dropped on `target`, which shows "Drop to open" while one is over it. */
export function dropFiles(target: HTMLElement, onFile: (file: File, others: readonly File[]) => void, onFolder: (folder: FileSystemDirectoryEntry) => void): void {
  const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
  let depth = 0;
  target.dataset.drop = t("open.drop");
  target.addEventListener("dragenter", (e) => { if (!hasFile(e)) return; e.preventDefault(); depth++; target.classList.add("is-dropping"); });
  target.addEventListener("dragover", (e) => { if (hasFile(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; } });
  target.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; target.classList.remove("is-dropping"); } });
  // Heard first: a picture dropped on the letter goes no further than the board (ui/drawView).
  target.addEventListener("drop", () => { depth = 0; target.classList.remove("is-dropping"); }, true);
  target.addEventListener("drop", (e) => {
    e.preventDefault();
    const folder = e.dataTransfer?.items[0]?.webkitGetAsEntry();
    if (folder?.isDirectory) return onFolder(folder as FileSystemDirectoryEntry);
    void together([...(e.dataTransfer?.files ?? [])]).then(([file, ...others]) => { if (file) onFile(file, others); });
  });
  // A file dropped anywhere else would make the browser leave the page to show it.
  window.addEventListener("dragover", (e) => { if (hasFile(e)) e.preventDefault(); });
  window.addEventListener("drop", (e) => { if (hasFile(e)) e.preventDefault(); });
}
