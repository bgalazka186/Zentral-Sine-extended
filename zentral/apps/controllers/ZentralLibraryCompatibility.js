/* Extended 3.0.0 adapted-base/bridge owner. Original reference: Zentral 1.1.0.
 * See docs/BASE-PATCHES.md, docs/UPSTREAM-MAP.json and UPSTREAM.json before updating. */
/*
 * ZENTRAL FILE GUIDE - zentral/apps/controllers/ZentralLibraryCompatibility.js
 *
 * Purpose: Coordinates native Zen Library and bookmarks/history/downloads opening with Apps panels and owns
 *   the compatibility guard around Library animation.
 * Interaction / execution: Installed by ZentralApps constructor; launcher utility actions call it. Uses
 *   public Apps close/open state and native Zen Library APIs without pretending those APIs are always
 *   available.
 * Ownership / failure: Apps.destroy() calls destroyLibraryPanelGuard to restore only owned
 *   hooks/observers/styles. Compatibility is a separate responsibility, but currently a required Apps
 *   factory.
 * Registration: apps/ZentralLibraryCompatibility
 * Loaded/created by: zentral/apps/ZentralApps.uc.js
 * Returned factory API: closeLibraryForPanel; closePanelsForLibrary; destroyLibraryPanelGuard;
 *   libraryPanelGuardEnabled; openBookmarksSidebar; openBrowserLibrary; openZenLibrary;
 *   removeLibraryPanelGuard; setupLibraryPanelGuard; syncLibraryPanelGuard
 * Live owner accessors/callbacks: dom; libraryGuardAPI; libraryGuardAnimation; libraryGuardObserver;
 *   libraryGuardOriginalAnimation; libraryGuardPrefObserver; libraryGuardStyle; libraryYieldingToPanel;
 *   state
 * Cross-file calls / ctx suppliers: zentral/apps/controllers/ZentralPanelLifecycle.js -> closePanel;
 *   zentral/apps/controllers/ZentralPanelPosition.js -> stopPositionTracking
 * Contract fields assigned here: access.libraryGuardAPI; access.libraryGuardAPI.animateProgress;
 *   access.libraryGuardAnimation; access.libraryGuardObserver; access.libraryGuardOriginalAnimation;
 *   access.libraryGuardPrefObserver; access.libraryGuardStyle; access.libraryGuardStyle.id;
 *   access.libraryGuardStyle.textContent; access.libraryYieldingToPanel; access.state.closeTimerId
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */
(function () {
  "use strict";
  window.ZentralModuleLoader.define(
    "apps/ZentralLibraryCompatibility",
    function ({ Services, shared, runtime, access }) {
      const {
        Constants,
        Core,
        createSVGElement,
        SVG_STRINGS,
        WELL_KNOWN_SERVICES,
      } = shared;
      // Where a `zen-library` element can appear with [open] already set. Only these parents are watched for added
      // children; see syncLibraryPanelGuard.
      let libraryChildObserver = null;
      let libraryChildParents = new WeakSet();
      const watchLibraryChildren = (node) => {
        if (!node || libraryChildParents.has(node) || !libraryChildObserver)
          return;
        libraryChildParents.add(node);
        libraryChildObserver.observe(node, { childList: true });
      };
      return {
        libraryPanelGuardEnabled() {
          return (
            !this._destroyed &&
            !!Core.getPref(Constants.Apps.PREF_ENABLED, true)
          );
        },
        libraryPanelCollision(
          library = document.querySelector("zen-library[open]"),
          opening = false,
        ) {
          const root =
            access.dom.root || document.getElementById("zen-app-panel-root");
          let collision = false;
          if (
            root?.hasAttribute("open") &&
            !root.hasAttribute("closing") &&
            (opening || library?.hasAttribute("open"))
          ) {
            const panelRight =
              root.getAttribute("data-panel-side") === "right" ||
              (!root.getAttribute("data-panel-side") &&
                this.isPanelAttachedToRight?.());
            let libraryRight =
              window.ZentralRuntime?.nativeSidebarSide?.() === "right" ||
              ["zen-right-side", "zen-sidebar-right"].some(
                (key) =>
                  document.documentElement.hasAttribute(key) &&
                  document.documentElement.getAttribute(key) !== "false",
              );
            // Prefer the visible library pane to its potentially full-window host.
            const pane =
              library?.querySelector?.(
                "#zen-library-panel, #zen-library-side",
              ) ||
              document.getElementById("zen-library-panel") ||
              library;
            const rect = pane?.getBoundingClientRect?.();
            if (rect?.width > 0 && rect.width < window.innerWidth * 0.8)
              libraryRight =
                rect.left + rect.width / 2 >= window.innerWidth / 2;
            collision = Boolean(panelRight) === libraryRight;
          }
          document.documentElement.toggleAttribute(
            "zentral-library-panel-conflict",
            collision,
          );
          return collision;
        },
        closePanelsForLibrary(library, opening = false) {
          if (
            !this.libraryPanelGuardEnabled() ||
            !this.libraryPanelCollision(library, opening)
          )
            return;
          access.libraryYieldingToPanel = false;
          this.closePanel();
          // Finish the existing close animation before Library takes the space.
          if (access.state.closeTimerId) {
            clearTimeout(access.state.closeTimerId);
            access.state.closeTimerId = null;
          }
          const root =
            access.dom.root || document.getElementById("zen-app-panel-root");
          root?.removeAttribute("open");
          root?.removeAttribute("closing");
          if (root) root.style.pointerEvents = "";
          this.stopPositionTracking();
        },
        closeLibraryForPanel() {
          if (!this.libraryPanelGuardEnabled()) return;
          const library = document.querySelector("zen-library[open]");
          if (
            !library ||
            access.libraryYieldingToPanel ||
            !this.libraryPanelCollision(library)
          )
            return;
          // Without an opted-in native bridge, Library owns the space. The
          // open-attribute observer closes any panel opened alongside it.
          if (typeof access.libraryGuardAPI?.close !== "function") {
            this.closePanelsForLibrary(library);
            return;
          }
          access.libraryYieldingToPanel = true;
          try {
            access.libraryGuardAPI.close();
          } catch (error) {
            access.libraryYieldingToPanel = false;
            console.warn("[ZentralApps] Could not close Zen Library:", error);
          }
        },
        setupLibraryPanelGuard() {
          if (access.libraryGuardPrefObserver) return;
          access.libraryGuardPrefObserver = () => this.syncLibraryPanelGuard();
          Services.prefs.addObserver(
            "zen.workspace.zentral.video_preview.disable_experimental_bridge",
            access.libraryGuardPrefObserver,
          );
          this.syncLibraryPanelGuard();
        },
        syncLibraryPanelGuard() {
          this.removeLibraryPanelGuard();
          if (!this.libraryPanelGuardEnabled()) return;
          // The sheet goes in before the guarded block: the block can throw (a Zen build without the bridge), and
          // its catch removes the guard. A sheet installed inside it would be orphaned by a throw that happened
          // after the insert, and a hidden panel that nothing can un-hide is the one failure this feature must not
          // have. Library keeps [open] throughout its spring closing animation: while it is up and a conflict is
          // marked, the panel neither paints nor accepts input. The rule is a stylesheet, so the audit and the
          // Hardcore level-1 sheet can read it (see zentral/apps/styles/ZentralLibraryGuard.css).
          if (!access.libraryGuardStyle) {
            access.libraryGuardStyle = document.createElement("style");
            access.libraryGuardStyle.id = "zentral-library-panel-guard";
            access.libraryGuardStyle.textContent = window.ZentralModuleLoader.readText(
              "zentral/apps/styles/ZentralLibraryGuard.css",
              "apps",
            );
            document.documentElement.appendChild(access.libraryGuardStyle);
          }
          try {
            // Native animation hooks are optional. DOM collision handling
            // must remain active on default settings and unsupported Zen builds.
            if (
              !Services.prefs.getBoolPref(
                "zen.workspace.zentral.video_preview.disable_experimental_bridge",
                true,
              )
            ) {
              try {
                const { ZenLibrary } = ChromeUtils.importESModule(
                  "moz-src:///zen/library/ZenLibrary.mjs",
                  { global: "current" },
                );
                if (
                  typeof ZenLibrary?.animateProgress === "function" &&
                  typeof ZenLibrary?.close === "function"
                ) {
                  access.libraryGuardAPI = ZenLibrary;
                  const original = ZenLibrary.animateProgress;
                  const apps = this;
                  access.libraryGuardOriginalAnimation = original;
                  access.libraryGuardAnimation = function (target, ...args) {
                    if (target > 0)
                      apps.closePanelsForLibrary(
                        document.querySelector("zen-library"),
                        true,
                      );
                    return original.call(this, target, ...args);
                  };
                  ZenLibrary.animateProgress = access.libraryGuardAnimation;
                }
              } catch (error) {
                Core.log(
                  "ZentralApps",
                  "Native Library animation hook unavailable:",
                  error,
                );
              }
            }
            const onGuardMutation = (records) => {
              if (!this.libraryPanelGuardEnabled()) return;
              for (const record of records) {
                if (
                  record.type === "attributes" &&
                  record.target.localName === "zen-library"
                ) {
                  // Wherever the element lives, a replacement of it is noticed from here on.
                  watchLibraryChildren(record.target.parentElement);
                  if (!record.target.hasAttribute("open")) {
                    access.libraryYieldingToPanel = false;
                    document.documentElement.removeAttribute(
                      "zentral-library-panel-conflict",
                    );
                  } else if (!access.libraryYieldingToPanel) {
                    this.closePanelsForLibrary();
                  }
                } else if (
                  record.type === "attributes" &&
                  record.target.id === "zen-app-panel-root" &&
                  record.target.hasAttribute("open") &&
                  !record.target.hasAttribute("closing")
                ) {
                  this.closeLibraryForPanel();
                } else if (
                  record.type === "attributes" &&
                  [
                    "data-panel-side",
                    "zen-right-side",
                    "zen-sidebar-right",
                  ].includes(record.attributeName)
                ) {
                  const library = document.querySelector("zen-library[open]");
                  if (library) this.closePanelsForLibrary(library);
                } else if (
                  record.type === "childList" &&
                  Array.from(record.addedNodes).some(
                    (node) =>
                      node.localName === "zen-library" &&
                      node.hasAttribute("open"),
                  )
                ) {
                  this.closePanelsForLibrary();
                }
              }
            };
            // Attributes: only four names, anywhere in the document. That is a filter check per attribute change and
            // nothing else, and it catches the library's own `open` wherever Zen keeps the element.
            access.libraryGuardObserver = new MutationObserver(onGuardMutation);
            access.libraryGuardObserver.observe(document.documentElement, {
              subtree: true,
              attributes: true,
              attributeFilter: [
                "open",
                "data-panel-side",
                "zen-right-side",
                "zen-sidebar-right",
              ],
            });
            // Added children: watching the whole document for them made every node the browser chrome inserts or
            // removes (tabs, tooltips, menus, the URL bar's results) a record here. Only the places a library can be
            // dropped into are watched: the document element, the body if there is one, and the parent of a library
            // that is already there. Zen toggles the element's `open` attribute when it opens the library, which the
            // attribute observer above sees at any depth.
            libraryChildObserver = new MutationObserver(onGuardMutation);
            watchLibraryChildren(document.documentElement);
            watchLibraryChildren(document.body);
            watchLibraryChildren(
              document.querySelector("zen-library")?.parentElement,
            );
            // If enabled while both are visible, Library owns the space.
            if (document.querySelector("zen-library[open]"))
              this.closePanelsForLibrary();
          } catch (error) {
            this.removeLibraryPanelGuard();
            Core.log("ZentralApps", "Library panel guard unavailable:", error);
          }
        },
        removeLibraryPanelGuard() {
          access.libraryGuardObserver?.disconnect();
          access.libraryGuardObserver = null;
          libraryChildObserver?.disconnect();
          libraryChildObserver = null;
          libraryChildParents = new WeakSet();
          if (
            access.libraryGuardAPI &&
            access.libraryGuardAPI.animateProgress ===
              access.libraryGuardAnimation
          ) {
            access.libraryGuardAPI.animateProgress =
              access.libraryGuardOriginalAnimation;
          }
          access.libraryGuardAPI = null;
          access.libraryGuardAnimation = access.libraryGuardOriginalAnimation =
            null;
          access.libraryGuardStyle?.remove();
          access.libraryGuardStyle = null;
          access.libraryYieldingToPanel = false;
          document.documentElement.removeAttribute(
            "zentral-library-panel-conflict",
          );
        },
        destroyLibraryPanelGuard() {
          this.removeLibraryPanelGuard();
          if (access.libraryGuardPrefObserver) {
            Services.prefs.removeObserver(
              "zen.workspace.zentral.video_preview.disable_experimental_bridge",
              access.libraryGuardPrefObserver,
            );
            access.libraryGuardPrefObserver = null;
          }
        },
        openZenLibrary() {
          try {
            const command = document.getElementById("cmd_zenToggleLibrary");
            if (
              Services.prefs.getBoolPref("zen.library.enabled", false) &&
              typeof command?.doCommand === "function" &&
              command.getAttribute("disabled") !== "true"
            ) {
              command.doCommand();
              return true;
            }
          } catch (error) {
            console.warn("[ZentralApps] Could not open Zen Library:", error);
            return false;
          }
          // Older Zen versions and users who disabled Zen Library keep Places.
          return this.openBrowserLibrary("AllBookmarks");
        },
        async openBookmarksSidebar() {
          try {
            if (typeof window.SidebarController?.toggle !== "function")
              return false;
            await window.SidebarController.toggle("viewBookmarksSidebar");
            return true;
          } catch (error) {
            console.warn(
              "[ZentralApps] Could not open bookmarks sidebar:",
              error,
            );
            return false;
          }
        },
        openBrowserLibrary(section = "AllBookmarks") {
          if (!["AllBookmarks", "History", "Downloads"].includes(section))
            return false;
          try {
            if (
              typeof window.PlacesCommandHook?.showPlacesOrganizer ===
              "function"
            ) {
              window.PlacesCommandHook.showPlacesOrganizer(section);
            } else {
              const organizer =
                Services.wm.getMostRecentWindow("Places:Organizer");
              if (organizer && !organizer.closed) {
                organizer.PlacesOrganizer.selectLeftPaneContainerByHierarchy(
                  section,
                );
                organizer.focus();
              } else {
                window.openDialog(
                  "chrome://browser/content/places/places.xhtml",
                  "",
                  "chrome,toolbar=yes,dialog=no,resizable",
                  section,
                );
              }
            }
            return true;
          } catch (error) {
            console.warn(
              "[ZentralApps] Could not open browser Library:",
              error,
            );
            return false;
          }
        },
      };
    },
  );
})();
