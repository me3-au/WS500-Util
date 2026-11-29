// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Paul (nfbr.net)
/**
 * Wakespeed WS500 config file parser / writer / schema model - browser port
 * of ws_config.py. No DOM dependency, so Node can test it (web/test/).
 *
 * File format (per Wakespeed Communications and Configuration Guide v2.6.1):
 *   - Lines beginning with '#' or '.' are comments / sentinel.
 *   - Blank lines preserved.
 *   - Command lines look like one of:
 *         $XXX: <csv...>@        (system command)
 *         $CPx:n <csv...>@       (charge profile command, n = 7 or 8)
 *   - Voltages and amps in CPx commands are 12V / 500Ah normalized in the
 *     file. The UI scales for display only; storage is always normalized.
 *
 * Parity notes: Python semantics that matter for byte-identical round trips
 * are reproduced by the py* helpers below - str.splitlines(), str.strip()'s
 * whitespace set (U+FEFF is NOT whitespace in Python, unlike JS trim()),
 * int()/float() parsing, and '{:.Nf}' formatting (round-half-even on exact
 * binary ties, '-0.00' for negative zero).
 */

// ---------------------------------------------------------------------------
// Python-compatible primitives
// ---------------------------------------------------------------------------

// Python str.isspace() set (str.strip() with no args strips these).
const PY_WS = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const RE_LSTRIP = new RegExp(`^[${PY_WS}]+`);
const RE_RSTRIP = new RegExp(`[${PY_WS}]+$`);

export const pyLstrip = (s) => s.replace(RE_LSTRIP, "");
export const pyRstrip = (s) => s.replace(RE_RSTRIP, "");
export const pyStrip = (s) => pyRstrip(pyLstrip(s));

// Python str.splitlines() boundaries.
// Built from a string so the source file stays pure ASCII.
const LB_CLASS = "[\\n\\r\\v\\f\\x1c\\x1d\\x1e\\x85\\u2028\\u2029]";
const RE_LINEBREAK = new RegExp(`\\r\\n|${LB_CLASS}`);
const RE_ENDS_LINEBREAK = new RegExp(`(?:\\r\\n|${LB_CLASS})$`);

/** Python str.splitlines() (no keepends). */
export function pySplitlines(text) {
  if (text === "") return [];
  const parts = text.split(RE_LINEBREAK);
  if (RE_ENDS_LINEBREAK.test(text)) parts.pop();
  return parts;
}

const DIGITS = String.raw`\d+(?:_\d+)*`;
const RE_PY_INT = new RegExp(`^[+-]?${DIGITS}$`);
const RE_PY_FLOAT = new RegExp(
  `^[+-]?(?:${DIGITS}(?:\\.(?:${DIGITS})?)?|\\.${DIGITS})(?:[eE][+-]?${DIGITS})?$`);
const RE_PY_SPECIAL = /^([+-]?)(inf|infinity|nan)$/i;

/** Python int(str). Returns null where Python raises ValueError. */
export function pyInt(s) {
  if (typeof s === "number") return Number.isFinite(s) ? Math.trunc(s) : null;
  if (typeof s !== "string") return null;
  const t = pyStrip(s);
  if (!RE_PY_INT.test(t)) return null;
  const n = Number(t.replace(/_/g, ""));
  return Object.is(n, -0) ? 0 : n;
}

/** Python float(str). Returns null where Python raises ValueError. */
export function pyFloat(s) {
  if (typeof s === "number") return s;
  if (typeof s !== "string") return null;
  const t = pyStrip(s);
  const sp = RE_PY_SPECIAL.exec(t);
  if (sp) {
    if (sp[2].toLowerCase() === "nan") return NaN;
    return sp[1] === "-" ? -Infinity : Infinity;
  }
  if (!RE_PY_FLOAT.test(t)) return null;
  return Number(t.replace(/_/g, ""));
}

/** Add 1 to the last digit of a decimal digit string, carrying left. */
function incrementDigits(digits) {
  const arr = digits.split("");
  let i = arr.length - 1;
  while (i >= 0) {
    if (arr[i] === "9") { arr[i] = "0"; i--; }
    else { arr[i] = String(Number(arr[i]) + 1); return arr.join(""); }
  }
  return "1" + arr.join("");
}

