/**
 * Files attached to a chat message: what can be dragged in, how it is told apart from a picture, how
 * it is shown. The hub uploads files to the agent's host (server/uploads.ts); pictures take their own
 * path (web/images.ts) so the model sees them directly.
 */

/** The biggest file that can be attached (the same limit as the hub's, server/routes/uploads.ts). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Files on one message. */
export const MAX_FILES = 10;
/** Pictures on one message (web/images.ts). */
export const MAX_PICTURES = 6;

/** A picture the model can look at: sent as an image, not as a file. */
export const isPicture = (file: { type: string }): boolean => /^image\/(png|jpeg|gif|webp)$/.test(file.type);

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)}KB`;
  return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)}MB`;
}

const KINDS: Array<[RegExp, string]> = [
  [/\.pdf$/i, "📕"],
  [/\.(csv|tsv|xlsx?|ods|numbers)$/i, "📊"],
  [/\.(zip|tar|gz|tgz|7z|rar|bz2|xz)$/i, "🗜"],
  [/\.(png|jpe?g|gif|webp|avif|svg|heic|bmp)$/i, "🖼"],
  [/\.(mp4|mov|m4v|webm|mkv|avi)$/i, "🎞"],
  [/\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i, "🎵"],
  [/\.(docx?|odt|rtf|pages|pptx?|key)$/i, "📝"],
  [/\.(json|ya?ml|toml|xml|ini|env|conf|log|sql|sh|py|js|jsx|ts|tsx|go|rs|java|kt|c|h|cpp|cs|rb|php|swift|html|css|md|txt)$/i, "📄"],
];
/** A small icon for a file, from its extension. */
export const fileIcon = (name: string): string => KINDS.find(([re]) => re.test(name))?.[1] ?? "📎";

export type Dropped = { files: File[]; folders: string[] };

/**
 * What a drop carries: files, and the names of folders (a folder cannot be read as a file). Must run
 * inside the drop event, while the browser still lets the items be read.
 */
export function droppedFiles(dt: DataTransfer): Dropped {
  const out: Dropped = { files: [], folders: [] };
  const items = [...(dt.items ?? [])].filter((i) => i.kind === "file");
  if (!items.length) {
    out.files = [...(dt.files ?? [])];
    return out;
  }
  for (const item of items) {
    const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => { isDirectory: boolean; name: string } | null }).webkitGetAsEntry?.();
    if (entry?.isDirectory) out.folders.push(entry.name);
    else {
      const file = item.getAsFile();
      if (file) out.files.push(file);
    }
  }
  return out;
}

/** True while the drag carries files from outside the page (not a card or text being dragged). */
export const dragHasFiles = (e: { dataTransfer: DataTransfer | null }): boolean => Boolean(e.dataTransfer?.types && [...e.dataTransfer.types].includes("Files"));

/** What to tell the user about files that were skipped, or null. */
export function skippedText(skipped: { folders: string[]; tooBig: string[]; extra: number }): string | null {
  const parts: string[] = [];
  if (skipped.folders.length) parts.push(`폴더는 올릴 수 없습니다(${skipped.folders.slice(0, 2).join(", ")}${skipped.folders.length > 2 ? " 외" : ""}). 압축해서 올려 주세요`);
  if (skipped.tooBig.length) parts.push(`20MB가 넘는 파일은 올릴 수 없습니다(${skipped.tooBig.slice(0, 2).join(", ")}${skipped.tooBig.length > 2 ? " 외" : ""})`);
  if (skipped.extra) parts.push(`한 번에 파일 ${MAX_FILES}개까지입니다. ${skipped.extra}개는 넣지 못했습니다`);
  return parts.length ? parts.join(". ") : null;
}
