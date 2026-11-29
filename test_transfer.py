# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (c) 2026 Paul (nfbr.net)
"""Headless tests for ws_transfer.py (readout import, send instructions,
Wakespeed app JSON). No Qt. Run:  python test_transfer.py"""

from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import ws_config as wc
import ws_transfer as wt

HERE = Path(__file__).parent
SAMPLE = HERE / "samples" / "ALT_APS160v14.txt"
READOUT = HERE / "testdata" / "readout_ALT_APS160v14.log"
APP_JSON = HERE / "testdata" / "app_config_ALT_APS160v14.json"
TODAY = date(2026, 11, 29)

SCHEMA = wc.load_schema()
BY_CODE = wc.schema_by_code(SCHEMA)
TMAP = wt.load_map()


def same_value(a: str, b: str, spec: dict) -> bool:
    if spec.get("type") in ("int", "float"):
        try:
            return abs(float(a) - float(b)) < 1e-9
        except ValueError:
            return a == b
    return a == b


def assert_matches_sample(cf: wc.ConfigFile, skip: set[tuple[str, str]] = frozenset()) -> None:
    """Every value in the sample file must be reproduced (password aside)."""
    sample = wc.parse_file(SAMPLE)
    for sc in sample.commands:
        if sc.code == "DEP":
            continue
        got = cf.find(sc.code, sc.profile)
        assert got is not None, f"missing ${sc.code}:{sc.profile}"
        for i, fspec in enumerate(BY_CODE[sc.code]["fields"]):
            if i >= len(sc.values) or fspec.get("sensitive") or (sc.code, fspec["name"]) in skip:
                continue
            assert same_value(got.values[i], sc.values[i], fspec), \
                f"${sc.code} {fspec['name']}: got {got.values[i]!r}, sample {sc.values[i]!r}"


def notes_text(notes) -> str:
    return "\n".join(n.render() for n in notes)


# -- map consistency -----------------------------------------------------------

def test_map_covers_schema():
    for cmd in SCHEMA["commands"]:
        if cmd["code"] == "DEP":
            continue
        fmap = TMAP["fields"][cmd["code"]]
        assert [m["field"] for m in fmap] == [f["name"] for f in cmd["fields"]], cmd["code"]
        for m in fmap:
            ref = m.get("readout", "")
            if ref:
                tag, _, name = ref.partition(".")
                assert name in TMAP["layouts"][tag], ref
            kind = m.get("app_kind", "num")
            assert kind in ("num", "bool", "bits", "allowrbm", "warmup", "password", "none"), kind
            if kind not in ("none",):
                assert m.get("app"), m


def test_format_value():
    f = {"type": "float", "decimals": 2}
    assert wt.format_value("14.4", f) == ("14.40", "")
    assert wt.format_value(14, f) == ("14.00", "")
    assert wt.format_value(-0.0, f) == ("-0.00", "")
    assert wt.format_value("90.0", {"type": "int"}) == ("90", "")
    assert wt.format_value("90.4", {"type": "int"})[1]
    assert wt.format_value(True, {"type": "int"}) == ("1", "")
    assert wt.format_value("-0.00", {"type": "float", "as": "text"}) == ("-0.00", "")
    assert wt.format_value("abc", {"type": "int"})[1]


# -- readout -------------------------------------------------------------------

def test_readout_reproduces_sample():
    res = wt.readout_to_config(READOUT.read_text(encoding="utf-8"), SCHEMA, TMAP, READOUT.name, TODAY)
    cf = wc.parse_text(res.text)
    assert_matches_sample(cf)
    assert cf.find("CPA", 7) is not None            # $RCP:7 was in the log
    assert not [n for n in res.notes if n.level == "error"], notes_text(res.notes)
    assert "Firmware: AREG2.6.1" in res.text
    # profile lines grouped per profile, 7 before 8
    keys = [(c.code, c.profile) for c in cf.commands]
    assert keys.index(("CPB", 7)) < keys.index(("CPA", 8))