/** Python f"{x:.{d}f}". */
export function pyFixed(x, d) {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf";
  const neg = x < 0 || Object.is(x, -0);
  const ax = Math.abs(x);
  if (ax >= 1e21) return (neg ? "-" : "") + ax.toFixed(d);
  // toFixed(100) is the exact decimal expansion for every double >= ~3.5e-15;
  // below that, the value rounds to zero at any sane `d` anyway.
  const exact = ax.toFixed(100);
  const [ip, fp] = exact.split(".");
  const keep = fp.slice(0, d);
  const rest = fp.slice(d);
  let digits = ip + keep;
  let up = false;
  if (rest[0] > "5") up = true;
  else if (rest[0] === "5") {
    if (/[1-9]/.test(rest.slice(1))) up = true;
    else up = Number(digits[digits.length - 1]) % 2 === 1;   // exact tie: half-even
  }
  if (up) digits = incrementDigits(digits);
  const intLen = digits.length - d;
  let out = d > 0 ? `${digits.slice(0, intLen)}.${digits.slice(intLen)}` : digits;
  if (out.startsWith(".")) out = "0" + out;
  return (neg ? "-" : "") + out;
}

/** Python f"{x:g}" (6 significant digits, trailing zeros stripped). */
export function pyG(x) {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf";
  if (x === 0) return Object.is(x, -0) ? "-0" : "0";
  const [mant, expStr] = x.toExponential(5).split("e");
  const exp = Number(expStr);
  const strip = (s) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);
  if (exp >= -4 && exp < 6) return strip(pyFixed(x, 5 - exp));
  const sign = exp < 0 ? "-" : "+";
  return `${strip(mant)}e${sign}${String(Math.abs(exp)).padStart(2, "0")}`;
}

/**
 * Python str() of a schema JSON value. JSON loses Python's int/float
 * distinction, so the field's `type` tells us whether 0 was written 0.0.
 */
export function pyStr(v, type) {
  if (v === undefined || v === null) return "";
  if (typeof v === "number") {
    if (type === "float" && Number.isInteger(v)) return `${v}.0`;
    return String(v);
  }
  if (typeof v === "boolean") return v ? "True" : "False";
  return String(v);
}

/** Python len(str) - counts code points, not UTF-16 units. */
const pyLen = (s) => [...s].length;

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

export function schemaByCode(schema) {
  const out = {};
  for (const cmd of schema.commands) out[cmd.code] = cmd;
  return out;
}

// Match a command line (applied to a stripped line). Examples matched:
//   $CCN: 1,1,70,1,...,0@
//   $CPA:8 14.0,30,0,0@
//   $CPA:810.4,0,20,0@        (no space after n)
//   $DEP: AREG2.2.2@
const CMD_RE = new RegExp(
  `^[${PY_WS}]*\\$(?<code>[A-Z]{3}):(?<prof>\\d+)?[${PY_WS}]*(?<body>[^@]*)(?<at>@)?[${PY_WS}]*$`);

// ---------------------------------------------------------------------------
// Parsed file model
// ---------------------------------------------------------------------------

export class CommandLine {
  constructor({ code, profile, values, rawOriginal, lineIndex }) {
    this.code = code;               // e.g. "CCN"
    this.profile = profile;         // e.g. 8 for CPA:8, else null
    this.values = values;           // one string per CSV field, trimmed
    this.rawOriginal = rawOriginal; // original line as read
    this.lineIndex = lineIndex;     // 0-based index in source file
    this.dirty = false;
  }

  /** Render back to file format. Always uses canonical spacing. */
  render() {
    const body = this.values.join(",");
    if (this.profile !== null) return `$${this.code}:${this.profile} ${body}@`;
    return `$${this.code}: ${body}@`;
  }
}

export class ConfigFile {
  constructor({ lines = [], newline = "\n", hadTrailingNewline = true } = {}) {
    this.lines = lines;                 // original lines, no terminators
    this.commands = [];
    this.newline = newline;             // "\n" or "\r\n"
    this.hadTrailingNewline = hadTrailingNewline;
  }

  /** System-voltage multiplier from $SCO field 3 (SV_Override). 0 = auto -> 1. */
  get svMultiplier() {
    for (const c of this.commands) {
      if (c.code === "SCO" && c.values.length >= 3) {
        const v = pyFloat(c.values[2]);
        if (v === null) return 1.0;
        return v > 0 ? v : 1.0;
      }
    }
    return 1.0;
  }

