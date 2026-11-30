# Changelog

All notable changes to this project. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions use
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Guide page links:** each command page has a "Guide p.N" link that opens
  the Wakespeed Communications and Configuration Guide PDF on wakespeed.com at
  that command's section. The schema carries `_meta.guide_url` and a
  `guide_page` per command. Safari ignores the page and opens page 1.
- **Import > Regulator readout (PuTTY log):** turns the regulator's replies to
  `$RAS:@`, `$RCP:7@`, `$RCP:8@` into a config file, with a report of where
  every value came from and what to check. The password is never imported, and
  a command with nothing from the log is left out rather than filled with defaults.
- **Import > Wakespeed app file (.json):** converts a configuration shared from
  the Wakespeed app.
- **Send > Instructions for PuTTY / terminal:** step-by-step text with the
  exact lines to paste (`$DEP` first, `$RBT:@` last) and warnings for the file
  (lockout, password, line length, profile selection). Copy or save as text.
- **Send > Export Wakespeed app file (experimental):** writes an app JSON,
  keeping everything else from an imported app file.
- **Help > How to read the config** and **Getting a config out of the Wakespeed app**.
- **File > Open** and **File > Save as**.
- `ws_transfer.py` (also a command-line tool) and `ws_transfer_map.json`.
- `docs/`: WS500 overview, config file format, status readout, Wakespeed app,
  transfer mapping, PuTTY guide, connectivity options, references.

## [1.0.2] - 2026-05-17

### Changed
- "Generate New Summary" now lists commands in sidebar order
  (System Config first, then Battery Charging, then any unrecognized) so
  the auto-generated notes line up with what the user sees in the app,
  instead of the file's order of appearance. `$DEP` is still skipped.

## [1.0.1] - 2026-05-16

### Added
- **Dropdown editor kind** (`as: "dropdown"` in the schema, rendered as
  `QComboBox`). Each entry shows `<value> - <label>`; unknown file values
  preserved as `(custom: N)`.
- **CAN traffic direction badges** on `$CCN` fields: `[Tx]` / `[Rx]` /
  `[Rx/Tx]` / `[Internal]` prepended to each description, color-coded per
  theme. Sourced from a clause-by-clause read of the v2.6.1 guide.
- Schema key `direction` for tagging any field with its CAN traffic role.

### Changed
- Seven enum fields converted from int spinbox to dropdown:
  - `$CCN`: AllowRBM, Enable-OSE, Enable-NMEA2000, Enable_ALT_CAN
    (17-protocol Table 3 list), BitRate
  - `$SCO`: Lockout (level 2 highlighted red as irreversible),
    Feature-OUT
- First-launch file dialog now defaults to the folder the app lives in
  (exe folder for frozen builds, source folder when running from source)
  instead of `samples/`.

### Fixed
- Scroll wheel no longer changes spinbox / combobox values when the cursor
  passes over a field while scrolling the page; events propagate to the
  surrounding scroll area instead.

## [1.0.0] - 2026-05-16

Initial public release.

### Compatibility
- Targets **Wakespeed Communications and Configuration Guide v2.6.1**.
- Python 3.10+, PySide6 >= 6.6.

### Features
- Parse and edit Wakespeed WS500 / WS500-Pro config files; preserves all
  comment / blank lines, CRLF endings, and signed-zero (`-0.00`) byte-for-byte.
- Summary page: editable configuration name (mirrored to `$SCN` Reg Name,
  window title, and Save-As default), editable header notes, "Generate
  New Summary" button that lists every non-default field.
- Per-command pages grouped in the sidebar (System Config, Battery Charging);
  `$DEP` is preserved but hidden from the UI.
- Schema-driven editors per field type:
  - integer spinboxes, float spinboxes (per-field decimals),
  - checkboxes for 0/1 fields and bitmask fields (live computed value),
  - radio groups for enumerated choices (`SV_Override`, `Feature-IN`),
  - literal text editor for fields where sign-of-zero matters (`BC_Index`).
- Dependency engine: `disabled_when` with `values` / `not_values` /
  `gt` / `gte` / `lt` / `lte`; same-command and cross-command via `command`
  key; `all_of` / `any_of` compound conditions; "Active: ..." annotations
  when a row is enabled by a partial trigger.
- Cross-field constraints: `max_field` (e.g. `Alt Derate (half) < (norm)`).
- `preserve_when_disabled` for safety-critical rows that must stay editable
  even when their trigger isn't active.
- Dynamic description prefixes (`prefix_from`, `rpm_bucket`) shown in a
  distinct color to flag derived text.
- File Preview page: live rendered file content.
- Password safety: editor never echoes the file's password; empty input
  preserves the device's existing password (per the guide v2.6.1 p.74);
  Apply opens a confirmation dialog with the exact value to be written.
- Sample sanitized: no default password (`1234`) shipped.
- "Apply to file" on any page saves the whole config to disk (no separate
  Save menu).
- Theme-aware colors (dark and light); responsive layout with FlowLayout
  for bitmask / choices rows.

### Tests
- 13 headless tests covering round-trip safety (with CRLF and signed zero),
  edit / save semantics, `set_header_block` line-index shifting, dependency
  engine helpers, RPM bucket math, and header canonicalization.
