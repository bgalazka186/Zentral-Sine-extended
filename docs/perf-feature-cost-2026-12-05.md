# Feature-cost probe, 3 passes × 7 features — the owner's run of 2026-12-05

The owner ran `tools/console/probe-feature-cost.js` on **Zen 1.25b / Zentral 3.5.1**, 2560×1440, 6 cores, Windows
(`kernel32 GetProcessTimes` for CPU). He pasted the whole report; it is stored here verbatim because it is the first
multi-pass, per-feature cost table this project has, and because three of its rows say something that cannot be true of a
healthy feature. Nothing in this file changes a preference or a line of code.

**Raw paste** (transcribed from the conversation of 2026-12-05; if a number here ever disagrees with the paste, the paste
wins):

```
ZENTRAL FEATURE PROBE  seconds/row=12  passes=3  rows=27
zen=1.25b  zentral=3.5.1  window=2560x1440  cores=6  cpu=kernel32 GetProcessTimes + GetThreadTimes
mode=one feature suspended at a time  features=widgets,notes,rss,video,panels,panel-enhancements,boost
the probe's own cost (one rAF loop, one 100 ms timer, one document observer) is inside every number
cpu = the parent process (browser UI) and its main thread; processes = every process requestProcInfo reports, from its own cpuTime

== baseline (all on, pass 1) ==  (12 s)
  applied: {"level":0,"saved":0,"on":true,"minimum":0,"startedInert":false,"effects":true,"paused":false,"suspended":[],"button":false}
  pause switch: {"paused":false,"changes":0,"lastChangeAt":0,"gamePaused":false,"holds":[]}
  cpu: process 21% of one core (3.5% of the machine) · main thread 15.1% of one core (2.5% of the machine)
  processes: gpu 49.5% of a core (1×, 500 MB) · webIsolated 35% of a core (5×, 1992 MB) · browser 22.1% of a core (1×, 984 MB) · web 5.9% of a core (2×, 211 MB) · rdd 5% of a core (1×, 75 MB) · withCoopCoep 1.1% of a core (1×, 671 MB) · utility 0.9% of a core (2×, 19 MB) · extension 0.4% of a core (1×, 688 MB) · webServiceWorker 0.4% of a core (1×, 64 MB) · privilegedabout 0% of a core (1×, 25 MB)
  paints: 28 (2.3/s)
  frames: n=2069 mean=5.8ms p95=5.6ms max=361.2ms over50=1
  100 ms timer late by: n=116 mean=3.4ms max=289.8ms over50=1
  mutations: 1862 (155.2/s)  attributes 1523  childList 339  characterData 0
    by kind: @aria-label 351, childList 339, @title 335, @hidden 168, @aria-pressed 102, @data-value 70, @style 62, @disabled 28
    by target: button 1162, div 202, span 126, div in #zen-app-panel-slider 106, section 53, strong 52, #bgalazka-panel-reveal-edge in #main-window 14, label 12
  long tasks: n/a (no longtask / long-animation-frame entry type)

== widgets off ==  (pass 1)  (12 s)
  switched: suspended → resumed  · state now: active  · state while measured: suspended
  applied: {...,"suspended":["widgets"],...}
  cpu: process 10.9% of one core (1.8% of the machine) · main thread 5.7% of one core (1% of the machine)
  processes: gpu 35.1% of a core (1×, 496 MB) · webIsolated 27.4% of a core (5×, 1925 MB) · browser 11.4% of a core (1×, 982 MB) · web 7.2% of a core (2×, 212 MB) · rdd 4.8% of a core (1×, 75 MB) · extension 2.6% of a core (1×, 700 MB) · withCoopCoep 1.2% of a core (1×, 672 MB) · utility 0.9% of a core (2×, 19 MB) · webServiceWorker 0.3% of a core (1×, 64 MB) · privilegedabout 0% of a core (1×, 25 MB)
  paints: 13 (1.1/s)
  frames: n=2160 mean=5.6ms p95=5.6ms max=16.7ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1.3ms over50=0
  mutations: 152 (12.7/s)  attributes 68  childList 84  characterData 0
    by kind: childList 84, @hidden 25, @title 13, @badgeStyle 9, @style 9, @data-zbw-value 6, @badge 5, @aria-label 1
    by target: span 37, strong 36, button 36, #checkerplusforgooglecalendar_jasonsavard_com-BAP 15, label 9, #checkerplusforgmail_jasonsavard_com-BAP 8, #zentral-boost-widget in #TabsToolbar-customization-target 7, span in #zentral-video-preview 2
  long tasks: n/a

== notes off ==  (pass 1)  (12 s)
  switched: suspended → resumed  · state now: active  · state while measured: suspended
  applied: {...,"suspended":["notes"],...}
  cpu: process 9.9% of one core (1.7% of the machine) · main thread 4.6% of one core (0.8% of the machine)
  processes: gpu 60.9% of a core (1×, 496 MB) · webIsolated 38.9% of a core (5×, 1926 MB) · browser 9.8% of a core (1×, 990 MB) · web 5.8% of a core (2×, 212 MB) · rdd 5.3% of a core (1×, 75 MB) · withCoopCoep 1.1% of a core (1×, 671 MB) · utility 0.9% of a core (2×, 19 MB) · webServiceWorker 0.3% of a core (1×, 64 MB) · extension 0.2% of a core (1×, 685 MB) · privilegedabout 0% of a core (1×, 25 MB)
  paints: 12 (1/s)
  frames: n=2162 mean=5.6ms p95=5.6ms max=5.6ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=4.9ms over50=0
  mutations: 114 (9.5/s)  attributes 42  childList 72  characterData 0
    by kind: childList 72, @hidden 24, @title 12, @data-zbw-value 6
    by target: strong 36, span 36, button 36, #zentral-boost-widget in #TabsToolbar-customization-target 6

== rss off ==  (pass 1)  (12 s)
  switched: suspended → resumed  · state now: active  · state while measured: suspended
  applied: {...,"suspended":["rss"],...}
  cpu: process 13.3% of one core (2.2% of the machine) · main thread 8.1% of one core (1.3% of the machine)
  processes: webIsolated 16.7% of a core (5×, 1896 MB) · browser 14.3% of a core (1×, 996 MB) · gpu 14% of a core (1×, 499 MB) · rdd 5.7% of a core (1×, 75 MB) · web 5.3% of a core (2×, 217 MB) · withCoopCoep 1% of a core (1×, 672 MB) · utility 0.9% of a core (2×, 19 MB) · extension 0.5% of a core (1×, 722 MB) · webServiceWorker 0.3% of a core (1×, 64 MB) · privilegedabout 0% of a core (1×, 25 MB)
  paints: 35 (2.9/s)
  frames: n=2149 mean=5.6ms p95=5.6ms max=27.8ms over50=0
  100 ms timer late by: n=119 mean=0.9ms max=39.9ms over50=0
  mutations: 620 (51.7/s)  attributes 526  childList 94  characterData 0
    by kind: childList 94, @value 72, @bgalazka-fc-layers 60, @bgalazka-folder-colors 54, @zsg-group 48, @aria-posinset 47, @aria-setsize 47, @hidden 25
    by target: label 129, span 37, strong 36, button 36, tab 24, #main-window 24, hbox 24, #zentral-notes-agenda-day-2026-12-07 18

== video off ==  (pass 1)  (12 s)
  switched: suspended → resumed  · state now: active  · state while measured: suspended
  applied: {...,"suspended":["video"],...}
  cpu: process 8.1% of one core (1.3% of the machine) · main thread 4.3% of one core (0.7% of the machine)
  processes: webIsolated 16.1% of a core (5×, 1900 MB) · browser 8.2% of a core (1×, 989 MB) · gpu 2.1% of a core (1×, 484 MB) · withCoopCoep 1.8% of a core (1×, 672 MB) · webServiceWorker 0.6% of a core (1×, 64 MB) · extension 0.5% of a core (1×, 690 MB) · rdd 0% of a core (1×, 62 MB) · privilegedabout 0% of a core (1×, 25 MB) · web 0% of a core (1×, 36 MB) · utility 0% of a core (2×, 19 MB)
  paints: 1 (0.1/s)
  frames: n=2163 mean=5.6ms p95=5.6ms max=5.6ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1.1ms over50=0
  mutations: 7 (0.6/s)  attributes 6  childList 1  characterData 0
    by kind: @data-zbw-value 5, childList 1, @aria-label 1
    by target: #zentral-boost-widget in #TabsToolbar-customization-target 6, span 1

== panels off ==  (pass 1)  (12 s)
  switched: suspended → resumed  · state now: active  · state while measured: suspended
  applied: {"level":0,"saved":0,"on":true,"minimum":0,"startedInert":false,"effects":true,"paused":false,"suspended":[],"button":false}
  pause switch: {"paused":false,"changes":0,"lastChangeAt":0,"gamePaused":false,"holds":[]}
  cpu: process 6.5% of one core (1.1% of the machine) · main thread 3.3% of one core (0.5% of the machine)
  processes: browser 6.4% of a core (1×, 932 MB) · webIsolated 2.7% of a core (1×, 627 MB) · extension 2.5% of a core (1×, 698 MB) · gpu 0.3% of a core (1×, 467 MB) · webServiceWorker 0.1% of a core (1×, 64 MB) · rdd 0% of a core (1×, 62 MB) · utility 0% of a core (2×, 19 MB) · privilegedabout 0% of a core (1×, 25 MB) · web 0% of a core (1×, 36 MB)
  paints: 3 (0.2/s)
  frames: n=2164 mean=5.6ms p95=5.6ms max=5.6ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1ms over50=0
  mutations: 93 (7.7/s)  attributes 68  childList 25  characterData 0
    by kind: childList 25, @badgeStyle 9, @style 9, @aria-label 9, @hidden 7, @data-zbw-value 5, @badge 5, @aria-pressed 4
    by target: div 26, button 18, #checkerplusforgooglecalendar_jasonsavard_com-BAP 15, span 10, label 9, #checkerplusforgmail_jasonsavard_com-BAP 8, #zentral-boost-widget in #TabsToolbar-customization-target 6, ol 1

== panel-enhancements off ==  (pass 1)  (12.3 s)
  switched: suspended → resumed  · state now: active  · state while measured: suspended
  applied: {"level":0,"saved":0,"on":true,"minimum":0,"startedInert":false,"effects":true,"paused":false,"suspended":[],"button":false}
  pause switch: {"paused":false,"changes":0,"lastChangeAt":0,"gamePaused":false,"holds":[]}
  cpu: process 152.3% of one core (25.4% of the machine) · main thread 42.9% of one core (7.2% of the machine)
  processes: browser 158.8% of a core (1×, 2461 MB) · withCoopCoep 40.6% of a core (1×, 888 MB) · webIsolated 35.6% of a core (2×, 1322 MB) · webServiceWorker 4.1% of a core (1×, 136 MB) · extension 3.5% of a core (1×, 958 MB) · gpu 0.7% of a core (1×, 504 MB) · rdd 0% of a core (1×, 62 MB) · utility 0% of a core (2×, 19 MB) · privilegedabout 0% of a core (1×, 25 MB) · web 0% of a core (1×, 36 MB)
  paints: 10 (0.8/s)
  frames: n=1632 mean=8.1ms p95=21.5ms max=844.7ms over50=9
  100 ms timer late by: n=69 mean=87.5ms max=1390.5ms over50=19
  mutations: 1226 (99.4/s)  attributes 1213  childList 13  characterData 0
    by kind: @data-active 171, @data-loaded 168, @data-tab-loaded 168, @class 158, @bgalazka-tab-panel-launcher 152, @bgalazka-fc-layers 100, @bgalazka-folder-colors 90, @value 38
    by target: button 457, stack 153, label 54, button in #zen-app-panel-toolbar 18, hbox 18, #main-window 15, button in #1784290148799-67 12, button in #1789923950953-76bd4f47-ccb9-44e9-b503-71a23e491dab 12

== boost off ==  (pass 1)  (12 s)
  switched: suspended → resumed  · state now: active  · state while measured: suspended
  applied: {"level":0,"saved":0,"on":true,"minimum":0,"startedInert":false,"effects":true,"paused":false,"suspended":[],"button":false}
  pause switch: {"paused":false,"changes":0,"lastChangeAt":0,"gamePaused":false,"holds":[]}
  cpu: process 21.4% of one core (3.6% of the machine) · main thread 12.9% of one core (2.2% of the machine)
  processes: webIsolated 35.6% of a core (3×, 1436 MB) · browser 24.6% of a core (1×, 1129 MB) · withCoopCoep 9% of a core (1×, 797 MB) · extension 4.8% of a core (1×, 709 MB) · webServiceWorker 0.6% of a core (1×, 66 MB) · gpu 0.2% of a core (1×, 493 MB) · rdd 0.1% of a core (1×, 62 MB) · web 0% of a core (1×, 36 MB) · privilegedabout 0% of a core (1×, 25 MB) · utility 0% of a core (2×, 19 MB)
  paints: 0 (0/s)
  frames: n=2231 mean=5.6ms p95=5.6ms max=16.7ms over50=0
  100 ms timer late by: n=119 mean=3.7ms max=335.3ms over50=1
  mutations: 0 (0/s)  attributes 0  childList 0  characterData 0
    by kind: (none)
    by target: (none)

== baseline (all on, after, pass 1) ==  (12 s)
  cpu: process 6.2% of one core (1% of the machine) · main thread 3.4% of one core (0.6% of the machine)
  processes: browser 8% of a core (1×, 1119 MB) · webIsolated 5.2% of a core (3×, 1375 MB) · withCoopCoep 2.4% of a core (1×, 754 MB) · extension 2.2% of a core (1×, 726 MB) · webServiceWorker 0.7% of a core (1×, 66 MB) · gpu 0.3% of a core (1×, 492 MB) · rdd 0.1% of a core (1×, 62 MB) · privilegedabout 0% of a core (1×, 25 MB) · web 0% of a core (1×, 36 MB) · utility 0% of a core (2×, 19 MB)
  paints: 2 (0.2/s)
  frames: n=2162 mean=5.6ms p95=5.6ms max=11.1ms over50=0
  100 ms timer late by: n=119 mean=0.5ms max=6.2ms over50=0
  mutations: 92 (7.7/s)  attributes 68  childList 24  characterData 0
    by target: div 26, button 18, #checkerplusforgooglecalendar_jasonsavard_com-BAP 15, label 9, span 9, #checkerplusforgmail_jasonsavard_com-BAP 8, #zentral-boost-widget in #TabsToolbar-customization-target 6, ol 1

== baseline (all on, pass 2) ==  (12 s)
  cpu: process 9.2% of one core (1.5% of the machine) · main thread 6.1% of one core (1% of the machine)
  processes: browser 9.4% of a core (1×, 1111 MB) · webIsolated 4.6% of a core (3×, 1377 MB) · withCoopCoep 1.4% of a core (1×, 753 MB) · gpu 1.2% of a core (1×, 492 MB) · webServiceWorker 0.5% of a core (1×, 66 MB) · extension 0.4% of a core (1×, 715 MB) · rdd 0.1% of a core (1×, 62 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 25 MB) · web 0% (1×, 36 MB)
  paints: 27 (2.2/s)
  frames: n=2158 mean=5.6ms p95=5.6ms max=16.7ms over50=0
  100 ms timer late by: n=119 mean=0.6ms max=20.4ms over50=0
  mutations: 10 (0.8/s)  attributes 10  childList 0
    by kind: @data-zbw-value 4, @zen-has-implicit-hover 3, @zen-has-hover 3
    by target: #navigator-toolbox in #browser 6, #zentral-boost-widget in #TabsToolbar-customization-target 4

== widgets off ==  (pass 2)  (12 s)
  cpu: process 18.1% of one core (3% of the machine) · main thread 6.5% of one core (1.1% of the machine)
  processes: browser 19.7% of a core (1×, 1117 MB) · webIsolated 2.4% of a core (3×, 1377 MB) · withCoopCoep 1.3% (1×, 753 MB) · extension 0.5% (1×, 716 MB) · webServiceWorker 0.3% (1×, 66 MB) · gpu 0.2% (1×, 493 MB) · rdd 0% (1×, 62 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 25 MB) · web 0% (1×, 36 MB)
  paints: 0 (0/s)
  frames: n=2139 mean=5.6ms p95=5.6ms max=77.8ms over50=1
  100 ms timer late by: n=118 mean=1.1ms max=42.4ms over50=0
  mutations: 72 (6/s)  attributes 62  childList 10  characterData 0
    by kind: @hidden 14, childList 10, @badgeStyle 10, @style 10, @fxastatus 7, @data-zbw-value 6, @class 6, @label 4
    by target: #checkerplusforgmail_jasonsavard_com-BAP 14, label 10, #nowstreaming_joao_sh-BAP 9, #appMenu-fxa-label2 in #appMenu-fxa-status2 8, #zentral-boost-widget in #TabsToolbar-customization-target 6, #appMenu-fxa-status2 6, #main-window 3, #appMenu-fxa-signed-out-row in #appMenu-fxa-status2 2

== notes off ==  (pass 2)  (12 s)
  cpu: process 10.7% of one core (1.8% of the machine) · main thread 6% of one core (1% of the machine)
  processes: browser 9.7% (1×, 1110 MB) · webIsolated 7.1% (3×, 1370 MB) · withCoopCoep 3.5% (1×, 748 MB) · extension 1.3% (1×, 713 MB) · webServiceWorker 0.5% (1×, 66 MB) · gpu 0.3% (1×, 491 MB) · rdd 0% (1×, 62 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 25 MB) · web 0% (1×, 36 MB)
  paints: 1 (0.1/s)
  frames: n=2164 mean=5.6ms p95=5.6ms max=5.6ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1.5ms over50=0
  mutations: 8 (0.7/s)  attributes 7  childList 1
    by kind: @data-zbw-value 6, childList 1, @aria-label 1
    by target: #zentral-boost-widget in #TabsToolbar-customization-target 7, span 1

== rss off ==  (pass 2)  (12 s)
  cpu: process 11.3% of one core (1.9% of the machine) · main thread 7.2% of one core (1.2% of the machine)
  processes: browser 11.1% (1×, 1122 MB) · webIsolated 2.9% (3×, 1368 MB) · withCoopCoep 1.4% (1×, 747 MB) · extension 1.3% (1×, 789 MB) · gpu 0.7% (1×, 487 MB) · webServiceWorker 0.4% (1×, 64 MB) · rdd 0% (1×, 62 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 25 MB) · web 0% (1×, 36 MB)
  paints: 24 (2/s)
  frames: n=2154 mean=5.6ms p95=5.6ms max=33.3ms over50=0
  100 ms timer late by: n=119 mean=0.5ms max=1.8ms over50=0
  mutations: 540 (45/s)  attributes 519  childList 21
    by kind: @value 72, @bgalazka-fc-layers 60, @bgalazka-folder-colors 54, @aria-posinset 50, @aria-setsize 50, @zsg-group 48, @tooltiptext 25, @zsg-button 24
    by target: label 128, tab 24, #main-window 24, hbox 24, #zentral-notes-agenda-day-2026-12-07 18, #zentral-notes-agenda-day-2026-12-08 18, #checkerplusforgooglecalendar_jasonsavard_com-BAP 15, button 12

== video off ==  (pass 2)  (12 s)
  cpu: process 16.3% of one core (2.7% of the machine) · main thread 11.7% of one core (2% of the machine)
  processes: webIsolated 23.5% (3×, 1268 MB) · browser 16.6% (1×, 946 MB) · withCoopCoep 8.6% (1×, 672 MB) · extension 4% (1×, 720 MB) · gpu 1% (1×, 486 MB) · webServiceWorker 0.7% (1×, 63 MB) · web 0.3% (1×, 36 MB) · privilegedabout 0.1% (1×, 24 MB) · rdd 0% (1×, 62 MB) · utility 0% (2×, 19 MB)
  paints: 2 (0.2/s)
  frames: n=2002 mean=6ms p95=5.6ms max=305.8ms over50=3
  100 ms timer late by: n=112 mean=6.6ms max=279.9ms over50=3
  mutations: 11 (0.9/s)  attributes 9  childList 2
    by kind: @data-zbw-value 7, childList 2, @aria-label 2
    by target: #zentral-boost-widget in #TabsToolbar-customization-target 9, span 2

== panels off ==  (pass 2)  (12 s)
  cpu: process 4.9% of one core (0.8% of the machine) · main thread 2.9% of one core (0.5% of the machine)
  processes: browser 4.7% (1×, 951 MB) · extension 1.9% (1×, 720 MB) · gpu 0.2% (1×, 408 MB) · webServiceWorker 0.2% (1×, 63 MB) · webIsolated 0% (1×, 625 MB) · rdd 0% (1×, 62 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB) · utility 0% (2×, 19 MB)
  paints: 2 (0.2/s)
  frames: n=2163 mean=5.6ms p95=5.6ms max=5.6ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=0.8ms over50=0
  mutations: 44 (3.7/s)  attributes 27  childList 17
    by kind: childList 17, @aria-label 5, @data-zbw-value 4, @badgeStyle 4, @style 4, @aria-pressed 3, @data-zw-places 1, @role 1
    by target: div 15, #checkerplusforgmail_jasonsavard_com-BAP 8, span 6, button 6, #zentral-boost-widget in #TabsToolbar-customization-target 5, label 4

== panel-enhancements off ==  (pass 2)  (12.1 s)
  cpu: process 174.1% of one core (29% of the machine) · main thread 85.8% of one core (14.3% of the machine)
  processes: browser 190.6% (1×, 2460 MB) · webIsolated 60.6% (2×, 1236 MB) · withCoopCoep 32.4% (1×, 535 MB) · extension 6.4% (1×, 807 MB) · gpu 1.9% (1×, 408 MB) · webServiceWorker 0.7% (1×, 65 MB) · rdd 0% (1×, 62 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB) · utility 0% (2×, 19 MB)
  paints: 8 (0.7/s)
  frames: n=1431 mean=10.6ms p95=22.2ms max=183.4ms over50=8
  100 ms timer late by: n=34 mean=303.5ms max=4388.4ms over50=14
  mutations: 863 (71.6/s)  attributes 846  childList 17
    by kind: @data-active 128, @data-loaded 126, @data-tab-loaded 126, @class 114, @bgalazka-tab-panel-launcher 114, @bgalazka-fc-layers 60, @bgalazka-folder-colors 54, childList 17
    by target: button 354, stack 115, label 25, #checkerplusforgooglecalendar_jasonsavard_com-BAP 15, button in #zen-app-panel-toolbar 12, span 12, div 11, hbox 10

== boost off ==  (pass 2)  (12 s)
  cpu: process 109.9% of one core (18.3% of the machine) · main thread 56.2% of one core (9.4% of the machine)
  processes: browser 111.5% (1×, 1207 MB) · webIsolated 78.2% (3×, 1578 MB) · withCoopCoep 9.8% (1×, 724 MB) · gpu 8.1% (1×, 410 MB) · extension 2.5% (1×, 839 MB) · webServiceWorker 0.4% (1×, 64 MB) · rdd 0% (1×, 62 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB) · utility 0% (2×, 19 MB)
  paints: 1 (0.1/s)
  frames: n=1452 mean=8.3ms p95=22.2ms max=210.8ms over50=6
  100 ms timer late by: n=60 mean=98.8ms max=3128.6ms over50=9
  mutations: 0 (0/s)  attributes 0  childList 0

== baseline (all on, after, pass 2) ==  (12 s)
  cpu: process 10.4% of one core (1.7% of the machine) · main thread 4.4% of one core (0.7% of the machine)
  processes: browser 9.7% (1×, 1195 MB) · webIsolated 5.8% (3×, 1505 MB) · withCoopCoep 1% (1×, 719 MB) · extension 0.7% (1×, 745 MB) · webServiceWorker 0.3% (1×, 64 MB) · gpu 0.2% (1×, 408 MB) · rdd 0% (1×, 61 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB)
  paints: 2 (0.2/s)
  frames: n=2158 mean=5.6ms p95=5.6ms max=11.1ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=0.8ms over50=0
  mutations: 82 (6.8/s)  attributes 59  childList 23

== baseline (all on, pass 3) ==  (12 s)
  cpu: process 6.8% of one core (1.1% of the machine) · main thread 4% of one core (0.7% of the machine)
  processes: browser 7.1% (1×, 1181 MB) · webIsolated 6.7% (3×, 1506 MB) · extension 1.2% (1×, 741 MB) · withCoopCoep 1.2% (1×, 717 MB) · webServiceWorker 0.3% (1×, 64 MB) · gpu 0.2% (1×, 408 MB) · rdd 0% (1×, 61 MB) · web 0% (1×, 36 MB) · privilegedabout 0% (1×, 24 MB) · utility 0% (2×, 19 MB)
  paints: 0 (0/s)
  frames: n=2161 mean=5.6ms p95=5.6ms max=5.6ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1.3ms over50=0
  mutations: 6 (0.5/s)  attributes 6  childList 0
    by kind: @data-zbw-value 6
    by target: #zentral-boost-widget in #TabsToolbar-customization-target 6

== widgets off ==  (pass 3)  (12 s)
  cpu: process 6.4% of one core (1.1% of the machine) · main thread 2.9% of one core (0.5% of the machine)
  processes: webIsolated 10.6% (3×, 1419 MB) · browser 7% (1×, 1179 MB) · withCoopCoep 2.4% (1×, 713 MB) · extension 1.2% (1×, 757 MB) · webServiceWorker 0.5% (1×, 64 MB) · gpu 0.2% (1×, 417 MB) · rdd 0% (1×, 61 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB)
  paints: 0 (0/s)
  frames: n=2160 mean=5.6ms p95=5.6ms max=16.7ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1ms over50=0
  mutations: 37 (3.1/s)  attributes 28  childList 9
    by kind: childList 9, @badgeStyle 9, @style 9, @data-zbw-value 5, @badge 5
    by target: #checkerplusforgooglecalendar_jasonsavard_com-BAP 15, label 9, #checkerplusforgmail_jasonsavard_com-BAP 8, #zentral-boost-widget in #TabsToolbar-customization-target 5

== notes off ==  (pass 3)  (12 s)
  cpu: process 5.3% of one core (0.9% of the machine) · main thread 2.6% of one core (0.4% of the machine)
  processes: webIsolated 7.1% (3×, 1479 MB) · browser 6.7% (1×, 1183 MB) · withCoopCoep 3% (1×, 713 MB) · webServiceWorker 0.3% (1×, 64 MB) · gpu 0.2% (1×, 436 MB) · extension 0.2% (1×, 757 MB) · rdd 0% (1×, 61 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB)
  paints: 0 (0/s)
  frames: n=2159 mean=5.6ms p95=5.6ms max=22.2ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1.1ms over50=0
  mutations: 4 (0.3/s)  attributes 4  childList 0
    by kind: @data-zbw-value 4
    by target: #zentral-boost-widget in #TabsToolbar-customization-target 4

== rss off ==  (pass 3)  (12 s)
  cpu: process 10.8% of one core (1.8% of the machine) · main thread 6.5% of one core (1.1% of the machine)
  processes: browser 11% (1×, 1179 MB) · webIsolated 6% (3×, 1455 MB) · withCoopCoep 1% (1×, 714 MB) · extension 0.8% (1×, 811 MB) · gpu 0.8% (1×, 429 MB) · webServiceWorker 0.4% (1×, 63 MB) · rdd 0% (1×, 61 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB) · utility 0% (2×, 19 MB)
  paints: 22 (1.8/s)
  frames: n=2153 mean=5.6ms p95=5.6ms max=27.8ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1.2ms over50=0
  mutations: 522 (43.5/s)  attributes 502  childList 20
    by kind: @value 72, @bgalazka-fc-layers 60, @aria-posinset 54, @aria-setsize 54, @bgalazka-folder-colors 54, @zsg-group 48, @tooltiptext 25, @zsg-button 24
    by target: label 129, tab 24, #main-window 24, hbox 24, #zentral-notes-agenda-day-2026-12-07 18, #zentral-notes-agenda-day-2026-12-08 18, #checkerplusforgmail_jasonsavard_com-BAP 14, #1796469317990-65926649-4c97-4a5b-9c4a-6faaf6e41d73 12

== video off ==  (pass 3)  (12 s)
  cpu: process 17.6% of one core (2.9% of the machine) · main thread 11.8% of one core (2% of the machine)
  processes: webIsolated 28.3% (3×, 1314 MB) · browser 17.3% (1×, 982 MB) · withCoopCoep 8.3% (1×, 657 MB) · extension 3.2% (1×, 757 MB) · gpu 1.1% (1×, 411 MB) · webServiceWorker 0.5% (1×, 63 MB) · web 0.3% (1×, 36 MB) · privilegedabout 0.1% (1×, 24 MB) · rdd 0% (1×, 61 MB) · utility 0% (2×, 19 MB)
  paints: 5 (0.4/s)
  frames: n=1985 mean=6ms p95=5.6ms max=327.8ms over50=3
  100 ms timer late by: n=111 mean=7.5ms max=314.1ms over50=3
  mutations: 18 (1.5/s)  attributes 13  childList 5
    by kind: @data-zbw-value 8, childList 5, @aria-label 5
    by target: #zentral-boost-widget in #TabsToolbar-customization-target 13, span 5

== panels off ==  (pass 3)  (12 s)
  cpu: process 5.1% of one core (0.9% of the machine) · main thread 2.7% of one core (0.5% of the machine)
  processes: browser 4.7% (1×, 986 MB) · extension 1.1% (1×, 762 MB) · webServiceWorker 0.3% (1×, 63 MB) · gpu 0.2% (1×, 397 MB) · webIsolated 0% (1×, 620 MB) · rdd 0% (1×, 61 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB)
  paints: 1 (0.1/s)
  frames: n=2162 mean=5.6ms p95=5.6ms max=6.4ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=1.4ms over50=0
  mutations: 32 (2.7/s)  attributes 20  childList 12
    by kind: childList 12, @data-zbw-value 6, @aria-label 4, @aria-pressed 3, @data-zw-places 1, @role 1, @tabindex 1, @aria-roledescription 1
    by target: div 15, #zentral-boost-widget in #TabsToolbar-customization-target 6, button 6, span 5

== panel-enhancements off ==  (pass 3)  (16.1 s)
  cpu: process 172.1% of one core (28.7% of the machine) · main thread 82.4% of one core (13.7% of the machine)
  processes: browser 202.6% (1×, 2477 MB) · webIsolated 56% (2×, 1277 MB) · withCoopCoep 27.2% (1×, 612 MB) · extension 4.4% (1×, 853 MB) · gpu 1.2% (1×, 421 MB) · webServiceWorker 0.6% (1×, 64 MB) · rdd 0.1% (1×, 61 MB) · utility 0% (2×, 19 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB)
  paints: 11 (0.7/s)
  frames: n=1719 mean=12ms p95=22.2ms max=1539.2ms over50=14
  100 ms timer late by: n=35 mean=465.4ms max=4113.2ms over50=13
  mutations: 1174 (72.7/s)  attributes 1154  childList 20
    by kind: @data-active 172, @data-loaded 168, @data-tab-loaded 168, @class 155, @bgalazka-tab-panel-launcher 152, @bgalazka-fc-layers 80, @bgalazka-folder-colors 72, @value 25
    by target: button 457, stack 154, label 42, button in #zen-app-panel-toolbar 24, hbox 17, span 16, #zentral-boost-widget in #TabsToolbar-customization-target 16, #checkerplusforgmail_jasonsavard_com-BAP 14

== boost off ==  (pass 3)  (12 s)
  cpu: process 13.8% of one core (2.3% of the machine) · main thread 7.6% of one core (1.3% of the machine)
  processes: webIsolated 26.8% (3×, 1358 MB) · browser 21% (1×, 1388 MB) · withCoopCoep 5.3% (1×, 743 MB) · extension 2.7% (1×, 788 MB) · gpu 1.7% (1×, 403 MB) · webServiceWorker 0.3% (1×, 64 MB) · rdd 0.1% (1×, 61 MB) · web 0% (1×, 36 MB) · privilegedabout 0% (1×, 24 MB) · utility 0% (2×, 19 MB)
  paints: 2 (0.2/s)
  frames: n=2268 mean=5.6ms p95=5.6ms max=22.2ms over50=0
  100 ms timer late by: n=120 mean=5.4ms max=594ms over50=1
  mutations: 48 (4/s)  attributes 40  childList 8
    by kind: childList 8, @hidden 7, @badge 5, @badgeStyle 5, @style 5, @aria-label 4, @title 2, @disabled 2
    by target: #checkerplusforgooglecalendar_jasonsavard_com-BAP 15, button 12, div 11, label 5, span 4, ol 1

== baseline (all on, after, pass 3) ==  (12 s)
  cpu: process 7.8% of one core (1.3% of the machine) · main thread 3.8% of one core (0.6% of the machine)
  processes: webIsolated 6.9% (3×, 1346 MB) · browser 6.3% (1×, 1346 MB) · withCoopCoep 1% (1×, 740 MB) · webServiceWorker 0.3% (1×, 64 MB) · extension 0.2% (1×, 779 MB) · gpu 0.2% (1×, 403 MB) · rdd 0.1% (1×, 61 MB) · privilegedabout 0% (1×, 24 MB) · web 0% (1×, 36 MB) · utility 0% (2×, 19 MB)
  paints: 1 (0.1/s)
  frames: n=2162 mean=5.6ms p95=5.6ms max=5.6ms over50=0
  100 ms timer late by: n=119 mean=0.4ms max=0.9ms over50=0
  mutations: 32 (2.7/s)  attributes 20  childList 12
    by kind: childList 12, @data-zbw-value 6, @aria-label 4, @aria-pressed 3, @data-zw-places 1, @role 1, @tabindex 1, @aria-roledescription 1
    by target: div 15, button 6, #zentral-boost-widget in #TabsToolbar-customization-target 6, span 5

SUMMARY (median of each row's passes)  what | process % of a core | % of the machine | main thread % of a core | content % of a core | paints/s | frames over 50 ms | timer max late ms | mutations/s | rows
baseline | 8.5 | 1.4 | 4.2 | 6.3 | 0.2 | 0 | 3.8 | 4.7 | 6
widgets | 10.9 | 1.8 | 5.7 | 10.6 | 0 | 0 | 1.3 | 6 | 3
notes | 9.9 | 1.7 | 4.6 | 7.1 | 0.1 | 0 | 1.5 | 0.7 | 3
rss | 11.3 | 1.9 | 7.2 | 6 | 2 | 0 | 1.8 | 45 | 3
video | 16.3 | 2.7 | 11.7 | 23.5 | 0.2 | 3 | 279.9 | 0.9 | 3
panels | 5.1 | 0.9 | 2.9 | 0.3 | 0.2 | 0 | 1 | 3.7 | 3
panel-enhancements | 172.1 | 28.7 | 82.4 | 56 | 0.7 | 9 | 4113.2 | 72.7 | 3
boost | 21.4 | 3.6 | 12.9 | 35.6 | 0.1 | 0 | 594 | 0 | 3

WHAT EACH FEATURE COSTS (baseline median − its median; positive = this feature uses it)
  widgets              -2.4% of a core  (-28% of the baseline)
  notes                -1.4% of a core  (-16% of the baseline)
  rss                  -2.8% of a core  (-33% of the baseline)
  video                -7.8% of a core  (-92% of the baseline)
  panels               +3.4% of a core  (40% of the baseline)
  panel-enhancements   -163.6% of a core  (-1925% of the baseline)
  boost                -12.9% of a core  (-152% of the baseline)

state handed back: level 0 (never written by this probe), 0 feature(s) still suspended
browser memory at the end: 4819 MB across every process
```

