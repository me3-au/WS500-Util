# Getting a config on and off a WS500: every option

Research and plan, 2026-11-29. Covers PC, Android and iPhone for four jobs: **get the
file**, **get the config from the regulator**, **upload the file**, **send commands**.

## The plan: three ways, every user covered

Both units (Standard WS500 and WS500 Pro) are in scope.

| Way | What the user does | Status |
|---|---|---|
| **A. Guided** | Uses PuTTY or a terminal app. WS500 Util gives the exact lines to paste and turns the logged reply into a config file. | **Built** (desktop, browser, command line) |
| **B. Automated** | Clicks Connect / Read / Write in WS500 Util, which talks to the regulator over USB (Web Serial) or Bluetooth (Web Bluetooth, Pro). | **Not started, on purpose.** Writes to a live regulator need more safeguards; A and C come first. |
| **C. Via the Wakespeed app** | Moves files between WS500 Util and the app; the app does the reading and sending. | **Built:** import done; export experimental until checked against a real app file |

A and B share the same engine (readout -> config, config -> ordered send lines), which
already exists. B mostly adds the transport.

## Which way for which user (today)

| User has | PC / Mac | Android | iPhone / iPad |
|---|---|---|---|
| **Standard WS500** | A (PuTTY) | A (terminal app + OTG), or C (app over OTG) | Edit only. No data over USB on iOS, so send from a PC or Android. |
| **WS500 Pro** | A over USB | A over USB, or C (app over USB or Bluetooth) | C: share the file to the Wakespeed app, which sends it over Bluetooth |

## Full options matrix

✅ works today · 🔧 could be built · ⚠️ possible with caveats · ❌ not possible

### PC (Windows / macOS / Linux)

| Job | Options |
|---|---|
| Get the file | ✅ WS500 Util desktop or browser. ✅ Import an app JSON shared from the phone. |
| Get the config | ✅ PuTTY readout + Import. 🔧 Web Serial "Read" in the browser (Chrome/Edge). ⚠️ Pro over Bluetooth with Web Bluetooth, once the protocol is captured. |
| Upload the file | ✅ PuTTY + Send instructions. ✅ Wakespeed's Windows "Universal Configuration Utility" (formats unconfirmed). 🔧 Web Serial "Write". |
| Send commands | ✅ PuTTY. 🔧 Console in the browser. |
| Firmware | ✅ Wakespeed utility, STM32CubeProgrammer. 🔧 WebUSB + DFU. |

### Android

| Job | Options |
|---|---|
| Get the file | ✅ Browser version (open; save as a download). ✅ Wakespeed app share/import. |
| Get the config | ✅ Wakespeed app "Copy Device" (OTG or Bluetooth). ✅ Terminal app readout + Import. 🔧 Browser over OTG with a WebUSB serial polyfill. ⚠️ Chrome's native Web Serial on Android (Chrome 148) only lists wired ports on devices that expose them (Android 17). ⚠️ Pro: Web Bluetooth works in Chrome Android, once the protocol is captured. |
| Upload the file | ✅ Wakespeed app. ✅ Terminal app + Send instructions. 🔧 Browser over WebUSB / Web Bluetooth. |
| Send commands | ✅ Terminal app. |
| Firmware | ✅ Wakespeed app. |

### iPhone / iPad

| Job | Options |
|---|---|
| Get the file | ✅ Browser version (Files app). ✅ Wakespeed app share/import. |
| Get the config | ❌ USB data is blocked by iOS. ✅ **Pro:** Wakespeed app "Copy Device", share the JSON, Import. ⚠️ **Pro:** Web Bluetooth in the Bluefy browser (Safari has none) or a native wrapper, once the protocol is captured. ❌ **Standard:** only with bridge hardware. |
| Upload the file | ✅ **Pro:** Export app JSON (experimental), share to the app, send over Bluetooth. ❌ **Standard.** |
| Send commands | ⚠️ **Pro:** only via the app or a future Bluetooth console. |
| Firmware | ✅ **Pro:** Wakespeed app (OTA). |

### Bridges (iPhone + Standard WS500, or remote access)

- ESP32-S3 dongle: USB host on the regulator side, Bluetooth/Wi-Fi on the phone side.
- Raspberry Pi or Victron Cerbo (Venus OS) as a serial bridge, which also gives remote access.
- CAN terminal (J1939 DGN 17E00h) through a USB-CAN or Wi-Fi-CAN gateway. Untested.

## Next steps

1. **Validate A on real hardware.** Capture a readout from the Standard unit, import it,
   compare with the config file it was loaded from. Fix any layout differences.
2. **Validate C.** Get 2-3 real app exports (plus the `.txt` or a readout of the same
   config), confirm the inferred mappings, drop the "experimental" label.
3. **B over USB** (Web Serial on PC first) behind one transport interface: read, diff,
   confirm, write line by line with `AOK;`/`NAK;`, `$RBT:`, read back and verify.
4. **B over Bluetooth** for the Pro, after capturing the app's traffic (Android Bluetooth
   HCI snoop log) with a Pro owner's help.
