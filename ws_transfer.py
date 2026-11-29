# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (c) 2026 Paul (nfbr.net)
"""
File and text routes between a config file, a WS500 regulator and the
Wakespeed app. Qt-free and serial-free: nothing here opens a port.

  readout_to_config()   PuTTY log of $RAS: / $RCP:n replies  -> config text
  send_plan()           config -> ordered $ lines to paste, plus warnings
  send_instructions()   config -> step-by-step text for PuTTY / a terminal app
  read_instructions()   how to capture a readout
  app_json_to_config()  Wakespeed app configuration JSON  -> config text
  config_to_app_json()  config -> Wakespeed app configuration JSON

The field-by-field mapping and the instruction wording live in
ws_transfer_map.json, shared with the browser version. Evidence for each
mapping entry is in docs/TRANSFER_MAPPING.md.

Command line:
  python ws_transfer.py readout <log> [-o out.txt]
  python ws_transfer.py send <config.txt> [-o instructions.txt]
  python ws_transfer.py from-app <app.json> [-o out.txt]
  python ws_transfer.py to-app <config.txt> [--template app.json] [-o out.json]
"""

from __future__ import annotations

import argparse
import copy
import json
import re
import sys
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any

import ws_config as wc

MAP_PATH = wc._resource_dir() / "ws_transfer_map.json"

READ_ONLY_COMMANDS = ("$RAS:@", "$RCP:7@", "$RCP:8@")
REBOOT_LINE = "$RBT:@"
MAX_LINE = 70          # guide p.45: max string length incl. line termination
WRITABLE_PROFILES = (7, 8)
REPORT_KEY = "(STOP = values were not used.  Check = look at this before you send.  Note = for information.)"

_STATUS_RE = re.compile(r"(?<![A-Za-z])([A-Z]{3});,(.*)$")


# ---------------------------------------------------------------------------
# Shared model
# ---------------------------------------------------------------------------


@dataclass
class Note:
    level: str                    # "info" | "warn" | "error"
    text: str
    where: str = ""               # e.g. "$SCA Alt Amp Cap"

    def render(self) -> str:
        tag = {"info": "Note", "warn": "Check", "error": "STOP"}.get(self.level, self.level)
        return f"[{tag}] {self.where + ': ' if self.where else ''}{self.text}"


@dataclass
class ImportResult:
    text: str                                   # complete config file text
    notes: list[Note] = field(default_factory=list)
    rows: list[dict[str, str]] = field(default_factory=list)   # one per field: where, value, source

    def report(self) -> str:
        """Plain-text import report: notes first, then where every value came from."""
        out = []
        if self.notes:
            out.append("Things to check")
            out.append("---------------")
            out.append(REPORT_KEY)
            out += [n.render() for n in self.notes]
            out.append("")
        out.append("Where each value came from")
        out.append("--------------------------")
        width = max((len(r["where"]) for r in self.rows), default=10)
        for r in self.rows:
            out.append(f"{r['where']:<{width}}  {r['value']:<12} {r['source']}")
        return "\n".join(out)


def load_map(path: Path = MAP_PATH) -> dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _where(code: str, profile: int | None, name: str) -> str:
    return f"${code}" + (f":{profile}" if profile is not None else "") + f" {name}"


def format_value(raw: Any, spec: dict[str, Any]) -> tuple[str, str]:
    """Turn a readout token or JSON value into the file string for `spec`.
    Returns (value, problem). problem is '' when the value is clean."""
    t = spec.get("type", "string")
    if isinstance(raw, bool):
        raw = 1 if raw else 0
    if t in ("string", "csv_strings"):
        return ("" if raw is None else str(raw)).strip(), ""
    s = str(raw).strip()
    try:
        num = float(s)
    except ValueError:
        return s, f"'{s}' is not a number"
    if num != num or num in (float("inf"), float("-inf")):
        return s, f"'{s}' is not a usable number"
    if t == "int":
        r = int(round(num))
        problem = "" if abs(num - r) < 1e-9 else f"{s} rounded to {r} (whole number expected)"
        return str(r), problem
    if spec.get("as") == "text" and isinstance(raw, str):
        return s, ""            # keep the literal (signed zero on BC_Index)
    return f"{num:.{int(spec.get('decimals', 2))}f}", ""


def _range_problem(value: str, spec: dict[str, Any]) -> str:
    ok, msg = wc.validate(value, spec)
    return "" if ok else f"{value} is outside the valid range ({msg})"


def _render_line(code: str, profile: int | None, values: list[str]) -> str:
    return wc.CommandLine(code, profile, values, "", 0).render()


def _comment_lines(text: str) -> list[str]:
    """Free text -> header comment lines (each starts with '#     ')."""
    out = []
    for ln in str(text).replace("\r", "").split("\n"):
        ln = ln.strip()
        if ln:
            out.append("#     " + ln)
    return out