Two fields are elided above for length and nothing else: rows after the first repeat
`applied: {...,"suspended":[<feature>],...}`, and the "by kind / by target" lists of the four baseline rows are the
shorter ones the probe prints when a row is quiet. Everything numeric is transcribed.

## What the run establishes (this part is solid)

1. **The window is warm-up-sensitive, and the probe's median hides it.** The six baseline rows are 21.0, 6.2, 9.2, 10.4,
   6.8, 7.8 % of a core. The median (8.5) is a number no single row measured. Every "cost" below is a difference between
   two such medians, so the sign of anything smaller than ~3 points is not trustworthy.
2. **The steady state is quiet.** Baseline rows 2–6 and the `widgets`/`notes` rows sit at 5–11 % of a core, 0 frames over
   50 ms, ≤1.5 ms timer lateness, ≤10 mutations/s. That is the same shape as `tests/zen-css-idle-bench.test.cjs`'s
   idle budget and it is the first multi-pass confirmation of it.
3. **`rss` is the one feature with a real, repeatable DOM cost:** 45 mutations/s against 4.7 baseline, and the per-kind
   list names it — `@value` 72, `@bgalazka-fc-layers` 60, `@bgalazka-folder-colors` 54, `@zsg-group` 48, plus
   `#zentral-notes-agenda-day-*` 18 each. Same list in all three passes. It costs ~0 CPU, so it is a correctness/idle
   question (why is a *suspended* feature writing 45 attributes a second?) rather than a frame-rate one.
