// autoconsent's own hiding, which it has no message to undo (§1, "Restoring after a failure"):
// its pre-hide, and the rules its `hide` steps add.
const AC_STYLES = "style#autoconsent-prehide, style#autoconsent-css-rules";

/** Puts back what autoconsent hid in `doc`, after its opt-out there has failed. */
export function removeAcStyles(doc: Document): void {
  for (const style of doc.querySelectorAll(AC_STYLES)) style.remove();
}

/**
 * As `removeAcStyles`, and returns what hides it all again: the same style elements, put back
 * where they were (one autoconsent has since replaced is left out). It can run more than once.
 */
export function takeAcStyles(doc: Document): () => void {
  const taken = [...doc.querySelectorAll(AC_STYLES)].map((style) => ({
    style,
    parent: style.parentNode,
    next: style.nextSibling,
  }));
  for (const t of taken) t.style.remove();
  return () => {
    for (const { style, parent, next } of taken) {
      if (style.isConnected || !parent?.isConnected) continue;
      if (doc.getElementById(style.id)) continue;
      parent.insertBefore(style, next?.parentNode === parent ? next : null);
    }
  };
}