def _app_version() -> str:
    try:
        import _version as ver
        return f"{ver.APP_NAME} {ver.VERSION}"
    except Exception:          # pragma: no cover - only when _version is missing
        return "WS500 Util"


# ---------------------------------------------------------------------------
# Readout (PuTTY log) -> config
# ---------------------------------------------------------------------------


@dataclass
class Readout:
    strings: dict[str, list[str]] = field(default_factory=dict)   # tag -> tokens (after 'XXX;')
    cpe: dict[int, list[str]] = field(default_factory=dict)       # profile n -> tokens
    notes: list[Note] = field(default_factory=list)


def parse_readout(text: str, tmap: dict[str, Any]) -> Readout:
    """Pull the status strings out of a terminal log. Anything else (AST;
    stream, echoed commands, PuTTY's log banner, AOK;) is ignored. When a
    string appears more than once the last copy wins."""
    layouts = tmap["layouts"]
    ro = Readout()
    seen: dict[str, list[list[str]]] = {}
    for line in text.splitlines():
        m = _STATUS_RE.search(line)
        if not m or m.group(1) not in layouts:
            continue
        tag = m.group(1)
        tokens = m.group(2).rstrip("\r\n").split(",")
        if tag == "CPE":
            try:
                n = int(float(tokens[0]))
            except (ValueError, IndexError):
                ro.notes.append(Note("warn", f"Skipped a CPE; line with no profile number: {line.strip()[:60]}"))
                continue
            ro.cpe[n] = tokens
            continue
        seen.setdefault(tag, []).append(tokens)
        ro.strings[tag] = tokens
    for tag, copies in seen.items():
        if len({",".join(t).strip() for t in copies}) > 1 and tag in ("SCV", "CST", "ENG", "NPC"):
            ro.notes.append(Note("warn", f"The log has {len(copies)} different {tag}; lines. The last one was used. "
                                         f"If you changed settings during the capture, read again."))
    return ro


def _check_layout(tag: str, tokens: list[str], layout: list[str]) -> tuple[bool, list[Note]]:
    """Separators must be blank. A mismatch means the firmware prints a
    different layout, so the string is not trusted."""
    notes = []
    for i, name in enumerate(layout):
        if name == "" and i < len(tokens) and tokens[i].strip() != "":
            notes.append(Note("error", f"{tag}; does not match the guide's layout (expected a blank at position "
                                       f"{i + 1}, found '{tokens[i].strip()}'). Values from {tag}; were NOT used; "
                                       f"defaults were filled in instead. Please send the log to the developer."))
            return False, notes
    if len(tokens) < len(layout):
        missing = [n for n in layout[len(tokens):] if n]
        if missing:
            notes.append(Note("info", f"{tag}; is shorter than the v2.6.1 layout (older firmware?). "
                                      f"Not reported: {', '.join(missing)}."))
    elif len(tokens) > len(layout):
        notes.append(Note("info", f"{tag}; has {len(tokens) - len(layout)} more value(s) than the v2.6.1 layout "
                                  f"(newer firmware?). The extra values were ignored."))
    return True, notes


