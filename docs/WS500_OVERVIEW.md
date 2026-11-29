# The WS500 regulator

The Wakespeed WS500 is a CAN-connected external alternator regulator for 12 V to 48 V
systems. The Wakespeed app and current config files carry Dragonfly Energy's name.
This page collects what matters for configuring it.

## Two models

| | WS500 ("Standard") | WS500 Pro |
|---|---|---|
| USB port (logic power + serial) | Yes | Yes |
| Bluetooth LE | No | Yes |
| CAN (RJ45, NMEA 2000 / RV-C / J1939 / OSEnergy) | Yes | Yes |
| Configure from iPhone | No (iOS blocks USB data) | Yes, over Bluetooth with the Wakespeed app |
| Configure from Android | USB OTG cable + app or terminal | USB OTG or Bluetooth |
| Configure from PC / Mac | USB + PuTTY, or Wakespeed's Windows utility | Same |
| Extras | | Bluetooth lockout level, external CAN alternator-current sensor, EGT regulation, 1 Mbit/s CAN |

The config file format and the `$` command protocol are the same for both. A few fields only
matter on the Pro (for example `$SCN` Enable Wireless, `$SCO` Lockout level 3). A Standard
WS500 ignores them.

## Ports and links

- **USB.** A USB-B socket under the lid. It shows up as a virtual serial port (USB CDC,
  which Windows 10 and later, macOS, Linux and Android handle without an extra driver;
  not yet confirmed on our own unit). Terminal speed is nominally
  115 200 baud; over USB CDC the setting is not significant. USB also powers the logic
  board, so you can configure a regulator on the bench with only a phone charger or laptop
  attached.
- **Bluetooth LE (Pro only).** Used by the Wakespeed app for monitoring, configuration and
  firmware updates. One wireless connection at a time. The protocol is not published.
- **CAN.** RJ45, daisy-chained. Carries telemetry (NMEA 2000, RV-C, OSEnergy, Victron DVCC)
  and BMS control. The guide also allows `$` request commands over the J1939 "terminal"
  message (DGN 17E00h), with replies returned on CAN. Nothing in this project uses that yet.
- **Firmware (DFU).** The STM32 microcontroller's built-in USB bootloader. Entered by a
  command, or by holding the reset button for 5 seconds. Firmware files are `.dfu`.

Reverse-engineered hardware details (MCU, pin map, external EEPROM for settings) are in the
WS500-OpenFW project's `docs/WS500_HARDWARE_SPEC.md`; see [REFERENCE.md](REFERENCE.md).

## How settings are chosen

Several settings can come from DIP switches, from CAN, or from a config override:

| Setting | DIP switches | Override in the config |
|---|---|---|
| Charge profile (CPE 1-8) | DIP 2-4 | `$SCO` CP_Index (0 = use DIPs) |
| Battery capacity multiplier | DIP 5-6 | `$SCO` BC_Index (0 = use DIPs; negative = also ignore CAN) |
| Small alternator mode | DIP 8, or a shorted ATS sensor | (derate values in `$SCA`) |
| Battery instance | DIPs | `$CCN` Battery Instance Override (0 = use DIPs) |
| System voltage (12/24/32/36/42/48 V) | auto-detected at start-up | `$SCO` SV_Override (0 = auto) |

Charge profiles 1-6 are factory profiles. Only **7 and 8** can be changed by command.
A custom profile in a config file only takes effect if the DIP switches or `$SCO`
CP_Index select it.

All charge-profile volts are stored **normalised to a 12 V battery**, and amps to a
**500 Ah battery**. The regulator scales them at run time by the system voltage and the
battery-capacity multiplier. Example: a 48 V system (multiplier 4) with `$CPA:8 14.00`
charges to 56.0 V.

## Saving and restarting

Change commands are acknowledged with `AOK;` (or `NAK;` if rejected, firmware 2.3 and up).
The guide says the changes are only **stored and used after `$RBT:`** (reboot, up to
10 seconds). Always finish a session with `$RBT:@`, then read the config back to check.

## Passwords

- `$SCN` sets the regulator name and password (up to 18 characters, no spaces, commas or `@`).
- An **empty password** in `$SCN` leaves the existing password unchanged. WS500 Util always
  writes an empty slot unless you type a new password.
- A password starting with `.` is "hidden": `NPC;` reports `****` instead of the password.
- WS500 Pro: until the password is changed from the default, Bluetooth access is
  **read-only**. Plug-n-Go installs get 10 engine-start cycles to change it, after which a
  random password is set and a password recovery is needed (physical USB access).
- The readout's `NPC;` line holds the password in clear text (unless hidden). Treat raw
  readout logs as secret. WS500 Util never copies it into a config file.

## Lockout

`$SCO` Lockout blocks later configuration changes:

| Level | Effect | How to clear |
|---|---|---|
| 0 | No lock | |
| 1 | No configuration changes | `$MSR: <password>@` - resets **everything** to factory defaults |
| 2 | Same as 1 since firmware 2.4.3; on older firmware **permanent** | Factory only (older firmware) |
| 3 | WS500 Pro, firmware 2.6.1+: no changes over Bluetooth; USB still works | As level 1 |

WS500 Util's send instructions move `$SCO` to the end and print a STOP warning whenever a
file sets a lockout.

## Firmware versions

The status line `SST;` reports the firmware as `AREGx.y.z` (for example `AREG2.6.1`).
`$DEP:` in a config file names the minimum firmware the file needs (for example
`$DEP: AREG2.2.2`). Firmware 2.6.1 is the version the v2.6.1 guide describes. A user report
on the OGM forum (2025) says early 2.6.0 Pro units had a CAN BMS problem fixed in 2.6.1.
