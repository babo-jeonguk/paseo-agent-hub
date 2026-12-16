import { dragHasFiles } from "./attach";

/**
 * A file dropped on a page that does not take it makes the browser open the file, and the app is
 * gone. Away from a chat the drop does nothing (and the cursor says so); a chat's own handler runs
 * first, so it is left alone.
 */
export function installDropGuard(): () => void {
  const over = (e: DragEvent) => {
    if (!dragHasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
  };
  const drop = (e: DragEvent) => {
    if (dragHasFiles(e)) e.preventDefault();
  };
  window.addEventListener("dragover", over);
  window.addEventListener("drop", drop);
  return () => {
    window.removeEventListener("dragover", over);
    window.removeEventListener("drop", drop);
  };
}