  find(code, profile = null) {
    return this.commands.find((c) => c.code === code && c.profile === profile) ?? null;
  }

  /** Top contiguous block of comment / blank lines. */
  headerComments() {
    const out = [];
    for (const ln of this.lines) {
      const s = pyLstrip(ln);
      if (s.startsWith("#") || s.startsWith(".") || s === "") out.push(ln);
      else break;
    }
    return out;
  }

  /** Replace the top comment block; shift each command's lineIndex by the delta. */
  setHeaderBlock(text) {
    const newLines = pySplitlines(text);
    const oldCount = this.headerComments().length;
    const delta = newLines.length - oldCount;
    this.lines = newLines.concat(this.lines.slice(oldCount));
    if (delta) for (const c of this.commands) c.lineIndex += delta;
  }
}

// ---------------------------------------------------------------------------
// Parsing / rendering
// ---------------------------------------------------------------------------

export function parseText(text) {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const hadTrailing = text.endsWith("\n") || text.endsWith("\r");
  const lines = pySplitlines(text);
  const cf = new ConfigFile({ lines, newline, hadTrailingNewline: hadTrailing });
  lines.forEach((line, i) => {
    const stripped = pyStrip(line);
    if (!stripped || stripped.startsWith("#") || stripped.startsWith(".")) return;
    if (!stripped.startsWith("$")) return;
    const m = CMD_RE.exec(stripped);
    if (!m) return;
    // rstrip trailing comma garbage
    const body = pyStrip(pyStrip(m.groups.body).replace(/,+$/, ""));
    const values = body ? body.split(",").map(pyStrip) : [];
    const profile = m.groups.prof ? Number(m.groups.prof) : null;
    cf.commands.push(new CommandLine({
      code: m.groups.code, profile, values, rawOriginal: line, lineIndex: i,
    }));
  });
  return cf;
}

/** Reconstruct file text: dirty commands re-rendered, everything else verbatim. */
export function renderFile(cf) {
  const byIndex = new Map(cf.commands.map((c) => [c.lineIndex, c]));
  const out = cf.lines.map((original, i) => {
    const c = byIndex.get(i);
    return c && c.dirty ? c.render() : original;
  });
  let text = out.join(cf.newline);
  if (out.length && cf.hadTrailingNewline) text += cf.newline;
  return text;
}

/**
 * Call after the rendered text has been written somewhere (file handle or
 * download). Mirrors the post-write half of ws_config.save_file: syncs
 * cf.lines so a later save with no further edits reflects what was written.
 */
export function markSaved(cf) {
  for (const c of cf.commands) {
    if (c.dirty) {
      const rendered = c.render();
      cf.lines[c.lineIndex] = rendered;
      c.rawOriginal = rendered;
      c.dirty = false;
    }
  }
}

// ---------------------------------------------------------------------------
// Validation / conversion
// ---------------------------------------------------------------------------

/** Returns [ok, errorMessage]. Empty is invalid for numerics. */
export function validate(valueStr, spec) {
  const t = spec.type ?? "string";
  if (t === "string" || t === "csv_strings") {
    const maxLen = spec.max_len;
    if (maxLen !== undefined && maxLen !== null && pyLen(valueStr) > maxLen) {
      return [false, `max length ${maxLen}`];
    }
    if (t === "string" && /[ ,@]/.test(valueStr)) return [false, "no spaces, commas, or '@'"];
    return [true, ""];
  }
  if (pyStrip(valueStr) === "") return [false, "required"];
  const v = t === "int" ? pyInt(valueStr) : pyFloat(valueStr);
  if (v === null) return [false, `not a ${t}`];
  return checkRange(v, spec);
}

function checkRange(v, spec) {
  const lo = spec.min, hi = spec.max;
  if (lo !== undefined && lo !== null && v < lo) return [false, `< min (${pyStr(lo, spec.type)})`];
  if (hi !== undefined && hi !== null && v > hi) return [false, `> max (${pyStr(hi, spec.type)})`];
  return [true, ""];
}

/** Validation for literal-preserving 'as: text' numeric editors (BC_Index). */
export function validateNumericText(txt, spec) {
  if (pyStrip(txt) === "") return [false, "required"];
  const v = spec.type === "float" ? pyFloat(txt) : pyInt(txt);
  if (v === null) return [false, `not a ${spec.type ?? "number"}`];
  return checkRange(v, spec);
}