def test_readout_guide_cst_example():
    # The guide's own $RSS:CST@ example (older firmware: fields stop after Aggregate BMS).
    log = "$RSS:CST@\r\nCST;,1,0,2,70, ,1,1, ,1,0,1, ,0,0,0, ,129, ,0,0,0\r\nAOK;\r\n"
    res = wt.readout_to_config(log, SCHEMA, TMAP, today=TODAY)
    cf = wc.parse_text(res.text)
    ccn = cf.find("CCN")
    names = [f["name"] for f in BY_CODE["CCN"]["fields"]]
    v = dict(zip(names, ccn.values))
    assert (v["Battery Instance Override"], v["Device Instance"], v["Device Priority"]) == ("0", "2", "70")
    assert (v["AllowRBM"], v["ShuntAtBat"], v["Enable-OSE"], v["Enable-NMEA2000"]) == ("1", "1", "1", "1")
    assert (v["Engine ID"], v["BitRate"], v["Aggregate_BMS"]) == ("0", "0", "0")
    text = notes_text(res.notes)
    assert "shorter than the v2.6.1 layout" in text
    assert "Enable-DVCC: not in the readout" in text
    # No SCV; in the log, so nothing derived only from it is written
    assert cf.find("SCA") is None and cf.find("SCO") is None and cf.find("SCT") is None
    assert "$SCA: left out" in text


def test_readout_layout_mismatch_is_refused():
    bad = READOUT.read_text(encoding="utf-8").replace("SCV;,0,0,1,4.00,-0.00,8, ,110", "SCV;,0,0,1,4.00,-0.00,8,7,110")
    res = wt.readout_to_config(bad, SCHEMA, TMAP, today=TODAY)
    assert any(n.level == "error" and "SCV;" in n.text for n in res.notes)
    cf = wc.parse_text(res.text)
    assert cf.find("SCA") is None and cf.find("SCO") is None


def test_readout_never_imports_password():
    log = READOUT.read_text(encoding="utf-8").replace("NPC;,,ALT_APS160v14,****", "NPC;,1,ALT_APS160v14,4321")
    res = wt.readout_to_config(log, SCHEMA, TMAP, today=TODAY)
    assert "4321" not in res.text
    scn = wc.parse_text(res.text).find("SCN")
    assert scn.values[0] == "1" and (len(scn.values) < 3 or scn.values[2] == "")


def test_readout_only_profiles():
    log = "\n".join(l for l in READOUT.read_text(encoding="utf-8").splitlines() if l.startswith("CPE;"))
    res = wt.readout_to_config(log, SCHEMA, TMAP, today=TODAY)
    cf = wc.parse_text(res.text)
    assert {c.code for c in cf.commands} == {"CPA", "CPO", "CPF", "CPP", "CPE", "CPB"}


def test_readout_startup_placeholder_warning():
    log = READOUT.read_text(encoding="utf-8").replace(", ,0,0, ,16,", ", ,1000,15000, ,16,")
    res = wt.readout_to_config(log, SCHEMA, TMAP, today=TODAY)
    t = notes_text(res.notes)
    assert "Alt Amp Cap: Guide: until defined" in t and "System Watts Cap: Guide" in t


def test_readout_empty_log():
    res = wt.readout_to_config("hello\nAOK;\n", SCHEMA, TMAP, today=TODAY)
    assert res.notes[0].level == "error"
    assert not wc.parse_text(res.text).commands


def test_readout_factory_profile_skipped():
    log = READOUT.read_text(encoding="utf-8").replace("CPE;,7,", "CPE;,3,")
    res = wt.readout_to_config(log, SCHEMA, TMAP, today=TODAY)
    assert wc.parse_text(res.text).find("CPA", 3) is None
    assert "only profiles 7 and 8" in notes_text(res.notes)


# -- send instructions ----------------------------------------------------------

def test_send_plan_sample():
    cf = wc.parse_file(SAMPLE)
    lines, notes = wt.send_plan(cf, SCHEMA)
    assert lines[0] == "$DEP: AREG2.2.2@"                    # firmware check first
    assert len(lines) == len(cf.commands)
    assert "$SCN: 1,ALT_APS160v14,@" in lines               # unedited line sent verbatim
    assert not [n for n in notes if n.level == "error"]
    block = wt.paste_block(cf, SCHEMA)
    assert block.splitlines()[-1] == "$RBT:@"
    text = wt.send_instructions(cf, SCHEMA, TMAP, "ALT_APS160v14", TODAY)
    assert "$CPB:8 0.000,0,0,45,0.00,-99,-99,0,0@" in text and "$RBT:@" in text and "{" not in text


