// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Paul (nfbr.net)
// Port of test_roundtrip.py for the browser parser, plus Python-parity checks.
// Run:  node --test web/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as wc from "../ws_config.js";
import { APP } from "../version.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SAMPLE = path.join(ROOT, "samples", "ALT_APS160v14.txt");
const readSample = () => fs.readFileSync(SAMPLE, "utf8");
const schema = JSON.parse(fs.readFileSync(path.join(ROOT, "ws_schema.json"), "utf8"));
const byCode = wc.schemaByCode(schema);

test("parse sample", () => {
  const cf = wc.parseText(readSample());
  assert.deepEqual(cf.commands.map((c) => [c.code, c.profile]), [
    ["CCN", null], ["SCA", null], ["SCT", null], ["SCN", null],
    ["SCO", null], ["CNG", null], ["DEP", null],
    ["CPA", 8], ["CPO", 8], ["CPF", 8], ["CPP", 8], ["CPE", 8], ["CPB", 8],
  ]);
  assert.equal(cf.svMultiplier, 4.0);
});

test("round-trip with no edits is byte-identical", () => {
  const src = readSample();
  assert.equal(wc.renderFile(wc.parseText(src)), src);
});

test("editing one field changes exactly one line", () => {
  const src = readSample();
  const cf = wc.parseText(src);
  const sca = cf.find("SCA");
  sca.values[1] = "105";
  sca.dirty = true;
  const a = wc.pySplitlines(src), b = wc.pySplitlines(wc.renderFile(cf));
  const diffs = a.map((l, i) => (l !== b[i] ? i : -1)).filter((i) => i >= 0);
  assert.equal(diffs.length, 1);
  assert.ok(b[diffs[0]].includes("105"));
});

test("voltage conversion", () => {
  const vbat = byCode.CPA.fields[0];
  assert.equal(vbat.scale, "V");
  assert.equal(wc.fileToDisplay("14.0", vbat, 4.0), "56.00");
  assert.equal(wc.displayToFile("56.0", vbat, 4.0), "14.00");
});

test("validation", () => {
  const vbat = byCode.CPA.fields[0];
  assert.deepEqual(wc.validate("14.0", vbat), [true, ""]);
  assert.equal(wc.validate("99.0", vbat)[0], false);
  assert.equal(wc.validate("abc", vbat)[0], false);
  assert.deepEqual(wc.validate("99.0", vbat), [false, "> max (16.5)"]);
  assert.deepEqual(wc.validate("-1", vbat), [false, "< min (0.0)"]);
  const name = byCode.SCN.fields[1];
  assert.deepEqual(wc.validate("a b", name), [false, "no spaces, commas, or '@'"]);
  assert.deepEqual(wc.validate("x".repeat(19), name), [false, "max length 18"]);
});

test("save then save again preserves both edits and is idempotent", () => {
  const cf = wc.parseText(readSample());
  cf.find("CPA", 8).values[0] = "14.10";
  cf.find("CPA", 8).dirty = true;
  let text = wc.renderFile(cf);
  wc.markSaved(cf);
  assert.ok(text.includes("$CPA:8 14.10,"));
  cf.find("CPF", 8).values[0] = "13.40";
  cf.find("CPF", 8).dirty = true;
  text = wc.renderFile(cf);
  wc.markSaved(cf);
  assert.ok(text.includes("$CPA:8 14.10,"), "first edit lost");
  assert.ok(text.includes("$CPF:8 13.40,"), "second edit missing");
  assert.equal(wc.renderFile(cf), text, "re-save without edits changed content");
});

test("CRLF and LF both round-trip byte-identical", () => {
  const lf = readSample().replace(/\r\n/g, "\n");
  const crlf = lf.replace(/\n/g, "\r\n");
  const cf = wc.parseText(crlf);
  assert.equal(cf.newline, "\r\n");
  assert.equal(wc.renderFile(cf), crlf);
  assert.equal(wc.renderFile(wc.parseText(lf)), lf);
  const noTrail = lf.replace(/\n$/, "");
  assert.equal(wc.renderFile(wc.parseText(noTrail)), noTrail);
});

test("UTF-8 BOM survives a round trip and an edit", () => {
  const src = "﻿" + readSample();
  const cf = wc.parseText(src);
  assert.equal(wc.renderFile(cf), src);
  cf.find("SCA").values[1] = "105";
  cf.find("SCA").dirty = true;
  assert.ok(wc.renderFile(cf).startsWith("﻿# Configuration file"));
});

test("setHeaderBlock shifts lineIndex both ways", () => {
  const cf = wc.parseText(readSample());
  const first = cf.commands[0];
  const orig = first.lineIndex;
  const oldCount = cf.headerComments().length;
  const header = Array(4).fill(["# new line 1", "# new line 2", "# new line 3"]).flat().join("\n");
  cf.setHeaderBlock(header);
  assert.equal(first.lineIndex, orig + 12 - oldCount);
  const out = wc.pySplitlines(wc.renderFile(cf));
  assert.ok(out[first.lineIndex].startsWith(`$${first.code}`));

  const cf2 = wc.parseText(readSample());
  const first2 = cf2.commands[0];
  const orig2 = first2.lineIndex;
  const count2 = cf2.headerComments().length;
  cf2.setHeaderBlock("# only one");
  assert.equal(first2.lineIndex, orig2 + 1 - count2);
});

test("valuesEqual is type-aware", () => {
  const I = { type: "int" }, F = { type: "float" }, S = { type: "string" };
  assert.ok(wc.valuesEqual("0", 0, I));
  assert.ok(wc.valuesEqual("00", 0, I));
  assert.ok(!wc.valuesEqual("0", 1, I));
  assert.ok(wc.valuesEqual("0", 0, F));
  assert.ok(wc.valuesEqual("0.0", 0, F));
  assert.ok(wc.valuesEqual("0.00", 0.0, F));
  assert.ok(!wc.valuesEqual("0.01", 0.0, F));
  assert.ok(wc.valuesEqual("foo", "foo", S));
  assert.ok(!wc.valuesEqual("foo", "bar", S));
});