def readout_to_config(text: str, schema: dict[str, Any], tmap: dict[str, Any],
                      source_name: str = "", today: date | None = None, app: str = "") -> ImportResult:
    today = today or date.today()
    app = app or _app_version()
    by_code = wc.schema_by_code(schema)
    layouts = tmap["layouts"]
    ro = parse_readout(text, tmap)
    notes = list(ro.notes)
    rows: list[dict[str, str]] = []

    usable: dict[str, list[str] | None] = {}
    for tag, tokens in ro.strings.items():
        ok, n = _check_layout(tag, tokens, layouts[tag])
        notes += n
        usable[tag] = tokens if ok else None
    cpe_usable: dict[int, list[str] | None] = {}
    for n_, tokens in sorted(ro.cpe.items()):
        ok, n = _check_layout(f"CPE (profile {n_})", tokens, layouts["CPE"])
        notes += n
        cpe_usable[n_] = tokens if ok else None

    if not ro.strings and not ro.cpe:
        notes.insert(0, Note("error", "No status lines (SCV;, CST;, CPE; ...) were found. Is this the log of a "
                                      "$RAS:@ session? See 'How to read the config'."))

    profiles = [n for n in sorted(cpe_usable) if n in WRITABLE_PROFILES]
    other = [n for n in sorted(cpe_usable) if n not in WRITABLE_PROFILES]
    if other:
        notes.append(Note("info", f"Profiles {', '.join(map(str, other))} were read but not imported: only "
                                  f"profiles 7 and 8 can be changed by command (1-6 are factory profiles)."))
    if not profiles:
        notes.append(Note("info", "No CPE; line for profile 7 or 8, so the file has no $CPx lines. "
                                  "Send $RCP:7@ and $RCP:8@ during the capture to include them."))

    def lookup(ref: str, profile: int | None) -> tuple[str | None, str]:
        """(token or None, human source). None = not available."""
        tag, _, name = ref.partition(".")
        if tag == "CPE":
            tokens = cpe_usable.get(profile)
            label = f"CPE;{profile} {name}"
        else:
            tokens = usable.get(tag)
            label = f"{tag}; {name}"
        if tokens is None:
            return None, label
        idx = layouts[tag].index(name)      # CPE: tokens[0] is n, as is layout[0]
        if idx >= len(tokens) or tokens[idx].strip() == "":
            return None, label
        return tokens[idx], label

    out_lines: list[str] = []
    for code, profile in _line_order(tmap, by_code, profiles):
        spec_cmd = by_code[code]
        fmap = tmap["fields"].get(code)
        if not fmap:
            continue
        values: list[str] = []
        cmd_rows: list[dict[str, str]] = []
        cmd_notes: list[Note] = []
        sourced = 0
        for fspec, m in zip(spec_cmd["fields"], fmap):
            where = _where(code, profile, fspec["name"])
            default, _ = format_value(fspec.get("default", ""), fspec)
            if fspec.get("sensitive") == "password":
                values.append("")
                cmd_rows.append({"where": where, "value": "(empty)", "source": "never imported - leaves the device password unchanged"})
                continue
            ref = m.get("readout", "")
            token, label = lookup(ref, profile) if ref else (None, "")
            if token is None:
                values.append(default)
                cmd_rows.append({"where": where, "value": default,
                                 "source": f"default (not in readout: {label})" if label else "default"})
                if fspec["name"] == "Enable Wireless":
                    cmd_notes.append(Note("info", m.get("readout_note", ""), where))
                elif label:
                    cmd_notes.append(Note("warn", f"not in the readout; default {default} used.", where))
                continue
            sourced += 1
            val, problem = format_value(token, fspec)
            if problem:
                cmd_notes.append(Note("warn", problem, where))
            rp = _range_problem(val, fspec)
            if rp:
                cmd_notes.append(Note("warn", rp + " - kept as read; check it.", where))
            if m.get("readout_note"):
                level = _readout_note_level(fspec["name"], val)
                if level:
                    cmd_notes.append(Note(level, m["readout_note"], where))
            values.append(val)
            cmd_rows.append({"where": where, "value": val, "source": label})
        line_name = f"${code}" + (f":{profile}" if profile is not None else "")
        if sourced == 0:
            # Nothing for this command came from the regulator. A line of
            # pure defaults would reset the regulator if sent, so leave it out.
            srcs = sorted({m.get("readout", "").partition(".")[0] for m in fmap if m.get("readout")})
            notes.append(Note("warn", f"left out: the log has no usable {'/'.join(s + ';' for s in srcs)} line, "
                                      f"so none of its values were read.", line_name))
            continue
        notes.extend(cmd_notes)
        rows.extend(cmd_rows)
        out_lines.append(_render_line(code, profile, values))

    # Header
    sst = usable.get("SST") or []
    npc = usable.get("NPC") or []
    fw = sst[0].strip() if sst else ""
    dev_id = npc[4].strip() if len(npc) > 4 else ""
    dom = npc[5].strip() if len(npc) > 5 else ""
    got = [t for t in ("SCV", "CST", "ENG", "NPC", "SST") if usable.get(t)] + [f"CPE {n}" for n in profiles]
    header = [
        "# Configuration read back from a WS500 regulator",
        "#",
        f"#     Imported {today.isoformat()} by {app}" + (f" from {source_name}" if source_name else ""),
    ]
    if fw:
        header.append(f"#     Firmware: {fw}")
    if dev_id or dom:
        header.append("#     " + "   ".join(x for x in (f"Device ID: {dev_id}" if dev_id else "",
                                                       f"Manufactured: {dom}" if dom else "") if x))
    header.append(f"#     Read from: {', '.join(got) if got else 'nothing usable'}")
    header.append("#     Password: never read back into files (the $SCN password slot is empty, which")
    header.append("#     leaves the regulator's password unchanged when this file is sent).")
    header.append("#")
    text_out = "\r\n".join(header + out_lines) + "\r\n"
    return ImportResult(text_out, notes, rows)


def _readout_note_level(field_name: str, value: str) -> str:
    """'' = say nothing. The start-up placeholders only matter when seen."""
    if field_name == "Alt Amp Cap":
        return "warn" if value == "1000" else ""
    if field_name == "System Watts Cap":
        return "warn" if value == "15000" else ""
    return "info"


def _line_order(tmap: dict[str, Any], by_code: dict, profiles: list[int]) -> list[tuple[str, int | None]]:
    """System commands in the usual order, then each profile's commands
    together ($CPA:7 .. $CPB:7, then $CPA:8 .. $CPB:8), like the app's files."""
    order = tmap["command_order"]
    system = [(c, None) for c in order if c in by_code and not by_code[c].get("profile")]
    prof = [(c, n) for n in profiles for c in order if c in by_code and by_code[c].get("profile")]
    return system + prof