def test_send_plan_lockout_and_profiles():
    src = SAMPLE.read_text(encoding="utf-8").replace("$SCO: 8,-0.00,4.00,0,", "$SCO: 8,-0.00,4.00,1,")
    src += "$CPA:5 14.0,30,0,0@\n"
    cf = wc.parse_text(src)
    lines, notes = wt.send_plan(cf, SCHEMA)
    assert lines[-1].startswith("$SCO:")                    # lockout goes last
    assert notes[0].level == "error" and "Lockout 1" in notes[0].text
    assert not any(l.startswith("$CPA:5") for l in lines)


def test_send_plan_password_and_length():
    src = SAMPLE.read_text(encoding="utf-8").replace("$SCN: 1,ALT_APS160v14,@", "$SCN: 1,ALT_APS160v14,9999@")
    src = src.replace("$CCN: 1,1,70,", "$CCN: 1.000000000,1.000000000,70.000000000,")
    lines, notes = wt.send_plan(wc.parse_text(src), SCHEMA)
    t = notes_text(notes)
    assert "sets the device password" in t and "characters with its line ending" in t


def test_send_plan_uses_edits():
    cf = wc.parse_file(SAMPLE)
    c = cf.find("CPA", 8)
    c.values[0] = "14.10"
    c.dirty = True
    lines, _ = wt.send_plan(cf, SCHEMA)
    assert "$CPA:8 14.10,30,0,0@" in lines


def test_read_instructions():
    t = wt.read_instructions(TMAP)
    assert "$RAS:@" in t and "$RCP:8@" in t and "{" not in t


# -- app JSON --------------------------------------------------------------------

def test_app_import_reproduces_sample():
    res = wt.app_json_to_config(APP_JSON.read_text(encoding="utf-8"), SCHEMA, TMAP, APP_JSON.name, TODAY)
    cf = wc.parse_text(res.text)
    assert_matches_sample(cf)
    assert cf.find("DEP").values == ["AREG2.2.2"]
    assert "Battery: Winston WB-LYP200AHA, 2 x 200 Ah" in res.text
    assert not [n for n in res.notes if n.level == "error"]


def test_app_import_special_kinds():
    data = json.loads(APP_JSON.read_text(encoding="utf-8"))
    alt = data["configuration"]["alternator"]
    alt["DISABLE_FAST_RAMP"] = True
    alt["SET_IGNORE_SENSOR"] = True
    alt["IGNORE_SENSOR_STATOR"] = True
    alt["IGNORE_SENSOR_FEATURE_IN"] = True
    alt["SET_REQUIRED_SENSOR"] = False                       # gate off wins over ATS = true
    alt["REQUIRED_SENSOR_DCDC"] = True
    data["configuration"]["CAN"]["ENABLE_VIRTUAL_BMS"] = True
    data["configuration"]["system"]["DEVICE_PSWD"] = "secret1"
    res = wt.app_json_to_config(data, SCHEMA, TMAP, today=TODAY)
    cf = wc.parse_text(res.text)
    sca = dict(zip([f["name"] for f in BY_CODE["SCA"]["fields"]], cf.find("SCA").values))
    assert sca["Warmup Delay"] == "-15"
    assert sca["Ignore Sensors"] == "24"
    assert sca["Required Sensors"] == "0"
    assert cf.find("CCN").values[3] == "2"
    assert "secret1" not in res.text
    t = notes_text(res.notes)
    assert "SET_REQUIRED_SENSOR is off" in t and "REQUIRED_SENSOR_DCDC" in t and "contains a password" in t


def test_app_import_rejects_non_app_json():
    for bad in ('[1,2]', '{"a": 1}'):
        try:
            wt.app_json_to_config(bad, SCHEMA, TMAP)
        except ValueError:
            continue
        raise AssertionError("accepted " + bad)


def test_app_export_round_trip():
    cf = wc.parse_file(SAMPLE)
    data, notes = wt.config_to_app_json(cf, SCHEMA, TMAP, today=TODAY)
    assert notes[0].text.startswith("EXPERIMENTAL")
    assert data["identification"]["creator"] == "WS500 Util"
    assert data["configuration"]["alternator"]["SHUNT_AMPS"] == 500
    assert data["dependencies"]["firmware"] == ["2.2.2+"]
    back = wt.app_json_to_config(wt.dump_app_json(data), SCHEMA, TMAP, today=TODAY)
    assert_matches_sample(wc.parse_text(back.text))


