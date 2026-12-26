window.__ModuleLoader__.load({ id: "dsh-code-index", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.tsx
var client_exports = {};
__export(client_exports, {
  SETTINGS_EN: () => SETTINGS_EN,
  SETTINGS_ZH: () => SETTINGS_ZH,
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(client_exports);
var import_react2 = require("react");

// src/client/settings-editor.ts
var defaults = { autoInject: true, codeHealth: false, mapTopFiles: 24 };
var fields = ["autoInject", "codeHealth", "mapTopFiles"];
function settingsView(snapshot, draft) {
  const current = { ...defaults, ...snapshot?.value };
  const mapFilesText = draft.values.mapTopFiles ?? String(current.mapTopFiles);
  const mapTopFiles = Number(mapFilesText);
  const invalidMapFiles = !/^\d+$/.test(mapFilesText) || !Number.isSafeInteger(mapTopFiles) || mapTopFiles < 1;
  const form = { ...current, ...draft.values, mapTopFiles };
  const changes = fields.filter((key) => form[key] !== current[key]);
  const ready = snapshot?.status === "ready" && snapshot.writable;
  const writable = ready && draft.feedback !== "saving";
  const dirty = changes.length > 0 || invalidMapFiles;
  const canSave = writable && dirty && !invalidMapFiles;
  return { form, changes, dirty, writable, mapFilesText, invalidMapFiles, canSave };
}
function editSetting(snapshot, draft, key, value) {
  if (!settingsView(snapshot, draft).writable) return draft;
  const values = { ...draft.values, [key]: value };
  const current = snapshot?.value?.[key] ?? defaults[key];
  if (value === (key === "mapTopFiles" ? String(current) : current)) delete values[key];
  return { values, revision: Object.keys(values).length ? draft.revision ?? snapshot?.revision : void 0 };
}
async function saveSettings(scope, draft, update) {
  const { canSave, changes, form } = settingsView(scope?.getSnapshot(), draft);
  if (!scope || !canSave) return;
  update({ ...draft, feedback: "saving" });
  let accepted = false;
  try {
    if (scope.mutate) {
      const ops = changes.map((key) => ({ op: "set", path: [key], value: form[key] }));
      accepted = await scope.mutate(ops, draft.revision);
    } else {
      accepted = true;
      for (const key of changes) {
        if (await scope.set(key, form[key]) === false) {
          accepted = false;
          break;
        }
      }
    }
  } catch {
    accepted = false;
  }
  if (accepted) {
    update({ values: {}, feedback: "saved" });
    return;
  }
  const latest = scope.getSnapshot();
  const values = { ...draft.values };
  if (latest.status === "ready") {
    const remaining = settingsView(latest, draft).changes;
    for (const key of fields) if (!remaining.includes(key)) delete values[key];
  }
  update(Object.keys(values).length ? { values, revision: latest.revision, feedback: "failed" } : { values, feedback: "matched" });
}

// src/client/impact-xray.tsx
var import_react = require("react");

// src/impact-xray-model.ts
var XRAY_LIMITS = { nodes: 32, edges: 48, paths: 12, evidenceChars: 900, metadataBytes: 96e3 };

// src/client/xray-locales.ts
var XRAY_EN = {
  changeCenter: "Changed symbols",
  selectionCenter: "Selected symbols \xB7 not a proven edit",
  noCenter: "No mapped symbol. Inspect unmapped changes in Gaps & limits.",
  snapshotCounts: "In this bounded snapshot",
  callCount: "{count} call relations",
  importCount: "{count} import relations",
  testCount: "{count} test leads",
  crossPackageImpact: "Cross-package impact",
  weakCount: "{count} name-only candidates",
  unmappedCount: "{count} unmapped entries",
  legendTitle: "Line styles & direction",
  focusView: "Expand view",
  closeView: "Close expanded view",
  subtitle: "See the blast radius before your AI edits the code.",
  calls: "Call graph",
  imports: "Import graph",
  tests: "Test leads",
  paths: "Impact paths",
  gaps: "Gaps & limits",
  potential: "Potential impact, not a runtime guarantee",
  changed: "Changed / selected",
  snapshot: "Source snapshot captured with this result. The working tree may since have changed.",
  exact: "exact \xB7 structurally resolved",
  "import-scoped": "import-scoped \xB7 import scope",
  "name-only": "name-only \xB7 low confidence",
  legend: "Solid: exact. Dashed: import-scoped. Dotted amber: name-only. Arrows follow actual caller \u2192 callee or importer \u2192 module.",
  inspect: "Inspect the evidence",
  reason: "Included because",
  evidenceType: "Evidence type",
  source: "Change source",
  current: "current",
  base: "base",
  empty: "No mapped symbols or relationships. Check unmapped changes and analysis gaps.",
  loading: "Analyzing changes\u2026",
  error: "Impact X-Ray unavailable",
  fallback: 'Showing the original tool text. Rerun with outputFormat="xray" to request fresh evidence.',
  expand: "Expand",
  collapse: "Collapse",
  all: "All confidence levels",
  depth: "Max caller depth",
  rows: "{shown} / {total} relations",
  nodes: "{count} nodes",
  open: "Open current file at line {line}",
  openFailed: "The host could not open this file. The saved source snapshot remains available.",
  noOpen: "Native file preview unavailable for this evidence.",
  raw: "Original tool text",
  back: "Previous selection",
  forward: "Next selection",
  reset: "Reset filters",
  noMatch: "No relations match these filters.",
  uncertain: "Know what remains uncertain",
  caveat: "exact describes structural resolution under the index, not guaranteed runtime behavior. Test leads do not prove coverage. Ownerless calls, dynamic dispatch and historical call graphs may be absent.",
  analysisCut: "The analysis engine truncated these categories",
  displayCut: "The presentation budget omitted some rows or source. Missing rows are not proof of no impact.",
  textCut: "The optional X-Ray text was shortened; the default text tool is unchanged.",
  saved: "Saved PoC result: some newer evidence fields are unavailable. The original relationships are preserved.",
  pathConfidence: "Whole-path confidence",
  incompletePath: "Some path steps are outside this bounded snapshot.",
  pathStep: "Step {step} / {total}",
  noTests: "No related indexed tests found. This does not establish test coverage.",
  noPaths: "No entry-point paths were returned.",
  testCaveat: "A test lead is a candidate to inspect, not proof that the test calls a particular function or will fail.",
  unmapped: "Unmapped changes",
  ranges: "Changed line ranges",
  missing: "No source evidence available.",
  "source-unavailable": "Source is unavailable, stale, unindexed, or outside the repository.",
  "line-unavailable": "The recorded line is no longer available.",
  "source-budget": "Source exceeds the evidence budget. No partial line is presented as complete code.",
  "endpoint-unavailable": "A relationship endpoint is absent from the current index.",
  "import-site-unavailable": "An import lead lacks an indexed import statement or a displayed endpoint.",
  "metadata-budget": "Presentation exceeds its size budget. Select a smaller change set.",
  "declaration": "declaration window",
  "call-site": "actual call site",
  "import-site": "actual import statement",
  "test-lead": "test file context (not a call proof)",
  "unmapped-change": "unmapped diff context",
  "diff-mapping": "diff intersects the declaration",
  "explicit-selection": "explicit selection; not a proven edit",
  "changed-module": "module with a mapped or unmapped change",
  module: "module context",
  "import-dependent": "module imports a changed file",
  "structural-owner": "AST structural owner",
  "local-unique": "same-file name candidate; shadowing is not ruled out",
  "explicit-import-binding": "explicit imported binding",
  "namespace-import": "namespace import scope",
  "resolved-import-module": "name exists in an imported module",
  "global-name": "repository-wide name match",
  "changed-test": "the test file changed",
  "imports-changed-file": "imports a changed file",
  "imports-impact-file": "imports a caller/impact file",
  "references-symbol-name": "matches a changed symbol name",
  "path-convention": "matches a test path convention only",
  "outside-symbol": "changed lines are outside indexed declarations",
  "base-content-unavailable": "baseline content could not be mapped",
  modified: "modified",
  added: "added",
  deleted: "deleted",
  renamed: "renamed",
  unclassified: "unclassified",
  change: "change",
  caller: "direct caller",
  impact: "indirect caller",
  test: "test",
  call: "call",
  import: "import",
  git: "working-tree Git diff",
  diff: "supplied diff",
  files: "explicit files",
  symbols: "explicit symbols"
};
var XRAY_ZH = {
  changeCenter: "\u771F\u5B9E\u53D8\u66F4\u4E2D\u5FC3",
  selectionCenter: "\u9009\u62E9\u4E2D\u5FC3 \xB7 \u4E0D\u8BC1\u660E\u5B9E\u9645\u4FEE\u6539",
  noCenter: "\u672A\u6620\u5C04\u5230\u7B26\u53F7\uFF0C\u8BF7\u5728\u201C\u7F3A\u53E3\u4E0E\u8FB9\u754C\u201D\u68C0\u67E5\u672A\u6620\u5C04\u53D8\u66F4\u3002",
  snapshotCounts: "\u672C\u6B21\u6709\u754C\u5FEB\u7167",
  callCount: "{count} \u6761\u8C03\u7528\u5173\u7CFB",
  importCount: "{count} \u6761\u5BFC\u5165\u5173\u7CFB",
  testCount: "{count} \u6761\u6D4B\u8BD5\u7EBF\u7D22",
  crossPackageImpact: "\u8DE8\u5305\u5F71\u54CD",
  weakCount: "{count} \u6761\u4EC5\u540D\u79F0\u5019\u9009",
  unmappedCount: "{count} \u9879\u672A\u6620\u5C04\u53D8\u66F4",
  legendTitle: "\u7EBF\u578B\u4E0E\u7BAD\u5934\u65B9\u5411",
  focusView: "\u653E\u5927\u67E5\u770B",
  closeView: "\u5173\u95ED\u653E\u5927\u89C6\u56FE",
  subtitle: "\u5728 AI \u4FEE\u6539\u4EE3\u7801\u524D\uFF0C\u770B\u6E05\u6F5C\u5728\u5F71\u54CD\u8303\u56F4\u3002",
  calls: "\u8C03\u7528\u56FE",
  imports: "\u5BFC\u5165\u56FE",
  tests: "\u6D4B\u8BD5\u7EBF\u7D22",
  paths: "\u5F71\u54CD\u8DEF\u5F84",
  gaps: "\u7F3A\u53E3\u4E0E\u8FB9\u754C",
  potential: "\u6F5C\u5728\u5F71\u54CD\uFF0C\u4E0D\u662F\u8FD0\u884C\u65F6\u4FDD\u8BC1",
  changed: "\u53D8\u66F4 / \u9009\u62E9\u4E2D\u5FC3",
  snapshot: "\u8FD9\u662F\u672C\u6B21\u7ED3\u679C\u4FDD\u5B58\u7684\u6E90\u7801\u5FEB\u7167\uFF0C\u5DE5\u4F5C\u533A\u968F\u540E\u53EF\u80FD\u5DF2\u7ECF\u53D8\u5316\u3002",
  exact: "exact \xB7 \u7ED3\u6784\u89E3\u6790",
  "import-scoped": "import-scoped \xB7 \u5BFC\u5165\u8303\u56F4",
  "name-only": "name-only \xB7 \u4F4E\u7F6E\u4FE1\u5EA6",
  legend: "\u5B9E\u7EBF\uFF1Aexact\uFF1B\u865A\u7EBF\uFF1Aimport-scoped\uFF1B\u9EC4\u8272\u70B9\u7EBF\uFF1Aname-only\u3002\u7BAD\u5934\u4FDD\u7559\u771F\u5B9E\u8C03\u7528\u8005 \u2192 \u88AB\u8C03\u7528\u8005\u6216\u5BFC\u5165\u8005 \u2192 \u6A21\u5757\u65B9\u5411\u3002",
  inspect: "\u68C0\u67E5\u6E90\u7801\u8BC1\u636E",
  reason: "\u7EB3\u5165\u539F\u56E0",
  evidenceType: "\u8BC1\u636E\u7C7B\u578B",
  source: "\u53D8\u66F4\u6765\u6E90",
  current: "\u5F53\u524D",
  base: "\u57FA\u7EBF",
  empty: "\u6CA1\u6709\u6620\u5C04\u5230\u7B26\u53F7\u6216\u5173\u7CFB\uFF0C\u8BF7\u67E5\u770B\u672A\u6620\u5C04\u53D8\u66F4\u548C\u5206\u6790\u7F3A\u53E3\u3002",
  loading: "\u6B63\u5728\u5206\u6790\u53D8\u66F4\u2026",
  error: "Impact X-Ray \u6682\u4E0D\u53EF\u7528",
  fallback: '\u4E0B\u65B9\u4FDD\u7559\u539F\u59CB\u5DE5\u5177\u6587\u672C\u3002\u4F7F\u7528 outputFormat="xray" \u91CD\u65B0\u8FD0\u884C\u53EF\u8BF7\u6C42\u65B0\u7684\u8BC1\u636E\u5FEB\u7167\u3002',
  expand: "\u5C55\u5F00",
  collapse: "\u6536\u8D77",
  all: "\u5168\u90E8\u7F6E\u4FE1\u5EA6",
  depth: "\u6700\u5927\u8C03\u7528\u8005\u6DF1\u5EA6",
  rows: "{shown} / {total} \u6761\u5173\u7CFB",
  nodes: "{count} \u4E2A\u8282\u70B9",
  open: "\u6253\u5F00\u5F53\u524D\u6587\u4EF6\u7B2C {line} \u884C",
  openFailed: "\u5BBF\u4E3B\u672A\u80FD\u6253\u5F00\u6587\u4EF6\uFF0C\u4ECD\u53EF\u67E5\u770B\u5DF2\u4FDD\u5B58\u7684\u6E90\u7801\u5FEB\u7167\u3002",
  noOpen: "\u8BE5\u8BC1\u636E\u6CA1\u6709\u53EF\u7528\u7684\u539F\u751F\u6587\u4EF6\u9884\u89C8\u5165\u53E3\u3002",
  raw: "\u539F\u59CB\u5DE5\u5177\u6587\u672C",
  back: "\u4E0A\u4E00\u4E2A\u9009\u62E9",
  forward: "\u4E0B\u4E00\u4E2A\u9009\u62E9",
  reset: "\u91CD\u7F6E\u7B5B\u9009",
  noMatch: "\u6CA1\u6709\u7B26\u5408\u5F53\u524D\u7B5B\u9009\u7684\u5173\u7CFB\u3002",
  uncertain: "\u4E86\u89E3\u4ECD\u4E0D\u786E\u5B9A\u7684\u90E8\u5206",
  caveat: "exact \u8868\u793A\u7D22\u5F15\u6A21\u578B\u5185\u7684\u7ED3\u6784\u89E3\u6790\uFF0C\u4E0D\u4FDD\u8BC1\u8FD0\u884C\u65F6\u884C\u4E3A\u3002\u6D4B\u8BD5\u7EBF\u7D22\u4E0D\u8BC1\u660E\u8986\u76D6\u7387\uFF1B\u6A21\u5757\u7EA7\u65E0\u6240\u5C5E\u8C03\u7528\u3001\u52A8\u6001\u5206\u6D3E\u53CA\u5386\u53F2\u8C03\u7528\u56FE\u53EF\u80FD\u672A\u8986\u76D6\u3002",
  analysisCut: "\u5206\u6790\u5F15\u64CE\u5DF2\u88C1\u526A\u4EE5\u4E0B\u7C7B\u522B",
  displayCut: "\u5C55\u793A\u9884\u7B97\u7701\u7565\u4E86\u90E8\u5206\u884C\u6216\u6E90\u7801\uFF1B\u6CA1\u6709\u663E\u793A\u4E0D\u4EE3\u8868\u6CA1\u6709\u5F71\u54CD\u3002",
  textCut: "\u53EF\u9009 X-Ray \u6A21\u5F0F\u7684\u6587\u672C\u5DF2\u7F29\u77ED\uFF1B\u9ED8\u8BA4\u6587\u672C\u5DE5\u5177\u4FDD\u6301\u4E0D\u53D8\u3002",
  saved: "\u8FD9\u662F\u5DF2\u4FDD\u5B58\u7684 PoC \u7ED3\u679C\uFF0C\u90E8\u5206\u65B0\u8BC1\u636E\u5B57\u6BB5\u4E0D\u53EF\u7528\uFF1B\u539F\u59CB\u5173\u7CFB\u4ECD\u88AB\u4FDD\u7559\u3002",
  pathConfidence: "\u6574\u6761\u8DEF\u5F84\u7F6E\u4FE1\u5EA6",
  incompletePath: "\u90E8\u5206\u8DEF\u5F84\u6B65\u9AA4\u4E0D\u5728\u672C\u6B21\u6709\u754C\u5FEB\u7167\u5185\u3002",
  pathStep: "\u7B2C {step} / {total} \u6B65",
  noTests: "\u672A\u627E\u5230\u76F8\u5173\u7684\u5DF2\u7D22\u5F15\u6D4B\u8BD5\uFF1B\u8FD9\u4E0D\u80FD\u8BC1\u660E\u6D4B\u8BD5\u8986\u76D6\u60C5\u51B5\u3002",
  noPaths: "\u5206\u6790\u672A\u8FD4\u56DE\u5165\u53E3\u8DEF\u5F84\u3002",
  testCaveat: "\u6D4B\u8BD5\u7EBF\u7D22\u662F\u5F85\u68C0\u67E5\u7684\u5019\u9009\uFF0C\u4E0D\u8BC1\u660E\u6D4B\u8BD5\u8C03\u7528\u4E86\u67D0\u4E2A\u51FD\u6570\uFF0C\u4E5F\u4E0D\u4FDD\u8BC1\u6D4B\u8BD5\u4F1A\u5931\u8D25\u3002",
  unmapped: "\u672A\u6620\u5C04\u53D8\u66F4",
  ranges: "\u53D8\u66F4\u884C\u8303\u56F4",
  missing: "\u6CA1\u6709\u53EF\u7528\u7684\u6E90\u7801\u8BC1\u636E\u3002",
  "source-unavailable": "\u6E90\u7801\u4E0D\u53EF\u7528\u3001\u5DF2\u8FC7\u671F\u3001\u672A\u7D22\u5F15\uFF0C\u6216\u4F4D\u4E8E\u4ED3\u5E93\u8303\u56F4\u4E4B\u5916\u3002",
  "line-unavailable": "\u8BB0\u5F55\u7684\u884C\u53F7\u5DF2\u4E0D\u53EF\u7528\u3002",
  "source-budget": "\u6E90\u7801\u8D85\u51FA\u8BC1\u636E\u9884\u7B97\uFF0C\u4E0D\u5C06\u622A\u65AD\u884C\u4F2A\u88C5\u6210\u5B8C\u6574\u4EE3\u7801\u3002",
  "endpoint-unavailable": "\u5F53\u524D\u7D22\u5F15\u7F3A\u5C11\u5173\u7CFB\u7AEF\u70B9\u3002",
  "import-site-unavailable": "\u5BFC\u5165\u7EBF\u7D22\u7F3A\u5C11\u5DF2\u7D22\u5F15\u7684\u5BFC\u5165\u8BED\u53E5\u6216\u53EF\u663E\u793A\u7684\u7AEF\u70B9\u3002",
  "metadata-budget": "\u5C55\u793A\u7ED3\u679C\u8D85\u51FA\u4F53\u79EF\u9884\u7B97\uFF0C\u8BF7\u7F29\u5C0F\u53D8\u66F4\u9009\u62E9\u3002",
  "declaration": "\u58F0\u660E\u7A97\u53E3",
  "call-site": "\u771F\u5B9E\u8C03\u7528\u4F4D\u7F6E",
  "import-site": "\u771F\u5B9E\u5BFC\u5165\u8BED\u53E5",
  "test-lead": "\u6D4B\u8BD5\u6587\u4EF6\u4E0A\u4E0B\u6587\uFF08\u4E0D\u662F\u8C03\u7528\u8BC1\u660E\uFF09",
  "unmapped-change": "\u672A\u6620\u5C04\u5DEE\u5F02\u4E0A\u4E0B\u6587",
  "diff-mapping": "\u5DEE\u5F02\u884C\u4E0E\u58F0\u660E\u76F8\u4EA4",
  "explicit-selection": "\u663E\u5F0F\u9009\u62E9\uFF0C\u4E0D\u8BC1\u660E\u5B9E\u9645\u53D1\u751F\u4FEE\u6539",
  "changed-module": "\u5305\u542B\u5DF2\u6620\u5C04\u6216\u672A\u6620\u5C04\u53D8\u66F4\u7684\u6A21\u5757",
  module: "\u6A21\u5757\u4E0A\u4E0B\u6587",
  "import-dependent": "\u6A21\u5757\u5BFC\u5165\u4E86\u53D8\u66F4\u6587\u4EF6",
  "structural-owner": "AST \u7ED3\u6784\u6240\u5C5E\u5173\u7CFB",
  "local-unique": "\u540C\u6587\u4EF6\u540D\u79F0\u5019\u9009\uFF0C\u5C1A\u4E0D\u80FD\u6392\u9664\u906E\u853D",
  "explicit-import-binding": "\u663E\u5F0F\u5BFC\u5165\u7ED1\u5B9A",
  "namespace-import": "namespace \u5BFC\u5165\u8303\u56F4",
  "resolved-import-module": "\u540D\u79F0\u5B58\u5728\u4E8E\u5DF2\u5BFC\u5165\u6A21\u5757",
  "global-name": "\u4ED3\u5E93\u8303\u56F4\u540D\u79F0\u5339\u914D",
  "changed-test": "\u6D4B\u8BD5\u6587\u4EF6\u53D1\u751F\u53D8\u66F4",
  "imports-changed-file": "\u5BFC\u5165\u4E86\u53D8\u66F4\u6587\u4EF6",
  "imports-impact-file": "\u5BFC\u5165\u4E86\u8C03\u7528\u8005\u6216\u5F71\u54CD\u6587\u4EF6",
  "references-symbol-name": "\u5339\u914D\u53D8\u66F4\u7B26\u53F7\u540D\u79F0",
  "path-convention": "\u4EC5\u5339\u914D\u6D4B\u8BD5\u8DEF\u5F84\u60EF\u4F8B",
  "outside-symbol": "\u53D8\u66F4\u884C\u4F4D\u4E8E\u5DF2\u7D22\u5F15\u58F0\u660E\u8303\u56F4\u4E4B\u5916",
  "base-content-unavailable": "\u65E0\u6CD5\u6620\u5C04\u57FA\u7EBF\u5185\u5BB9",
  modified: "\u4FEE\u6539",
  added: "\u65B0\u589E",
  deleted: "\u5220\u9664",
  renamed: "\u91CD\u547D\u540D",
  unclassified: "\u672A\u5206\u7C7B",
  change: "\u53D8\u66F4",
  caller: "\u76F4\u63A5\u8C03\u7528\u8005",
  impact: "\u95F4\u63A5\u8C03\u7528\u8005",
  test: "\u6D4B\u8BD5",
  call: "\u8C03\u7528",
  import: "\u5BFC\u5165",
  git: "\u5DE5\u4F5C\u533A Git \u5DEE\u5F02",
  diff: "\u8F93\u5165\u5DEE\u5F02",
  files: "\u663E\u5F0F\u6587\u4EF6\u9009\u62E9",
  symbols: "\u663E\u5F0F\u7B26\u53F7\u9009\u62E9"
};
function xrayTranslator(language) {
  const dict = language.toLowerCase().startsWith("zh") ? XRAY_ZH : XRAY_EN;
  return (key, params = {}) => (Object.hasOwn(dict, key) ? dict[key] : key).replace(/\{(\w+)\}/g, (match, name2) => String(params[name2] ?? match));
}
var FALLBACK_LOCALE = { getSnapshot: () => "en", subscribe: () => () => {
} };

// src/client/impact-xray.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var record = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var string = (v) => typeof v === "string" && v.length <= 4096;
var line = (v) => Number.isSafeInteger(v) && Number(v) >= 1;
var label = (v) => v === "exact" || v === "import-scoped" || v === "name-only";
var evidence = (v) => record(v) && string(v.file) && line(v.line) && line(v.startLine) && (v.side === "current" || v.side === "base") && (v.ref === void 0 || string(v.ref)) && (v.type === void 0 || string(v.type) && ["declaration", "call-site", "import-site", "test-lead", "unmapped-change"].includes(v.type)) && (v.code === void 0 || typeof v.code === "string" && v.code.length <= XRAY_LIMITS.evidenceChars) && (v.gap === void 0 || string(v.gap));
function asImpactXray(v) {
  if (!record(v) || v.card !== "impact-xray" || v.version !== 1 && v.version !== 2 || !string(v.root) || !string(v.source) || !["git", "diff", "files", "symbols"].includes(v.source) || typeof v.truncated !== "boolean") return null;
  if (!Array.isArray(v.nodes) || v.nodes.length > XRAY_LIMITS.nodes || !Array.isArray(v.edges) || v.edges.length > XRAY_LIMITS.edges || !Array.isArray(v.gaps) || v.gaps.length > 24 || !v.gaps.every(string)) return null;
  if (!v.nodes.every((n) => record(n) && string(n.id) && string(n.name) && string(n.kind) && string(n.file) && line(n.line) && typeof n.changed === "boolean" && string(n.reason) && evidence(n.evidence) && (n.category === void 0 || string(n.category) && ["change", "caller", "impact", "module", "test"].includes(n.category)) && (n.resolution === void 0 || label(n.resolution)) && (n.change === void 0 || string(n.change)) && (n.depth === void 0 || Number.isInteger(n.depth) && Number(n.depth) >= 0 && Number(n.depth) <= 6))) return null;
  const ids = new Set(v.nodes.map((n) => n.id));
  if (ids.size !== v.nodes.length || !v.edges.every((e) => record(e) && string(e.id) && ids.has(e.from) && ids.has(e.to) && label(e.resolution) && string(e.reason) && evidence(e.evidence) && (e.kind === void 0 || e.kind === "call" || e.kind === "import"))) return null;
  const edgeIds = new Set(v.edges.map((e) => e.id));
  if (edgeIds.size !== v.edges.length) return null;
  if (!Array.isArray(v.tests) || v.tests.length > 8 || !v.tests.every((t) => record(t) && string(t.file) && string(t.reason) && label(t.resolution) && (t.nodeId === void 0 || ids.has(t.nodeId)))) return null;
  if (!Array.isArray(v.imports) || v.imports.length > 8 || !v.imports.every((i) => record(i) && string(i.file) && string(i.changedFile) && string(i.specifier) && i.resolution === "import-scoped" && (i.edgeId === void 0 || edgeIds.has(i.edgeId)))) return null;
  if (v.paths !== void 0 && (!Array.isArray(v.paths) || v.paths.length > XRAY_LIMITS.paths || !v.paths.every((p) => record(p) && string(p.id) && string(p.from) && string(p.to) && label(p.resolution) && typeof p.omitted === "boolean" && Array.isArray(p.edgeIds) && p.edgeIds.length <= 6 && p.edgeIds.every((id) => edgeIds.has(id))))) return null;
  if (v.unmapped !== void 0 && (!Array.isArray(v.unmapped) || v.unmapped.length > 8 || !v.unmapped.every((u) => record(u) && string(u.file) && string(u.reason) && (u.side === "base" || u.side === "current") && evidence(u.evidence) && Array.isArray(u.ranges) && u.ranges.length <= 16 && u.ranges.every((r) => record(r) && line(r.startLine) && line(r.endLine) && r.endLine >= r.startLine)))) return null;
  if (v.bounds !== void 0 && (!record(v.bounds) || typeof v.bounds.projection !== "boolean" || !record(v.bounds.analysis) || !record(v.bounds.totals) || !["callers", "dependents", "paths", "impact", "tests"].every((k) => typeof v.bounds.analysis[k] === "boolean") || !["changed", "callers", "impact", "imports", "tests", "paths", "unmapped"].every((k) => Number.isSafeInteger(v.bounds.totals[k]) && Number(v.bounds.totals[k]) >= 0))) return null;
  if (v.crossPackageImpact !== void 0 && (!Array.isArray(v.crossPackageImpact) || v.crossPackageImpact.length > 12 || !v.crossPackageImpact.every((c) => record(c) && string(c.fromPackage) && string(c.fromDir) && string(c.toPackage) && string(c.toDir) && Number.isSafeInteger(c.refs) && Number(c.refs) >= 0 && Number.isSafeInteger(c.callRefs) && Number(c.callRefs) >= 0 && Number.isSafeInteger(c.importRefs) && Number(c.importRefs) >= 0))) return null;
  return v;
}
function sourcePath(root, file) {
  const base = root.replace(/\\/g, "/"), relative = file.replace(/\\/g, "/");
  if (!(/^[A-Za-z]:\//.test(base) || base.startsWith("/")) || !relative || /[\u0000-\u001f]/.test(base + relative) || relative.startsWith("/") || relative.split("/").some((part) => part === "..") || relative.includes(":")) return null;
  return `${base.replace(/\/$/, "")}/${relative}`;
}
var CSS = `
.ix-dialog{width:min(1180px,96vw);max-width:96vw;max-height:90vh;padding:0;border:0;border-radius:12px;background:#161b24;color:#e7edf5;overflow:auto}.ix-dialog::backdrop{background:#000b}.ix-dialog .ix{min-height:70vh}.ix-dialog .ix-workspace{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:16px}.ix-dialog .ix-evidence{grid-column:2;grid-row:1}.ix-dialog .ix-relations{grid-column:1;grid-row:1}.ix-dialog .ix .pane{max-height:420px}.ix-dialog .ix .graph{max-height:410px}.ix-dialog .ix .code{max-height:240px}@media(max-width:750px){.ix-dialog .ix-workspace{display:block}}
.ix .change-center{border-left:3px solid #f49b5c;background:#f49b5c0c;border-radius:6px;padding:8px 10px;margin:8px 0}.ix .change-center .chips{margin-top:5px}.ix .metrics{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.ix .metrics span{padding:3px 8px;border-radius:5px;background:#65baf212}.ix .uncertainty{color:#e7b852;font-size:11px}.ix .heading{justify-content:space-between}.ix .heading h3{margin:0}.ix .heading .bar{margin:0}.ix .legend{margin:7px 0}
.ix{border:1px solid var(--dsw-alias-border-l2,#455164);border-radius:12px;background:var(--dsw-alias-bg-layer-2,#161b24);color:var(--dsw-alias-label-primary,#e7edf5);font:12px/1.5 system-ui,sans-serif;padding:12px;overflow-wrap:anywhere;container-type:inline-size}
.ix *{box-sizing:border-box}.ix h3,.ix p{margin:0 0 7px}.ix h3{font-size:17px}.ix small,.ix .muted{opacity:.72}.ix button,.ix select{font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l2,#4c586a);border-radius:6px;background:var(--dsw-alias-bg-layer-3,#253042);padding:4px 7px;cursor:pointer}.ix button:disabled{opacity:.35;cursor:default}.ix button:hover:not(:disabled),.ix button[aria-pressed=true]{border-color:#65baf2;background:var(--dsw-alias-bg-layer-1,#33465b)}.ix button:focus-visible,.ix select:focus-visible{outline:2px solid #65baf2;outline-offset:2px}.ix .bar{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:8px 0}.ix .badge{font-size:10px;border-radius:4px;padding:1px 4px;background:#374151;color:#fff;white-space:nowrap}.ix .low{color:#e7b852}.ix .pane{border:1px solid var(--dsw-alias-border-l2,#455164);border-radius:8px;padding:9px;margin:8px 0;max-height:250px;overflow:auto}.ix .code{font:11px/1.6 var(--dsh-mono-font,monospace);white-space:pre-wrap;margin:8px 0;max-height:130px;overflow:auto}.ix .code span{display:block}.ix .code .focus{background:#28475b66}.ix .lane{display:grid;grid-template-columns:minmax(0,1fr) 100px minmax(0,1fr);align-items:center;gap:6px;margin:8px 0}.ix .node{text-align:left;min-height:45px;min-width:0;overflow:hidden}.ix .node.changed{border-left:3px solid #f49b5c}.ix .node small{display:block;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ix .edge{border:0;background:none!important;padding:0;display:flex;flex-direction:column;align-items:center}.ix .edge svg{width:100%;height:20px}.ix .edge small{font-size:9px}.ix .graph{max-height:310px;overflow:auto;padding:0 3px}.ix .notice{border-left:3px solid #e7b852;padding:5px 8px;margin:7px 0}.ix summary{cursor:pointer}.ix .tabs button[aria-pressed=true]{border-bottom:2px solid #65baf2}.ix .chips{display:flex;gap:5px;flex-wrap:wrap}.ix .chips button{text-align:left;max-width:100%}@container(max-width:360px){.ix .lane{grid-template-columns:minmax(0,1fr) 72px minmax(0,1fr)}.ix .node{font-size:11px;padding:4px}.ix .edge small{font-size:8px}}
`;
function Evidence({ value, root, openFile, t }) {
  const [failed, setFailed] = (0, import_react.useState)(false);
  const path = sourcePath(root, value.file);
  const canOpen = value.side === "current" && path && openFile && value.code !== void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("strong", { children: [
        value.file,
        ":",
        value.line
      ] }),
      " \xB7 ",
      t(value.side),
      value.ref ? ` @ ${value.ref}` : ""
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("small", { children: [
      t("evidenceType"),
      ": ",
      t(value.type ?? "declaration")
    ] }),
    value.code !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { className: "code", children: value.code.split("\n").map((code, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: value.startLine + i === value.line ? "focus" : "", children: [
      value.startLine + i,
      "  ",
      code
    ] }, i)) }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "notice", role: "status", children: t(value.gap ?? "missing") }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "muted", children: t("snapshot") }),
    canOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => {
      setFailed(false);
      try {
        Promise.resolve(openFile(path, { line: value.line })).catch(() => setFailed(true));
      } catch {
        setFailed(true);
      }
    }, children: t("open", { line: value.line }) }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: t("noOpen") }),
    failed ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { role: "alert", children: t("openFailed") }) : null
  ] });
}
function ImpactXrayCard({ view, openFile, localeStore = FALLBACK_LOCALE, rawText = "" }) {
  const active = (0, import_react.useSyncExternalStore)(localeStore.subscribe, localeStore.getSnapshot, localeStore.getSnapshot);
  const [language, setLanguage] = (0, import_react.useState)(null);
  const t = xrayTranslator(language ?? active);
  const [tab, setTab] = (0, import_react.useState)("calls"), [visible, setVisible] = (0, import_react.useState)(6), [confidence, setConfidence] = (0, import_react.useState)("all"), [depth, setDepth] = (0, import_react.useState)(6);
  const [pathId, setPathId] = (0, import_react.useState)(null);
  const [history, setHistory] = (0, import_react.useState)(view.nodes[0] ? [{ type: "node", id: view.nodes[0].id }] : []);
  const [cursor, setCursor] = (0, import_react.useState)(view.nodes.length ? 0 : -1), [showEvidence, setShowEvidence] = (0, import_react.useState)(true);
  const pane = (0, import_react.useRef)(null);
  const dialog = (0, import_react.useRef)(null);
  const [focused, setFocused] = (0, import_react.useState)(false);
  (0, import_react.useEffect)(() => {
    if (focused && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [focused]);
  const byId = (0, import_react.useMemo)(() => new Map(view.nodes.map((n) => [n.id, n])), [view]);
  const centers = view.nodes.filter((n) => n.changed && n.kind !== "module");
  const callCount = view.edges.filter((e) => e.kind !== "import").length;
  const importCount = view.edges.length - callCount;
  const weakCount = view.edges.filter((e) => e.resolution === "name-only").length;
  const selected = history[cursor];
  const selectedNode = selected?.type === "node" ? byId.get(selected.id) : void 0;
  const selectedEdge = selected?.type === "edge" ? view.edges.find((e) => e.id === selected.id) : void 0;
  const unmapped = selected?.type === "unmapped" ? view.unmapped?.[Number(selected.id)] : void 0;
  const selectedEvidence = selectedNode?.evidence ?? selectedEdge?.evidence ?? unmapped?.evidence;
  const pick = (type, id) => {
    setHistory((h) => [...h.slice(0, cursor + 1), { type, id }].slice(-32));
    setCursor(Math.min(cursor + 1, 31));
    setShowEvidence(true);
    requestAnimationFrame(() => pane.current?.scrollIntoView({ block: "nearest" }));
  };
  const path = view.paths?.find((p) => p.id === pathId);
  const filtered = view.edges.filter((e) => (tab === "imports" ? e.kind === "import" : e.kind !== "import") && (confidence === "all" || e.resolution === confidence) && (byId.get(e.from)?.depth ?? 1) <= depth && (!path || path.edgeIds.includes(e.id)));
  const nodeButton = (n) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", className: `node ${n.changed ? "changed" : ""}`, "aria-pressed": selectedNode?.id === n.id, onClick: () => pick("node", n.id), children: [
    n.name,
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("small", { children: [
      n.file,
      ":",
      n.line
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "badge", children: t(n.category ?? (n.changed ? "change" : "caller")) })
  ] }, n.id);
  const graph = /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "bar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { children: [
        t("depth"),
        " ",
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", { "aria-label": t("depth"), value: depth, onChange: (e) => setDepth(Number(e.target.value)), children: [1, 2, 3, 4, 5, 6].map((d) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { children: d }, d)) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("select", { "aria-label": t("all"), value: confidence, onChange: (e) => setConfidence(e.target.value), children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: "all", children: t("all") }),
        ["exact", "import-scoped", "name-only"].map((s) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", { value: s, children: t(s) }, s))
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => {
        setDepth(6);
        setConfidence("all");
        setPathId(null);
        setVisible(6);
      }, children: t("reset") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: t("rows", { shown: Math.min(visible, filtered.length), total: filtered.length }) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "graph", "aria-label": t(tab === "imports" ? "imports" : "calls"), children: [
      filtered.slice(0, visible).map((e) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "lane", children: [
        nodeButton(byId.get(e.from)),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", className: `edge ${e.resolution === "name-only" ? "low" : ""}`, "aria-pressed": selectedEdge?.id === e.id, "aria-label": `${t("inspect")}: ${byId.get(e.from).name} \u2192 ${byId.get(e.to).name} \xB7 ${e.resolution}`, onClick: () => pick("edge", e.id), children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: e.resolution }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { viewBox: "0 0 100 20", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M 2 10 H 88", stroke: e.resolution === "name-only" ? "#e7b852" : "#65baf2", strokeWidth: "2", strokeDasharray: e.resolution === "exact" ? void 0 : e.resolution === "name-only" ? "2 5" : "9 5" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M 87 5 L 96 10 L 87 15", fill: "none", stroke: "#65baf2", strokeWidth: "2" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: t(e.kind ?? "call") })
        ] }),
        nodeButton(byId.get(e.to))
      ] }, e.id)),
      !filtered.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { role: "status", children: t(view.nodes.length ? "noMatch" : "empty") }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "bar", children: [
      visible < filtered.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", onClick: () => setVisible((v) => v + 6), children: [
        t("expand"),
        " (+6)"
      ] }) : null,
      visible > 6 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => setVisible(6), children: t("collapse") }) : null
    ] })
  ] });
  const card = /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "ix", "aria-label": "Impact X-Ray", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("style", { children: CSS }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "bar heading", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { children: "Impact X-Ray" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "bar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", "aria-label": "English", onClick: () => setLanguage("en"), children: "EN" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", "aria-label": "\u7B80\u4F53\u4E2D\u6587", onClick: () => setLanguage("zh"), children: "\u7B80\u4F53\u4E2D\u6587" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => setFocused((v) => !v), children: t(focused ? "closeView" : "focusView") })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("subtitle") }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("small", { children: [
      t("source"),
      ": ",
      t(view.source),
      " \xB7 ",
      t("snapshotCounts")
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "change-center", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t(view.source === "git" || view.source === "diff" ? "changeCenter" : "selectionCenter") }),
      centers.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "chips", children: centers.map(nodeButton) }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("noCenter") })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "metrics", "aria-label": t("snapshotCounts"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("callCount", { count: callCount }) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("importCount", { count: importCount }) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: t("testCount", { count: view.tests.length }) })
    ] }),
    view.crossPackageImpact?.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "notice", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("strong", { children: [
        t("crossPackageImpact"),
        ":"
      ] }),
      " ",
      view.crossPackageImpact.map((c) => `${c.fromDir || c.fromPackage} \u2192 ${c.toDir || c.toPackage} (${c.refs})`).join(" \xB7 ")
    ] }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "uncertainty", children: [
      t("potential"),
      " \xB7 ",
      t("weakCount", { count: weakCount }),
      " \xB7 ",
      t("unmappedCount", { count: view.unmapped?.length ?? 0 })
    ] }),
    view.version === 1 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "notice", children: t("saved") }) : null,
    view.truncated ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "notice", children: t("displayCut") }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ix-workspace", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ix-evidence", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "bar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: t("inspect") }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", "aria-label": t("back"), disabled: cursor <= 0, onClick: () => setCursor((c) => c - 1), children: "\u2190" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", "aria-label": t("forward"), disabled: cursor >= history.length - 1, onClick: () => setCursor((c) => c + 1), children: "\u2192" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => setShowEvidence((v) => !v), children: t(showEvidence ? "collapse" : "expand") })
        ] }),
        showEvidence ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "pane", ref: pane, "aria-live": "polite", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: selectedNode?.name ?? (selectedEdge ? `${byId.get(selectedEdge.from)?.name} \u2192 ${byId.get(selectedEdge.to)?.name}` : unmapped?.file ?? t("inspect")) }) }),
          selectedEdge || selectedNode ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { children: [
            t("reason"),
            ": ",
            t(selectedEdge?.reason ?? selectedNode.reason),
            " ",
            selectedNode?.change ? `\xB7 ${t(selectedNode.change)}` : "",
            " ",
            selectedEdge?.resolution || selectedNode?.resolution ? `\xB7 ${t(selectedEdge?.resolution ?? selectedNode.resolution)}` : ""
          ] }) : null,
          selectedEvidence ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Evidence, { value: selectedEvidence, root: view.root, openFile: openFile && focused ? (file, options) => Promise.resolve(openFile(file, options)).then(() => setFocused(false)) : openFile, t }, `${selected?.type}:${selected?.id}`) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("missing") })
        ] }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "ix-relations", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "bar tabs", role: "group", children: ["calls", "imports", "tests", "paths", "gaps"].map((key) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", "aria-pressed": tab === key, onClick: () => {
          setTab(key);
          setVisible(6);
          if (key !== "calls") setPathId(null);
        }, children: t(key) }, key)) }),
        tab === "calls" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
          graph,
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "legend", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: t("legendTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("legend") })
          ] })
        ] }) : null,
        tab === "imports" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
          graph,
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "legend", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: t("legendTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("legend") })
          ] }),
          view.imports.filter((i) => !i.edgeId).map((i, n) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "notice", children: [
            i.file,
            " \u2192 ",
            i.changedFile,
            " \xB7 ",
            t("import-site-unavailable")
          ] }, n))
        ] }) : null,
        tab === "tests" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("testCaveat") }),
          !view.tests.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("noTests") }) : view.tests.map((test, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "bar", children: [
            test.nodeId && byId.has(test.nodeId) ? nodeButton(byId.get(test.nodeId)) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
              test.file,
              " \xB7 ",
              t("missing")
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
              t(test.resolution),
              " \xB7 ",
              t(test.reason)
            ] })
          ] }, i))
        ] }) : null,
        tab === "paths" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_jsx_runtime.Fragment, { children: !view.paths?.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("noPaths") }) : view.paths.map((p) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "pane", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("strong", { children: [
            p.from,
            " \u2192 ",
            p.to
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { children: [
            t("pathConfidence"),
            ": ",
            t(p.resolution)
          ] }),
          p.omitted ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "notice", children: t("incompletePath") }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "bar", children: [
            p.edgeIds.map((id, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => pick("edge", id), children: t("pathStep", { step: i + 1, total: p.edgeIds.length }) }, `${id}:${i}`)),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", disabled: p.omitted, onClick: () => {
              setPathId(p.id);
              setTab("calls");
              setVisible(48);
              setConfidence("all");
              setDepth(6);
            }, children: t("calls") })
          ] })
        ] }, p.id)) }) : null,
        tab === "gaps" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h4", { children: t("unmapped") }),
          view.unmapped?.map((u, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { type: "button", onClick: () => pick("unmapped", String(i)), children: [
              u.file,
              " \xB7 ",
              t(u.side)
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { children: [
              t(u.reason),
              " \xB7 ",
              t("ranges"),
              ": ",
              u.ranges.map((r) => `${r.startLine}\u2013${r.endLine}`).join(", ")
            ] })
          ] }, i)),
          view.bounds && Object.values(view.bounds.analysis).some(Boolean) ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "notice", children: [
            t("analysisCut"),
            ": ",
            Object.entries(view.bounds.analysis).filter(([, v]) => v).map(([k]) => t(k)).join(", ")
          ] }) : null,
          view.bounds?.projection ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "notice", children: t("displayCut") }) : null,
          view.bounds?.text ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("textCut") }) : null,
          view.gaps.map((gap, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "notice", children: t(gap) }, i)),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("caveat") })
        ] }) : null
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: t("uncertain") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("caveat") })
    ] }),
    rawText ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: t("raw") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { className: "code", children: rawText })
    ] }) : null
  ] });
  return focused ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dialog", { className: "ix-dialog", ref: dialog, "aria-label": "Impact X-Ray", onClose: () => setFocused(false), children: card }) : card;
}
function XrayFallback({ loading, text, localeStore = FALLBACK_LOCALE }) {
  const active = (0, import_react.useSyncExternalStore)(localeStore.subscribe, localeStore.getSnapshot, localeStore.getSnapshot), t = xrayTranslator(active);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "ix", role: loading ? "status" : "alert", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("style", { children: CSS }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { children: "Impact X-Ray" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t(loading ? "loading" : "error") }),
    !loading ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: t("fallback") }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { className: "code", children: text })
    ] }) : null
  ] });
}