# ---------------------------------------------------------------------------
# Config -> lines to send / instructions
# ---------------------------------------------------------------------------


def _values_of(cf: wc.ConfigFile, code: str, name: str, by_code: dict) -> str | None:
    c = cf.find(code)
    spec = by_code.get(code)
    if not c or not spec:
        return None
    for i, f in enumerate(spec["fields"]):
        if f["name"] == name:
            return c.values[i] if i < len(c.values) else None
    return None


def send_plan(cf: wc.ConfigFile, schema: dict[str, Any]) -> tuple[list[str], list[Note]]:
    """Ordered lines to paste (without the final $RBT:) and the warnings that
    go with them. $DEP goes first so the regulator checks its firmware before
    anything else; $SCO goes last when it sets a lockout."""
    by_code = wc.schema_by_code(schema)
    notes: list[Note] = []
    first: list[str] = []
    body: list[str] = []
    last: list[str] = []

    lockout = _values_of(cf, "SCO", "Lockout", by_code)
    lock_on = False
    try:
        lock_on = lockout is not None and int(float(lockout)) != 0
    except ValueError:
        pass

    for c in cf.commands:
        # Unedited lines go out exactly as the file has them; edited ones as
        # they will be saved.
        line = c.render() if c.dirty else c.raw_original.strip()
        if not line.endswith("@"):
            line += "@"
        where = f"${c.code}" + (f":{c.profile}" if c.profile is not None else "")
        if c.code not in by_code:
            notes.append(Note("info", "not a command WS500 Util knows; sent as written.", where))
        if c.profile is not None and c.profile not in WRITABLE_PROFILES:
            notes.append(Note("warn", "left out: only profiles 7 and 8 can be changed by command.", where))
            continue
        if len(line) + 2 > MAX_LINE:
            notes.append(Note("warn", f"line is {len(line) + 2} characters with its line ending; the regulator "
                                      f"accepts at most {MAX_LINE}. Shorten values (e.g. fewer decimals).", where))
        if c.code == "DEP":
            first.append(line)
        elif c.code == "SCO" and lock_on:
            last.append(line)
        else:
            body.append(line)

    if lock_on:
        level = {"1": "blocks every later change until $MSR: is sent with the password",
                 "2": "is PERMANENT on older firmware - only the factory can clear it",
                 "3": "blocks changes over Bluetooth (WS500 Pro); USB still works"}
        lv = str(int(float(lockout)))
        notes.insert(0, Note("error", f"This file turns on Lockout {lv}, which {level.get(lv, 'blocks changes')}. "
                                      f"$SCO is moved to the end. Set Lockout to 0 unless you really mean it.",
                             "$SCO Lockout"))
    pw = _values_of(cf, "SCN", "Reg Password", by_code)
    if pw:
        notes.append(Note("warn", "this file sets the device password; it appears in the lines below. "
                                  "Keep these instructions private.", "$SCN Reg Password"))
    elif cf.find("SCN"):
        notes.append(Note("info", "password slot is empty, so the regulator keeps its current password.",
                          "$SCN Reg Password"))
    cp = _values_of(cf, "SCO", "CP_Index", by_code)
    profiles = sorted({c.profile for c in cf.commands if c.profile is not None})
    if cp is not None:
        try:
            cpi = int(float(cp))
        except ValueError:
            cpi = -1
        if cpi == 0 and profiles:
            notes.append(Note("info", f"CP_Index is 0, so the regulator's DIP switches pick the charge profile. "
                                      f"Profile {'/'.join(map(str, profiles))} values only apply if the DIP switches select "
                                      f"{'it' if len(profiles) == 1 else 'one of them'}.", "$SCO CP_Index"))
        elif cpi in WRITABLE_PROFILES and cpi not in profiles:
            notes.append(Note("warn", f"selects profile {cpi}, but this file has no $CPx:{cpi} lines; the regulator "
                                      f"keeps whatever profile {cpi} holds now.", "$SCO CP_Index"))
    if not (first or body or last):
        notes.insert(0, Note("error", "this file has no command lines to send."))
    return first + body + last, notes


def fill_template(template: list[str], values: dict[str, str]) -> str:
    text = "\n".join(template)
    for k, v in values.items():
        text = text.replace("{" + k + "}", v)
    return text


def read_instructions(tmap: dict[str, Any]) -> str:
    return fill_template(tmap["instructions"]["read"], {"READ_LINES": "\n".join(READ_ONLY_COMMANDS)})


