# Transfer mapping: config file, readout and app JSON

For every `$` field, where its value comes from in a regulator readout and in a Wakespeed
app file. The machine-readable copy is `ws_transfer_map.json`, used by both the desktop
and browser versions. Change the JSON, then this page.

**Status:** every app-JSON entry is **inferred**. The key names line up with the guide's
field definitions, but no app export has yet been compared with the `$` file the app
writes for the same config. The readout entries follow the guide's documented layouts,
but have not yet been checked against a capture from a real unit.

## How to confirm the mapping

1. **Readout.** Capture `$RAS:@`, `$RCP:7@`, `$RCP:8@` from a unit whose config file you
   know (one you sent yourself). Import the log and compare with the file. Every
   difference is either a mapping error or a real difference on the unit.
2. **App JSON.** In the Wakespeed app, build or copy a config, then share it **both** as
   JSON and as `.txt` if the app offers both. Otherwise send it to a regulator and capture
   a readout. Import the JSON and compare with the `.txt` or readout. Pay most attention
   to the entries marked *check* below.
3. Add the real files (password removed) to `testdata/`, add a test, and change `status`
   in `ws_transfer_map.json` from `inferred` to `confirmed`.

## Special conversions

| `$` field | App JSON | Rule |
|---|---|---|
| `$CCN` AllowRBM | `CAN.CONSIDER_MASTER`, `CAN.ENABLE_VIRTUAL_BMS` | 2 if virtual BMS, else 1 if master, else 0. *Check.* |
| `$CCN` Enable-OSE, Enable-NMEA2000 | booleans | 1/0. Value 3 can't be expressed and exports as `true` with a warning. |
| `$SCA` Warmup Delay | `ENGINE_WARMUP_DURATION` + `DISABLE_FAST_RAMP` | negative delay = fast ramp off |
| `$SCA` Required Sensors | `SET_REQUIRED_SENSOR` + `REQUIRED_SENSOR_*` | bits 1 ATS, 2 BTS, 4 CURRENT, 8 RBM, 128 FAULT_OVERRIDE. `REQUIRED_SENSOR_DCDC` has no documented bit and is left out (warned). With `SET_REQUIRED_SENSOR` off, the value is 0. |
| `$SCA` Ignore Sensors | `SET_IGNORE_SENSOR` + `IGNORE_SENSOR_*` | bits 1 ATS, 2 BTS, 4 CURRENT, 8 STATOR, 16 FEATURE_IN |
| `$SCA` Amp Shunt Ratio | `AMP_SHUNT_RATIO` | on export, `SHUNT_AMPS` is recomputed from the ratio and `SHUNT_MV` |
| `$SCN` Reg Password | `DEVICE_PSWD` | never imported; exported only if the config sets one |
| `$DEP` | `dependencies.firmware` | `"2.5.2+"` <-> `AREG2.5.2` |
| `$CPx:n` | `configuration.CPE[]` element with `N` = n | only n = 7 and 8 |

## Field table

`readout` is `<status line>.<field>` from [STATUS_READOUT.md](STATUS_READOUT.md).
App paths are under `configuration.` unless they start with `components.`. For `$CPx`
rows they are keys in the `CPE[]` element.

