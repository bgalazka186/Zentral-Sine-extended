/* 
 * ZENTRAL FILE GUIDE - extension/panels/styling/ZentralZenCssActor.sys.mjs
 *
 * Purpose: put the Zen Internet stylesheet of a Zentral web panel's own hostname into that panel's document, from
 *   chrome, on builds where a browser has no message manager (so no frame script can carry it).
 * Interaction / execution: registered once by `ZentralPanelStyles.uc.js` through
 *   `ChromeUtils.registerWindowActor("ZentralZenCss", …)`; the parent builds the CSS and asks with
 *   `currentWindowGlobal.getActor("ZentralZenCss").sendQuery(kind, data)`.
 * Ownership / failure: content side only. It never reads storage, never starts a timer and never chooses rules —
 *   it applies what it was given and answers with one ack. A parent that gets no answer keeps its own retry deadline.
 * Loaded/created by: extension/panels/styling/ZentralPanelStyles.uc.js
 *
 * The contract is `docs/zen-internet-panel-css.md` §12.2 and is checked, including the browser-side half, by
 * `tests/zen-css-actor-contract.test.cjs` and `tests/zen-css-actor.test.cjs`. Edit the contract before editing this.
 */

export const ACTOR_NAME = "ZentralZenCss";
export const STYLE_ID = "zentral-zen-internet-styles";
// The add-on's own sheet. When it already carries our rules byte-for-byte we leave it alone: two identical
// stylesheets is twice the style invalidation for one picture.
export const NATIVE_STYLE_ID = "zeninternet-styles";
export const ACK_FIELDS = Object.freeze([
  "applied",
  "expectedLength",
  "injectedLength",
  "nativeLength",
  "documentURL",
  "windowId",
  "sequence",
  "url",
]);

/** The ack every kind answers with. Kept in one place so the three branches cannot drift. */
export function ack(now) {
  const css = String(now.expected || "");
  const nativeCss = String(now.native || "");
  const injectedCss = String(now.injected || "");
  const expected = css.trim();
  const applied =
    !expected ||
    nativeCss.includes(expected) ||
    (now.attached === true && injectedCss.includes(expected));
  return {
    applied,
    expectedLength: expected.length,
    injectedLength: injectedCss.length,
    nativeLength: nativeCss.length,
    documentURL: String(now.documentURL || ""),
    windowId: Number(now.windowId) || 0,
    sequence: Number(now.sequence) || 0,
    url: String(now.url || ""),
  };
}

/**
 * What the page has right now, read from the document only. Never writes; `apply` and `clear` use it too, so a
 * panel's state is always described by one function.
 */
export function readState(doc, { styleId = STYLE_ID, nativeId = NATIVE_STYLE_ID } = {}) {
  const ours = doc?.getElementById(styleId) || null;
  const native = doc?.getElementById(nativeId) || null;
  return {
    documentURL: String(doc?.URL || ""),
    head: doc?.head || doc?.documentElement || null,
    ours,
    native,
    attached: !!ours && ours.isConnected === true,
    injected: ours?.textContent || "",
    nativeCss: native?.textContent || "",
  };
}

/**
 * Apply `css` to the document. `create`/`remove` are injectable so this branch runs in node against a fake document;
 * in Gecko they are the document's own element factory and the element's own `remove`.
 *
 * Anchoring: the sheet is a direct child of `<head>`, appended once, after the add-on's sheet if the add-on moved
 * first (so "ours wins" is the same rule the frame script had). Nothing here observes `<head>`, so nothing here
 * writes into a tree an observer of its own is watching; the caller re-anchors on a `clear`/`apply` boundary.
 */
export function applyCss(doc, data = {}, io = {}) {
  const expected = String(data.css || "").trim();
  const nativeId = io.nativeId || NATIVE_STYLE_ID;
  const styleId = io.styleId || STYLE_ID;
  const create = io.create || ((tag) => doc.createElement(tag));
  const before = readState(doc, { styleId, nativeId });

  if (!expected) return { changed: clearCss(doc, { styleId, nativeId }, io).changed, state: readState(doc, { styleId, nativeId }) };

  // The add-on already carries these rules: leave the page as it is and say so. `applied` is about the effect, not
  // about who wrote the bytes.
  if (before.nativeCss.includes(expected))
    return { changed: false, state: before, skipped: "native" };

  let style = before.ours;
  let changed = false;
  if (!style) {
    style = create("style");
    if (!style) return { changed: false, state: before, error: "no-element-factory" };
    style.id = styleId;
    changed = true;
  }
  if (style.textContent !== expected) {
    style.textContent = expected;
    changed = true;
  }
  const head = before.head;
  if (head && style.parentNode !== head) {
    // After the add-on's sheet when it is a child of the same head, so a later add-on refresh that rewrites its
    // own sheet cannot silently outrank ours; otherwise plain append.
    const nativeAfter = before.native && before.native.parentNode === head ? before.native.nextSibling : null;
    head.insertBefore(style, nativeAfter || null);
    changed = true;
  }
  return { changed, state: readState(doc, { styleId, nativeId }) };
}

/** Remove our sheet. The add-on's sheet is never touched, `clear` is about this mod only. */
export function clearCss(doc, { styleId = STYLE_ID, nativeId = NATIVE_STYLE_ID } = {}, io = {}) {
  const before = readState(doc, { styleId, nativeId });
  if (!before.ours) return { changed: false, state: before };
  if (io.remove) io.remove(before.ours);
  else before.ours.remove();
  return { changed: true, state: readState(doc, { styleId, nativeId }) };
}

/**
 * Answer one query. This is the whole protocol: three names, one ack, no state carried between calls other than what
 * the document itself shows (which is why a content-process swap cannot leave two stylesheets behind).
 */
export function handle(kind, doc, data = {}, io = {}) {
  const styleId = io.styleId || STYLE_ID;
  const nativeId = io.nativeId || NATIVE_STYLE_ID;
  const ids = { styleId, nativeId };
  let result;
  if (kind === "apply") result = applyCss(doc, data, io);
  else if (kind === "clear") result = clearCss(doc, ids, io);
  else if (kind === "probe") result = { changed: false, state: readState(doc, ids) };
  else result = { changed: false, state: readState(doc, ids), unknown: String(kind) };
  const state = result.state || readState(doc, ids);
  return {
    ...ack({
      expected: kind === "clear" ? "" : data.css,
      native: state.nativeCss,
      injected: state.injected,
      attached: state.attached,
      documentURL: state.documentURL,
      windowId: data.windowId,
      sequence: data.sequence,
      url: data.url,
    }),
    changed: result.changed === true,
    skipped: result.skipped || "",
    ...(result.unknown ? { unknown: result.unknown } : {}),
  };
}

// ---- Gecko side ------------------------------------------------------------------------------------------------
// Everything above is plain data in and plain data out, which is why `tests/zen-css-actor.test.cjs` can run it under
// node with a fake document. Only the class below knows about Gecko, and it does nothing but forward.
export class ZentralZenCssChild extends JSWindowActorChild {
  receiveMessage(message) {
    const document = this.contentWindow?.document || this.document;
    return handle(message.name, document, message.data || {});
  }
}