def send_instructions(cf: wc.ConfigFile, schema: dict[str, Any], tmap: dict[str, Any],
                      name: str = "", today: date | None = None, app: str = "") -> str:
    today = today or date.today()
    app = app or _app_version()
    lines, notes = send_plan(cf, schema)
    warn_text = "\n".join("  " + n.render() for n in notes) if notes else "  (none)"
    return fill_template(tmap["instructions"]["send"], {
        "NAME": name or (cf.path.name if cf.path else "this config"),
        "DATE": today.isoformat(),
        "APP": app,
        "WARNINGS": warn_text,
        "LINES": "\n".join(lines),
        "COUNT": str(len(lines)),
        "REBOOT": REBOOT_LINE,
        "READ_LINES": "\n".join(READ_ONLY_COMMANDS),
    })


def paste_block(cf: wc.ConfigFile, schema: dict[str, Any]) -> str:
    """Just the lines, $RBT:@ last - for a copy button."""
    lines, _ = send_plan(cf, schema)
    return "\n".join(lines + [REBOOT_LINE])


# ---------------------------------------------------------------------------
# Wakespeed app JSON <-> config
# ---------------------------------------------------------------------------


def _get_path(data: Any, path: str) -> tuple[bool, Any]:
    cur = data
    for part in path.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return False, None
        cur = cur[part]
    return True, cur


def _set_path(data: dict, path: str, value: Any) -> None:
    parts = path.split(".")
    cur = data
    for p in parts[:-1]:
        if not isinstance(cur.get(p), dict):
            cur[p] = {}
        cur = cur[p]
    cur[parts[-1]] = value


def _app_cpe_list(data: dict) -> list[dict]:
    ok, cpe = _get_path(data, "configuration.CPE")
    return [e for e in cpe if isinstance(e, dict)] if ok and isinstance(cpe, list) else []


def _truthy(v: Any) -> bool:
    if isinstance(v, str):
        return v.strip().lower() in ("1", "true", "yes")
    return bool(v)


def app_json_to_config(data: dict | str, schema: dict[str, Any], tmap: dict[str, Any],
                       source_name: str = "", today: date | None = None, app: str = "") -> ImportResult:
    today = today or date.today()
    app = app or _app_version()
    if isinstance(data, str):
        data = json.loads(data)
    if not isinstance(data, dict):
        raise ValueError("Not a Wakespeed app configuration (expected a JSON object).")
    if not isinstance(data.get("configuration"), dict):
        raise ValueError("Not a Wakespeed app configuration: no 'configuration' section.")
    by_code = wc.schema_by_code(schema)
    notes: list[Note] = []
    rows: list[dict[str, str]] = []

    cpe_by_n: dict[int, dict] = {}
    for e in _app_cpe_list(data):
        try:
            cpe_by_n[int(e.get("N"))] = e
        except (TypeError, ValueError):
            notes.append(Note("warn", "skipped a charge profile with no N."))
    profiles = [n for n in sorted(cpe_by_n) if n in WRITABLE_PROFILES]
    for n in sorted(set(cpe_by_n) - set(profiles)):
        notes.append(Note("info", f"charge profile {n} skipped: only 7 and 8 can be set by command."))

    out_lines: list[str] = []
    for code, profile in _line_order(tmap, by_code, profiles):
        spec_cmd = by_code[code]
        if code == "DEP":
            ok, fw = _get_path(data, "dependencies.firmware")
            vers = [f for f in (fw if ok and isinstance(fw, list) else []) if isinstance(f, str)]
            m = re.match(r"^\s*(\d+\.\d+\.\d+)\+?\s*$", vers[0]) if vers else None
            if m:
                out_lines.append(_render_line("DEP", None, [f"AREG{m.group(1)}"]))
                rows.append({"where": "$DEP Version(s)", "value": f"AREG{m.group(1)}",
                             "source": "dependencies.firmware"})
            continue
        fmap = tmap["fields"].get(code)
        if not fmap:
            continue
        values = []
        for fspec, m in zip(spec_cmd["fields"], fmap):
            where = _where(code, profile, fspec["name"])
            default, _ = format_value(fspec.get("default", ""), fspec)
            kind = m.get("app_kind", "num")
            path = m.get("app", "")
            if kind == "password":
                values.append("")
                ok, pw = _get_path(data, path)
                rows.append({"where": where, "value": "(empty)", "source": "never imported - leaves the device password unchanged"})
                if ok and pw:
                    notes.append(Note("info", "the app file contains a password; it was not copied into the "
                                              "config file.", where))
                continue
            if kind == "none" or not path:
                values.append(default)
                rows.append({"where": where, "value": default, "source": "default (the app file has no such setting)"})
                if fspec.get("name") not in ("Reserved",):
                    notes.append(Note("info", f"the app file has no matching setting; default {default} used.", where))
                continue
            container = cpe_by_n.get(profile) if path.startswith("CPE.") else data
            rel = path[4:] if path.startswith("CPE.") else path
            raw, source = _app_read(container, rel, kind, m, where, notes)
            if raw is None:
                values.append(default)
                rows.append({"where": where, "value": default, "source": f"default (missing: {path})"})
                notes.append(Note("warn", f"'{path}' is missing from the app file; default {default} used.", where))
                continue
            val, problem = format_value(raw, fspec)
            if problem:
                notes.append(Note("warn", problem, where))
            rp = _range_problem(val, fspec)
            if rp:
                notes.append(Note("warn", rp + " - kept; check it.", where))
            values.append(val)
            rows.append({"where": where, "value": val, "source": source})
        out_lines.append(_render_line(code, profile, values))

    ident = data.get("identification") if isinstance(data.get("identification"), dict) else {}
    comps = data.get("components") if isinstance(data.get("components"), dict) else {}
    header = [
        "# Configuration converted from a Wakespeed app file",
        "#",
        f"#     Imported {today.isoformat()} by {app}" + (f" from {source_name}" if source_name else ""),
    ]
    if ident:
        bits = [str(ident.get(k)) for k in ("name", "id", "date") if ident.get(k)]
        header.append(f"#     App config: {' / '.join(bits)}" + (f" (app file version {data.get('version')})" if data.get("version") else ""))
    for key, label in (("battery", "Battery"), ("alternator", "Alternator"), ("BMS", "BMS"), ("DCDC", "DCDC")):
        c = comps.get(key)
        if isinstance(c, dict) and (c.get("brand") or c.get("model")):
            extra = ""
            if key == "battery" and c.get("batteryAh"):
                count = f"{c['batteryCount']} x " if c.get("batteryCount") else ""
                extra = f", {count}{c['batteryAh']} Ah"
            header.append(f"#     {label}: {c.get('brand', '')} {c.get('model', '')}{extra}".rstrip())
            if c.get("notes"):
                header += _comment_lines(f"{label} notes: {c['notes']}")
    if data.get("installerNotes"):
        header += _comment_lines(f"Installer notes: {data['installerNotes']}")
    header.append("#     Password: not copied from the app file (the $SCN password slot is empty, which")
    header.append("#     leaves the regulator's password unchanged when this file is sent).")
    header.append("#")
    if comps.get("DCDC") and isinstance(comps["DCDC"], dict) and comps["DCDC"].get("model"):
        notes.append(Note("info", "the app file includes DC-DC converter settings ($CDD); WS500 Util does not "
                                  "edit those yet, so they are not in the config file."))
    return ImportResult("\r\n".join(header + out_lines) + "\r\n", notes, rows)


