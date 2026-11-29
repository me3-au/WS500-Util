# The Wakespeed app

The official app is called **Wakespeed** (subtitle "Configuration Utility"), published by
Dragonfly Energy for iOS / iPadOS and Android. iOS version 1.12.0 was current in 2026.
Release 1.11.0 (Nov 2025) works with firmware 2.6.1; 1.10 added WS500 Pro Bluetooth;
1.9 matched firmware 2.5.2.

Sources: the App Store and Google Play listings, the guide (pages 3-24), and one user
post on the OGM forum. Links are in [REFERENCE.md](REFERENCE.md).

## What it does

- **Build a config** from pick-lists: alternator, battery, BMS, DC-DC converter. **Expert
  Mode** opens the raw charge-profile and advanced settings.
- **Save, share and import** configs. Sharing uses the phone's share sheet (email,
  messages, files). It can import configs others have shared.
- **Connect to a regulator:**
  - WS500 Pro: Bluetooth on iPhone and Android ("Bluetooth Scan" on the Device screen;
    "Identify" flashes the unit's LED).
  - Any WS500: USB OTG cable from **Android only**. iOS does not allow USB data to
    non-certified accessories, so an iPhone can only power a regulator over USB.
- **Copy Device** (three-dots menu on the Configure screen) reads the regulator's current
  config into the app. This is the app's "read back". It also reveals the device password
  on the System tab, which is how the guide's password recovery works.
- **Configure Device** (three-dots menu) sends the config to the regulator.
- **Monitor** live values, capture and share **logs**, view faults.
- **Firmware update**: the app downloads firmware from the cloud and puts the regulator in
  DFU mode (USB) or OTA (Bluetooth). Recovery of an erased unit needs Android + OTG and
  Expert Mode.
- **Raw ASCII view**: press and hold "Next" at the bottom of the Configure screens.
- **Internet Gateway** (1.11+): remote access through a gateway device. Not documented further.

## The configuration file (JSON)

The app's shared configs are JSON, "transportable configuration files", plain text and
not encrypted. The summary carries a Dragonfly Energy usage notice. The structure below
comes from two user-posted files (app file versions 1.10.1 and 1.10.2, posted in 2025).
Both have identical keys, including a misspelt `engingDrivePully`.

```text
summary, version, installerNotes
identification   id ("WS500" / "WS500-PRO"), name, creator, date ("Mar 04, 2025"),
                 release, expert
dependencies     product [WS500, APS500, OEM500, WS3000r], firmware ["2.5.2+"]
components
  alternator     brand, model, altTach, calTach, altDrivePully, engingDrivePully,
                 autoTachMode, usePBF, useSmallAltMode, adjustFD, notes, derateMode,
                 systemOptions
  battery        brand, model, CPEid ("CPE#8 LiFeP04"), batteryCount, batteryAh, notes
  BMS            brand, model, notes
  ENGINE, OEM    j1939MAXLOAD, RFM_RPM, RFM1..RFM8
  DCDC           brand, model, mode, notes
configuration
  alternator     ALT_TEMP_SETPOINT, ALT_AMP_DERATE_NORMAL / _SMALL_MODE / _HALF_POWER,
                 ALT_PULLBACK_FACTOR, ALT_AMPS_LIMIT, ALT_WATTS_LIMIT, AMP_SHUNT_RATIO,
                 SHUNT_AMPS, SHUNT_MV, REVERSED_SHUNT, BTS_AS_2ND_ATS, ALT_IDLE_RPM,
                 ENGINE_WARMUP_DURATION, SET_REQUIRED_SENSOR, REQUIRED_SENSOR_{ATS, BTS,
                 CURRENT, RBM, DCDC, FAULT_OVERRIDE}, SET_IGNORE_SENSOR, IGNORE_SENSOR_{ATS,
                 BTS, CURRENT, STATOR, FEATURE_IN}, ALTERNATOR_POLES, ENGINE_ALT_DRIVE_RATIO,
                 FIELD_TACH_PWM, FORCED_TM, HALF_POWER_RPM, BMS_AMPS_LIMIT, PROMISCUOUS_MOD,
                 DISABLE_FAST_RAMP, DERATE_MODE
  system         CP_INDEX_OVERRIDE, BC_MULT_OVERRIDE, SV_OVERRIDE, CONFIG_LOCKOUT,
                 FEATURE_IN_MODIFIER, FEATURE_OUT_MODIFIER, ENABLE_WIRELESS, DEVICE_NAME,
                 DEVICE_PSWD
  CAN            BI_OVERRIDE, DEVICE_INSTANCE, DEVICE_PRIORITY, CONSIDER_MASTER,
                 ENABLE_VIRTUAL_BMS, SHUNT_AT_BAT, SHUNT_AT_ALT, DCDC_MODE,
                 DCDC_ASSIST_VOLTS, DCDC_CURRENT_LIMIT, ENABLE_OSE, ENABLE_NMEA2000,
                 ENABLE_ALT_CAN, ENGINE_INSTANCE, CAN_BIT_RATE, DC_DISCONNECT_VBAT,
                 AGGREGATE, ENABLE_DVCC
  DCDC           SET_POINT_VOLTS, REFRESH_VOLTS / _HOLD / _DAYS, HALF_POWER_SET_POINT_VOLTS,
                 ASSIST_AMPS_LIMIT, AUG_AMPS_LIMIT, AUG_VOLTS_LIMIT, AUG_SOC_LIMIT,
                 HALF_POWER_SPV_ENABLE, CO_CHARGE_AMPS_LIMIT_ENABLE,
                 FEATURE_IN_TO_IGNITION_ENABLE
  CPE []         N, ID, DESCRIPTION, ACPT_BAT_V_SETPOINT, EXIT_ACPT_DURATION,
                 EXIT_ACPT_AMPS, LIMIT_OC_AMPS, EXIT_OC_VOLTS, EXIT_OC_AMPS,
                 EXIT_OC_DURATION, FLOAT_BAT_V_SETPOINT, LIMIT_FLOAT_AMPS,
                 EXIT_FLOAT_DURATION, FLOAT_TO_BULK_{AMPS, AHS, VOLTS, SOC_PERCENT},
                 EXIT_PF_DURATION, PF_TO_BULK_VOLTS, PF_TO_BULK_AHS, PF_BAT_V_SETPOINT,
                 EQUAL_BAT_V_SETPOINT, LIMIT_EQUAL_AMPS, EXIT_EQUAL_DURATION,
                 EXIT_EQUAL_AMPS, BAT_TEMP_1C_COMP, MIN_TEMP_COMP_LIMIT,
                 BAT_MIN_CHARGE_TEMP, BAT_MAX_CHARGE_TEMP, BAT_LOW_RC_VOLTS,
                 BAT_LOW_RC_TEMP, BAT_HIGH_RC_TEMP, BAT_RC_AMPS, MAX_BAT_AMPS,
                 MAX_BAT_VOLTS, NOTES
```

Points to note:

- The JSON holds **named settings**, not `$` lines. The app turns them into `$` commands
  when it sends to a regulator. Its `.txt` exports (like `samples/ALT_APS160v14.txt`) are
  those commands, with the summary as a `#` header.
- Booleans stand in for some multi-value settings (`ENABLE_OSE`, `ENABLE_NMEA2000`), and
  `CONSIDER_MASTER` + `ENABLE_VIRTUAL_BMS` stand in for `$CCN` AllowRBM 0/1/2.
- Required/Ignore Sensors are separate booleans, plus a `SET_*` master switch.
- The warm-up delay is a positive number plus `DISABLE_FAST_RAMP`; the `$SCA` field
  encodes the same thing as a negative delay.
- `DEVICE_PSWD` holds the password in clear text. Treat shared app files as secret.
- The DC-DC section has no counterpart in WS500 Util yet (`$CDD`).
- Engine settings live under `components.ENGINE` (and a copy under `OEM`), not under
  `configuration`.

## Working with WS500 Util

- **Import > Wakespeed app file** converts an app JSON into a config file and lists where
  every value came from. The password is not copied. Settings without a `$` field (DC-DC,
  pick-list choices, notes) go into the header comments or the report.
- **Send > Export Wakespeed app file** writes an app JSON. If the config came from an app
  file, that file is the starting point, so everything WS500 Util doesn't manage is kept.
  Otherwise you can pick an app file to start from, or build a new one.
- Export is **experimental**. The mapping has only been checked against the key names and
  the guide, not against a file the app itself produced for a known config. Until it is,
  open an exported file in the app and check every value before sending it.

## Unknowns

- How the app validates an imported file (does it check `creator`, `version`, `id`?).
- The Bluetooth GATT service and message format. The guide says Bluetooth offers "all
  the actions available via USB", which suggests the same ASCII protocol over a BLE
  serial-style link, but that is not confirmed.
- Whether the Windows "Universal Configuration Utility" (also called the File Transfer
  Utility or Universal Transfer Tool) accepts the JSON, the `.txt`, or both, and whether it
  can read a config back. Its manual pages could not be fetched (HTTP 403); see
  [REFERENCE.md](REFERENCE.md).
- What the "Internet Gateway" device is.