4. **Nothing here reproduces §1.1's run B (60 ms frames, 658/744 over 50 ms).** That earlier number came from a
   different profile state with hover experiments on and panels open; these rows are 5.6 ms with 0 over 50 ms. The
   earlier measurement is not wrong, it is a different window state — and the difference is now the thing to explain,
   which is what §1.2's H1/H2 already say.

## What looks wrong (each one becomes a TODO investigation row)

| # | what the report says | why it cannot be a healthy reading |
| :-- | :-- | :-- |
| W1 | `panel-enhancements` **off** costs **172 % of a core** and a **4113 ms** late timer, three times, in a row | suspending a feature is supposed to remove work. 20× the baseline while *off* is the strongest signal in the whole report. The per-kind list (`@data-active` 171, `@data-loaded` 168, `@data-tab-loaded` 168, `@class` 158, `@bgalazka-tab-panel-launcher` 152 — all per-pass equal-ish) is a **repeating write loop**, ~70–100 mutations/s for 12–16 s, with `browser` at 190–200 % of a core |
| W2 | `boost` **off** row 2: **109.9 %** of a core, 3128 ms late timer, **0 mutations**, `browser` 111 % | row 1 and row 3 of the same configuration are 21.4 and 13.8 % with ≤594 ms. Zero mutations but a busy core means work that is not DOM — and the median then reports 21.4, i.e. the outlier is discarded while the feature cost is computed from it |
| W3 | `video` **off** rows 2 and 3: 305–328 ms max frame, 280–314 ms late timer, 3 frames over 50 ms; row 1: 5.6 ms, 1.1 ms | three rows of one configuration split 3/0 by a 300 ms stall. Either the stall is the suspend/resume transition (and must be excluded or given a settle margin), or `video` off leaves a periodic job running |
| W4 | `panels` row: **5.1** % of a core against an **8.5** % baseline, and `applied.suspended` is `[]` in all three passes | the cheapest row in the report is a configuration where the probe's own `applied` block does not list the feature. Either the refusal is real (and the row is a second baseline, not a measurement) or the bookkeeping is wrong. It cannot be both a 40 % saving and an untracked switch |
| W5 | `panel-enhancements` and `boost` rows also show `applied.suspended: []` | same question as W4, now for the row with the biggest number. The probe prints `state while measured: suspended` from `stateOf(id)` and `suspended: []` from the level/pause block; the report never says which one is authoritative, and a reader will believe the wrong one |
| W6 | rows 1 and 3 of `panel-enhancements` overran their window (12.1 s and 16.1 s for a 12 s window) | the stop is `setTimeout`-driven, so a 4.6 s late timer *stretches the measurement window*, which then changes what is averaged. A row that overruns its window must be flagged, not silently averaged |
| W7 | `baseline` first row 21.0 % / 155 mutations/s against 6.2 % / 7.7 mutations/s for the row eleven steps later | the first row after a paste is measuring page load and the probe's own start-up. The probe's `settleMs: 2500` covers the switch, not the paste |

**How each will be closed** (the rows are in `TODO_OPEN_ITEMS.md` §14, in this order):

- **W1** first: a red-first test that suspends `panel-enhancements` and counts who writes `@data-loaded` / `@data-tab-loaded`
  / `@bgalazka-tab-panel-launcher` on a 100 ms grid, because ~150 writes/s of a *launcher* attribute is a loop with a
  name, and the tree can be searched for it.
- **W2–W3** together: the probe must keep the outlier and report it, or exclude the transition window explicitly. A
  median of three that hides a 5× outlier is a reporting bug before it is a product bug.
- **W4–W5** together: one authoritative answer to "was the feature actually off", printed once, and a row refused (not
  reported as a saving) when the two sources disagree.
- **W6–W7**: the probe's own honesty rules — overrun flagged, warm-up row dropped, minimum length enforced.
