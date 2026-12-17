import { useEffect } from "react";

/**
 * Phones: keeps the app as tall as the visible area while the on-screen keyboard is open (iOS does not
 * resize the page for it), and undoes a zoom iOS may leave behind after an input.
 */
/**
 * iOS keeps the page height when the on-screen keyboard opens (and ignores interactive-widget), so
 * the message box floats above an empty band. Follow the visible area instead while it is smaller.
 */
export function useKeyboardViewport(): void {
  // If iOS zoomed in anyway (an input, a double tap), snap back to normal size when the input is
  // left or the page changes: rewriting the viewport tag makes Safari re-apply scale 1.
  useEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) return;
    const base = meta.content;
    const snap = () => {
      if ((window.visualViewport?.scale ?? 1) <= 1.01) return;
      meta.content = `${base.replace(/,?\s*maximum-scale=[\d.]+/, "")}, maximum-scale=1`;
      requestAnimationFrame(() => (meta.content = base));
    };
    const onBlur = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) setTimeout(snap, 50);
    };
    document.addEventListener("focusout", onBlur);
    window.addEventListener("hashchange", snap);
    return () => {
      document.removeEventListener("focusout", onBlur);
      window.removeEventListener("hashchange", snap);
    };
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    // The full height the app fills (hkaiservice's --hk-viewport-full).
    // It does not shrink for the keyboard, so the keyboard is measured against it rather than innerHeight.
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:var(--hk-viewport-full,100dvh);visibility:hidden;pointer-events:none";
    document.body.appendChild(probe);
    // iOS scrolls the whole page to show an input, and can leave it pushed up after the keyboard
    // closes: the page is put back at the top. Never while a finger is on the screen or the page is
    // still moving: pulling it back on every scroll event fought the finger and iOS's bounce, and
    // the page shook ("드르륵") on every drag. So it waits until the touch ends and scrolling stops.
    let touching = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const backToTop = () => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (!touching && window.scrollY > 0) window.scrollTo(0, 0);
      }, 150);
    };
    const fit = () => {
      const full = Math.max(window.innerHeight, probe.offsetHeight);
      const keyboard = full - vv.height > 150;
      if (keyboard) {
        // hkaiservice's keyboard height: the shell and everything sized with --app-h follow it.
        root.style.setProperty("--hk-viewport-height", `${Math.round(vv.height)}px`);
        root.dataset.keyboard = "1";
      } else {
        root.style.removeProperty("--hk-viewport-height");
        delete root.dataset.keyboard;
      }
      backToTop();
    };
    const down = () => {
      touching = true;
      clearTimeout(settle);
    };
    const up = () => {
      touching = false;
      backToTop();
    };
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", backToTop);
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchend", up, { passive: true });
    window.addEventListener("touchcancel", up, { passive: true });
    fit();
    return () => {
      clearTimeout(settle);
      probe.remove();
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", backToTop);
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchend", up);
      window.removeEventListener("touchcancel", up);
    };
  }, []);
}
