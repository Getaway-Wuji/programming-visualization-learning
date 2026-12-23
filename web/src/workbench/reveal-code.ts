// A logical source line can occupy several rows in a wrapping textarea.
// Measure the first selected fragment with the editor's current text layout.
function selectionTop(editor: HTMLTextAreaElement) {
  const style = getComputedStyle(editor);
  const mirror = document.createElement('div');
  Object.assign(mirror.style, {
    position: 'fixed',
    visibility: 'hidden',
    inset: '0 auto auto 0',
    boxSizing: 'border-box',
    width: editor.clientWidth + 'px',
    paddingTop: style.paddingTop,
    paddingRight: style.paddingRight,
    paddingBottom: style.paddingBottom,
    paddingLeft: style.paddingLeft,
    // Forced colors can leave the computed font shorthand empty.
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
    fontStretch: style.fontStretch,
    fontVariant: style.fontVariant,
    fontKerning: style.fontKerning,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing,
    tabSize: style.tabSize,
    whiteSpace: style.whiteSpace,
    overflowWrap: style.overflowWrap,
    wordBreak: style.wordBreak,
  });
  const text = document.createTextNode(editor.value + '\u200b');
  mirror.append(text);
  document.body.append(mirror);
  try {
    const range = document.createRange();
    range.setStart(text, editor.selectionStart);
    range.setEnd(text, Math.max(editor.selectionStart + 1, editor.selectionEnd));
    const rect = range.getClientRects()[0];
    return rect ? rect.top - mirror.getBoundingClientRect().top + rect.height / 2 : 0;
  } finally {
    mirror.remove();
  }
}

export function revealCode(editor: HTMLTextAreaElement, start: number, end: number) {
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(start, end, 'backward');
  const top = selectionTop(editor);
  editor.scrollTop = top - editor.clientHeight / 2;
  editor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });

  // A software keyboard can leave only part of the layout viewport visible.
  const view = window.visualViewport;
  if (view && view.height < window.innerHeight) {
    const y = editor.getBoundingClientRect().top + editor.clientTop + top - editor.scrollTop;
    window.scrollBy({ top: y - view.offsetTop - view.height / 2, behavior: 'instant' });
  }
}
