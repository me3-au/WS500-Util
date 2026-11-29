# Reference material

## Wakespeed documents

| Document | Where | Notes |
|---|---|---|
| Communications and Configuration Guide v2.6.1 | [`../Wakespeed-Communications-and-Configuration-Guide-v2.6.1-1.pdf`](../Wakespeed-Communications-and-Configuration-Guide-v2.6.1-1.pdf) | The source for `ws_schema.json`, the status layouts and the protocol. Text extract: [`../ws_guide.txt`](../ws_guide.txt) (use for searching; the PDF is authoritative). |
| WS500 Product Manual (10.21.24) | [wakespeed.com PDF](https://www.wakespeed.com/wp-content/uploads/WS500-Product-Manual-10.21.24-compressed.pdf); also in the WS500-OpenFW repo's `docs/` | Installation, harness pinout, DIP switches, LED codes |
| Product pages | [WS500](https://www.wakespeed.com/product/ws500-advanced-alternator-regulator/), [WS500 Pro](https://www.wakespeed.com/product/ws500-pro-bluetooth-alternator-regulator/) | |
| File Transfer Utility manual | [Manuals+](https://manuals.plus/_ws/ws500-regulator-with-the-wakespeed-file-transfer-utility-manual), [device.report](https://device.report/manual/5858226) | Both refused automated fetches (HTTP 403). Not yet read. |
| Support | support@wakespeed.com (from the guide) | RMA, firmware recovery |

Guide page anchors used most (PDF page numbers): Bluetooth and the Pro, p.5; passwords,
p.7; firmware/DFU, pp.18-19; password recovery, p.20; ASCII protocol and PuTTY, pp.21-24;
status lines, pp.25-43; command list, p.44; `$RAS`/`$RSS`/`$RCP`, pp.57-58; `$SCA`
(incl. required sensors), pp.60-66; `$SCO` (incl. lockout), pp.70-72; `$SCN`, p.74;
`$MSR`, p.88.

## The Wakespeed app

- iOS / iPadOS: [App Store](https://apps.apple.com/us/app/wakespeed/id1526101154) (developer Dragonfly Energy Corp.)
- Android: [Google Play](https://play.google.com/store/apps/details?id=com.wakespeed.wsn500), package `com.wakespeed.wsn500`
- Example app JSON files posted by users: [OGM forum thread](https://ogm-energy.com/community/ogm-user-forum/topic/162122/ws500-pro-rec-active-bms-configjson)
  (2025, app file versions 1.10.1 / 1.10.2). Used only for the key structure; not copied
  into this repo.

## Files in this repository

| Path | What |
|---|---|
| `samples/ALT_APS160v14.txt` | A config file as the Wakespeed app writes it (48 V APS alternator, Winston LYP battery, REC BMS). Password removed. |
| `testdata/readout_ALT_APS160v14.log` | **Synthetic** PuTTY-style readout matching the sample (built from the guide's layouts, not captured) |
| `testdata/readout_guide_cst.log` | The guide's own `$RSS:CST@` example |
| `testdata/app_config_ALT_APS160v14.json` | **Synthetic** app-style JSON matching the sample (structure from the forum files, values ours) |
| `testdata/golden/` | Expected outputs; the browser version's tests compare against these |

## Related repositories and folders

| Where | What |
|---|---|
| [ws500.nfbr.net](https://ws500.nfbr.net) | Browser version of this editor (same schema and transfer map) |
| [me3-au/WS500-OpenFW](https://github.com/me3-au/WS500-OpenFW) | Open firmware project. `docs/WS500_HARDWARE_SPEC.md` (MCU STM32F072RB, pin map, settings in an external 24C16 EEPROM), `docs/CLIENT_CONNECTIVITY.md`, `docs/STAGE_A_RUNSHEET.md` (safe read-only capture procedure), `tools/stage_a_capture` (automated `$RAS:`/`$RCP:n` capture), `tools/stock_config_import` |
| Upstream regulator projects | alt-Source, alt-Documentation, alt-CAD, VSR-Source (open alternator-regulator designs, for comparison) |

## Web standards referenced in the options research

- [Web Serial API](https://developer.chrome.com/docs/capabilities/serial) (Chrome/Edge desktop)
- [Chromium: Web Serial on Android](https://groups.google.com/a/chromium.org/g/blink-dev/c/HBJ-uYFvkpM)
  and [over Bluetooth on Android](https://groups.google.com/a/chromium.org/g/blink-dev/c/BqUGCcurReE)
- Web Bluetooth: Chrome desktop and Android; on iOS only through third-party browsers such as Bluefy
