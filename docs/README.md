# WS500 Util documentation

What this project knows about the Wakespeed WS500 / WS500 Pro, its configuration,
and how to move a configuration between a file, the regulator and the Wakespeed app.

Facts come from the *Wakespeed Communications and Configuration Guide v2.6.1* (the
"guide", [`../Wakespeed-Communications-and-Configuration-Guide-v2.6.1-1.pdf`](../Wakespeed-Communications-and-Configuration-Guide-v2.6.1-1.pdf),
text extract [`../ws_guide.txt`](../ws_guide.txt)), the Wakespeed app's store listings, and
our own testing. Where something is inferred rather than documented, the page says so.

| Page | What it covers |
|---|---|
| [USER_GUIDE.md](USER_GUIDE.md) | **Start here.** Step by step: read a config off your regulator, send one to it, and move configs to and from the Wakespeed app |
| [WS500_OVERVIEW.md](WS500_OVERVIEW.md) | The regulator: Standard vs Pro, ports, DIP switches, firmware, passwords, lockout |
| [CONFIG_FILE_FORMAT.md](CONFIG_FILE_FORMAT.md) | The `$XXX:` config file: every command, scaling, rules for sending |
| [STATUS_READOUT.md](STATUS_READOUT.md) | What the regulator prints back (`SCV;`, `CPE;` ...) and how a readout becomes a config file |
| [WAKESPEED_APP.md](WAKESPEED_APP.md) | How the official app works and its JSON configuration file |
| [TRANSFER_MAPPING.md](TRANSFER_MAPPING.md) | Field-by-field mapping between config file, readout and app JSON, with the evidence for each |
| [PUTTY_GUIDE.md](PUTTY_GUIDE.md) | Reading and sending a config with PuTTY or an Android terminal app, plus troubleshooting |
| [CONNECTIVITY_OPTIONS.md](CONNECTIVITY_OPTIONS.md) | Every way to get a config on and off a WS500, per platform (PC, Android, iPhone), and what is built |
| [REFERENCE.md](REFERENCE.md) | Index of source material: manuals, firmware, links, related repositories |

## Where the features live

| Feature | Desktop app | Browser ([ws500.nfbr.net](https://ws500.nfbr.net)) | Command line |
|---|---|---|---|
| Import a PuTTY readout | Import > Regulator readout | Import > Regulator readout | `python ws_transfer.py readout <log>` |
| Import a Wakespeed app file | Import > Wakespeed app file | Import > Wakespeed app file | `python ws_transfer.py from-app <json>` |
| Instructions to send with PuTTY | Send > Instructions for PuTTY | Send > PuTTY instructions | `python ws_transfer.py send <config>` |
| Export a Wakespeed app file (experimental) | Send > Export Wakespeed app file | Send > Wakespeed app file | `python ws_transfer.py to-app <config>` |
| How to read a regulator | Help > How to read the config | Help > How to read a regulator | `python ws_transfer.py how-to-read` |

None of these open a serial port or Bluetooth link. WS500 Util reads and writes files and
prints text for you to follow; you (or PuTTY, or the Wakespeed app) talk to the regulator.

## Code map

| File | Role |
|---|---|
| `ws_transfer.py` | Transfer engine (Qt-free): readout import, send plan and instructions, app JSON import/export |
| `ws_transfer_map.json` | Status-string layouts, field mapping, instruction wording. Shared with the browser version |
| `test_transfer.py` | Tests, including the golden files in `testdata/golden/` that the browser version must match |
| `testdata/` | Synthetic fixtures: a PuTTY-style readout, the guide's `CST;` example, an app-style JSON |
