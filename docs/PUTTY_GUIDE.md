# Reading and sending a config with PuTTY (or a terminal app)

This works for **both** the Standard WS500 and the WS500 Pro, from a PC, a Mac or an
Android phone. It does not work from an iPhone or iPad (iOS blocks USB data). WS500 Util
prints the same steps, filled in for your file: **Help > How to read the config** and
**Send > Instructions for PuTTY** (browser: **Import > How to read a regulator** and
**Send > PuTTY instructions**).

## What you need

- A USB cable to the regulator's USB-B port (under the lid). USB powers the logic, so a
  regulator on the bench needs nothing else.
- PC: [PuTTY](https://www.putty.org) (Windows, also Linux). Mac: PuTTY via Homebrew/MacPorts,
  `screen /dev/tty.usbmodem* 115200`, or a GUI terminal such as CoolTerm.
- Android: a serial terminal app, for example "Serial USB Terminal", plus a USB OTG adapter.

## One-time PuTTY setup

1. **Find the port.** Windows: Device Manager > Ports (COM & LPT). Plug the regulator in
   and see which COM number appears.
2. **Session > Logging:** choose *Printable output* and give a file name such as
   `ws500-readout-&Y&M&D-&T.log` (PuTTY fills in date and time).
3. **Connection > Serial:** serial line = your COM port, speed = 115200.
4. **Terminal:** Local echo = *Force on*, Local line editing = *Force on*. With local line
   editing on, PuTTY sends the whole line when you press Enter.
5. **Session:** connection type *Serial*. Save the session (for example "WS500") so next
   time it's one double-click.

Android terminal app: baud 115200, newline CR+LF, local echo on, logging/save-to-file on.

## Reading the config

Type each line, press Enter, and wait for the reply before the next:

```
$RAS:@
$RCP:7@
$RCP:8@
```

These only read. `$RAS:` ends with `AOK;`. Close PuTTY. The log now holds the status lines.
In WS500 Util, **Import > Regulator readout** and pick the log. Check the report, then
save the result as a config file. Keep the raw log private (it can contain the password).

## Sending a config

Use **Send > Instructions for PuTTY** in WS500 Util. It lists the exact lines, in the right
order, with warnings for your file. The short version:

1. Engine off. Read and save the current config first.
2. Paste one line at a time (in PuTTY: copy the line, **right-click** in the window to paste,
   press Enter). Wait for `AOK;` after each.
3. On `NAK;` or no reply: **stop**. Don't send `$RBT:@`.
4. After the last line, send `$RBT:@`. The regulator restarts and applies the changes.
5. Read the config back and import it to compare.

## Troubleshooting

| Symptom | Likely cause / what to try |
|---|---|
| No COM port appears | Try another cable (some are power-only) or USB port. Check the regulator's LED is on. |
| Port opens but nothing prints | The regulator may be busy or in DFU mode (LED off after a 5 s reset press). Power-cycle. Check you picked the right COM port. |
| Typed text doesn't show | Local echo is off. |
| Commands ignored | Missing line ending. End each line with `@`. |
| `NAK;` on a change command | Wrong number or format of values, a value out of range, profile not 7/8, or the unit is locked (`$SCO` Lockout). |
| `NAK;` on everything | Lockout. `$MSR: <password>@` clears levels 1 and 3, but it **resets everything to factory defaults**. |
| Readout lines run together | Normal: the `AST;` stream continues while you type. The import skips it. |
| `$RSS:` gets `NAK;` | Firmware older than 2.6; use `$RAS:`. |
| Import says "does not match the guide's layout" | The firmware prints a different status layout. Values from that line were not used. Please share the log (password removed) so the layout can be added. |