/** UI value -> file value. scale 'V' divides by sv; 'A' passes through. */
export function displayToFile(valueStr, spec, sv) {
  if (spec.scale !== "V" || !pyStrip(valueStr)) return valueStr;
  const v = pyFloat(valueStr);
  if (v === null) return valueStr;
  return pyFixed(sv ? v / sv : v, 2);
}

export function fileToDisplay(valueStr, spec, sv) {
  if (spec.scale !== "V" || !pyStrip(valueStr)) return valueStr;
  const v = pyFloat(valueStr);
  if (v === null) return valueStr;
  return pyFixed(v * sv, 2);
}

// ---------------------------------------------------------------------------
// Dependency engine helpers
// ---------------------------------------------------------------------------

/** Compare a row's file value to a JSON literal under the controller's type. */
export function valuesEqual(a, b, spec) {
  const t = spec.type;
  if (t === "int") {
    const x = pyInt(a), y = pyInt(b);
    if (x === null || y === null) return String(a) === String(b);
    return x === y;
  }
  if (t === "float") {
    const x = pyFloat(a), y = pyFloat(b);
    if (x === null || y === null) return String(a) === String(b);
    return Math.abs(x - y) < 1e-9;
  }
  return String(a) === String(b);
}

/** gt/gte/lt/lte operators, AND-ed. False if `val` isn't numeric. */
export function compareNumeric(val, cond) {
  const v = pyFloat(val);
  if (v === null) return false;
  if ("gt" in cond && !(v > Number(cond.gt))) return false;
  if ("gte" in cond && !(v >= Number(cond.gte))) return false;
  if ("lt" in cond && !(v < Number(cond.lt))) return false;
  if ("lte" in cond && !(v <= Number(cond.lte))) return false;
  return true;
}

/**
 * 'RPM start-end: ' label for RFM bucket `index` (1..8). The guide rounds
 * RFM_RPM down to the nearest 100 before bucketing; bucket 8 has no upper
 * limit. '' when RFM_RPM is 0 or unparseable.
 */
export function rpmBucketPrefix(rfmRpmStr, index) {
  const f = pyFloat(rfmRpmStr);
  if (f === null || !Number.isFinite(f)) return "";
  const rfm = Math.abs(Math.trunc(f));
  if (rfm === 0) return "";
  const rangeDiv = (Math.floor(rfm / 100) * 100) / 8.0;
  const start = Math.trunc((index - 1) * rangeDiv);
  const end = Math.trunc(index * rangeDiv);
  if (index >= 8) return `RPM ${start}+ : `;
  return `RPM ${start}-${end}: `;
}

/** Every header line must start with '#' or '.'; blank -> '#', else '# ' prefix. */
export function canonicalizeHeader(text) {
  return text.split("\n").map((ln) => {
    const s = pyLstrip(ln);
    if (s === "") return "#";
    if (s.startsWith("#") || s.startsWith(".")) return ln;
    return "# " + ln;
  }).join("\n");
}

// ---------------------------------------------------------------------------
// Field formatting helpers (ports of the Qt-free bits of ws500_util.py)
// ---------------------------------------------------------------------------

export const specDecimals = (spec) => Math.trunc(Number(spec.decimals ?? 2));

/** Python round(x) to an integer: half-to-even. */
export function pyRound(x) {
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2);
  return Math.round(x) || 0;   // || 0 folds -0 to 0, as Python's int does
}

/** Numeric value -> the string we write to the file. */
export function formatFileNumber(value, spec) {
  if (spec.type === "int") return String(pyRound(value));
  return pyFixed(value, specDecimals(spec));
}

/** Re-format a file value to save formatting so page-load isn't "dirty". */
export function normalizeFileString(value, spec) {
  if (spec.as === "text") return value;
  if (spec.type === "int") {
    const n = pyInt(value);
    return n === null ? value : String(n);
  }
  if (spec.type === "float") {
    const f = pyFloat(value);
    return f === null ? value : formatFileNumber(f, spec);
  }
  return value;
}

/** The schema default as Python's str(spec.get("default", "")). */
export const defaultStr = (spec) => pyStr(spec.default ?? "", spec.type);

