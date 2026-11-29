// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Paul (nfbr.net)
/**
 * WS500 Util - browser UI. Port of ws500_util.py (PySide6) to plain DOM.
 *
 * Structure mirrors the desktop app so the two stay easy to compare:
 *   FieldRow    - one schema field: Field | Current | New | Range | Default | Notes
 *   CommandPage - one $XXX line: rows + Apply
 *   SummaryPage - config name, header notes, Generate New Summary
 *   PreviewPage - the file as it will be written
 *   App         - open / save, sidebar, cross-page dependency fan-out
 *
 * Everything runs locally: the file is read with the File API and written
 * back with the File System Access API (Chrome / Edge) or as a download.
 * Nothing is uploaded anywhere.
 *
 * Security: schema text (desc, prefix maps) is trusted and rendered as HTML.
 * Anything read from a config file goes through textContent / escapeHtml.
 */
import * as wc from "./ws_config.js";
import { APP } from "./version.js";

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const cmdId = (cmd) => `$${cmd.code}` + (cmd.profile !== null ? `:${cmd.profile}` : "");

/** Number inputs change value on wheel in some browsers - blur instead. */
function guardWheel(input) {
  input.addEventListener("wheel", () => {
    if (document.activeElement === input) input.blur();
  }, { passive: true });
}

let uid = 0;
const nextId = (p) => `${p}-${++uid}`;

// ---------------------------------------------------------------------------
// Modal dialogs (<dialog> based, promise-returning)
// ---------------------------------------------------------------------------

