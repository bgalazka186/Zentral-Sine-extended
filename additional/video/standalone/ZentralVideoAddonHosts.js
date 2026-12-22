// N14: the Add-on Hosts bridge for the standalone video package, so the queue's YouTube embed can live in a hidden tab
// where uBlock Origin and SponsorBlock work. The bridge itself is NOT written here: it is the full pack's own code, pasted
// in by tools/build-standalone.cjs. Only what that code expects from the panels module is provided. With the full pack
// installed this whole package does nothing, so there is never a second bridge.
// No tabbrowser means no tab to lend: the player uses its bare browser.
if (window.ZentralAddonHosts || !window.gBrowser) return () => {};
const document = window.document || globalThis.document;
const Services = window.Services || globalThis.Services;
const gBrowser = window.gBrowser;
const cleanups = [];
const BGALAZKA_EXT_PREFS = {
  ADDON_TAB_ID_BRIDGE: "zen.workspace.bgalazka.addon_tab_id_bridge",
  SHOW_ADDON_HOST_FOLDER: "zen.workspace.bgalazka.show_addon_host_folder",
  HIDE_ADDON_HOSTS_CTRL_TAB: "zen.workspace.bgalazka.hide_addon_hosts_ctrl_tab",
};
const ctx = {
  BGALAZKA_EXT_PREFS,
  getPref: (name, fallback) => { try { return Services.prefs.getBoolPref(name, fallback); } catch (_) { return fallback; } },
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => window.clearTimeout(id),
  registerCleanup: (fn) => cleanups.push(fn),
  // There are no web panels in this package.
  getAllAppBrowsers: () => [],
  recreateLoadedPanels() {},
  essentialPanels: new Map(),
};
const ZentralRuntime = { nativeReady: null };
const automaticWakeBlocked = () => false;
const normalizeUserContextId = (value) => Number.parseInt(value, 10) || 0;

/*__SHARED:addon-hosts@extension/panels/browsers/ZentralBrowserIntegrations.uc.js__*/

const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
style.id = "zentral-video-addon-hosts-style";
style.textContent = /*__SHARED_TEXT:addon-hosts-css@extension/panels/browsers/ZentralBrowserIntegrations.css__*/"";
document.documentElement.append(style);
const applyPrefs = () => {
  const on = isAddonTabIdBridgeEnabled();
  document.documentElement.setAttribute("bgalazka-addon-tab-id-bridge", String(on));
  document.documentElement.setAttribute("bgalazka-show-addon-host-folder", String(isAddonHostFolderVisible()));
  if (!on) window.ZentralAddonHosts?.release?.("zentral-video-embed");
  else keepAddonHostFolderCollapsed(findAddonHostFolder());
};
const observer = { observe: () => applyPrefs() };
applyPrefs();
for (const name of Object.values(BGALAZKA_EXT_PREFS)) Services.prefs.addObserver?.(name, observer);

return () => {
  for (const name of Object.values(BGALAZKA_EXT_PREFS)) Services.prefs.removeObserver?.(name, observer);
  // The bridge's own teardown, in the order it was registered: host tabs are closed before the guards are removed.
  for (const cleanup of cleanups.splice(0)) {
    try { cleanup(); } catch (error) { console.warn("[Zentral standalone] add-on host cleanup", error); }
  }
  style.remove();
  document.documentElement.removeAttribute("bgalazka-addon-tab-id-bridge");
  document.documentElement.removeAttribute("bgalazka-show-addon-host-folder");
};