/** Type-aware "file value equals schema default" (Summary generator). */
export function isDefault(spec, fileValue) {
  const def = defaultStr(spec);
  if (spec.sensitive === "password") return fileValue === "" && def === "";
  if (spec.type === "int") {
    const a = pyInt(fileValue), b = pyInt(def);
    if (a === null || b === null) return pyStrip(fileValue) === pyStrip(def);
    return a === b;
  }
  if (spec.type === "float") {
    const a = pyFloat(fileValue), b = pyFloat(def);
    if (a === null || b === null) return pyStrip(fileValue) === pyStrip(def);
    return Math.abs(a - b) < 1e-9;
  }
  return pyStrip(fileValue) === pyStrip(def);
}

/** Friendly rendering of a file value for the auto-generated summary. */
export function formatHuman(spec, fileValue, sv) {
  if (spec.sensitive === "password") {
    if (!fileValue) return "(none)";
    if (fileValue.startsWith(".")) return "(hidden)";
    return "(set)";
  }
  if (spec.bits) {
    const fi = pyInt(fileValue);
    if (fi === null) return fileValue;
    const labels = spec.bits.filter((b) => fi & Number(b.value)).map((b) => b.label);
    return labels.length ? `${fi} (${labels.join(", ")})` : String(fi);
  }
  if (spec.as === "choices" && spec.choices) {
    const fv = pyFloat(fileValue);
    if (fv === null) return fileValue;
    const c = spec.choices.find((ch) => Math.abs(Number(ch.value) - fv) < 1e-6);
    return c ? c.label : `${fileValue} (custom)`;
  }
  if (spec.type === "int" && spec.min === 0 && spec.max === 1) {
    const n = pyInt(fileValue);
    if (n === null) return fileValue;
    return n ? "On" : "Off";
  }
  if (spec.scale === "V" && sv) {
    const f = pyFloat(fileValue);
    return f === null ? fileValue : `${pyFixed(f * sv, specDecimals(spec))} V`;
  }
  if (spec.type === "float") {
    const f = pyFloat(fileValue);
    return f === null ? fileValue : pyFixed(f, specDecimals(spec));
  }
  return fileValue;
}

/** Sidebar layout shared by the UI and the summary generator. */
export const SIDEBAR_GROUPS = [
  ["System Config", ["SCN", "SCO", "SCA", "SCT", "CNG", "CCN"]],
  ["Battery Charging", ["CPB", "CPA", "CPO", "CPF", "CPP", "CPE"]],
];
export const HIDDEN_CODES = new Set(["DEP"]);

/** cf.commands in sidebar order, hidden codes omitted, leftovers last. */
export function orderedCommands(cf) {
  const byCode = new Map();
  for (const c of cf.commands) {
    if (!byCode.has(c.code)) byCode.set(c.code, []);
    byCode.get(c.code).push(c);
  }
  const out = [];
  const placed = new Set(HIDDEN_CODES);
  for (const [, codes] of SIDEBAR_GROUPS) {
    for (const code of codes) {
      out.push(...(byCode.get(code) ?? []));
      placed.add(code);
    }
  }
  for (const c of cf.commands) if (!placed.has(c.code)) out.push(c);
  return out;
}

/** Build a fresh header block listing every non-default field. */
export function generateSummary(cf, schemaMap, name, today) {
  const sv = cf.svMultiplier;
  const out = [
    `# Configuration: ${name || "(unnamed)"}`,
    `# Generated: ${today}`,
    "#",
    "# Non-default settings:",
  ];
  let anyNonDefault = false;
  for (const cmd of orderedCommands(cf)) {
    const spec = schemaMap[cmd.code];
    if (!spec) continue;
    const nonDefault = [];
    (spec.fields ?? []).forEach((fspec, i) => {
      if (i >= cmd.values.length) return;
      const val = cmd.values[i];
      if (isDefault(fspec, val)) return;
      nonDefault.push(`#   ${fspec.name}: ${formatHuman(fspec, val, sv)}`
        + `   (default: ${formatHuman(fspec, defaultStr(fspec), sv)})`);
    });
    if (nonDefault.length) {
      anyNonDefault = true;
      const cmdId = `$${cmd.code}` + (cmd.profile !== null ? `:${cmd.profile}` : "");
      out.push("#", `# ${cmdId}  -  ${spec.title ?? cmd.code}`, ...nonDefault);
    }
  }
  if (!anyNonDefault) out.push("#   (all fields at default)");
  out.push("#");
  return out.join("\n");
}