test("compareNumeric", () => {
  assert.ok(wc.compareNumeric("5", { gt: 0 }));
  assert.ok(!wc.compareNumeric("0", { gt: 0 }));
  assert.ok(wc.compareNumeric("0", { gte: 0 }));
  assert.ok(wc.compareNumeric("-1", { lt: 0 }));
  assert.ok(!wc.compareNumeric("0", { lt: 0 }));
  assert.ok(wc.compareNumeric("0", { lte: 0 }));
  assert.ok(wc.compareNumeric("5", { gt: 0, lt: 10 }));
  assert.ok(!wc.compareNumeric("15", { gt: 0, lt: 10 }));
  assert.ok(!wc.compareNumeric("foo", { gt: 0 }));
});

test("rpmBucketPrefix", () => {
  assert.equal(wc.rpmBucketPrefix("3200", 1), "RPM 0-400: ");
  assert.equal(wc.rpmBucketPrefix("3200", 4), "RPM 1200-1600: ");
  assert.equal(wc.rpmBucketPrefix("3200", 8), "RPM 2800+ : ");
  assert.equal(wc.rpmBucketPrefix("0", 1), "");
  assert.equal(wc.rpmBucketPrefix("-3200", 1), "RPM 0-400: ");
  assert.equal(wc.rpmBucketPrefix("3299", 1), "RPM 0-400: ");
  assert.equal(wc.rpmBucketPrefix("foo", 1), "");
});

test("canonicalizeHeader", () => {
  assert.equal(wc.canonicalizeHeader(""), "#");
  assert.equal(wc.canonicalizeHeader("\n"), "#\n#");
  const src = "# already commented\n. sentinel\n#";
  assert.equal(wc.canonicalizeHeader(src), src);
  assert.equal(wc.canonicalizeHeader("plain line"), "# plain line");
  assert.equal(wc.canonicalizeHeader("first\n# second\nthird"), "# first\n# second\n# third");
  assert.equal(wc.canonicalizeHeader("   # indented"), "   # indented");
});

test("Python-compatible number parsing and formatting", () => {
  assert.equal(wc.pyInt(" 12 "), 12);
  assert.equal(wc.pyInt("1_000"), 1000);
  assert.equal(wc.pyInt("1.0"), null);
  assert.equal(wc.pyInt(""), null);
  assert.equal(wc.pyFloat("-0.00"), -0);
  assert.equal(wc.pyFloat("1e3"), 1000);
  assert.equal(wc.pyFloat("abc"), null);
  assert.equal(wc.pyFloat("1."), 1);
  assert.equal(wc.pyFixed(0.125, 2), "0.12");   // exact tie -> half-even
  assert.equal(wc.pyFixed(0.375, 2), "0.38");
  assert.equal(wc.pyFixed(2.675, 2), "2.67");   // binary value is below the tie
  assert.equal(wc.pyFixed(-0, 2), "-0.00");
  assert.equal(wc.pyFixed(14.1, 2), "14.10");
  assert.equal(wc.pyG(4.0), "4");
  assert.equal(wc.pyG(16.5 * 2.67), "44.055");
  assert.equal(wc.pyG(1e-7), "1e-07");
  assert.equal(wc.pyRound(2.5), 2);
  assert.equal(wc.pyRound(3.5), 4);
  assert.equal(wc.pyStr(0, "float"), "0.0");
  assert.equal(wc.pyStr(0, "int"), "0");
});

test("normalizeFileString keeps literal text fields and pads floats", () => {
  assert.equal(wc.normalizeFileString("14.0", { type: "float", decimals: 2 }), "14.00");
  assert.equal(wc.normalizeFileString("-0.00", { type: "float", as: "text" }), "-0.00");
  assert.equal(wc.normalizeFileString("007", { type: "int" }), "7");
  assert.equal(wc.normalizeFileString("x", { type: "int" }), "x");
});

test("summary generator lists non-default fields", () => {
  const cf = wc.parseText(readSample());
  const text = wc.generateSummary(cf, byCode, "ALT_APS160v14", "2026-11-29");
  const lines = text.split("\n");
  assert.equal(lines[0], "# Configuration: ALT_APS160v14");
  assert.equal(lines[1], "# Generated: 2026-11-29");
  assert.ok(lines.includes("# $CPA:8  -  Charge Profile - ACCEPT"));
  assert.ok(lines.includes("#   VBat Set Point: 56.00 V   (default: 57.60 V)"));
  assert.ok(lines.includes("#   SV_Override: 48V   (default: Auto)"));
  assert.ok(!text.includes("$DEP"), "hidden command must not be summarised");
  assert.ok(lines.every((l) => l.startsWith("#")));
});

test("version.js matches _version.py", () => {
  const py = fs.readFileSync(path.join(ROOT, "_version.py"), "utf8");
  for (const [key, value] of Object.entries(APP)) {
    const m = new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m").exec(py);
    assert.ok(m, `${key} missing from _version.py`);
    assert.equal(value, m[1], `${key} drifted`);
  }
});

test("every schema field resolves to a known editor and default", () => {
  for (const cmd of schema.commands) {
    for (const f of cmd.fields) {
      assert.ok(["int", "float", "string", "csv_strings"].includes(f.type), `${cmd.code}.${f.name}`);
      if (f.as === "choices" || f.as === "dropdown") assert.ok(f.choices?.length, `${cmd.code}.${f.name}`);
    }
  }
});
