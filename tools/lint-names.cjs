"use strict";
/* E02: names that do not exist. A try/catch can swallow the ReferenceError, so a feature silently does nothing.
 * Needs ESLint (not a repo dependency): npm i --no-save eslint@9.15.0
 *   node tools/lint-names.cjs            # exit 1 on any finding
 * A new Gecko/Zen global goes on the list below only after it was checked to exist in the scope that uses it. */
const fs = require("node:fs");
const path = require("node:path");

let Linter;
try { ({ Linter } = require("eslint")); }
catch (_) { console.error("lint-names: ESLint is missing. Run: npm i --no-save eslint@9.15.0"); process.exit(2); }

const root = path.join(__dirname, "..");
const SKIP = new Set(["node_modules", ".git", "tests", "work", "docs"]);
const BROWSER = `window document console setTimeout clearTimeout setInterval clearInterval requestAnimationFrame
  cancelAnimationFrame requestIdleCallback cancelIdleCallback queueMicrotask structuredClone performance fetch URL
  URLSearchParams Blob File FileReader AbortController AbortSignal TextEncoder TextDecoder atob btoa crypto navigator
  location history CSS Node Element HTMLElement Event CustomEvent KeyboardEvent MouseEvent PointerEvent DragEvent
  InputEvent MutationObserver ResizeObserver IntersectionObserver DOMParser XMLSerializer NodeFilter Image Audio
  getComputedStyle CompressionStream DecompressionStream Response Headers Request localStorage DOMException
  XMLHttpRequest WeakRef DOMRect ImageData EyeDropper alert`;
const GECKO = `Services Cc Ci Cu Cr ChromeUtils IOUtils PathUtils gBrowser gZenWorkspaces gZenViewSplitter
  gZenCompactModeManager gZenUIManager gURLBar openTrustedLinkIn SessionStore PlacesUtils windowRoot Localization
  MozXULElement ChromeWorker JSWindowActorChild JSWindowActorParent XPCOMUtils Components ZoomManager gBrowserInit
  TabContextMenu PrivateBrowsingUtils WebExtensionPolicy ZentralRuntime`;
const NODE = "require module exports __dirname __filename process Buffer globalThis setImmediate";
// Console pastes run in the Browser Console; frame scripts run in a content process.
const EXTRA = `content sendAsyncMessage addMessageListener removeMessageListener addEventListener removeEventListener copy
  __pasteLog __zentralAutoClipboard UC_API ctypes __BUNDLE_URL__`;
const globals = Object.fromEntries(`${BROWSER} ${GECKO} ${NODE} ${EXTRA}`.split(/\s+/).filter(Boolean).map((n) => [n, "readonly"]));

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (/\.(js|cjs|mjs)$/.test(entry.name)) yield full;
  }
}

// Each entry was read in the source on 2026-12-23 and does nothing wrong at run time. New names are NOT covered.
const ACCEPTED = [
  // Deliberate re-assignment: the function is wrapped by the performance sampler.
  [/^'(pass|layout|moveEvent|renderReadInner|renderCalendar|persistHistory|writeNow|runNow)' is a function\.$/, /notes/i],
  // Same value twice, or the later entry is the one meant to win.
  [/^Duplicate key '(assetRefs|rewriteNoteLinks)'\.$/, /notes/i],
  [/^Duplicate key '(ó|ý)'\.$/, /video/i],
  // The standalone bundle pastes a caller that nothing in it calls.
  [/^'callGetOrCreateWithPanelUserContext' is not defined\.$/, /ZentralVideoPreview\.standalone\.uc\.js$/],
  // Defined in the bundle from the runtime's own functions; the shim alone does not declare them.
  [/^'(nativeSidebarElement|nativeSidebarRect|nativeSidebarSide|createSidebarHoverCard|createFeatureScope|createNumericPrefSync)' is not defined\.$/, /ZentralStandaloneShim\.js$/],
  // Pasted in front of this fragment by the build (the bundle itself is linted and defines them).
  [/^'(isAddonTabIdBridgeEnabled|isAddonHostFolderVisible|keepAddonHostFolderCollapsed|findAddonHostFolder)' is not defined\.$/, /ZentralVideoAddonHosts\.js$/],
  // A console snippet: the person pasting it supplies `part`; dispatchEvent is the window's own.
  [/^'(part|dispatchEvent)' is not defined\.$/, /video-check\.js$/],
];
const accepted = (file, message) => ACCEPTED.some(([text, where]) => text.test(message) && where.test(file));

function lint(code, sourceType = "script") {
  return new Linter().verify(code, {
    // Some sources are fragments that the build pastes inside a function, hence the top-level return.
    languageOptions: { ecmaVersion: "latest", sourceType, globals, parserOptions: { ecmaFeatures: { globalReturn: true } } },
    rules: {
      "no-undef": "error",
      "no-use-before-define": ["error", { functions: false, classes: false, variables: false }],
      "no-dupe-keys": "error",
      "no-func-assign": "error",
    },
  });
}

if (require.main === module) {
  // The check must be able to fail: a missing name inside try/catch is the bug this exists for.
  if (!lint("try { missingName(); } catch (_) {}").length) { console.error("lint-names: self-test failed"); process.exit(2); }
  let findings = 0, count = 0;
  for (const file of files(root)) {
    count++;
    for (const m of lint(fs.readFileSync(file, "utf8"), file.endsWith(".mjs") ? "module" : "script")) {
      if (accepted(file, m.message)) continue;
      findings++;
      console.log(`${path.relative(root, file)}:${m.line}:${m.column} ${m.message}`);
    }
  }
  console.log(`lint-names: ${findings} finding(s) in ${count} file(s)`);
  process.exit(findings ? 1 : 0);
}
module.exports = { lint };