def _app_read(container: Any, rel: str, kind: str, m: dict, where: str, notes: list[Note]) -> tuple[Any, str]:
    """Read one app value for a mapping entry. Returns (raw or None, source label)."""
    if container is None:
        return None, rel
    if kind == "bits":
        parent_path, _, gate = rel.rpartition(".")
        ok, parent = _get_path(container, parent_path) if parent_path else (True, container)
        if not ok or not isinstance(parent, dict):
            return None, rel
        total = 0
        any_bit = False
        for bit, key in m["app_bits"].items():
            if _truthy(parent.get(key)):
                total |= int(bit)
                any_bit = True
        for key in m.get("app_unmapped", []):
            if _truthy(parent.get(key)):
                notes.append(Note("warn", f"{key} is on in the app file, but its bit value is not documented; "
                                          f"it was left out.", where))
        if gate in parent and not _truthy(parent.get(gate)):
            if any_bit:
                notes.append(Note("warn", f"{gate} is off, so the individual sensor flags were ignored (value 0).", where))
            return 0, f"{parent_path}.{gate} = off"
        return total, f"{parent_path}.{{{', '.join(m['app_bits'].values())}}}"
    if kind == "allowrbm":
        ok, parent = _get_path(container, rel)
        if not ok or not isinstance(parent, dict):
            return None, rel
        if "CONSIDER_MASTER" not in parent and "ENABLE_VIRTUAL_BMS" not in parent:
            return None, rel
        v = 2 if _truthy(parent.get("ENABLE_VIRTUAL_BMS")) else 1 if _truthy(parent.get("CONSIDER_MASTER")) else 0
        return v, f"{rel}.CONSIDER_MASTER / ENABLE_VIRTUAL_BMS"
    ok, v = _get_path(container, rel)
    if not ok:
        return None, rel
    if kind == "warmup":
        parent_path = rel.rpartition(".")[0]
        _, parent = _get_path(container, parent_path)
        try:
            v = abs(float(v))
        except (TypeError, ValueError):
            return v, rel
        if isinstance(parent, dict) and _truthy(parent.get("DISABLE_FAST_RAMP")):
            v = -v
            return v, f"{rel} (negative: DISABLE_FAST_RAMP is on)"
        return v, rel
    if kind == "bool":
        return (1 if _truthy(v) else 0), rel
    if isinstance(v, bool):
        return (1 if v else 0), rel
    return v, rel


