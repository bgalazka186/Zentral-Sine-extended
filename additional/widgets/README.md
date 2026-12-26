# Sidebar widgets

Start at `ZentralWidgets.uc.js`. Independent sidebar widget tray shell, free-area measurement, sidebar video-player avoidance, per-widget toggles, per-widget refresh scheduling (no permanent polling), pause-when-hidden, and last-value caching.

## Sharing this area for a review

Send this folder for a change confined to sidebar widgets. Each source header explains its callers, contracts, and cleanup.

| File                  | Responsibility                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| `ZentralWidgets.css`  | New-tab-page-style widget tray and card styling in normal sidebar flex flow (zero overlay conflict). |
| `ZentralWidgets.uc.js`| Widget tray shell, free-area calculation, video-player avoidance, registry, scheduler, and cache.    |
| `settings.json`       | Settings schema and category/section metadata owned by `widgets`.                                    |

Full installation uses root `theme.json` and `preferences.json`, plus `loader/`; Sine loads `loader/Zentral.uc.js`. Per-feature `settings.json` is metadata, not an activation script.

## Design rules

- **Video-player avoidance:** `#zentral-sidebar-widgets` mounts cleanly above `#zen-media-controls-toolbar` / `#zen-sidebar-bottom-buttons` without disturbing `#zentral-video-preview` or its anchor adjacency. The tray reads `#zentral-video-preview`'s live measured height (never a fixed aspect ratio, and `0` while hidden or popped out to Big Preview) and subtracts it directly from available free height.
- **Room for tabs, folders, and Essentials:** Free height excludes top/bottom chrome, Essentials, the sidebar video player, and occupied tabs/folders height. The tray height is capped by `max_height_share` (%) minus `tabs_reserve_px` (px) and hides automatically whenever free height drops below `min_free_height` (px) or sidebar width drops below `min_sidebar_width` (px).
- **Shared sidebar space:** the tray measures other visible, in-flow children of its mount host as occupied chrome. Its calculation does not require those siblings to register with or call the Widgets module; the tray accounts for their height and yields space without owning them.
- **No permanent polling:** No `setInterval`. Each widget defines its own refresh interval and optional boundary alignment, caches its last good value, and pauses all timers whenever the window or sidebar is hidden.
- **Built-in Clock & Date widgets:**
  - **Clock** (`zen.workspace.zentral.widgets.clock.*`): new-tab-page digital clock (`auto` / `24h` / `12h`), optional seconds and time-zone label, boundary-aligned to the exact minute (or second when seconds are enabled) so it wakes up once per minute/second and zero times while hidden.
  - **Date** (`zen.workspace.zentral.widgets.date.*`): mini calendar badge + weekday/date (`long` / `short` / `iso`), optional year and ISO week number (`W#`), boundary-aligned to local midnight (wakes up once per day, and catches missed midnight transitions on resume).

## Weather location data and network privacy (OW-107 audit)

Weather is off by default. It does not read browser/device geolocation, call `navigator.geolocation`, or derive a position from the network. A location comes from the place name or coordinates that the owner enters in Zentral Settings.

When Weather is enabled, there are two HTTPS destinations:

1. **Place-name lookup:** `https://geocoding-api.open-meteo.com/v1/search`. When a saved place has a name but no valid coordinate pair, Zentral sends that name (trimmed and capped at 80 characters) with `count=1`, `language=en` and `format=json`. This happens after a relevant place-setting change or when Weather starts enabled with an unresolved saved place. It does not run as a periodic poll.
2. **Forecast:** `https://api.open-meteo.com/v1/forecast`. The request sends the selected latitude and longitude, unit options, `timezone=auto`, the requested current/daily weather fields, a seven-day forecast window, and Option A hourly / bounded 15-minute rain-timing fields. It does **not** send the saved display name.

Both requests use `fetch()` with `credentials: "omit"`, `cache: "no-store"` and `referrerPolicy: "no-referrer"`: browser cookies/HTTP credentials are not attached, the browser is asked not to use its HTTP cache, and the page referrer is suppressed. The calls do not use an API key. Open-Meteo still necessarily receives the query parameters described above and ordinary connection metadata such as the caller's IP address, request time and browser/network headers; this code cannot establish the provider's server-side retention policy. A user who enters a precise home address as the place name will disclose that text to the geocoding endpoint, so a town/city name or deliberately approximate coordinates are preferable for privacy.

