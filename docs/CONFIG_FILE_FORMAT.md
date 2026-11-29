# The config file

A WS500 config file is plain text: a list of the same `$` commands you would type into a
terminal, plus comment lines. The Wakespeed app and Wakespeed's published configs use this
format (`.txt`, often inside a `.zip`), and so does WS500 Util.

## Lines

| Line starts with | Meaning |
|---|---|
| `#` | Comment. The Wakespeed app writes a header block here (config name, battery, alternator, BMS, notes, a Dragonfly Energy notice). |
| `.` | Sentinel / separator line. Kept as-is. |
| `$XXX:` | A system command, for example `$SCA: 0,110,0.23,...,0@` |
| `$CPx:n` | A charge-profile command for profile `n` (7 or 8), for example `$CPA:8 14.0,30,0,0@` |
| blank | Kept as-is |

Command rules (from the guide):

- `$`, three capital letters, `:`, then comma-separated values.
- Ends with CR, CR/LF or `@`. Files use `@` so a line works even in a terminal that sends
  the wrong line ending.
- **At most 70 characters** including the line ending.
- A whole line must arrive within 60 seconds.
- Values beyond what the firmware knows are ignored, which the guide warns can give
  unexpected behaviour; `$DEP:` guards against that. WS500 Util writes every field the
  schema knows.

WS500 Util keeps every byte of an unedited line, comment and blank line, and keeps CRLF
line endings, so a round trip through the editor changes only what you edit.

## The commands

`ws_schema.json` holds every field with its range, default and description. This is the
summary.

| Command | What it sets | Fields |
|---|---|---|
| `$SCA:` | Alternator and system | BTS2ATS, alt target temp, three derate factors, PBF, alt amp cap, system watts cap, shunt ratio, shunt reversed, idle RPM, warm-up delay, required sensors (bits), ignore sensors (bits), BMS amp cap |
| `$SCT:` | Tachometer | alternator poles, engine/alternator drive ratio, tach min field, force tach mode, half-power RPM |
| `$SCO:` | Overrides | CP_Index, BC_Index, SV_Override, Lockout, Feature-IN, Feature-OUT, promiscuous mode |
| `$SCN:` | Name and password | enable wireless (Pro), name, password |
| `$CCN:` | CAN | battery instance override, device instance, priority, allow RBM, shunt at battery, OSE, NMEA 2000, ALT_CAN protocol, engine ID, bit rate, DC-disconnect volts, aggregate BMS, DVCC, CAN alternator data instance |
| `$CNG:` | Engine | J1939 max load, RFM_RPM, RFM1-8 field modifiers, EGT set point (Pro) |
| `$DEP:` | Dependency | minimum firmware, for example `AREG2.2.2` (firmware 2.4.2+ checks it) |
| `$CPA:n` | Profile n: ACCEPT (bulk/absorb) | volts, exit duration, exit amps, reserved |
| `$CPO:n` | Profile n: OVERCHARGE | limit amps, exit duration, exit volts, exit amps |
| `$CPF:n` | Profile n: FLOAT | volts, limit amps, exit duration, revert amps / Ah / volts / SOC |
| `$CPP:n` | Profile n: POST-FLOAT | exit duration, revert volts, revert Ah, volts |
| `$CPE:n` | Profile n: EQUALIZE | volts, max amps, exit duration, exit amps |
| `$CPB:n` | Profile n: BATTERY | temp compensation, min comp temp, min/max charge temp, reduced-charge volts/temps/amps, max battery amps, max battery volts |

Commands WS500 Util does not edit yet: `$CDD:` (DC-DC converter), and the action commands
below. Unknown command lines are kept and shown under "Other".

### Action commands (not config)

These are typed in a terminal session, not stored in config files.

| Command | Does |
|---|---|
| `$RAS:` | Print every status line, then `AOK;` |
| `$RSS:XXX` | Print one status line (firmware 2.6+) |
| `$RCP:n` | Print the **stored** charge profile n (1-8); `$RCP:0` prints the selected one |
| `$RLF:` | Print the last fault |
| `$RBT:` | Reboot: store and apply changes |
| `$SCR:` / `$CCR:` / `$CPR:n` | Restore system / CAN / profile n to defaults |
| `$MSR: <password>` | Master reset to factory defaults (also clears lockout 1 and 3) |
| `$EDB:` | Enable debug strings |
| `$FRM:` | Force regulator mode |

## Scaling

- Charge-profile volts are for a 12 V battery. Display value = file value x system multiplier
  (`$SCO` SV_Override, or auto-detected). WS500 Util shows both.
- Charge-profile amps are for a 500 Ah battery and are scaled by the battery-capacity
  multiplier at run time. WS500 Util shows them in file units.
- `$SCA` Amp Shunt Ratio is shunt amps divided by shunt volts: 250 A / 75 mV is 3333,
  500 A / 50 mV is 10000. The app file also stores the amps and millivolts separately.
- A negative `$SCA` Warmup Delay turns off fast ramping (firmware 2.4.1+).
- Required Sensors bits: 1 alt temp, 2 battery temp, 4 battery current, 8 CAN RBM,
  +128 forces a FAULT instead of the default fallback.

## Sending a file to a regulator

Rules WS500 Util's "Send" instructions follow:

1. Send `$DEP:` first, so old firmware rejects a file it can't run.
2. Send each line on its own and wait for `AOK;`. Stop on `NAK;` or silence.
3. Only profiles 7 and 8 can be written.
4. If the file sets a lockout, send `$SCO:` last (and think twice).
5. Finish with `$RBT:@`, then read the config back and compare.

See [PUTTY_GUIDE.md](PUTTY_GUIDE.md) for the step-by-step.