// src/client/index.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var CARD_STYLE = {
  border: "1px solid var(--dsh-border, #333)",
  borderRadius: 6,
  padding: "6px 8px",
  fontFamily: "var(--dsh-mono-font, monospace)",
  fontSize: 12,
  margin: "4px 0"
};
var ROW_STYLE = {
  display: "flex",
  gap: 8,
  alignItems: "baseline"
};
function parseArgs(raw) {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function summarizeArgs(args) {
  const parts = [];
  for (const key of ["task", "query", "symbol", "action", "direction", "kind", "budgetChars"]) {
    const value = args[key];
    if (typeof value === "string" && value) parts.push(`${key}=${value}`);
  }
  return parts.join(" ");
}
function asSearchView(view) {
  if (typeof view !== "object" || view === null || Array.isArray(view)) return void 0;
  const record2 = view;
  return record2.card === "search" ? record2 : void 0;
}
function resultText(block) {
  return (block.content ?? []).filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text ?? "").join("\n");
}
function CodeToolCard(props) {
  const { toolName, block, openFile } = props;
  const head = block.call ?? block;
  const args = parseArgs(head.argsRaw);
  const summary = summarizeArgs(args);
  const search = asSearchView(block.resultView);
  const isError = block.isError === true;
  const xray = !isError && toolName === "code_change_context" ? asImpactXray(block.meta) : null;
  if (xray) return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ImpactXrayCard, { view: xray, openFile, localeStore: props.localeStore, rawText: resultText(block) });
  if (toolName === "code_change_context" && args.outputFormat === "xray") return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(XrayFallback, { loading: props.phase !== "result" && !block.content, text: resultText(block), localeStore: props.localeStore });
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: CARD_STYLE, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: ROW_STYLE, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: toolName }),
      summary ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { style: { opacity: 0.75 }, children: summary }) : null,
      isError ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { style: { color: "#e5534b" }, children: "error" }) : null
    ] }),
    search?.shape === "matches" && search.files ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { marginTop: 4 }, children: [
      search.files.map((file) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { style: { opacity: 0.85 }, children: file.path }),
        (file.matches ?? []).map((match, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
          "div",
          {
            style: { paddingLeft: 12, cursor: openFile ? "pointer" : "default" },
            onClick: () => openFile?.(file.path, { line: match.lineNumber }),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { style: { opacity: 0.6 }, children: match.lineNumber }),
              " ",
              match.line
            ]
          },
          `${match.lineNumber}-${index}`
        ))
      ] }, file.path)),
      search.truncated ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { opacity: 0.6 }, children: [
        "\u2026 truncated (",
        search.total,
        " total)"
      ] }) : null
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("pre", { style: { margin: "4px 0 0", whiteSpace: "pre-wrap", maxHeight: 220, overflow: "auto" }, children: resultText(block) })
  ] });
}
var CARD_CSS = `
.dci-card{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:12px;list-style:none;transition:border-color .16s,background .16s}
.dci-card:hover{border-color:var(--dsw-alias-label-dimmed)}
.dci-cardOpen{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}
.dci-header{appearance:none;width:100%;font:inherit;color:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:12px;align-items:center;gap:12px;padding:14px 16px;display:flex}
.dci-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dci-headText{flex-direction:column;flex:1 1 0%;gap:4px;min-width:0;display:flex}
.dci-name{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600;line-height:1.4}
.dci-description{color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}
.dci-chevron{color:var(--dsw-alias-label-tertiary);flex:0 0 auto;transition:transform .16s}
.dci-chevronOpen{transform:rotate(180deg)}
.dci-body{border-top:1px solid var(--dsw-alias-border-l2);margin:0 16px;padding-bottom:8px}
.dci-field{flex-direction:column;gap:6px;padding:12px 0;display:flex}
.dci-field+.dci-field{border-top:1px solid var(--dsw-alias-border-l2)}
.dci-head{align-items:center;gap:8px;display:flex}
.dci-label{min-width:0;color:var(--dsw-alias-label-primary);flex:1 1 0%;font-size:13px;font-weight:500;line-height:1.5}
.dci-input{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);height:34px;color:var(--dsw-alias-label-primary);border-radius:8px;padding:0 12px;font:inherit;font-size:13px;line-height:1.5}
.dci-input:focus-visible{border-color:var(--dsw-alias-brand-primary);outline:none}
.dci-input:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}
.dci-check{width:16px;height:16px;flex:0 0 auto;accent-color:var(--dsw-alias-brand-primary)}
.dci-hint{color:var(--dsw-alias-label-secondary);margin:0;font-size:12px;line-height:1.5}
.dci-footer{border-top:1px solid var(--dsw-alias-border-l2);justify-content:flex-end;align-items:center;gap:8px;padding:12px 0 4px;display:flex}
.dci-discard,.dci-save{appearance:none;font:inherit;cursor:pointer;border:1px solid transparent;border-radius:8px;padding:5px 14px;font-size:13px;line-height:1.5}
.dci-discard{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:0 0}
.dci-discard:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed)}
.dci-save{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3)}
.dci-discard:disabled,.dci-save:disabled{opacity:.4;cursor:default}
`;
var CHEVRON_PATH = "M11.8486 5.5L11.4238 5.92383L8.69727 8.65137C8.44157 8.90706 8.21562 9.13382 8.01172 9.29785C7.79912 9.46883 7.55595 9.61756 7.25 9.66602C7.08435 9.69222 6.91565 9.69222 6.75 9.66602C6.44405 9.61756 6.20088 9.46883 5.98828 9.29785C5.78438 9.13382 5.55843 8.90706 5.30273 8.65137L2.57617 5.92383L2.15137 5.5L3 4.65137L3.42383 5.07617L6.15137 7.80273C6.42595 8.07732 6.59876 8.24849 6.74023 8.3623C6.87291 8.46904 6.92272 8.47813 6.9375 8.48047C6.97895 8.48703 7.02105 8.48703 7.0625 8.48047C7.07728 8.47813 7.12709 8.46904 7.25977 8.3623C7.40124 8.24849 7.57405 8.07732 7.84863 7.80273L10.5762 5.07617L11 4.65137L11.8486 5.5Z";
var SETTINGS_EN = {
  collapse: "Collapse settings",
  expand: "Expand settings",
  description: "Project-aware live structural context: symbol search, repo map, and call graph.",
  autoInject: "Inject repo map",
  autoInjectHint: "Add a compact ranked map of the current project to the system prompt.",
  codeHealth: "Code health tool",
  codeHealthHint: "Register code_health for dependency cycles and orphan modules.",
  mapFiles: "Map files",
  mapFilesHint: "Maximum number of files shown in each repo map.",
  invalidMapFiles: "Enter a positive whole number using digits only (for example, 24).",
  discard: "Discard changes",
  save: "Save",
  unavailable: "Settings service unavailable.",
  loading: "Loading settings\u2026",
  readOnly: "These settings are read-only.",
  matched: "Your edits already match the current settings.",
  saving: "Saving\u2026",
  saved: "Changes saved.",
  failed: "Changes could not be saved. Your edits are kept. Review them and try again."
};
var SETTINGS_ZH = {
  collapse: "\u6536\u8D77\u8BBE\u7F6E",
  expand: "\u5C55\u5F00\u8BBE\u7F6E",
  description: "\u9879\u76EE\u611F\u77E5\u7684\u5B9E\u65F6\u7ED3\u6784\u5316\u4E0A\u4E0B\u6587\uFF1A\u7B26\u53F7\u641C\u7D22\u3001\u4ED3\u5E93\u5730\u56FE\u4E0E\u8C03\u7528\u56FE\u3002",
  autoInject: "\u81EA\u52A8\u6CE8\u5165\u4ED3\u5E93\u5730\u56FE",
  autoInjectHint: "\u628A\u5F53\u524D\u9879\u76EE\u7684\u7CBE\u7B80\u6392\u540D\u5730\u56FE\u6CE8\u5165\u7CFB\u7EDF\u63D0\u793A\u8BCD\u3002",
  codeHealth: "\u4EE3\u7801\u5065\u5EB7\u5DE5\u5177",
  codeHealthHint: "\u6CE8\u518C code_health \u5DE5\u5177\uFF0C\u62A5\u544A\u73AF\u4F9D\u8D56\u4E0E\u5B64\u513F\u6A21\u5757\u3002",
  mapFiles: "\u5730\u56FE\u6587\u4EF6\u6570",
  mapFilesHint: "\u4ED3\u5E93\u5730\u56FE\u4E2D\u6700\u591A\u5C55\u793A\u7684\u6587\u4EF6\u6570\u3002",
  invalidMapFiles: "\u8BF7\u7528\u6570\u5B57\u8F93\u5165\u5927\u4E8E 0 \u7684\u6574\u6570\uFF0C\u4F8B\u5982 24\u3002",
  discard: "\u653E\u5F03\u4FEE\u6539",
  save: "\u4FDD\u5B58",
  unavailable: "\u8BBE\u7F6E\u670D\u52A1\u4E0D\u53EF\u7528\u3002",
  loading: "\u6B63\u5728\u52A0\u8F7D\u8BBE\u7F6E\u2026",
  readOnly: "\u5F53\u524D\u8BBE\u7F6E\u4E3A\u53EA\u8BFB\u3002",
  matched: "\u4F60\u7684\u4FEE\u6539\u4E0E\u5F53\u524D\u8BBE\u7F6E\u4E00\u81F4\u3002",
  saving: "\u6B63\u5728\u4FDD\u5B58\u2026",
  saved: "\u5DF2\u4FDD\u5B58\u3002",
  failed: "\u4FDD\u5B58\u5931\u8D25\uFF0C\u5DF2\u4FDD\u7559\u4FEE\u6539\u3002\u8BF7\u6838\u5BF9\u540E\u91CD\u8BD5\u3002"
};
function CodeIndexSettingsPage(props) {
  if (props.view === "summary") return props.t?.("description") ?? SETTINGS_EN.description;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CodeIndexSettingsCard, { ...props });
}
function CodeIndexSettingsCard(props) {
  const { scope } = props;
  const t = props.t ?? ((key) => SETTINGS_EN[key] ?? key);
  const page = props.view === "page";
  const Container = page ? "section" : "li";
  const [open, setOpen] = (0, import_react2.useState)(page);
  const subscribe = (0, import_react2.useCallback)((notify) => scope?.subscribe(notify) ?? (() => {
  }), [scope]);
  const snapshot = (0, import_react2.useSyncExternalStore)(subscribe, () => scope?.getSnapshot());
  const [draft, setDraft] = (0, import_react2.useState)({ values: {} });
  const { form, writable, dirty, mapFilesText, invalidMapFiles, canSave } = settingsView(snapshot, draft);
  const edit = (key, value) => {
    setDraft((previous) => editSetting(snapshot, previous, key, value));
  };
  const message = snapshot?.status === "loading" ? "loading" : snapshot?.status !== "ready" ? "unavailable" : !snapshot.writable ? "readOnly" : draft.feedback;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(Container, { className: open ? "dci-card dci-cardOpen" : "dci-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("style", { children: CARD_CSS }),
    page ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "button",
      {
        type: "button",
        className: "dci-header",
        "aria-expanded": open,
        "aria-label": `${t(open ? "collapse" : "expand")}: dsh-code-index`,
        onClick: () => {
          setOpen(!open);
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dci-headText", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dci-name", children: "dsh-code-index" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dci-description", children: t("description") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("svg", { className: open ? "dci-chevron dci-chevronOpen" : "dci-chevron", width: "14", height: "14", viewBox: "0 0 14 14", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: CHEVRON_PATH, fill: "currentColor" }) })
        ]
      }
    ),
    open ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dci-body", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dci-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dci-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("label", { className: "dci-label", htmlFor: "dci-auto-inject", children: t("autoInject") }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "input",
            {
              id: "dci-auto-inject",
              "aria-describedby": "dci-auto-inject-hint",
              className: "dci-check",
              type: "checkbox",
              checked: form.autoInject,
              disabled: !writable,
              onChange: (event) => {
                edit("autoInject", event.target.checked);
              }
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { id: "dci-auto-inject-hint", className: "dci-hint", children: t("autoInjectHint") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dci-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dci-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("label", { className: "dci-label", htmlFor: "dci-code-health", children: t("codeHealth") }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "input",
            {
              id: "dci-code-health",
              "aria-describedby": "dci-code-health-hint",
              className: "dci-check",
              type: "checkbox",
              checked: form.codeHealth,
              disabled: !writable,
              onChange: (event) => {
                edit("codeHealth", event.target.checked);
              }
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { id: "dci-code-health-hint", className: "dci-hint", children: t("codeHealthHint") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dci-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dci-head", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("label", { className: "dci-label", htmlFor: "dci-map-files", children: t("mapFiles") }) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "input",
          {
            id: "dci-map-files",
            className: "dci-input",
            type: "text",
            inputMode: "numeric",
            value: mapFilesText,
            "aria-invalid": invalidMapFiles,
            "aria-describedby": invalidMapFiles ? "dci-map-files-error" : "dci-map-files-hint",
            disabled: !writable,
            onChange: (event) => {
              edit("mapTopFiles", event.target.value);
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { id: "dci-map-files-hint", className: "dci-hint", children: t("mapFilesHint") }),
        invalidMapFiles && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { id: "dci-map-files-error", className: "dci-hint", role: "alert", children: t("invalidMapFiles") })
      ] }),
      message && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { id: "dci-status", className: "dci-hint", role: message === "failed" ? "alert" : "status", children: t(message) }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dci-footer", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dci-discard", disabled: !dirty || !writable, onClick: () => {
          setDraft({ values: {} });
        }, children: t("discard") }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "dci-save",
            disabled: !canSave,
            "aria-describedby": invalidMapFiles ? "dci-map-files-error" : message ? "dci-status" : void 0,
            onClick: () => {
              void saveSettings(scope, draft, setDraft);
            },
            children: t("save")
          }
        )
      ] })
    ] }) : null
  ] });
}
var name = "dsh-code-index";
var inject = ["slots"];
var TOOLVIEW_KEYS = [
  "code_index",
  "code_symbols",
  "code_search",
  "code_map",
  "code_refs",
  "code_change_context",
  "code_context",
  "code_health"
];
function apply(ctx) {
  let locale;
  const listeners = /* @__PURE__ */ new Set();
  const localeStore = {
    getSnapshot: () => locale?.getSnapshot?.().active ?? "en",
    subscribe: (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    }
  };
  const card = ((props) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(CodeToolCard, { ...props, localeStore }));
  ctx.inject?.(["locale"], (localized) => {
    if (localized.locale) localized.effect(() => localized.locale.register("settings.codeIndex", { zh: SETTINGS_ZH, en: SETTINGS_EN }));
    if (localized.locale) localized.effect(() => {
      const service = localized.locale;
      locale = service;
      const unregister = service.register("tools.impactXray", { zh: XRAY_ZH, en: XRAY_EN });
      const notify = () => {
        for (const fn of listeners) fn();
      };
      const off = service.subscribe?.(notify);
      notify();
      return () => {
        off?.();
        unregister();
        locale = void 0;
        notify();
      };
    });
  });
  ctx.slots.inject("tool.call.toolview", function* () {
    for (const key of TOOLVIEW_KEYS) {
      yield ctx.slots.register({ name: "tool.call.toolview", key }, card);
    }
  });
  ctx.inject?.(["configForms"], (configured) => {
    const form = configured.configForms?.get("code-index");
    if (!form) return;
    configured.slots.inject("plugins.row.config", function* () {
      yield configured.slots.register({
        name: "plugins.row.config",
        key: "dsh-code-index#code-index",
        locale: "settings.codeIndex",
        inject: () => ({ scope: form })
      }, CodeIndexSettingsPage);
    });
    configured.slots.inject("settings.plugins.tab", function* () {
      yield configured.slots.register(
        {
          name: "settings.plugins.tab",
          id: "code-index",
          order: 60,
          label: "Code Index",
          locale: "settings.codeIndex",
          inject: () => ({ scope: form })
        },
        CodeIndexSettingsCard
      );
    });
  });
  ctx.inject?.(["settingsScope"], (legacy) => {
    const settingsScope = legacy.settingsScope?.bind({ namespace: "code-index" });
    legacy.slots.inject("settings.plugin.item", function* () {
      yield legacy.slots.register(
        {
          name: "settings.plugin.item",
          key: "code-index",
          locale: "settings.codeIndex",
          inject: () => ({ scope: settingsScope })
        },
        CodeIndexSettingsCard
      );
    });
  });
}
return module.exports; } });
//# sourceMappingURL=client.js.map