Configured names and coordinates are stored in the widget's browser preferences (`zen.workspace.zentral.widgets.weather.places`, with legacy single-place preferences retained for migration). A name saved while Weather is disabled is not geocoded until the widget is enabled. Disabling Weather invalidates pending lookup results; it cannot retract a request already sent.

## Install as a standalone Sine feature

In Sine, add this folder as a mod using:

`https://github.com/bgalazka186/Zentral-Sine-extended/tree/main/additional/widgets`

Enable `sine.allow-unsafe-js` and restart Zen after the first install. Sine pulls later updates from this folder, loads the module stylesheet itself, and exposes this feature's settings in Sine preferences. When the full pack is also installed, Zentral Extended owns the feature and the standalone copy stays inactive; both use the same preference keys.

`ZentralWidgets.standalone.uc.js`, `theme.json`, `preferences.json` and `standalone.lock.json` are **generated** by `node tools/build-standalone.cjs` from `ZentralWidgets.uc.js`; edit the source and rebuild, never the generated files.

## Alternative compact version

Each widget has its own opt-in switch in the settings (`widgets.clock.compact`, `widgets.date.compact`,
`widgets.weather.compact`, all off by default). A card with its switch on gets `data-zw-compact="true"` and is drawn as
low as its content allows: no border, 1px of padding, the lowest legible type (8-9px for secondary text), and one line
wherever possible. Clock: time, seconds, am/pm, zone and badge on one line. Date: no calendar tile, the date and the
weekday side by side. Weather: icon, temperature and condition on one line, range and place on a second. The tray's own
padding and gap shrink with its cards (`data-zw-compact` on the tray is `none`, `some` or `all`). It is meant for a
sidebar down to about 150px wide.

The space rules follow the card, so a compact card is hidden only when it really does not fit: the tray's two height
floors use what the smallest enabled card needs (`LIMITS.COMPACT_NEED_PX`: clock 20, date 16, weather 30) instead of
the normal-size 48px, and the per-card planner uses each card's own need. A *minimum free height* the owner changed from
its default is never lowered. The cost is one attribute per card and one on the tray, written only when it changes; the
switches are in the layout's cheap input key and watched like the other shell prefs, with no timers or measuring.

### Compact only when space is tight

Each widget also has a second switch, **compact only when space is tight** (`*.compact_auto`, `boost.widget_compact_auto`,
`video_preview.alt_compact_auto`, all off by default). The one above still means *always compact* and wins when both are on.
With the second one on, the widget is normal when there is room and the shared arbiter (`loader/ZentralSpaceBudget.js`)
compacts it when there is not. How it decides:

- **One measurement**: the height of Zen's flexible spacer under the tabs, plus what the participants occupy now. Every
  widget sits outside the tabs host, so a widget changing mode moves the spacer by exactly its own change and the sum does
  not move: nothing flips back and forth.
- **The smallest number of compact widgets that makes the stack fit** (the tabs stay visible, with 24px kept free for
  them to grow into). The widget that saves the most goes first; a fixed rank breaks a tie (Date, Weather, Boost, Clock,
  Video). The Widgets tray's own cap (its share of the free height) is applied next, so it compacts the tray's cards before
  the tray hides any of them. If even everything compact does not fit, every auto widget is compact and the tray hides
  cards by its own priority, as before.
- **Hysteresis**: a widget is compacted at the budget and expanded again only when it would not be needed even 12px lower.
- **Open states count**: a card's size is measured as it is now (an open timer, a longer weather outlook), and moved to the
  other mode by a fixed saving per widget.
- **Cost**: nothing is installed until some widget is on auto (and it is all removed when none is): one ResizeObserver on
  the spacer and the tabs host, one `zen-workspace-switched` listener, and one coalescing timer. A run reads one rect per
  widget and writes only what changed. A circuit breaker pauses a change that does not settle. It works on its own in a
  standalone Boost or Video install, since each ships the shared file.

## Hosted stopwatch (full pack only)

With `zen.workspace.zentral.hosts.stopwatch` on (off by default, needs Real Tab IDs), the Clock's stopwatch face is drawn
by a page in its own content process. The stopwatch state stays in the Clock, and the built-in face returns whenever the
page is not ready. See `docs/HOST_SERVICE.md`. The standalone package does not include it.