# -- export ------------------------------------------------------------------


def _skeleton(name: str, today: date) -> dict[str, Any]:
    return {
        "summary": ("Configuration exported by WS500 Util. Not created by the Wakespeed application: "
                    "check every value in the app before sending it to a regulator."),
        "version": "1.10.2",
        "installerNotes": "",
        "identification": {"id": "WS500", "name": name, "creator": "WS500 Util",
                           "date": today.strftime("%b %d, %Y"), "release": "0.0.0", "expert": True},
        "dependencies": {"product": ["WS500", "APS500", "OEM500", "WS3000r"], "firmware": ["2.5.2+"]},
        "components": {
            "alternator": {"brand": "Generic", "model": "CUSTOM", "notes": ""},
            "battery": {"brand": "Generic", "model": "CUSTOM", "notes": ""},
            "BMS": {"brand": "", "model": "", "notes": ""},
            "ENGINE": {},
            "OEM": {},
            "DCDC": {"brand": "", "model": "", "mode": 0, "notes": ""},
        },
        "configuration": {
            "alternator": {"SHUNT_AMPS": 0, "SHUNT_MV": 50},
            "system": {"DEVICE_PSWD": ""},
            "CAN": {},
            "DCDC": {},
            "CPE": [],
        },
    }


def _json_number(value: str, spec: dict[str, Any]) -> Any:
    try:
        f = float(value)
    except (TypeError, ValueError):
        return value
    return int(round(f)) if spec.get("type") == "int" else f


def config_to_app_json(cf: wc.ConfigFile, schema: dict[str, Any], tmap: dict[str, Any],
                       template: dict | None = None, today: date | None = None) -> tuple[dict[str, Any], list[Note]]:
    """Build a Wakespeed app JSON. With a template (an app file imported
    earlier) every setting WS500 Util does not manage is kept as it was."""
    today = today or date.today()
    by_code = wc.schema_by_code(schema)
    notes: list[Note] = [Note("warn", "EXPERIMENTAL: the field mapping has not yet been checked against a file "
                                      "made by the Wakespeed app. Open it in the app and check every value before "
                                      "sending it to a regulator.")]
    name = _values_of(cf, "SCN", "Reg Name", by_code) or ""
    data = copy.deepcopy(template) if template else _skeleton(name, today)
    if template:
        _set_path(data, "identification.name", name or _get_path(data, "identification.name")[1] or "")
        _set_path(data, "identification.date", today.strftime("%b %d, %Y"))

    cpe_list = _app_cpe_list(data)
    if not _get_path(data, "configuration.CPE")[0]:
        _set_path(data, "configuration.CPE", cpe_list)
    else:
        cpe_list = data["configuration"]["CPE"]

    for c in cf.commands:
        spec_cmd = by_code.get(c.code)
        where_cmd = f"${c.code}" + (f":{c.profile}" if c.profile is not None else "")
        if c.code == "DEP":
            m = re.search(r"AREG(\d+\.\d+\.\d+)", ",".join(c.values))
            if m:
                _set_path(data, "dependencies.firmware", [f"{m.group(1)}+"])
            continue
        fmap = tmap["fields"].get(c.code)
        if not spec_cmd or not fmap:
            notes.append(Note("info", "not exported (no app equivalent).", where_cmd))
            continue
        target: dict = data
        prefix = ""
        if spec_cmd.get("profile"):
            if c.profile not in WRITABLE_PROFILES:
                notes.append(Note("warn", "not exported: only profiles 7 and 8.", where_cmd))
                continue
            elem = next((e for e in cpe_list if _safe_int(e.get("N")) == c.profile), None)
            if elem is None:
                elem = {"N": c.profile, "ID": f"CPE#{c.profile} Custom", "DESCRIPTION": ""}
                cpe_list.append(elem)
            target = elem
        for i, (fspec, m) in enumerate(zip(spec_cmd["fields"], fmap)):
            where = _where(c.code, c.profile, fspec["name"])
            value = c.values[i] if i < len(c.values) else str(fspec.get("default", ""))
            kind = m.get("app_kind", "num")
            path = m.get("app", "")
            rel = path[4:] if path.startswith("CPE.") else path
            if kind == "none" or not path:
                try:
                    nonzero = float(value) != 0
                except ValueError:
                    nonzero = bool(value)
                if nonzero:
                    notes.append(Note("warn", f"value {value} has no place in the app file and was dropped.", where))
                continue
            if kind == "password":
                if value:
                    _set_path(target, rel, value)
                    notes.append(Note("warn", "the config's password was written into the app file. Keep it private.", where))
                continue
            _app_write(target, rel, kind, m, value, fspec, where, notes)
        if c.code == "SCA":
            _sync_shunt(data)
        if c.code == "CNG" and not template:
            _set_path(data, "components.OEM", copy.deepcopy(data["components"]["ENGINE"]))
    return data, notes