function showDialog({ title, body, buttons }) {
  return new Promise((resolve) => {
    const dlg = h("dialog", { class: "modal" });
    const content = typeof body === "string" ? h("div", { class: "modal-body", text: body }) : body;
    const btnRow = h("div", { class: "modal-buttons" });
    for (const b of buttons) {
      btnRow.append(h("button", {
        class: b.primary ? "btn primary" : b.danger ? "btn danger" : "btn",
        onclick: () => { dlg.close(); resolve(b.value); },
        text: b.label,
      }));
    }
    dlg.append(h("h2", { text: title }), content, btnRow);
    dlg.addEventListener("cancel", () => resolve(buttons.find((b) => b.cancel)?.value ?? null));
    dlg.addEventListener("close", () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  });
}

const alertDialog = (title, body) =>
  showDialog({ title, body, buttons: [{ label: "OK", value: true, primary: true, cancel: true }] });

const confirmDialog = (title, body, okLabel = "Proceed", { danger = false } = {}) =>
  showDialog({
    title, body, buttons: [
      { label: "Cancel", value: false, cancel: true },
      { label: okLabel, value: true, primary: !danger, danger },
    ],
  });

// ---------------------------------------------------------------------------
// FieldRow
// ---------------------------------------------------------------------------

const DIRECTION_CLASS = { Tx: "tx", Rx: "rx", "Rx/Tx": "rxtx", Internal: "internal" };

function directionBadge(direction) {
  const cls = DIRECTION_CLASS[direction];
  return cls ? `<span class="badge ${cls}">[${direction}]</span> ` : "";
}

function resolveKind(spec) {
  if (spec.sensitive === "password") return "password";
  if (spec.as === "text") return "text";
  if (spec.as === "choices" && spec.choices?.length) return "choices";
  if (spec.as === "dropdown" && spec.choices?.length) return "dropdown";
  if (spec.bits?.length) return "bitmask";
  const t = spec.type ?? "string";
  if (t === "int" && spec.min === 0 && spec.max === 1) return "checkbox";
  if (t === "int") return "int";
  if (t === "float") return "float";
  return "string";
}

class FieldRow {
  constructor(spec, fileValue, sv, onChange) {
    this.spec = spec;
    this.sv = sv;
    this.onChange = onChange;
    this.kind = resolveKind(spec);
    this.isPassword = this.kind === "password";
    this.preserve = !!spec.preserve_when_disabled;
    // Editors stay "clean" until the user interacts, so the literal file
    // value (e.g. '-0.00') is written back untouched.
    this.touched = false;
    this.depDisabled = false;
    this.unknownBits = 0;
    // Notes column state, priority top-down (see renderNote).
    this.noteEdit = "";
    this.noteEditClass = "";
    this.noteConstraint = "";
    this.noteDisabled = "";
    this.noteInfo = "";
    this.descPrefix = "";
    this.fileValue = wc.normalizeFileString(fileValue, spec);

    this.nameEl = h("div", { class: "cell name", text: spec.name });
    this.currentEl = h("div", { class: "cell current", "data-label": "Current" });
    this.editorEl = h("div", { class: "cell editor", "data-label": "New" });
    this.rangeEl = h("div", { class: "cell range muted", "data-label": "Valid range", text: this.rangeText() });
    this.defaultEl = h("div", { class: "cell default muted", "data-label": "Default", text: this.defaultText() });
    this.noteEl = h("div", { class: "cell note", "data-label": "Notes", "aria-live": "polite" });
    this.descBase = directionBadge(spec.direction ?? "") + (spec.desc ?? "");
    this.descEl = h("div", { class: "desc", html: this.descBase });

    this.buildEditor();
    this.el = h("div", { class: "row" },
      this.nameEl, this.currentEl, this.editorEl, this.rangeEl, this.defaultEl, this.noteEl, this.descEl);
    this.renderCurrent();
    this.renderNote();
    this.refreshVFileLabel();
  }

  // -- editors -----------------------------------------------------------

  buildEditor() {
    const spec = this.spec;
    const label = spec.name;
    const fv = this.fileValue;
    const onEdit = () => this.handleEdit();
    switch (this.kind) {
      case "password": {
        this.input = h("input", {
          type: "password", autocomplete: "new-password", "aria-label": label,
          placeholder: "(blank = keep device password)", maxlength: spec.max_len,
          oninput: onEdit,
        });
        this.editorEl.append(this.input);
        break;
      }
      case "checkbox": {
        this.input = h("input", { type: "checkbox", "aria-label": label, onchange: onEdit });
        this.editorEl.append(h("label", { class: "check" }, this.input, h("span", { class: "sr-only", text: label })));
        break;
      }
      case "bitmask": {
        this.bitChecks = [];
        const wrap = h("div", { class: "flow" });
        for (const bit of spec.bits) {
          const v = Number(bit.value);
          const cb = h("input", { type: "checkbox", onchange: onEdit });
          this.bitChecks.push([v, cb]);
          wrap.append(h("label", { class: "check", title: `bit value: ${v}` }, cb, ` ${bit.label}`));
        }
        this.bitValueEl = h("span", { class: "computed" });
        wrap.append(this.bitValueEl);
        this.editorEl.append(wrap);
        break;
      }
      case "choices": {
        this.choiceRadios = [];
        const name = nextId("choice");
        const wrap = h("div", { class: "flow", role: "radiogroup", "aria-label": label });
        const dec = wc.specDecimals(spec);
        for (const c of spec.choices) {
          const cv = Number(c.value);
          const valueStr = spec.type === "int" ? String(Math.trunc(cv)) : wc.pyFixed(cv, dec);
          const rb = h("input", { type: "radio", name, onchange: onEdit });
          this.choiceRadios.push([cv, rb]);
          wrap.append(h("label", { class: "check" }, rb, ` ${c.label} `, h("span", { class: "dim", text: `(${valueStr})` })));
        }
        this.editorEl.append(wrap);
        break;
      }
      case "dropdown": {
        this.input = h("select", { "aria-label": label, onchange: onEdit });
        for (const c of spec.choices) {
          const cv = Math.trunc(Number(c.value));
          this.input.append(h("option", { value: String(cv), text: `${cv} - ${c.label}` }));
        }
        this.editorEl.append(this.input);
        break;
      }
      case "int": {
        this.input = h("input", { type: "number", step: "1", inputmode: "numeric", "aria-label": label, oninput: onEdit });
        guardWheel(this.input);
        this.editorEl.append(this.input);
        break;
      }
      case "float": {
        const dec = wc.specDecimals(spec);
        this.input = h("input", {
          type: "number", step: String(10 ** -dec), inputmode: "decimal", "aria-label": label,
          oninput: onEdit,
          onchange: () => {   // tidy to the field's precision, as the Qt spinbox does
            const v = wc.pyFloat(this.input.value);
            if (v !== null && Number.isFinite(v)) this.input.value = wc.pyFixed(v, dec);
          },
        });
        guardWheel(this.input);
        this.editorEl.append(this.input);
        if (spec.scale === "V") {
          this.vFileEl = h("span", { class: "vfile dim" });
          this.editorEl.append(this.vFileEl);
        }
        break;
      }
      default: {   // text, string, csv_strings
        this.input = h("input", {
          type: "text", "aria-label": label, spellcheck: "false", autocomplete: "off",
          maxlength: this.kind === "string" ? spec.max_len : undefined, oninput: onEdit,
        });
        this.editorEl.append(this.input);
      }
    }
    this.setEditorValue(fv);
  }

  /** Set the editor to a file-form value (never marks the row touched). */
  setEditorValue(value) {
    const spec = this.spec;
    const def = wc.defaultStr(spec);
    switch (this.kind) {
      case "password":
        this.input.value = "";
        break;
      case "checkbox": {
        const n = wc.pyInt(value) ?? wc.pyInt(def) ?? 0;
        this.input.checked = !!n;
        break;
      }
      case "bitmask": {
        const fi = wc.pyInt(value) ?? wc.pyInt(def) ?? 0;
        let known = 0;
        for (const [v, cb] of this.bitChecks) { known |= v; cb.checked = !!(fi & v); }
        this.unknownBits = fi & ~known;
        this.refreshBitmaskLabel();
        break;
      }
      case "choices": {
        const target = wc.pyFloat(value) ?? wc.pyFloat(def) ?? 0;
        let matched = false;
        for (const [cv, rb] of this.choiceRadios) {
          const hit = !matched && Math.abs(cv - target) < 1e-6;
          rb.checked = hit;
          if (hit) matched = true;
        }
        break;
      }
      case "dropdown": {
        const target = wc.pyInt(value) ?? wc.pyInt(def) ?? 0;
        const key = String(target);
        if (![...this.input.options].some((o) => o.value === key)) {
          this.input.append(h("option", { value: key, text: `(custom: ${target})` }));
        }
        this.input.value = key;
        break;
      }
      case "int": {
        const n = wc.pyInt(value) ?? wc.pyInt(def) ?? 0;
        this.input.value = String(n);
        const lo = this.spec.min ?? -2147483648, hi = this.spec.max ?? 2147483647;
        this.intRange = [Math.min(lo, n), Math.max(hi, n)];
        this.input.min = String(this.intRange[0]);
        this.input.max = String(this.intRange[1]);
        break;
      }
      case "float": {
        const dec = wc.specDecimals(spec);
        let v = wc.pyFloat(value);
        if (v === null || !Number.isFinite(v)) v = wc.pyFloat(def) ?? 0;
        const isV = spec.scale === "V";
        if (isV) v *= this.sv;
        let lo = isV ? (spec.min ?? 0) * this.sv : (spec.min ?? -1e9);
        let hi = isV ? (spec.max ?? 0) * this.sv : (spec.max ?? 1e9);
        lo = Math.min(lo, v); hi = Math.max(hi, v);
        this.floatRange = [lo, hi];
        this.input.min = wc.pyFixed(lo, dec);
        this.input.max = wc.pyFixed(hi, dec);
        this.input.value = wc.pyFixed(v, dec);
        this.refreshVFileLabel();
        break;
      }
      default:
        this.input.value = String(value);
    }
  }

  handleEdit() {
    // Locked rows can't fire events, but a preserve_when_disabled row stays
    // editable on purpose (safety-critical fields) and must record edits.
    if (this.depDisabled && !this.preserve) return;
    this.touched = true;
    this.noteEdit = "";
    if (this.kind === "password") {
      const txt = this.input.value;
      const [ok, msg] = wc.validate(txt, this.spec);
      if (!ok) this.setEditNote(msg, "err");
      else if (txt) this.setEditNote("WILL SET DEVICE PASSWORD", "warn");
      else this.setEditNote("Will clear password slot in file.", "warn");
    } else {
      if (this.kind === "bitmask") this.refreshBitmaskLabel();
      if (this.kind === "float") this.refreshVFileLabel();
      const [, ok, msg] = this.readEditor();
      if (!ok) this.setEditNote(msg, "err");
      else this.setInvalid(false);
    }
    this.renderNote();
    this.onChange();
  }

  setEditNote(msg, cls) {
    this.noteEdit = msg;
    this.noteEditClass = cls;
    this.setInvalid(cls === "err", cls === "warn");
  }

  setInvalid(invalid, warn = false) {
    const target = this.input ?? this.editorEl;
    target.classList.toggle("invalid", invalid);
    target.classList.toggle("warn", warn);
  }

  /** Read the editor: [fileFormValue, ok, message]. */
  readEditor() {
    const spec = this.spec;
    switch (this.kind) {
      case "password": {
        const [ok, msg] = wc.validate(this.input.value, spec);
        return [this.input.value, ok, msg];
      }
      case "checkbox":
        return [this.input.checked ? "1" : "0", true, ""];
      case "bitmask": {
        let val = this.unknownBits;
        for (const [v, cb] of this.bitChecks) if (cb.checked) val |= v;
        return [String(val), true, ""];
      }
      case "choices": {
        const hit = this.choiceRadios.find(([, rb]) => rb.checked);
        return [hit ? wc.formatFileNumber(hit[0], spec) : this.fileValue, true, ""];
      }
      case "dropdown":
        return [String(wc.pyInt(this.input.value)), true, ""];
      case "int": {
        const raw = this.input.value;
        if (wc.pyStrip(raw) === "") return [raw, false, "required"];
        const n = wc.pyInt(raw);
        if (n === null) return [raw, false, "not a whole number"];
        const [lo, hi] = this.intRange;
        if (n < lo) return [raw, false, `< min (${lo})`];
        if (n > hi) return [raw, false, `> max (${hi})`];
        return [String(n), true, ""];
      }
      case "float": {
        const raw = this.input.value;
        const dec = wc.specDecimals(spec);
        if (wc.pyStrip(raw) === "") return [raw, false, "required"];
        const parsed = wc.pyFloat(raw);
        if (parsed === null || !Number.isFinite(parsed)) return [raw, false, "not a number"];
        // QDoubleSpinBox rounds its value to `decimals` before we read it.
        const v = Number(wc.pyFixed(parsed, dec));
        const [lo, hi] = this.floatRange;
        const unit = spec.scale === "V" ? " V" : "";
        if (v < Number(wc.pyFixed(lo, dec))) return [raw, false, `< min (${wc.pyG(lo)}${unit})`];
        if (v > Number(wc.pyFixed(hi, dec))) return [raw, false, `> max (${wc.pyG(hi)}${unit})`];
        const fileV = spec.scale === "V" && this.sv ? v / this.sv : v;
        return [wc.formatFileNumber(fileV, spec), true, ""];
      }
      case "text": {
        const [ok, msg] = wc.validateNumericText(this.input.value, spec);
        return [this.input.value, ok, msg];
      }
      default: {
        const [ok, msg] = wc.validate(this.input.value, spec);
        return [this.input.value, ok, msg];
      }
    }
  }

  /** [fileFormValue, ok] - what Apply would write for this row. */
  value() {
    if (this.depDisabled && !this.preserve) {
      return [wc.normalizeFileString(wc.defaultStr(this.spec), this.spec), true];
    }
    if (!this.touched && this.kind !== "string" && this.kind !== "text") return [this.fileValue, true];
    const [v, ok] = this.readEditor();
    return [v, ok];
  }

  isDirty() { return this.value()[0] !== this.fileValue; }

  // -- labels --------------------------------------------------------------

  rangeText() {
    const s = this.spec;
    if (this.kind === "checkbox") return "0 or 1 (checkbox)";
    if (this.kind === "bitmask") return `bitmask 0..${s.max ?? 255}`;
    if (this.kind === "dropdown") return `enum (${(s.choices ?? []).length} options)`;
    const t = s.type ?? "string";
    if (t === "string" || t === "csv_strings") return s.max_len ? `string (<= ${s.max_len} chars)` : "string";
    if (s.scale === "V" && this.sv && typeof s.min === "number" && typeof s.max === "number") {
      return `${wc.pyG(s.min * this.sv)} .. ${wc.pyG(s.max * this.sv)} V`;
    }
    return `${wc.pyStr(s.min, t)} .. ${wc.pyStr(s.max, t)}`;
  }

  defaultText() {
    const s = this.spec;
    const def = wc.defaultStr(s);
    if (this.kind === "checkbox") return def === "1" ? "On" : "Off";
    if (s.scale === "V" && this.sv) {
      const d = wc.pyFloat(def);
      if (d !== null) return wc.pyFixed(d * this.sv, wc.specDecimals(s));
    }
    if (this.kind === "dropdown" || this.kind === "choices") {
      const c = (s.choices ?? []).find((ch) => Math.abs(Number(ch.value) - Number(s.default)) < 1e-6);
      if (c) return `${def} (${c.label})`;
    }
    return def === "" ? "(empty)" : def;
  }

  renderCurrent() {
    const fv = this.fileValue;
    const s = this.spec;
    let html = escapeHtml(fv);
    let title = `file: ${fv}`;
    switch (this.kind) {
      case "password":
        html = !fv ? '<span class="dim">(empty)</span>' : fv.startsWith(".") ? "****" : escapeHtml(fv);
        title = "file value";
        break;
      case "checkbox": {
        const n = wc.pyInt(fv);
        if (n !== null) html = n ? "On" : "Off";
        break;
      }
      case "bitmask": {
        const fi = wc.pyInt(fv);
        if (fi !== null) {
          const labels = s.bits.filter((b) => fi & Number(b.value)).map((b) => b.label);
          html = labels.length ? `${fi} <span class="dim">(${escapeHtml(labels.join(", "))})</span>` : String(fi);
        }
        title = `file integer: ${fv}`;
        break;
      }
      case "choices":
      case "dropdown": {
        const f = this.kind === "choices" ? wc.pyFloat(fv) : wc.pyInt(fv);
        if (f !== null) {
          const c = s.choices.find((ch) => Math.abs(Number(ch.value) - f) < 1e-6);
          html = `${escapeHtml(fv)} <span class="dim">(${escapeHtml(c ? c.label : "custom")})</span>`;
        }
        break;
      }
      default:
        if (s.scale === "V") {
          const f = wc.pyFloat(fv);
          if (f !== null) {
            html = `<b>${wc.pyFixed(f * this.sv, wc.specDecimals(s))}</b> V <span class="dim">(system)</span>`
              + `<br><span class="dim mono">file: ${escapeHtml(fv)}</span>`;
          }
          title = `file (12V-norm): ${fv} x SV ${wc.pyG(this.sv)}`;
        } else if (s.scale === "A") {
          title = `file (500Ah-norm): ${fv}`;
        }
    }
    this.currentEl.innerHTML = html;
    this.currentEl.title = title;
  }

  refreshVFileLabel() {
    if (!this.vFileEl) return;
    let v;
    if (this.touched) {
      const p = wc.pyFloat(this.input.value);
      v = p === null ? null : (this.sv ? p / this.sv : p);
    } else {
      v = wc.pyFloat(this.fileValue);
    }
    this.vFileEl.textContent = v === null || !Number.isFinite(v)
      ? "" : `-> file: ${wc.pyFixed(v, wc.specDecimals(this.spec))}`;
  }

  refreshBitmaskLabel() {
    if (!this.bitValueEl) return;
    let val = this.unknownBits;
    for (const [v, cb] of this.bitChecks) if (cb.checked) val |= v;
    this.bitValueEl.textContent = `= ${val}`;
  }

  passwordStatus() {
    if (!this.fileValue) return ["File has no password", "dim"];
    if (this.fileValue === "1234") return ["File has default password (1234)", "err"];
    return ["File has custom password", "warn"];
  }

  renderNote() {
    let text = "", cls = "";
    if (this.noteEdit) { text = this.noteEdit; cls = this.noteEditClass; }
    else if (this.noteConstraint) { text = this.noteConstraint; cls = "err"; }
    else if (this.noteDisabled) { text = this.noteDisabled; cls = "dim italic"; }
    else if (this.noteInfo) { text = this.noteInfo; cls = "muted italic"; }
    else if (this.isPassword) { [text, cls] = this.passwordStatus(); }
    this.noteEl.textContent = text;
    this.noteEl.className = `cell note ${cls}`;
  }

  // -- page API ------------------------------------------------------------

  setDisabledByDep(disabled, reason = "") {
    if (disabled === this.depDisabled) {
      if (disabled && !this.preserve) this.setEditorValue(wc.defaultStr(this.spec));
      return;
    }
    this.depDisabled = disabled;
    const lock = disabled && !this.preserve;
    this.el.querySelectorAll(".editor input, .editor select").forEach((n) => { n.disabled = lock; });
    this.el.classList.toggle("dep-disabled", disabled);
    if (disabled) {
      if (!this.preserve) {
        this.setEditorValue(wc.defaultStr(this.spec));
        this.noteEdit = "";
        this.setInvalid(false);
        this.noteDisabled = reason ? `disabled by ${reason}` : "disabled";
      } else {
        this.noteDisabled = reason
          ? `not in use (${reason}) - kept editable for safety`
          : "not in use - kept editable for safety";
      }
    } else {
      this.noteDisabled = "";
    }
    this.renderNote();
  }

  setDescPrefix(prefix) {
    if (prefix === this.descPrefix) return;
    this.descPrefix = prefix;
    this.descEl.innerHTML = (prefix ? `<span class="dynamic">${prefix}</span>` : "") + this.descBase;
  }

  setConstraintError(msg) {
    if (this.depDisabled && !this.preserve) return;
    this.noteConstraint = msg;
    this.renderNote();
  }

  setInfoText(text) {
    this.noteInfo = text;
    this.renderNote();
  }

  /** Re-baseline after Apply or an external edit (Summary name sync). */
  resetTo(newFileValue) {
    this.fileValue = wc.normalizeFileString(newFileValue, this.spec);
    this.touched = false;
    this.noteEdit = "";
    this.setInvalid(false);
    this.setEditorValue(this.fileValue);
    this.renderCurrent();
    this.renderNote();
  }
}

// ---------------------------------------------------------------------------
// CommandPage
// ---------------------------------------------------------------------------

class CommandPage {
  constructor(app, cmd, spec, sv) {
    this.app = app;
    this.cmd = cmd;
    this.spec = spec;
    this.rows = [];
    this.rowByName = new Map();

    const fields = spec.fields ?? [];
    const list = h("div", { class: "rows" },
      h("div", { class: "row head", "aria-hidden": "true" },
        ...["Field", "Current", "New", "Valid range", "Default", "Notes"].map((t) => h("div", { class: "cell", text: t }))));

    fields.forEach((fspec, i) => {
      const fv = i < cmd.values.length ? cmd.values[i] : wc.defaultStr(fspec);
      const row = new FieldRow(fspec, fv, sv, () => app.onAnyRowChanged());
      this.rows.push(row);
      this.rowByName.set(fspec.name, row);
      list.append(row.el);
    });

    const extra = cmd.values.length - fields.length;
    let extraEl = null;
    if (extra > 0) {
      extraEl = h("div", { class: "extra" },
        h("p", { class: "warn", text: `Note: file has ${extra} additional value(s) not described in the schema (kept on save):` }),
        h("ul", {}, cmd.values.slice(fields.length).map((v, j) => h("li", { class: "mono", text: `[${fields.length + j}] = ${v}` }))));
    }

    this.applyBtn = h("button", { class: "btn primary", disabled: true, onclick: () => this.apply(), text: "Apply to file" });
    this.revertBtn = h("button", { class: "btn", disabled: true, onclick: () => this.revert(), text: "Revert" });
    this.rawEl = h("p", { class: "raw mono dim" });
    this.renderRaw();

    this.el = h("section", { class: "page", "data-page": cmdId(cmd) },
      h("header", { class: "page-head" },
        h("h1", {}, h("span", { class: "mono", text: cmdId(cmd) }), ` ${spec.title ?? cmd.code}`),
        spec.summary ? h("p", { class: "muted", text: spec.summary }) : null,
        this.rawEl),
      list,
      extraEl,
      h("footer", { class: "page-foot" }, this.revertBtn, this.applyBtn));
  }

  renderRaw() { this.rawEl.textContent = `Raw line: ${wc.pyStrip(this.cmd.rawOriginal)}`; }

  lookup(cmdCode, fieldName) {
    if (cmdCode === this.cmd.code) {
      const row = this.rowByName.get(fieldName);
      return row ? [row.value()[0], row.spec] : [null, null];
    }
    return this.app.globalLookup(cmdCode, fieldName);
  }

  refresh() {
    this.refreshDependencies();
    this.refreshConstraints();
    this.refreshPrefixes();
    const dirty = this.rows.some((r) => r.isDirty());
    this.applyBtn.disabled = !dirty;
    this.revertBtn.disabled = !(dirty || this.rows.some((r) => r.touched));
  }

  refreshPrefixes() {
    for (const row of this.rows) {
      let prefix = "";
      const pf = row.spec.prefix_from;
      if (pf) {
        const [val] = this.lookup(pf.command ?? this.cmd.code, pf.field);
        if (val !== null) prefix = pf.map?.[String(val)] ?? "";
      }
      const rb = row.spec.rpm_bucket;
      if (rb) {
        const [val] = this.lookup(rb.command ?? this.cmd.code, rb.field);
        if (val !== null) {
          const bp = wc.rpmBucketPrefix(val, Number(rb.index));
          if (bp) prefix = escapeHtml(bp) + prefix;
        }
      }
      row.setDescPrefix(prefix);
    }
  }

  refreshConstraints() {
    for (const row of this.rows) {
      const mf = row.spec.max_field;
      if (!mf) continue;
      const ctrl = this.rowByName.get(mf);
      if (!ctrl) continue;
      const rv = wc.pyFloat(row.value()[0]);
      const cv = wc.pyFloat(ctrl.value()[0]);
      if (rv === null || cv === null) { row.setConstraintError(""); continue; }
      row.setConstraintError(rv >= cv ? `must be < ${mf} (${wc.pyG(cv)})` : "");
    }
  }

  refreshDependencies() {
    for (const row of this.rows) {
      const dep = row.spec.disabled_when;
      if (!dep) continue;
      let res;
      if (dep.all_of) res = this.evalConditions(dep.all_of, "all");
      else if (dep.any_of) res = this.evalConditions(dep.any_of, "any");
      else res = this.evalConditions([dep], "any");
      const [match, reasons, active] = res;
      row.setDisabledByDep(match, reasons.join(" AND "));
      row.setInfoText(!match && active.length ? `Active: ${active.join(", ")}` : "");
    }
  }

  evalConditions(conditions, mode) {
    const reasons = [], active = [], per = [];
    for (const cond of conditions) {
      const field = cond.field;
      const [val, spec] = this.lookup(cond.command ?? this.cmd.code, field);
      const check = spec ?? { type: "string" };
      let matched = false;
      if (val !== null) {
        if ("not_values" in cond) matched = !cond.not_values.some((v) => wc.valuesEqual(val, v, check));
        else if ("values" in cond) matched = cond.values.some((v) => wc.valuesEqual(val, v, check));
        else if (["gt", "gte", "lt", "lte"].some((k) => k in cond)) matched = wc.compareNumeric(val, cond);
      }
      per.push(matched);
      const label = cond.active_label ?? field;
      if (matched) reasons.push(`${field}=${val}`);
      else active.push(val !== null ? `${label}=${val}` : label);
    }
    const overall = mode === "all" ? per.length > 0 && per.every(Boolean) : per.some(Boolean);
    return [overall, reasons, active];
  }

  revert() {
    for (const r of this.rows) r.resetTo(r.fileValue);
    this.app.onAnyRowChanged();
    this.app.setStatus(`${cmdId(this.cmd)}: pending edits discarded.`);
  }

  async apply() {
    const newValues = [];
    const bad = [];
    for (const r of this.rows) {
      const [v, ok] = r.value();
      if (!ok) bad.push(r.spec.name);
      newValues.push(v);
    }
    const byName = new Map(this.rows.map((r, i) => [r.spec.name, newValues[i]]));
    for (const r of this.rows) {
      const mf = r.spec.max_field;
      if (mf && byName.has(mf)) {
        const a = wc.pyFloat(byName.get(r.spec.name)), b = wc.pyFloat(byName.get(mf));
        if (a !== null && b !== null && a >= b) bad.push(`${r.spec.name} (must be < ${mf})`);
      }
    }
    if (bad.length) {
      await alertDialog("Validation errors",
        h("div", {}, h("p", { text: "Fix these fields before applying:" }), h("ul", {}, bad.map((b) => h("li", { text: b })))));
      return;
    }
    const pw = this.rows.find((r) => r.isPassword && r.touched);
    if (pw) {
      const newPw = pw.input.value;
      const body = newPw
        ? h("div", {},
          h("p", { text: "You are about to write a password value into the config file." }),
          h("p", { text: "When this file is loaded onto a regulator, the device's password will be set to:" }),
          h("p", { class: "mono big", text: newPw }),
          h("p", { text: "To leave the existing device password unchanged, clear the field instead." }))
        : h("div", {},
          h("p", { text: "You are about to clear the password value in this file." }),
          h("p", { text: `The current value in the file (${pw.fileValue ? `'${pw.fileValue}'` : "empty"}) will be removed. On the device, the existing password will NOT be changed (per the v2.6.1 guide).` }));
      if (!(await confirmDialog("Confirm password change", body, "Write password", { danger: !!newPw }))) return;
    }
    if (this.cmd.values.length > newValues.length) newValues.push(...this.cmd.values.slice(newValues.length));
    this.cmd.values = newValues;
    this.cmd.dirty = true;
    this.rows.forEach((r, i) => r.resetTo(newValues[i]));
    this.app.onCommandApplied(this);
  }
}

// ---------------------------------------------------------------------------
// SummaryPage
// ---------------------------------------------------------------------------

class SummaryPage {
  constructor(app) {
    this.app = app;
    const cf = app.cf;
    this.headerInitial = cf.headerComments().join("\n");

    this.nameInput = h("input", {
      type: "text", class: "name-input", maxlength: "18", spellcheck: "false", autocomplete: "off",
      "aria-label": "Configuration name", oninput: () => this.onNameTyped(),
    });
    this.nameInput.value = app.currentName();
    this.fileEl = h("p", { class: "dim" });
    this.notes = h("textarea", { class: "notes mono", rows: "14", spellcheck: "false", oninput: () => this.refresh() });
    this.notes.value = this.headerInitial;
    this.applyBtn = h("button", { class: "btn primary", disabled: true, onclick: () => this.apply(), text: "Apply to file" });

    const stats = h("dl", { class: "facts" },
      h("dt", { text: "System voltage" }), h("dd", { text: `x${wc.pyG(cf.svMultiplier)} (${wc.pyG(12 * cf.svMultiplier)} V, from $SCO SV_Override)` }),
      h("dt", { text: "Command lines" }), h("dd", { text: String(cf.commands.length) }),
      h("dt", { text: "Line endings" }), h("dd", { text: cf.newline === "\r\n" ? "CRLF (Windows) - preserved" : "LF - preserved" }),
      h("dt", { text: "Schema" }), h("dd", { text: `${APP.GUIDE_TITLE} v${APP.GUIDE_VERSION}` }));

    this.el = h("section", { class: "page", "data-page": "summary" },
      h("header", { class: "page-head" }, h("h1", { text: "Summary" }), this.fileEl),
      h("div", { class: "field-line" },
        h("label", { class: "strong", for: "cfg-name", text: "Configuration name" }),
        this.nameInput,
        h("span", { class: "muted small", text: "Syncs $SCN Reg Name, the page title and the save filename. No spaces, commas or @." })),
      stats,
      h("div", { class: "notes-head" },
        h("label", { class: "strong", text: "Header notes (saved with the file)" }),
        h("button", {
          class: "btn", onclick: () => this.generate(), text: "Generate New Summary",
          title: "Replace the notes with the config name, today's date, and every non-default field.",
        })),
      this.notes,
      h("footer", { class: "page-foot" }, this.applyBtn));
    this.nameInput.id = "cfg-name";
    this.setFile();
  }

  setFile() {
    const a = this.app;
    this.fileEl.textContent = a.fileName
      ? `File: ${a.fileName}${a.handle ? " - saves straight back to this file" : ""}`
      : "File: (not saved yet)";
  }

  onNameTyped() {
    // Reject spaces, commas and '@' at the keystroke, like the Qt validator.
    const clean = [...this.nameInput.value.replace(/[ ,@]/g, "")].slice(0, 18).join("");
    if (clean !== this.nameInput.value) {
      const pos = Math.max(0, (this.nameInput.selectionStart ?? clean.length) - (this.nameInput.value.length - clean.length));
      this.nameInput.value = clean;
      this.nameInput.setSelectionRange(pos, pos);
    }
    this.app.onSummaryNameEdited(clean);
    this.refresh();
  }

  setNameSilent(name) { this.nameInput.value = name; }

  refresh() {
    this.applyBtn.disabled = !(this.notes.value !== this.headerInitial || this.app.hasUnsavedModel());
  }

  generate() {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    this.notes.value = wc.generateSummary(this.app.cf, this.app.schemaMap, this.nameInput.value, today);
    this.refresh();
  }

  apply() {
    if (this.notes.value !== this.headerInitial) {
      const text = wc.canonicalizeHeader(this.notes.value.replace(/\r\n?/g, "\n"));
      this.app.cf.setHeaderBlock(text);
      this.app.headerUnsaved = true;
      this.notes.value = text;
      this.headerInitial = text;
    }
    this.app.onHeaderApplied();
  }
}

// ---------------------------------------------------------------------------
// PreviewPage
// ---------------------------------------------------------------------------

class PreviewPage {
  constructor(app) {
    this.app = app;
    this.pre = h("pre", { class: "preview mono" });
    this.el = h("section", { class: "page", "data-page": "preview" },
      h("header", { class: "page-head" },
        h("h1", { text: "File Preview" }),
        h("p", { class: "muted", text: "The file as it will be written. Shows applied edits; pending edits on a page appear here once you click Apply." })),
      this.pre);
  }

  refresh() {
    try { this.pre.textContent = wc.renderFile(this.app.cf); }
    catch (e) { this.pre.textContent = `<render error: ${e.message}>`; }
  }
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

const FSA_OPEN = "showOpenFilePicker" in window;
const FSA_SAVE = "showSaveFilePicker" in window;
const PICKER_TYPES = [{ description: "WS500 config", accept: { "text/plain": [".txt", ".cfg"] } }];

class App {
  constructor(schema) {
    this.schema = schema;
    this.schemaMap = wc.schemaByCode(schema);
    this.cf = null;
    this.handle = null;      // FileSystemFileHandle when we can write in place
    this.fileName = "";
    this.headerUnsaved = false;
    this.pages = [];
    this.navItems = [];

    this.main = document.getElementById("main");
    this.nav = document.getElementById("nav");
    this.navSelect = document.getElementById("nav-select");
    this.statusEl = document.getElementById("status");
    this.saveBtn = document.getElementById("btn-save");
    this.saveAsBtn = document.getElementById("btn-save-as");

    document.getElementById("btn-open").addEventListener("click", () => this.openPicker());
    document.getElementById("btn-about").addEventListener("click", () => this.showAbout());
    this.saveBtn.addEventListener("click", () => this.save());
    this.saveAsBtn.addEventListener("click", () => this.save({ saveAs: true }));
    this.navSelect.addEventListener("change", () => this.showPage(this.navSelect.value));
    this.fileInput = h("input", { type: "file", accept: ".txt,.cfg,text/plain", hidden: true,
      onchange: () => { const f = this.fileInput.files[0]; this.fileInput.value = ""; if (f) this.openFile(f, null); } });
    document.body.append(this.fileInput);

    this.saveBtn.textContent = FSA_SAVE ? "Save" : "Download";
    this.setupDragDrop();
    window.addEventListener("beforeunload", (e) => {
      if (this.hasUnsavedWork()) { e.preventDefault(); e.returnValue = ""; }
    });
    this.renderWelcome();
    this.updateChrome();
  }

  // -- state ---------------------------------------------------------------

  hasUnsavedModel() {
    return !!this.cf && (this.headerUnsaved || this.cf.commands.some((c) => c.dirty));
  }

  hasPendingEdits() {
    return this.pages.some((p) => p.rows.some((r) => r.isDirty()))
      || (!!this.summary && this.summary.notes.value !== this.summary.headerInitial);
  }

  hasUnsavedWork() { return this.hasUnsavedModel() || this.hasPendingEdits(); }

  currentName() {
    const scn = this.cf?.find("SCN");
    return scn && scn.values.length > 1 ? scn.values[1] : "";
  }

  suggestedName() {
    const n = this.currentName();
    return n ? `${n}.txt` : (this.fileName || "config.txt");
  }

  setStatus(msg, cls = "") {
    this.statusEl.textContent = msg;
    this.statusEl.className = `status ${cls}`;
  }

  updateChrome() {
    const name = this.currentName() || this.fileName;
    document.title = name ? `${name} - ${APP.APP_NAME}` : `${APP.APP_NAME} ${APP.VERSION}`;
    document.getElementById("doc-name").textContent = name || "";
    const unsaved = this.hasUnsavedModel();
    this.saveBtn.disabled = !this.cf;
    this.saveAsBtn.disabled = !this.cf;
    this.saveBtn.classList.toggle("attention", unsaved);
    document.getElementById("unsaved-dot").hidden = !unsaved;
  }

  // -- open ------------------------------------------------------------------

  async confirmDiscard() {
    if (!this.hasUnsavedWork()) return true;
    return confirmDialog("Discard changes?",
      "This config has edits that haven't been saved. Opening another file discards them.", "Discard", { danger: true });
  }

  async openPicker() {
    if (!(await this.confirmDiscard())) return;
    if (FSA_OPEN) {
      try {
        const [handle] = await window.showOpenFilePicker({ types: PICKER_TYPES, excludeAcceptAllOption: false });
        await this.openFile(await handle.getFile(), handle);
      } catch (e) {
        if (e.name !== "AbortError") this.setStatus(`Open failed: ${e.message}`, "err");
      }
    } else {
      this.fileInput.click();
    }
  }

  async openFile(file, handle) {
    let text;
    try {
      const buf = await file.arrayBuffer();
      // fatal: refuse non-UTF-8 like Python does; ignoreBOM: keep a BOM so it
      // is written back byte-for-byte.
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
    } catch {
      await alertDialog("Can't read file", `${file.name} is not a UTF-8 text file.`);
      return;
    }
    this.load(text, file.name, handle);
  }

  async openSample() {
    if (!(await this.confirmDiscard())) return;
    for (const url of ["samples/ALT_APS160v14.txt", "../samples/ALT_APS160v14.txt"]) {
      try {
        const r = await fetch(url, { cache: "no-cache" });
        if (!r.ok) continue;
        const buf = await r.arrayBuffer();
        this.load(new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf), "ALT_APS160v14.txt", null);
        this.setStatus("Loaded the bundled sample. Saving creates a new file - it never changes the sample.");
        return;
      } catch { /* try next */ }
    }
    this.setStatus("Couldn't load the sample file.", "err");
  }

  load(text, fileName, handle) {
    let cf;
    try { cf = wc.parseText(text); }
    catch (e) { alertDialog("Parse error", e.message); return; }
    this.cf = cf;
    this.fileName = fileName;
    this.handle = handle;
    this.headerUnsaved = false;
    this.buildPages();
    this.updateChrome();
    const known = cf.commands.filter((c) => this.schemaMap[c.code]).length;
    this.setStatus(`Loaded ${fileName}: ${cf.commands.length} command lines (${known} known), system voltage x${wc.pyG(cf.svMultiplier)}.`);
    if (!cf.commands.length) {
      alertDialog("No commands found", `${fileName} has no $XXX: command lines. Is this a WS500 config file?`);
    }
  }

  setupDragDrop() {
    const body = document.body;
    let depth = 0;
    body.addEventListener("dragenter", (e) => { if (e.dataTransfer?.types.includes("Files")) { depth++; body.classList.add("dragging"); } });
    body.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; body.classList.remove("dragging"); } });
    body.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
    body.addEventListener("drop", async (e) => {
      e.preventDefault();
      depth = 0;
      body.classList.remove("dragging");
      const item = [...(e.dataTransfer?.items ?? [])].find((i) => i.kind === "file");
      if (!item) return;
      // Start getAsFileSystemHandle before any await - the item list expires.
      const handlePromise = item.getAsFileSystemHandle ? item.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null);
      const file = item.getAsFile();
      if (!(await this.confirmDiscard())) return;
      const handle = await handlePromise;
      await this.openFile(file, handle && handle.kind === "file" ? handle : null);
    });
  }

  // -- save ------------------------------------------------------------------

  async save({ saveAs = false } = {}) {
    if (!this.cf) return false;
    const text = wc.renderFile(this.cf);
    try {
      if (this.handle && !saveAs) {
        await this.writeHandle(this.handle, text);
      } else if (FSA_SAVE) {
        const handle = await window.showSaveFilePicker({ suggestedName: this.suggestedName(), types: PICKER_TYPES });
        await this.writeHandle(handle, text);
        this.handle = handle;
        this.fileName = handle.name;
      } else {
        this.download(text, this.suggestedName());
        this.fileName = this.suggestedName();
      }
    } catch (e) {
      if (e.name === "AbortError") { this.setStatus("Save cancelled - changes are applied but not saved yet.", "warn"); }
      else { this.setStatus(`Save failed: ${e.message}`, "err"); await alertDialog("Save failed", e.message); }
      this.updateChrome();
      return false;
    }
    wc.markSaved(this.cf);
    this.headerUnsaved = false;
    for (const p of this.pages) p.renderRaw();
    this.summary?.setFile();
    this.summary?.refresh();
    this.preview?.refresh();
    this.updateChrome();
    const where = this.handle ? `Saved to ${this.fileName}` : `Downloaded ${this.fileName}`;
    this.setStatus(`${where} at ${new Date().toLocaleTimeString()}.`, "ok");
    return true;
  }

  async writeHandle(handle, text) {
    if (handle.queryPermission && (await handle.queryPermission({ mode: "readwrite" })) !== "granted") {
      if ((await handle.requestPermission({ mode: "readwrite" })) !== "granted") {
        throw Object.assign(new Error("Permission to write the file was not granted."), { name: "NotAllowedError" });
      }
    }
    const w = await handle.createWritable();
    await w.write(new Blob([text], { type: "text/plain" }));
    await w.close();
  }

  download(text, name) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /** Apply = save, where the browser can write the file in place. */
  async afterApply(what) {
    this.summary?.setNameSilent(this.currentName());
    this.preview?.refresh();
    this.updateChrome();
    if (FSA_SAVE) await this.save();
    else this.setStatus(`${what} applied. Click Download to save the file.`, "warn");
    this.summary?.refresh();
  }

  onCommandApplied(page) {
    this.refreshAll();
    this.markNavDirty();
    return this.afterApply(cmdId(page.cmd));
  }

  onHeaderApplied() { return this.afterApply("Summary"); }

  onSummaryNameEdited(name) {
    const scn = this.cf?.find("SCN");
    if (!scn) return;
    while (scn.values.length < 2) scn.values.push(scn.values.length ? "" : "1");
    scn.values[1] = name;
    scn.dirty = true;
    const page = this.pages.find((p) => p.cmd === scn);
    page?.rowByName.get("Reg Name")?.resetTo(name);
    this.refreshAll();
    this.updateChrome();
  }

  // -- cross-page plumbing --------------------------------------------------

  globalLookup(cmdCode, fieldName) {
    const page = this.pages.find((p) => p.cmd.code === cmdCode);
    if (page) {
      const row = page.rowByName.get(fieldName);
      return row ? [row.value()[0], row.spec] : [null, null];
    }
    const cmd = this.cf?.find(cmdCode);
    const spec = cmd ? this.schemaMap[cmdCode] : null;
    if (cmd && spec) {
      const i = spec.fields.findIndex((f) => f.name === fieldName);
      if (i >= 0) return [i < cmd.values.length ? cmd.values[i] : wc.defaultStr(spec.fields[i]), spec.fields[i]];
    }
    return [null, null];
  }

  refreshAll() { for (const p of this.pages) p.refresh(); }

  onAnyRowChanged() {
    this.refreshAll();
    this.markNavDirty();
  }

  markNavDirty() {
    for (const item of this.navItems) {
      if (!item.page) continue;
      item.el.classList.toggle("dirty", item.page.rows.some((r) => r.isDirty()));
    }
  }

  // -- pages / nav ------------------------------------------------------------

  renderWelcome() {
    const openBtn = h("button", { class: "btn primary big", onclick: () => this.openPicker(), text: "Open a config file" });
    const sampleBtn = h("button", { class: "btn big", onclick: () => this.openSample(), text: "Try the sample config" });
    this.main.replaceChildren(h("section", { class: "welcome" },
      h("h1", { text: "Edit a WS500 config" }),
      h("p", { class: "lead", text: "View and edit Wakespeed WS500 / WS500-Pro configuration .txt files, field by field, with valid ranges, defaults and dependency checks." }),
      h("div", { class: "welcome-actions" }, openBtn, sampleBtn),
      h("p", { class: "drop-hint muted", text: "or drop a .txt file anywhere on this page" }),
      h("ul", { class: "points" },
        h("li", {}, h("b", { text: "Private. " }), "Your file is read and written by your browser. Nothing is uploaded."),
        h("li", {}, h("b", { text: "Round-trip safe. " }), "Comments, blank lines, line endings and untouched values are kept exactly as they were."),
        h("li", {}, h("b", { text: "Saving. " }), FSA_SAVE
          ? "In this browser, Apply saves straight back to the file you opened."
          : "In this browser, Apply keeps your changes and Download saves the file. (Chrome and Edge can save in place.)")),
      h("p", { class: "muted small", html: `Schema targets the ${escapeHtml(APP.GUIDE_TITLE)} v${APP.GUIDE_VERSION}. Treat the app as advisory if your firmware differs.` })));
    this.nav.replaceChildren();
    this.navSelect.replaceChildren();
    document.getElementById("sidebar").hidden = true;
  }

  buildPages() {
    const cf = this.cf;
    const sv = cf.svMultiplier;
    this.pages = [];
    this.navItems = [];
    this.nav.replaceChildren();
    this.navSelect.replaceChildren();
    const container = h("div", { class: "pages" });

    const addNav = (key, label, page, el, group) => {
      const btn = h("button", { class: "nav-item", "data-key": key, title: label, onclick: () => this.showPage(key), text: label });
      this.nav.append(btn);
      (group ?? this.navSelect).append(h("option", { value: key, text: label }));
      this.navItems.push({ key, el: btn, page, pageEl: el });
      container.append(el);
    };
    const addHeader = (title) => {
      this.nav.append(h("div", { class: "nav-group", text: title }));
      const og = h("optgroup", { label: title });
      this.navSelect.append(og);
      return og;
    };

    this.summary = new SummaryPage(this);
    addNav("summary", "Summary", null, this.summary.el);

    const byCode = new Map();
    for (const c of cf.commands) {
      if (!byCode.has(c.code)) byCode.set(c.code, []);
      byCode.get(c.code).push(c);
    }
    const placed = new Set(wc.HIDDEN_CODES);
    const addGroup = (title, codes) => {
      const present = codes.filter((c) => byCode.has(c));
      if (!present.length) return;
      const og = addHeader(title);
      for (const code of present) {
        for (const c of byCode.get(code)) {
          const spec = this.schemaMap[c.code] ?? { code: c.code, title: c.code, summary: "(not in schema)", fields: [] };
          const page = new CommandPage(this, c, spec, sv);
          this.pages.push(page);
          addNav(cmdId(c), `${cmdId(c)}  ${spec.title ?? ""}`.trim(), page, page.el, og);
        }
        placed.add(code);
      }
    };
    for (const [title, codes] of wc.SIDEBAR_GROUPS) addGroup(title, codes);
    const leftover = [...byCode.keys()].filter((c) => !placed.has(c));
    if (leftover.length) addGroup("Other", leftover);

    this.nav.append(h("div", { class: "nav-group", text: "" }));
    this.preview = new PreviewPage(this);
    addNav("preview", "File Preview", null, this.preview.el);

    // Every page exists now, so cross-command rules can see live values.
    this.refreshAll();
    this.preview.refresh();
    this.summary.refresh();
    this.main.replaceChildren(container);
    document.getElementById("sidebar").hidden = false;
    this.showPage("summary");
  }

  showPage(key) {
    for (const item of this.navItems) {
      const on = item.key === key;
      item.pageEl.hidden = !on;
      item.el.classList.toggle("active", on);
      if (on) item.el.setAttribute("aria-current", "page"); else item.el.removeAttribute("aria-current");
    }
    this.navSelect.value = key;
    if (key === "preview") this.preview.refresh();
    this.main.scrollTop = 0;
    window.scrollTo({ top: 0 });
  }

  showAbout() {
    alertDialog(`About ${APP.APP_NAME}`, h("div", {},
      h("p", {}, h("b", { text: `${APP.APP_NAME} ${APP.VERSION}` }), " (web)"),
      h("p", { text: "Editor for Wakespeed WS500 / WS500-Pro configuration files." }),
      h("p", {}, h("b", { text: "Targets: " }), `${APP.GUIDE_TITLE} v${APP.GUIDE_VERSION}. `,
        "Schema and field semantics are derived from this guide. If your firmware or guide version differs, treat this app as advisory and cross-check against the Wakespeed docs."),
      h("p", { text: "Not affiliated with Wakespeed or Dragonfly Energy." }),
      h("p", { text: `${APP.COPYRIGHT}. License: ${APP.LICENSE}.` }),
      h("p", {}, h("a", { href: APP.URL, target: "_blank", rel: "noopener", text: APP.URL }))));
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function loadSchema() {
  // Deployed: the schema sits next to index.html. Local dev (serving the repo
  // root and opening /web/): it is one level up. One file, no copies.
  for (const url of ["ws_schema.json", "../ws_schema.json"]) {
    try {
      const r = await fetch(url, { cache: "no-cache" });
      if (r.ok) return await r.json();
    } catch { /* try next */ }
  }
  throw new Error("ws_schema.json not found");
}

document.getElementById("app-version").textContent = `v${APP.VERSION}`;
loadSchema().then(
  (schema) => { window.ws500 = new App(schema); },
  (e) => {
    document.getElementById("main").replaceChildren(
      h("section", { class: "welcome" }, h("h1", { text: "Couldn't start" }), h("p", { class: "err", text: e.message })));
  });
