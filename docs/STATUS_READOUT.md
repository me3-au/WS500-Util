# Reading the config back from a regulator

There is no "download my config file" command. What the regulator can do is print its
**status lines**, which contain the configured values in a different layout. WS500 Util's
readout import turns those lines back into a config file.

## What to send

| Command | Reply |
|---|---|
| `$RAS:@` | Every status line it knows (`DST;` `DCV;` `ENG;` `CST;` `CPE;` `NPC;` `SCV;` `SST;`), then `AOK;` |
| `$RCP:7@`, `$RCP:8@` | The **stored** custom charge profiles 7 and 8 (`CPE;` lines) |
| `$RSS:CST@` | One status line only (firmware 2.6+; `NAK;` if unknown) |

`$RAS:` only includes the charge profile that is **selected right now**, so send `$RCP:7@`
and `$RCP:8@` as well. `$RCP:n` reports what is saved, which can differ from what the
regulator is running until its next `$RBT:`.

The regulator also streams `AST;` (alternator status) and other lines every few seconds.
They are not configuration and are ignored by the import.

## Line format

Each line is the tag, then comma-separated values. The regulator puts a single space
between "sections", so you see `, ,` in the line:

```
CST;,1,0,2,70, ,1,1, ,1,0,1, ,0,0,0, ,129, ,0,0,0
```

(That example is from the guide, from older firmware: the line stops early. Newer firmware
adds DVCC fields and CAN error counts.)

The import checks those blank separator positions. If a non-blank value sits where the
guide's layout has a separator, the firmware is printing a different layout, and **every
value from that line is refused** (and the report says so). A shorter line than the v2.6.1
layout is accepted, and the missing fields are listed. A longer one is accepted, and the
extra values are ignored.

## Layouts (guide v2.6.1) and where each value goes

`_` marks a separator position. The full mapping table, including caveats, is in
[TRANSFER_MAPPING.md](TRANSFER_MAPPING.md); the machine-readable copy is
`ws_transfer_map.json`.

| Line | Fields in order | Feeds |
|---|---|---|
| `SCV;` | Lockout, BTS2ATS, RevAmp, SvOvr, BcOvr, CpOvr, _, AltTempSet, drtNORM, drtSMALL, drtHALF, PBF, _, AmpLimit, WattLimit, _, AltPoles, DriveRatio, ShuntRatio, _, IdleRPM, TachMinField, WarmupDelay, RequiredSensor, DC_Disconnected_VBat, FeatureIN_mod, TriggerHalfPowerRPM, IgnoreSensor, FeatureOUT_mod, _, BMSAmpCap, PromiscuousMode | `$SCA`, `$SCT`, `$SCO`, one `$CCN` field |
| `CST;` | BatteryID, IDOverride, Instance, Priority, _, NMEA2000, OSE, _, AllowRBM, IsRBM, ShuntAtBat, _, RBM_ID, IgnoringRBM, Enable_ALT_CAN, _, CAN_ID, _, EngineID, BitRate, AggregateBMS, CANAltDataInstance, _, EnableDVCC, DVCCActive, _, CAN_TxErr, CAN_RxErr | `$CCN` |
| `ENG;` | J1939MaxLoad, _, RFM_RPM, RFM1-RFM8, _, EGT_Setpoint | `$CNG` |
| `NPC;` | EnableBLE, Name, Password, _, DeviceID, DOM | `$SCN` (never the password) |
| `SST;` | Version, _, DerateMode, SystemOptions, _, CPIndex, BCMult, SysVolts, _, AltCap, CapRPMs, _, Ahs, Whs, _, ForcedTM, RequiredSensorFlag, _, BLEReadOnlyState | `$SCT` ForceTM; firmware version into the header |
| `CPE;` | n, acptVBAT, acptTIME, acptEXIT, res1, _, ocAMPS, ocTIME, ocVBAT, ocAEXIT, _, floatVBAT, floatAMPS, floatTIME, floatRESUMEA, floatRESUMEAH, floatRESUMEV, _, pfTIME, pfRESUME, pfRESUMEAH, _, equalVBAT, equalAMPS, equalTIME, equalEXIT, _, BatComp, CompMin, MinCharge, MaxCharge, _, RdcVolts, RdcLowTemp, RdcHighTemp, RdcAmps, _, floatSOC, _, MaxAmps, _, pfVBAT, MaxBatVolts | `$CPA:n` .. `$CPB:n` (n = 7 or 8 only) |
| `DCV;` | DC-DC converter settings | not imported yet (`$CDD` is not in the schema) |

## Safety rules in the import

- **The password is never imported.** The `$SCN` password slot is left empty, which leaves
  the regulator's password unchanged if the file is sent later.
- **A command with no values from the log is left out**, rather than written with defaults.
  Sending a line of defaults would reset those settings. For example, a log with only
  `$RCP:8@` produces only the `$CPx:8` lines.
- A field missing from an otherwise-present line gets the schema default **and a warning**.
- Values outside the schema range are kept as read and flagged.
- Profiles 1-6 are read but not imported (they can't be written back).
- When a line appears more than once with different values, the last one wins and the
  report says so. Re-read if you changed settings mid-capture.

## Known caveats

- `SCV;` AmpLimit and WattLimit report **1000** and **15000** during start-up when not
  defined. A readout showing exactly those values is flagged. Check whether the real setting
  is -1 (auto) or 0 (off).
- `CST;` ShuntAtBat is what the regulator "currently thinks". Normally that is the
  configured value.
- A Standard WS500 sends nothing for `NPC;` EnableBLE. The import uses the default 1, which
  a Standard unit ignores.
- None of this has been checked against a capture from a real unit yet. The tests use a
  synthetic log built from the guide's layouts. The first real capture should be compared
  field by field; see the open items in [TRANSFER_MAPPING.md](TRANSFER_MAPPING.md).