def _safe_int(v: Any) -> int | None:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _app_write(target: dict, rel: str, kind: str, m: dict, value: str, fspec: dict,
               where: str, notes: list[Note]) -> None:
    if kind == "bits":
        parent_path, _, gate = rel.rpartition(".")
        try:
            v = int(float(value))
        except ValueError:
            v = 0
        _set_path(target, f"{parent_path}.{gate}", v != 0)
        known = 0
        for bit, key in m["app_bits"].items():
            _set_path(target, f"{parent_path}.{key}", bool(v & int(bit)))
            known |= int(bit)
        if v & ~known:
            notes.append(Note("warn", f"bits {v & ~known} have no app equivalent and were dropped.", where))
        return
    if kind == "allowrbm":
        v = _safe_int(value) or 0
        _set_path(target, f"{rel}.CONSIDER_MASTER", v in (1, 2))
        _set_path(target, f"{rel}.ENABLE_VIRTUAL_BMS", v == 2)
        return
    if kind == "warmup":
        try:
            v = float(value)
        except ValueError:
            v = 0.0
        _set_path(target, rel, int(round(abs(v))))
        _set_path(target, rel.rpartition(".")[0] + ".DISABLE_FAST_RAMP", v < 0)
        return
    if kind == "bool":
        v = _safe_int(value)
        if v is None:
            notes.append(Note("warn", f"value '{value}' is not a whole number; exported as off.", where))
        elif v not in (0, 1):
            notes.append(Note("warn", f"value {value} cannot be shown as on/off in the app file; exported as on.", where))
        _set_path(target, rel, bool(v))
        return
    _set_path(target, rel, _json_number(value, fspec))


def _sync_shunt(data: dict) -> None:
    """The app stores the shunt as amps + millivolts as well as the ratio."""
    ok, alt = _get_path(data, "configuration.alternator")
    if not ok or not isinstance(alt, dict) or "AMP_SHUNT_RATIO" not in alt:
        return
    try:
        mv = float(alt.get("SHUNT_MV") or 50)
        alt["SHUNT_AMPS"] = int(round(float(alt["AMP_SHUNT_RATIO"]) * mv / 1000))
        if "SHUNT_AT_BAT" in data.get("configuration", {}).get("CAN", {}):
            data["configuration"]["CAN"]["SHUNT_AT_ALT"] = not data["configuration"]["CAN"]["SHUNT_AT_BAT"]
    except (TypeError, ValueError):
        pass


def dump_app_json(data: dict[str, Any]) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


# ---------------------------------------------------------------------------
# Command line
# ---------------------------------------------------------------------------


def _write_or_print(text: str, out: str | None) -> None:
    if out:
        with open(out, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        print(f"Wrote {out}", file=sys.stderr)
    else:
        sys.stdout.write(text)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="WS500 config file <-> PuTTY readout / instructions / Wakespeed app JSON. "
                                            "Never opens a serial port.")
    sub = p.add_subparsers(dest="cmd", required=True)
    for name, helptext in (("readout", "PuTTY log of $RAS:/$RCP:n -> config file"),
                           ("send", "config file -> PuTTY send instructions"),
                           ("from-app", "Wakespeed app JSON -> config file"),
                           ("to-app", "config file -> Wakespeed app JSON (experimental)"),
                           ("how-to-read", "print the readout capture instructions")):
        sp = sub.add_parser(name, help=helptext)
        if name != "how-to-read":
            sp.add_argument("input")
        sp.add_argument("-o", "--out")
        if name == "to-app":
            sp.add_argument("--template", help="app JSON to start from (keeps settings WS500 Util does not manage)")
    a = p.parse_args(argv)
    schema = wc.load_schema()
    tmap = load_map()
    if a.cmd == "how-to-read":
        _write_or_print(read_instructions(tmap) + "\n", a.out)
        return 0
    src = Path(a.input)
    if a.cmd in ("readout", "from-app"):
        text = src.read_text(encoding="utf-8", errors="replace")
        res = (readout_to_config(text, schema, tmap, src.name) if a.cmd == "readout"
               else app_json_to_config(text, schema, tmap, src.name))
        _write_or_print(res.text, a.out)
        print("\n" + res.report(), file=sys.stderr)
        return 1 if any(n.level == "error" for n in res.notes) else 0
    cf = wc.parse_file(src)
    if a.cmd == "send":
        _write_or_print(send_instructions(cf, schema, tmap, src.name) + "\n", a.out)
        return 0
    template = json.loads(Path(a.template).read_text(encoding="utf-8")) if a.template else None
    data, notes = config_to_app_json(cf, schema, tmap, template)
    _write_or_print(dump_app_json(data), a.out)
    for n in notes:
        print(n.render(), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
