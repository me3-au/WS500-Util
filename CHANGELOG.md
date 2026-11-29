# Changelog

All notable changes to this project. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions use
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **Web version** in `web/`: a static, dependency-free browser port of the
  editor, reading the same `ws_schema.json`. Runs entirely in the browser
  (nothing uploaded). Chrome / Edge save straight back to the opened file;
  other browsers download the edited file. Works on phones and tablets.
  Intended home: ws500.nfbr.net (GitHub Pages).
- `web/ws_config.js` - port of `ws_config.py`, with Python-compatible
  number parsing / formatting so round trips stay byte-identical (CRLF,
  BOM, `-0.00`, half-even rounding).
- `web/test/ws_config.test.mjs` - port of `test_roundtrip.py` plus parity
  checks, run with `node --test`. Also asserts `web/version.js` matches
  `_version.py`.
- GitHub Actions workflow running both test suites, with a manual Pages
  deploy job.

### Web-only behavior differences (desktop unchanged)
- `preserve_when_disabled` rows (Alt Derate (half)) keep edits made while
  the row is "not in use". The desktop app ignores those edits.
- Reg Password is validated on Apply (no spaces, commas or `@`), so a bad
  password can't break the `$SCN` line.
- Number fields show an error for out-of-range input instead of clamping.
- Cross-command description prefixes (e.g. Alt / Batt Shunt) show on load.
- A Revert button discards a page's pending edits.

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