def test_app_export_with_template_keeps_everything_else():
    template = json.loads(APP_JSON.read_text(encoding="utf-8"))
    data, _ = wt.config_to_app_json(wc.parse_file(SAMPLE), SCHEMA, TMAP, template, TODAY)
    assert data == template                          # the template already matches the sample
    cf = wc.parse_file(SAMPLE)
    c = cf.find("CPA", 8)
    c.values[0] = "14.10"
    data, _ = wt.config_to_app_json(cf, SCHEMA, TMAP, template, TODAY)
    assert data["configuration"]["CPE"][0]["ACPT_BAT_V_SETPOINT"] == 14.1
    assert data["configuration"]["DCDC"] == template["configuration"]["DCDC"]
    assert data["components"] == template["components"]


def test_app_export_drops_what_it_cannot_express():
    src = SAMPLE.read_text(encoding="utf-8").replace("$CCN: 1,1,70,1,0,0,", "$CCN: 1,1,70,1,0,3,")
    src = src.replace("$CNG: 0,3300,0.2,0.2,0.2,0.45,0.42,0.47,0.38,0.04@", "$CNG: 0,3300,0.2,0.2,0.2,0.45,0.42,0.47,0.38,0.04,550@")
    data, notes = wt.config_to_app_json(wc.parse_text(src), SCHEMA, TMAP, today=TODAY)
    t = notes_text(notes)
    assert "Enable-OSE: value 3 cannot be shown as on/off" in t
    assert "EGT_Setpoint: value 550 has no place" in t


def test_cli_smoke():
    import contextlib
    import io
    out = HERE / "testdata" / "_cli_out.txt"
    try:
        with contextlib.redirect_stderr(io.StringIO()):
            assert wt.main(["readout", str(READOUT), "-o", str(out)]) == 0
        assert wc.parse_file(out).find("SCA") is not None
    finally:
        out.unlink(missing_ok=True)


# -- golden files (shared with the browser version's tests) ----------------------

GOLDEN = HERE / "testdata" / "golden"
GOLDEN_APP = "WS500 Util (test)"


def golden_outputs() -> dict[str, str]:
    """Every output the browser port must reproduce exactly (line endings
    aside). Regenerate with:  WS500_UPDATE_GOLDEN=1 python test_transfer.py"""
    out: dict[str, str] = {}
    r = wt.readout_to_config(READOUT.read_text(encoding="utf-8"), SCHEMA, TMAP, READOUT.name, TODAY, GOLDEN_APP)
    out["readout.cfg.txt"], out["readout.report.txt"] = r.text, r.report()
    cst = HERE / "testdata" / "readout_guide_cst.log"
    r = wt.readout_to_config(cst.read_text(encoding="utf-8"), SCHEMA, TMAP, cst.name, TODAY, GOLDEN_APP)
    out["cst.cfg.txt"], out["cst.report.txt"] = r.text, r.report()
    r = wt.app_json_to_config(APP_JSON.read_text(encoding="utf-8"), SCHEMA, TMAP, APP_JSON.name, TODAY, GOLDEN_APP)
    out["app.cfg.txt"], out["app.report.txt"] = r.text, r.report()
    cf = wc.parse_file(SAMPLE)
    out["send.txt"] = wt.send_instructions(cf, SCHEMA, TMAP, "ALT_APS160v14", TODAY, GOLDEN_APP)
    out["paste.txt"] = wt.paste_block(cf, SCHEMA)
    out["read.txt"] = wt.read_instructions(TMAP)
    data, notes = wt.config_to_app_json(cf, SCHEMA, TMAP, None, TODAY)
    out["export.json"] = wt.dump_app_json(data)
    out["export.notes.txt"] = "\n".join(n.render() for n in notes)
    return out


def _norm(s: str) -> str:
    return s.replace("\r\n", "\n")


def test_golden_files():
    import os
    outs = golden_outputs()
    if os.environ.get("WS500_UPDATE_GOLDEN"):
        GOLDEN.mkdir(exist_ok=True)
        for name, text in outs.items():
            (GOLDEN / name).write_text(_norm(text), encoding="utf-8", newline="\n")
    for name, text in outs.items():
        want = (GOLDEN / name).read_text(encoding="utf-8")
        assert _norm(text) == _norm(want), f"{name} differs from testdata/golden (WS500_UPDATE_GOLDEN=1 to refresh)"


def main() -> int:
    tests = [(n, f) for n, f in globals().items() if n.startswith("test_") and callable(f)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"PASS {name}")
        except Exception as e:  # noqa: BLE001
            failed += 1
            print(f"FAIL {name}: {type(e).__name__}: {e}")
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