| `$` field | Readout | App JSON | Notes |
|---|---|---|---|
| CCN Battery Instance Override | CST.IDOverride | CAN.BI_OVERRIDE | |
| CCN Device Instance | CST.Instance | CAN.DEVICE_INSTANCE | |
| CCN Device Priority | CST.Priority | CAN.DEVICE_PRIORITY | |
| CCN AllowRBM | CST.AllowRBM | CAN.CONSIDER_MASTER / ENABLE_VIRTUAL_BMS | *check* |
| CCN ShuntAtBat | CST.ShuntAtBat | CAN.SHUNT_AT_BAT | readout is current belief; export also sets SHUNT_AT_ALT |
| CCN Enable-OSE | CST.EnableOSE | CAN.ENABLE_OSE | bool |
| CCN Enable-NMEA2000 | CST.EnableNMEA2000 | CAN.ENABLE_NMEA2000 | bool |
| CCN Enable_ALT_CAN | CST.Enable_ALT_CAN | CAN.ENABLE_ALT_CAN | |
| CCN Engine ID | CST.EngineID | CAN.ENGINE_INSTANCE | |
| CCN BitRate | CST.BitRate | CAN.CAN_BIT_RATE | |
| CCN DC_Disconnected_VBat | SCV.DC_Disconnected_VBat | CAN.DC_DISCONNECT_VBAT | |
| CCN Aggregate_BMS | CST.AggregateBMS | CAN.AGGREGATE | |
| CCN Enable-DVCC | CST.EnableDVCC | CAN.ENABLE_DVCC | bool |
| CCN CAN Alternator Data Instance | CST.CANAltDataInstance | (none) | not in app files seen |
| SCA BTS2ATS | SCV.BTS2ATS | alternator.BTS_AS_2ND_ATS | bool |
| SCA Alt Target Temp | SCV.AltTempSet | alternator.ALT_TEMP_SETPOINT | |
| SCA Alt Derate (norm/small/half) | SCV.drtNORM / drtSMALL / drtHALF | alternator.ALT_AMP_DERATE_NORMAL / _SMALL_MODE / _HALF_POWER | |
| SCA PBF | SCV.PBF | alternator.ALT_PULLBACK_FACTOR | |
| SCA Alt Amp Cap | SCV.AmpLimit | alternator.ALT_AMPS_LIMIT | readout shows 1000 at start-up when undefined |
| SCA System Watts Cap | SCV.WattLimit | alternator.ALT_WATTS_LIMIT | readout shows 15000 at start-up when undefined |
| SCA Amp Shunt Ratio | SCV.ShuntRatio | alternator.AMP_SHUNT_RATIO | |
| SCA Shunt Reversed | SCV.RevAmp | alternator.REVERSED_SHUNT | bool |
| SCA Idle RPMs | SCV.IdleRPM | alternator.ALT_IDLE_RPM | |
| SCA Warmup Delay | SCV.WarmupDelay | alternator.ENGINE_WARMUP_DURATION | + DISABLE_FAST_RAMP |
| SCA Required Sensors | SCV.RequiredSensor | alternator.SET_REQUIRED_SENSOR + bits | |
| SCA Ignore Sensors | SCV.IgnoreSensor | alternator.SET_IGNORE_SENSOR + bits | |
| SCA BMS Amp Cap | SCV.BMSAmpCap | alternator.BMS_AMPS_LIMIT | |
| SCT Alt Poles | SCV.AltPoles | alternator.ALTERNATOR_POLES | |
| SCT Eng/Alt Drive Ratio | SCV.DriveRatio | alternator.ENGINE_ALT_DRIVE_RATIO | |
| SCT Tach Min Field | SCV.TachMinField | alternator.FIELD_TACH_PWM | *check* (name differs most) |
| SCT ForceTM | SST.ForcedTM | alternator.FORCED_TM | bool |
| SCT Trigger Half-Power RPM | SCV.TriggerHalfPowerRPM | alternator.HALF_POWER_RPM | |
| SCN Enable Wireless | NPC.EnableBLE | system.ENABLE_WIRELESS | Standard WS500 reports nothing |
| SCN Reg Name | NPC.Name | system.DEVICE_NAME | |
| SCN Reg Password | (never) | system.DEVICE_PSWD | |
| SCO CP_Index | SCV.CpOvr | system.CP_INDEX_OVERRIDE | |
| SCO BC_Index | SCV.BcOvr | system.BC_MULT_OVERRIDE | sign matters; `-0.00` kept |
| SCO SV_Override | SCV.SvOvr | system.SV_OVERRIDE | |
| SCO Lockout | SCV.Lockout | system.CONFIG_LOCKOUT | |
| SCO Feature-IN | SCV.FeatureIN_mod | system.FEATURE_IN_MODIFIER | |
| SCO Feature-OUT | SCV.FeatureOUT_mod | system.FEATURE_OUT_MODIFIER | |
| SCO Promiscuous Mode | SCV.PromiscuousMode | alternator.PROMISCUOUS_MOD | *check* (lives under alternator in the JSON) |
| CNG J1939MaxLoad | ENG.J1939MaxLoad | components.ENGINE.j1939MAXLOAD | *check* (components, not configuration) |
| CNG RFM_RPM, RFM1-8 | ENG.RFM_RPM, RFM1-8 | components.ENGINE.RFM_RPM, RFM1-8 | |
| CNG EGT_Setpoint | ENG.EGT_Setpoint | (none) | not in app files seen |
| CPA VBat / Exit Duration / Exit Amps | CPE.acptVBAT / acptTIME / acptEXIT | ACPT_BAT_V_SETPOINT / EXIT_ACPT_DURATION / EXIT_ACPT_AMPS | |
| CPA Reserved | CPE.res1 | (none) | always 0 |
| CPO Limit Amps / Exit Duration / Exit VBat / Exit Amps | CPE.ocAMPS / ocTIME / ocVBAT / ocAEXIT | LIMIT_OC_AMPS / EXIT_OC_DURATION / EXIT_OC_VOLTS / EXIT_OC_AMPS | |
| CPF VBat / Limit Amps / Exit Duration | CPE.floatVBAT / floatAMPS / floatTIME | FLOAT_BAT_V_SETPOINT / LIMIT_FLOAT_AMPS / EXIT_FLOAT_DURATION | |
| CPF Revert Amps / Ah / Volts / SOC | CPE.floatRESUMEA / floatRESUMEAH / floatRESUMEV / floatSOC | FLOAT_TO_BULK_AMPS / _AHS / _VOLTS / _SOC_PERCENT | |
| CPP Exit Duration / Revert VBat / Revert Ah / VBat | CPE.pfTIME / pfRESUME / pfRESUMEAH / pfVBAT | EXIT_PF_DURATION / PF_TO_BULK_VOLTS / PF_TO_BULK_AHS / PF_BAT_V_SETPOINT | *check* PF revert names say "to bulk" |
| CPE VBat / Max Amps / Exit Duration / Exit Amps | CPE.equalVBAT / equalAMPS / equalTIME / equalEXIT | EQUAL_BAT_V_SETPOINT / LIMIT_EQUAL_AMPS / EXIT_EQUAL_DURATION / EXIT_EQUAL_AMPS | |
| CPB comp / min comp temp / min, max charge temp | CPE.BatComp / CompMin / MinCharge / MaxCharge | BAT_TEMP_1C_COMP / MIN_TEMP_COMP_LIMIT / BAT_MIN_CHARGE_TEMP / BAT_MAX_CHARGE_TEMP | |
| CPB Rdc Volts / Low Temp / High Temp / Amps | CPE.RdcVolts / RdcLowTemp / RdcHighTemp / RdcAmps | BAT_LOW_RC_VOLTS / BAT_LOW_RC_TEMP / BAT_HIGH_RC_TEMP / BAT_RC_AMPS | |
| CPB Max Bat Amps / Max Bat Volts | CPE.MaxAmps / MaxBatVolts | MAX_BAT_AMPS / MAX_BAT_VOLTS | |

Charge-profile volts are assumed to be 12 V-normalised in the app JSON as in the `$` file.
One user file shows `ACPT_BAT_V_SETPOINT` 13.9 with SV_Override 1.0, so that file can't
tell. *Check* with a 24 V or 48 V app file.

## App JSON content WS500 Util does not use

`components.*` pick-list choices and notes, `configuration.DCDC.*`, `CAN.DCDC_*`,
`alternator.DERATE_MODE`, `components.alternator.derateMode` / `systemOptions`, and
`identification.release`. On import they go into the header comments or nowhere. On
export with a template they are kept unchanged.
