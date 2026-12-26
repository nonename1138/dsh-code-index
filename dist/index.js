// src/buildIndex.ts
import { readFile as readFile6, stat as stat5 } from "fs/promises";
import path6 from "path";
import { isDeepStrictEqual } from "util";

// src/source-version.ts
import { createHash } from "crypto";
function sourceDigest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// src/alias.ts
import { readFile as readFile2, stat as stat2 } from "fs/promises";
import path2 from "path";

// src/workspace.ts
import { readFile, stat } from "fs/promises";
import path from "path";
var WORKSPACE_CONFIG_BASENAMES = /* @__PURE__ */ new Set([
  "pnpm-workspace.yaml",
  "Cargo.toml",
  "go.work",
  "go.mod",
  "build-profile.json5",
  "pyproject.toml"
]);
var THIRD_PARTY_SEGMENT_RE = /(?:^|\/)(?:node_modules|oh_modules)(?:\/|$)/;
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function normalizeDirPrefix(baseDir, raw) {
  const cleaned = raw.replace(/\\/g, "/").trim().replace(/\/+$/, "");
  if (!cleaned) return baseDir;
  if (cleaned.startsWith("/") || /^[A-Za-z]:\//.test(cleaned)) return null;
  const joined = baseDir ? `${baseDir}/${cleaned}` : cleaned;
  const normalized = path.posix.normalize(joined).replace(/\/+$/, "");
  if (normalized === ".." || normalized.startsWith("../")) return null;
  const result = normalized === "." ? "" : normalized;
  if (THIRD_PARTY_SEGMENT_RE.test(result)) return null;
  return result;
}
function stripInlineComment(line, marker) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && quote === '"') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (marker === "#" && ch === "#") return line.slice(0, i);
    if (marker === "//" && ch === "/" && line[i + 1] === "/") return line.slice(0, i);
  }
  return line;
}
function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if (first === '"' && last === '"' || first === "'" && last === "'") {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}
function globToRegex(pattern) {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  let regex = "^";
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        if (normalized[i + 2] === "/") {
          regex += "(?:.*/)?";
          i += 2;
        } else {
          regex += ".*";
          i += 1;
        }
      } else {
        regex += "[^/]*";
      }
    } else if (ch === "?") {
      regex += "[^/]";
    } else {
      regex += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  regex += "$";
  return new RegExp(regex);
}
function expandDirGlobs(baseDir, rawPatterns, candidateDirs) {
  const includes = [];
  const excludes = [];
  const literalDirs = [];
  for (const raw of rawPatterns) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const negated = trimmed.startsWith("!");
    const patternBody = (negated ? trimmed.slice(1) : trimmed).replace(/\\/g, "/").trim();
    if (!patternBody) continue;
    if (patternBody.startsWith("/") || /^[A-Za-z]:\//.test(patternBody)) continue;
    const scoped = baseDir ? `${baseDir}/${patternBody.replace(/^\.\//, "")}` : patternBody.replace(/^\.\//, "");
    const cleaned = scoped.replace(/\/\*+$/, (m) => m === "/**" ? "/**" : "/*").replace(/\/$/, "");
    if (!cleaned || cleaned.startsWith("..") || THIRD_PARTY_SEGMENT_RE.test(cleaned)) continue;
    if (!negated && !/[*?]/.test(cleaned)) {
      const normalized = normalizeDirPrefix("", cleaned);
      if (normalized !== null) literalDirs.push(normalized);
    }
    const re = globToRegex(cleaned);
    if (negated) excludes.push(re);
    else includes.push(re);
  }
  const matched = new Set(literalDirs);
  for (const dir of candidateDirs) {
    if (!dir) continue;
    if (includes.some((re) => re.test(dir))) matched.add(dir);
  }
  return [...matched].filter((dir) => !excludes.some((re) => re.test(dir))).sort((a, b) => a.localeCompare(b));
}
function parsePnpmWorkspacePatterns(text) {
  const lines = text.split(/\r?\n/);
  const patterns = [];
  let inPackages = false;
  for (const rawLine of lines) {
    const clean = stripInlineComment(rawLine, "#").trimEnd();
    if (!clean.trim()) continue;
    const indent = clean.length - clean.trimStart().length;
    const trimmed = clean.trim();
    if (indent === 0) {
      if (trimmed.startsWith("packages:")) {
        inPackages = true;
        const rest = trimmed.slice("packages:".length).trim();
        if (rest.startsWith("[") && rest.endsWith("]")) {
          for (const item of rest.slice(1, -1).split(",")) {
            const val = unquote(item);
            if (val) patterns.push(val);
          }
          inPackages = false;
        }
        continue;
      }
      inPackages = false;
      continue;
    }
    if (inPackages && trimmed.startsWith("-")) {
      const val = unquote(trimmed.slice(1));
      if (val) patterns.push(val);
    }
  }
  return patterns;
}
function parseQuotedList(raw) {
  const out = [];
  for (const m of raw.matchAll(/"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/g)) {
    const val = (m[1] ?? m[2] ?? "").trim();
    if (val) out.push(val);
  }
  return out;
}
function parseCargoToml(text) {
  let section = "";
  let packageName;
  const members = [];
  const exclude = [];
  const lines = text.split(/\r?\n/);
  let activeListKey = null;
  let listBuf = "";
  for (const rawLine of lines) {
    const line = stripInlineComment(rawLine, "#").trim();
    if (!line) continue;
    if (activeListKey) {
      listBuf += ` ${line}`;
      if (line.includes("]")) {
        const items = parseQuotedList(listBuf);
        if (activeListKey === "members") members.push(...items);
        else exclude.push(...items);
        activeListKey = null;
        listBuf = "";
      }
      continue;
    }
    const secMatch = /^\[([^\]]+)\]$/.exec(line);
    if (secMatch) {
      section = secMatch[1].trim();
      continue;
    }
    const kvMatch = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
    if (!kvMatch) continue;
    const key = kvMatch[1];
    const value = kvMatch[2].trim();
    if (section === "package" && key === "name" && !packageName) {
      const val = unquote(value);
      if (val) packageName = val;
    } else if (section === "workspace" && (key === "members" || key === "exclude")) {
      if (value.startsWith("[") && value.includes("]")) {
        const items = parseQuotedList(value);
        if (key === "members") members.push(...items);
        else exclude.push(...items);
      } else if (value.startsWith("[")) {
        activeListKey = key;
        listBuf = value;
      }
    }
  }
  return { packageName, members, exclude };
}
function parseGoWorkDirs(text) {
  const dirs = [];
  let inUseBlock = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripInlineComment(rawLine, "//").trim();
    if (!line) continue;
    if (inUseBlock) {
      if (line.startsWith(")")) {
        inUseBlock = false;
        continue;
      }
      const val = unquote(line.split(/\s+/)[0] ?? "");
      if (val) dirs.push(val);
      continue;
    }
    if (/^use\s*\(/.test(line)) {
      inUseBlock = true;
      const inner = line.replace(/^use\s*\(/, "");
      if (inner.includes(")")) {
        const body = inner.slice(0, inner.indexOf(")"));
        for (const token of body.split(/\s+/)) {
          const val = unquote(token);
          if (val) dirs.push(val);
        }
        inUseBlock = false;
      }
      continue;
    }
    const single = /^use\s+(.+)$/.exec(line);
    if (single) {
      const val = unquote(single[1].split(/\s+/)[0] ?? "");
      if (val) dirs.push(val);
    }
  }
  return dirs;
}
function parseGoModName(text) {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripInlineComment(rawLine, "//").trim();
    const match = /^module\s+(\S+)/.exec(line);
    if (match) return unquote(match[1]);
  }
  return void 0;
}
async function readTrackedFile(root, relPath, trackedMap) {
  if (!relPath || THIRD_PARTY_SEGMENT_RE.test(relPath)) return null;
  const abs = path.join(root, ...relPath.split("/"));
  try {
    const st = await stat(abs);
    if (!st.isFile()) return null;
    const content = await readFile(abs, "utf8");
    trackedMap.set(relPath, st.mtimeMs);
    return content;
  } catch {
    return null;
  }
}
async function loadWorkspacePackages(root, discoveredConfigs, scannedFiles, trackedMap, pkgNameByDir, ohNameByDir, pkgWorkspacesByDir) {
  let candidates;
  const candidateDirs = () => {
    if (candidates) return candidates;
    candidates = /* @__PURE__ */ new Set();
    for (const entry of [...discoveredConfigs, ...scannedFiles]) {
      for (let dir = path.posix.dirname(entry.rel); dir !== "." && !candidates.has(dir); dir = path.posix.dirname(dir)) {
        candidates.add(dir);
      }
    }
    return candidates;
  };
  const packages = /* @__PURE__ */ new Map();
  const addPkg = (dirPrefix, name2, source) => {
    if (!dirPrefix && packages.has("")) return;
    const existing = packages.get(dirPrefix);
    if (!existing) packages.set(dirPrefix, { dirPrefix, name: name2 || dirPrefix || ".", source });
  };
  for (const cfg of discoveredConfigs) {
    if (path.posix.basename(cfg.rel) === "pyproject.toml") {
      trackedMap.set(cfg.rel, cfg.mtimeMs);
    }
  }
  for (const cfg of discoveredConfigs) {
    if (path.posix.basename(cfg.rel) !== "pnpm-workspace.yaml") continue;
    const text = await readTrackedFile(root, cfg.rel, trackedMap);
    if (text === null) continue;
    const baseDir = path.posix.dirname(cfg.rel) === "." ? "" : path.posix.dirname(cfg.rel);
    const patterns = parsePnpmWorkspacePatterns(text);
    for (const dir of expandDirGlobs(baseDir, patterns, candidateDirs())) {
      addPkg(dir, pkgNameByDir.get(dir) ?? dir, "pnpm-workspace");
    }
  }
  for (const [dir, rawPatterns] of pkgWorkspacesByDir) {
    for (const pkgDir of expandDirGlobs(dir, rawPatterns, candidateDirs())) {
      addPkg(pkgDir, pkgNameByDir.get(pkgDir) ?? pkgDir, "package-workspaces");
    }
  }
  const cargoCache = /* @__PURE__ */ new Map();
  for (const cfg of discoveredConfigs) {
    if (path.posix.basename(cfg.rel) !== "Cargo.toml") continue;
    const text = await readTrackedFile(root, cfg.rel, trackedMap);
    if (text === null) continue;
    const parsed = parseCargoToml(text);
    const dir = path.posix.dirname(cfg.rel) === "." ? "" : path.posix.dirname(cfg.rel);
    cargoCache.set(dir, parsed);
  }
  for (const [dir, parsed] of cargoCache) {
    if (parsed.members.length === 0) continue;
    const patterns = [
      ...parsed.members,
      ...parsed.exclude.map((item) => item.startsWith("!") ? item : `!${item}`)
    ];
    for (const memberDir of expandDirGlobs(dir, patterns, candidateDirs())) {
      let memberCargo = cargoCache.get(memberDir);
      if (!memberCargo) {
        const memberText = await readTrackedFile(root, `${memberDir}/Cargo.toml`, trackedMap);
        if (memberText !== null) {
          memberCargo = parseCargoToml(memberText);
          cargoCache.set(memberDir, memberCargo);
        }
      }
      addPkg(memberDir, memberCargo?.packageName ?? memberDir, "cargo-workspace");
    }
  }
  const goModNames = /* @__PURE__ */ new Map();
  for (const cfg of discoveredConfigs) {
    if (path.posix.basename(cfg.rel) !== "go.mod") continue;
    const text = await readTrackedFile(root, cfg.rel, trackedMap);
    if (text === null) continue;
    const dir = path.posix.dirname(cfg.rel) === "." ? "" : path.posix.dirname(cfg.rel);
    const modName = parseGoModName(text);
    if (modName) goModNames.set(dir, modName);
  }
  for (const cfg of discoveredConfigs) {
    if (path.posix.basename(cfg.rel) !== "go.work") continue;
    const text = await readTrackedFile(root, cfg.rel, trackedMap);
    if (text === null) continue;
    const baseDir = path.posix.dirname(cfg.rel) === "." ? "" : path.posix.dirname(cfg.rel);
    for (const rawDir of parseGoWorkDirs(text)) {
      const modDir = normalizeDirPrefix(baseDir, rawDir);
      if (modDir === null) continue;
      let modName = goModNames.get(modDir);
      if (!modName) {
        const modRel = modDir ? `${modDir}/go.mod` : "go.mod";
        const modText = await readTrackedFile(root, modRel, trackedMap);
        if (modText !== null) modName = parseGoModName(modText);
      }
      addPkg(modDir, modName ?? (modDir || "."), "go-work");
    }
  }
  for (const cfg of discoveredConfigs) {
    if (path.posix.basename(cfg.rel) !== "build-profile.json5") continue;
    const text = await readTrackedFile(root, cfg.rel, trackedMap);
    if (text === null) continue;
    const parsed = parseJsoncOrJson5(text);
    if (!isPlainObject(parsed) || !Array.isArray(parsed.modules)) continue;
    const baseDir = path.posix.dirname(cfg.rel) === "." ? "" : path.posix.dirname(cfg.rel);
    for (const mod of parsed.modules) {
      if (!isPlainObject(mod) || typeof mod.srcPath !== "string") continue;
      const modDir = normalizeDirPrefix(baseDir, mod.srcPath);
      if (modDir === null || !modDir) continue;
      let name2 = typeof mod.name === "string" && mod.name.trim() ? mod.name.trim() : void 0;
      if (!name2) name2 = ohNameByDir.get(modDir);
      if (!name2) {
        const ohText = await readTrackedFile(root, `${modDir}/oh-package.json5`, trackedMap);
        if (ohText !== null) {
          const ohParsed = parseJsoncOrJson5(ohText);
          if (isPlainObject(ohParsed) && typeof ohParsed.name === "string" && ohParsed.name.trim()) {
            name2 = ohParsed.name.trim();
          }
        }
      }
      addPkg(modDir, name2 ?? modDir, "harmony-build-profile");
    }
  }
  return [...packages.values()].sort(
    (a, b) => b.dirPrefix.length - a.dirPrefix.length || a.dirPrefix.localeCompare(b.dirPrefix)
  );
}
function packageForFile(filePath, packages) {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  let best = null;
  for (const pkg of packages) {
    if (pkg.dirPrefix === "" || normalized === pkg.dirPrefix || normalized.startsWith(`${pkg.dirPrefix}/`)) {
      if (!best || pkg.dirPrefix.length > best.dirPrefix.length) best = pkg;
    }
  }
  return best;
}
function computeCrossPackageImpact(index, change, limit = 12) {
  const packages = index.resolution?.workspacePackages ?? [];
  if (packages.length < 2) return [];
  const rootFileBySymbolId = /* @__PURE__ */ new Map();
  for (const row of change.changed) {
    rootFileBySymbolId.set(row.symbol.id, row.symbol.file);
  }
  const allImpactRows = [...change.directCallers, ...change.impact].sort(
    (a, b) => a.depth - b.depth
  );
  for (const row of allImpactRows) {
    const rootFile = rootFileBySymbolId.get(row.via.toId) ?? fileFromSymbolId(row.via.toId);
    if (rootFile) rootFileBySymbolId.set(row.symbol.id, rootFile);
  }
  const buckets = /* @__PURE__ */ new Map();
  const getBucket = (fromPkg, toPkg) => {
    const key = `${fromPkg.dirPrefix}\0${toPkg.dirPrefix}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        fromPackage: fromPkg.name,
        fromDir: fromPkg.dirPrefix,
        toPackage: toPkg.name,
        toDir: toPkg.dirPrefix,
        callKeys: /* @__PURE__ */ new Set(),
        importKeys: /* @__PURE__ */ new Set()
      };
      buckets.set(key, bucket);
    }
    return bucket;
  };
  for (const row of allImpactRows) {
    const originFile = rootFileBySymbolId.get(row.via.toId) ?? fileFromSymbolId(row.via.toId);
    if (!originFile) continue;
    const fromPkg = packageForFile(originFile, packages);
    const toPkg = packageForFile(row.symbol.file, packages);
    if (!fromPkg || !toPkg || fromPkg.dirPrefix === toPkg.dirPrefix) continue;
    const bucket = getBucket(fromPkg, toPkg);
    bucket.callKeys.add(
      `${row.via.callSite.file}\0${row.via.callSite.offset ?? row.via.callSite.line}\0${row.via.fromId ?? ""}\0${row.via.toId}`
    );
  }
  for (const dep of change.importDependents) {
    const fromPkg = packageForFile(dep.changedFile, packages);
    const toPkg = packageForFile(dep.file, packages);
    if (!fromPkg || !toPkg || fromPkg.dirPrefix === toPkg.dirPrefix) continue;
    const bucket = getBucket(fromPkg, toPkg);
    bucket.importKeys.add(`${dep.file}\0${dep.changedFile}\0${dep.specifier}`);
  }
  return [...buckets.values()].map((bucket) => ({
    fromPackage: bucket.fromPackage,
    fromDir: bucket.fromDir,
    toPackage: bucket.toPackage,
    toDir: bucket.toDir,
    callRefs: bucket.callKeys.size,
    importRefs: bucket.importKeys.size,
    refs: bucket.callKeys.size + bucket.importKeys.size
  })).filter((row) => row.refs > 0).sort(
    (a, b) => b.refs - a.refs || a.fromDir.localeCompare(b.fromDir) || a.toDir.localeCompare(b.toDir)
  ).slice(0, Math.max(0, limit));
}
function formatPackageLabel(dirPrefix, name2) {
  if (!dirPrefix) return name2 || ".";
  if (!name2 || name2 === dirPrefix) return dirPrefix;
  return `${dirPrefix} [${name2}]`;
}
function formatCrossPackageImpact(row) {
  const from = formatPackageLabel(row.fromDir, row.fromPackage);
  const to = formatPackageLabel(row.toDir, row.toPackage);
  return `${from} -> ${to} (${row.refs} ${row.refs === 1 ? "ref" : "refs"})`;
}
function fileFromSymbolId(id) {
  const prefix = "sym:v1:";
  if (!id.startsWith(prefix)) return null;
  const hash = id.indexOf("#", prefix.length);
  if (hash < 0) return null;
  try {
    return decodeURIComponent(id.slice(prefix.length, hash));
  } catch {
    return null;
  }
}

// src/alias.ts
var CONFIG_BASENAMES = /* @__PURE__ */ new Set([
  "tsconfig.json",
  "jsconfig.json",
  "package.json",
  "oh-package.json5",
  ...WORKSPACE_CONFIG_BASENAMES
]);
var MAX_EXTENDS_DEPTH = 8;
var THIRD_PARTY_SEGMENT_RE2 = /(?:^|\/)(?:node_modules|oh_modules)(?:\/|$)/;
function isResolutionConfigPath(rel, tracked) {
  const normalized = rel.replace(/\\/g, "/").replace(/^\.\//, "");
  if (tracked?.some((entry) => entry.path === normalized)) return true;
  const base = path2.posix.basename(normalized);
  if (CONFIG_BASENAMES.has(base)) return true;
  return /^(?:tsconfig|jsconfig)\..+\.json$/i.test(base);
}
function parseJsoncOrJson5(text) {
  const src = text.charCodeAt(0) === 65279 ? text.slice(1) : text;
  const len = src.length;
  let pos = 0;
  const skipTrivia = () => {
    while (pos < len) {
      const ch = src.charCodeAt(pos);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 11 || ch === 12) {
        pos++;
        continue;
      }
      if (ch === 47 && pos + 1 < len) {
        const next = src.charCodeAt(pos + 1);
        if (next === 47) {
          pos += 2;
          while (pos < len && src.charCodeAt(pos) !== 10 && src.charCodeAt(pos) !== 13) pos++;
          continue;
        }
        if (next === 42) {
          pos += 2;
          let closed = false;
          while (pos + 1 < len) {
            if (src.charCodeAt(pos) === 42 && src.charCodeAt(pos + 1) === 47) {
              pos += 2;
              closed = true;
              break;
            }
            pos++;
          }
          if (!closed) throw new Error("unterminated block comment");
          continue;
        }
      }
      break;
    }
  };
  const readString = (quote) => {
    pos++;
    let out = "";
    while (pos < len) {
      const ch = src.charCodeAt(pos++);
      if (ch === quote) return out;
      if (ch === 92) {
        if (pos >= len) throw new Error("unterminated escape");
        const esc = src.charCodeAt(pos++);
        switch (esc) {
          case 34:
            out += '"';
            break;
          case 39:
            out += "'";
            break;
          case 92:
            out += "\\";
            break;
          case 47:
            out += "/";
            break;
          case 98:
            out += "\b";
            break;
          case 102:
            out += "\f";
            break;
          case 110:
            out += "\n";
            break;
          case 114:
            out += "\r";
            break;
          case 116:
            out += "	";
            break;
          case 10:
            break;
          case 13:
            if (pos < len && src.charCodeAt(pos) === 10) pos++;
            break;
          case 117: {
            const hex = src.slice(pos, pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error("invalid unicode escape");
            out += String.fromCharCode(parseInt(hex, 16));
            pos += 4;
            break;
          }
          case 120: {
            const hex = src.slice(pos, pos + 2);
            if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error("invalid hex escape");
            out += String.fromCharCode(parseInt(hex, 16));
            pos += 2;
            break;
          }
          default:
            out += String.fromCharCode(esc);
        }
        continue;
      }
      out += String.fromCharCode(ch);
    }
    throw new Error("unterminated string");
  };
  const readIdentifier = () => {
    const start = pos;
    while (pos < len && /[A-Za-z0-9_$]/.test(src[pos])) pos++;
    if (pos === start) throw new Error("expected identifier");
    return src.slice(start, pos);
  };
  const readNumber = () => {
    const rest = src.slice(pos);
    const match = /^[+-]?(?:0[xX][0-9a-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
    if (!match) throw new Error("invalid number");
    pos += match[0].length;
    const num = Number(match[0]);
    if (!Number.isFinite(num)) throw new Error("non-finite number");
    return num;
  };
  const readValue = () => {
    skipTrivia();
    if (pos >= len) throw new Error("unexpected end of input");
    const ch = src.charCodeAt(pos);
    if (ch === 123) return readObject();
    if (ch === 91) return readArray();
    if (ch === 34 || ch === 39) return readString(ch);
    if (src.startsWith("true", pos) && !isIdentPart(src[pos + 4])) {
      pos += 4;
      return true;
    }
    if (src.startsWith("false", pos) && !isIdentPart(src[pos + 5])) {
      pos += 5;
      return false;
    }
    if (src.startsWith("null", pos) && !isIdentPart(src[pos + 4])) {
      pos += 4;
      return null;
    }
    if (src.startsWith("Infinity", pos) && !isIdentPart(src[pos + 8])) {
      pos += 8;
      return null;
    }
    if (src.startsWith("NaN", pos) && !isIdentPart(src[pos + 3])) {
      pos += 3;
      return null;
    }
    return readNumber();
  };
  const readObject = () => {
    pos++;
    const obj = {};
    for (; ; ) {
      skipTrivia();
      if (pos >= len) throw new Error("unterminated object");
      if (src.charCodeAt(pos) === 125) {
        pos++;
        return obj;
      }
      const ch = src.charCodeAt(pos);
      let key;
      if (ch === 34 || ch === 39) {
        key = readString(ch);
      } else if (/[A-Za-z_$]/.test(src[pos])) {
        key = readIdentifier();
      } else {
        throw new Error("expected object key");
      }
      skipTrivia();
      if (src.charCodeAt(pos) !== 58) throw new Error("expected colon");
      pos++;
      const value = readValue();
      if (key !== "__proto__") obj[key] = value;
      skipTrivia();
      if (src.charCodeAt(pos) === 44) {
        pos++;
        continue;
      }
      if (src.charCodeAt(pos) === 125) {
        pos++;
        return obj;
      }
      throw new Error("expected comma or closing brace");
    }
  };
  const readArray = () => {
    pos++;
    const arr = [];
    for (; ; ) {
      skipTrivia();
      if (pos >= len) throw new Error("unterminated array");
      if (src.charCodeAt(pos) === 93) {
        pos++;
        return arr;
      }
      arr.push(readValue());
      skipTrivia();
      if (src.charCodeAt(pos) === 44) {
        pos++;
        continue;
      }
      if (src.charCodeAt(pos) === 93) {
        pos++;
        return arr;
      }
      throw new Error("expected comma or closing bracket");
    }
  };
  try {
    const value = readValue();
    skipTrivia();
    if (pos !== len) return null;
    return value;
  } catch {
    return null;
  }
}
function isIdentPart(ch) {
  return ch !== void 0 && /[A-Za-z0-9_$]/.test(ch);
}
function isPlainObject2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function scopeDirOf(relPath) {
  const dir = path2.posix.dirname(relPath);
  return dir === "." ? "" : dir;
}
function resolveRepoRelativePath(baseDir, target) {
  const cleaned = target.replace(/\\/g, "/").trim();
  if (!cleaned) return null;
  if (path2.posix.isAbsolute(cleaned) || /^[A-Za-z]:\//.test(cleaned)) return null;
  const joined = baseDir ? `${baseDir}/${cleaned}` : cleaned;
  const normalized = path2.posix.normalize(joined).replace(/\/$/, "");
  if (normalized === ".." || normalized.startsWith("../")) return null;
  const finalPath = normalized === "." ? "" : normalized;
  if (THIRD_PARTY_SEGMENT_RE2.test(finalPath)) return null;
  return finalPath;
}
function sortRecord(record) {
  const out = {};
  for (const key of Object.keys(record).sort((a, b) => a.localeCompare(b))) {
    out[key] = record[key];
  }
  return out;
}
async function readParsedConfig(absPath, relPath, trackedMap) {
  try {
    const st = await stat2(absPath);
    if (!st.isFile()) return null;
    const raw = await readFile2(absPath, "utf8");
    trackedMap.set(relPath, st.mtimeMs);
    const parsed = parseJsoncOrJson5(raw);
    return isPlainObject2(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
async function resolveLocalExtendsFile(root, fromDir, spec) {
  const trimmed = spec.replace(/\\/g, "/").trim();
  if (!trimmed || trimmed.startsWith("/") || /^[A-Za-z]:\//.test(trimmed)) return null;
  if (!trimmed.startsWith("./") && !trimmed.startsWith("../")) return null;
  const baseRel = resolveRepoRelativePath(fromDir, trimmed);
  if (baseRel === null) return null;
  const candidates = [baseRel];
  if (!baseRel.endsWith(".json")) {
    candidates.push(`${baseRel}.json`, baseRel ? `${baseRel}/tsconfig.json` : "tsconfig.json");
  }
  for (const rel of candidates) {
    if (!rel || THIRD_PARTY_SEGMENT_RE2.test(rel)) continue;
    const abs = path2.join(root, ...rel.split("/"));
    try {
      const st = await stat2(abs);
      if (st.isFile()) return { abs, rel };
    } catch {
    }
  }
  return null;
}
async function loadTsConfigChain(root, relPath, trackedMap, visited, depth) {
  if (depth > MAX_EXTENDS_DEPTH || visited.has(relPath)) return null;
  visited.add(relPath);
  const absPath = path2.join(root, ...relPath.split("/"));
  const parsed = await readParsedConfig(absPath, relPath, trackedMap);
  if (!parsed) {
    visited.delete(relPath);
    return null;
  }
  const dir = scopeDirOf(relPath);
  let mergedBaseUrlDir;
  let mergedPaths;
  let mergedPathsBaseDir = dir;
  const rawExtends = parsed.extends;
  const extendsList = typeof rawExtends === "string" ? [rawExtends] : Array.isArray(rawExtends) ? rawExtends.filter((item) => typeof item === "string") : [];
  for (const extSpec of extendsList) {
    const parentRef = await resolveLocalExtendsFile(root, dir, extSpec);
    if (!parentRef) continue;
    const parentData = await loadTsConfigChain(root, parentRef.rel, trackedMap, visited, depth + 1);
    if (!parentData) continue;
    if (parentData.baseUrlDir !== void 0) mergedBaseUrlDir = parentData.baseUrlDir;
    if (parentData.paths) {
      mergedPaths = { ...mergedPaths ?? {}, ...parentData.paths };
      mergedPathsBaseDir = parentData.pathsBaseDir;
    }
  }
  const compilerOptions = isPlainObject2(parsed.compilerOptions) ? parsed.compilerOptions : void 0;
  if (compilerOptions) {
    if (typeof compilerOptions.baseUrl === "string") {
      const resolvedBase = resolveRepoRelativePath(dir, compilerOptions.baseUrl);
      if (resolvedBase !== null) mergedBaseUrlDir = resolvedBase;
    }
    if (isPlainObject2(compilerOptions.paths)) {
      const pathsAnchor = mergedBaseUrlDir ?? dir;
      const localPaths = {};
      for (const [pattern, rawTargets] of Object.entries(compilerOptions.paths)) {
        if (!Array.isArray(rawTargets)) continue;
        const normalizedTargets = [];
        for (const entry of rawTargets) {
          if (typeof entry !== "string") continue;
          const targetRel = resolveRepoRelativePath(pathsAnchor, entry);
          if (targetRel !== null && !normalizedTargets.includes(targetRel)) {
            normalizedTargets.push(targetRel);
          }
        }
        if (normalizedTargets.length > 0) localPaths[pattern] = normalizedTargets;
      }
      mergedPaths = { ...mergedPaths ?? {}, ...localPaths };
      mergedPathsBaseDir = pathsAnchor;
    }
  }
  visited.delete(relPath);
  return {
    baseUrlDir: mergedBaseUrlDir,
    paths: mergedPaths,
    pathsBaseDir: mergedPathsBaseDir
  };
}
function extractExportTargets(value, pkgDir) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed.startsWith("./") && trimmed !== ".") return [];
    const rel = resolveRepoRelativePath(pkgDir, trimmed);
    return rel !== null && rel !== "" ? [rel] : [];
  }
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      for (const target of extractExportTargets(item, pkgDir)) {
        if (!out.includes(target)) out.push(target);
      }
    }
    return out;
  }
  if (isPlainObject2(value)) {
    const primary = [];
    const secondary = [];
    const fallback = [];
    for (const [condition, nested] of Object.entries(value)) {
      const targets = extractExportTargets(nested, pkgDir);
      if (targets.length === 0) continue;
      const bucket = condition === "types" ? fallback : condition === "require" ? secondary : primary;
      for (const t of targets) {
        if (!bucket.includes(t)) bucket.push(t);
      }
    }
    if (primary.length > 0) return primary;
    if (secondary.length > 0) return secondary;
    return fallback;
  }
  return [];
}
function parsePackageExports(parsed, relPath) {
  const name2 = typeof parsed.name === "string" ? parsed.name.trim() : "";
  if (!name2) return null;
  const rawExports = parsed.exports;
  if (rawExports === void 0 || rawExports === null) return null;
  const dir = scopeDirOf(relPath);
  const exportsMap = {};
  if (typeof rawExports === "string" || Array.isArray(rawExports)) {
    const targets = extractExportTargets(rawExports, dir);
    if (targets.length > 0) exportsMap["."] = targets;
  } else if (isPlainObject2(rawExports)) {
    const keys = Object.keys(rawExports);
    const isSubpathMap = keys.some((key) => key === "." || key.startsWith("./"));
    if (isSubpathMap) {
      for (const [subpath, targetVal] of Object.entries(rawExports)) {
        if (subpath !== "." && !subpath.startsWith("./")) continue;
        const targets = extractExportTargets(targetVal, dir);
        if (targets.length > 0) exportsMap[subpath] = targets;
      }
    } else {
      const targets = extractExportTargets(rawExports, dir);
      if (targets.length > 0) exportsMap["."] = targets;
    }
  }
  if (Object.keys(exportsMap).length === 0) return null;
  return { dir, name: name2, exports: sortRecord(exportsMap) };
}
function parseOhPackage(parsed, relPath) {
  const scopeDir = scopeDirOf(relPath);
  const name2 = typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : void 0;
  let main;
  if (typeof parsed.main === "string" && parsed.main.trim()) {
    const resolvedMain = resolveRepoRelativePath(scopeDir, parsed.main.trim());
    if (resolvedMain) main = resolvedMain;
  }
  const dependencies = {};
  for (const field of ["dependencies", "devDependencies", "dynamicDependencies"]) {
    const table = parsed[field];
    if (!isPlainObject2(table)) continue;
    for (const [depName, rawSpec] of Object.entries(table)) {
      if (typeof rawSpec !== "string") continue;
      let depTarget = rawSpec.trim();
      if (depTarget.startsWith("file:")) depTarget = depTarget.slice("file:".length).trim();
      if (!depTarget.startsWith("./") && !depTarget.startsWith("../")) continue;
      const resolved = resolveRepoRelativePath(scopeDir, depTarget);
      if (resolved !== null) dependencies[depName] = resolved;
    }
  }
  if (!name2 && !main && Object.keys(dependencies).length === 0) return null;
  return {
    scopeDir,
    ...name2 ? { name: name2 } : {},
    ...main ? { main } : {},
    dependencies: sortRecord(dependencies)
  };
}
function parsePackageWorkspaces(parsed) {
  const raw = parsed.workspaces;
  if (Array.isArray(raw)) {
    return raw.filter((item) => typeof item === "string");
  }
  if (isPlainObject2(raw) && Array.isArray(raw.packages)) {
    return raw.packages.filter((item) => typeof item === "string");
  }
  return [];
}
async function loadResolutionConfig(root, discoveredConfigs, previous, _forcePaths = /* @__PURE__ */ new Set(), scannedFiles = []) {
  if (discoveredConfigs.length === 0) return void 0;
  const trackedMap = /* @__PURE__ */ new Map();
  const tsConfigs = [];
  const packageExports = [];
  const ohPackages = [];
  const pkgNameByDir = /* @__PURE__ */ new Map();
  const ohNameByDir = /* @__PURE__ */ new Map();
  const pkgWorkspacesByDir = /* @__PURE__ */ new Map();
  for (const cfg of discoveredConfigs) {
    const base = path2.posix.basename(cfg.rel);
    if (base === "tsconfig.json" || base === "jsconfig.json") {
      const chain = await loadTsConfigChain(root, cfg.rel, trackedMap, /* @__PURE__ */ new Set(), 0);
      if (!chain) continue;
      const paths = sortRecord(chain.paths ?? {});
      if (chain.baseUrlDir === void 0 && Object.keys(paths).length === 0) continue;
      tsConfigs.push({
        scopeDir: scopeDirOf(cfg.rel),
        kind: base === "jsconfig.json" ? "jsconfig" : "tsconfig",
        ...chain.baseUrlDir !== void 0 ? { baseUrl: chain.baseUrlDir } : {},
        paths
      });
      continue;
    }
    if (base !== "package.json" && base !== "oh-package.json5") continue;
    const abs = path2.join(root, ...cfg.rel.split("/"));
    const parsed = await readParsedConfig(abs, cfg.rel, trackedMap);
    if (!parsed) continue;
    if (base === "package.json") {
      const dir = scopeDirOf(cfg.rel);
      if (typeof parsed.name === "string" && parsed.name.trim()) {
        pkgNameByDir.set(dir, parsed.name.trim());
      }
      const workspaces = parsePackageWorkspaces(parsed);
      if (workspaces.length > 0) pkgWorkspacesByDir.set(dir, workspaces);
      const pkg = parsePackageExports(parsed, cfg.rel);
      if (pkg) packageExports.push(pkg);
    } else if (base === "oh-package.json5") {
      const oh = parseOhPackage(parsed, cfg.rel);
      if (oh) {
        ohPackages.push(oh);
        if (oh.name) ohNameByDir.set(oh.scopeDir, oh.name);
      }
    }
  }
  const workspacePackages = await loadWorkspacePackages(
    root,
    discoveredConfigs,
    scannedFiles,
    trackedMap,
    pkgNameByDir,
    ohNameByDir,
    pkgWorkspacesByDir
  );
  if (trackedMap.size === 0) return void 0;
  const configFiles = [...trackedMap.entries()].map(([filePath, mtimeMs]) => ({ path: filePath, mtimeMs })).sort((a, b) => a.path.localeCompare(b.path));
  tsConfigs.sort(
    (a, b) => b.scopeDir.length - a.scopeDir.length || a.scopeDir.localeCompare(b.scopeDir) || a.kind.localeCompare(b.kind)
  );
  packageExports.sort(
    (a, b) => b.dir.length - a.dir.length || a.dir.localeCompare(b.dir) || a.name.localeCompare(b.name)
  );
  ohPackages.sort(
    (a, b) => b.scopeDir.length - a.scopeDir.length || a.scopeDir.localeCompare(b.scopeDir)
  );
  const result = { configFiles, tsConfigs, packageExports, ohPackages, workspacePackages };
  return previous && JSON.stringify(result) === JSON.stringify(previous) ? previous : result;
}
function inScopeDir(filePath, scopeDir) {
  return scopeDir === "" || filePath === scopeDir || filePath.startsWith(`${scopeDir}/`);
}
function joinPosix(dir, rel) {
  const cleanRel = rel.replace(/^\/+/, "");
  const combined = dir ? cleanRel ? `${dir}/${cleanRel}` : dir : cleanRel;
  return path2.posix.normalize(combined).replace(/\/$/, "");
}
function matchPattern(pattern, spec) {
  const star = pattern.indexOf("*");
  if (star < 0) {
    return pattern === spec ? { prefixLen: pattern.length, suffixLen: 0, capture: "" } : null;
  }
  if (pattern.indexOf("*", star + 1) >= 0) return null;
  const prefix = pattern.slice(0, star);
  const suffix = pattern.slice(star + 1);
  if (spec.length < prefix.length + suffix.length) return null;
  if (!spec.startsWith(prefix) || !spec.endsWith(suffix)) return null;
  return {
    prefixLen: prefix.length,
    suffixLen: suffix.length,
    capture: spec.slice(prefix.length, spec.length - suffix.length)
  };
}
function applyTemplate(template, capture) {
  const star = template.indexOf("*");
  return star < 0 ? template : `${template.slice(0, star)}${capture}${template.slice(star + 1)}`;
}
function dedupeSorted(items) {
  return [...new Set(items)].sort((a, b) => a.localeCompare(b));
}
function isJsSource(filePath) {
  return /\.(?:[cm]?jsx?)$/i.test(filePath);
}
function resolveTsPaths(spec, fromPath, fileSet, tsConfigs, resolveCandidate) {
  const preferJs = isJsSource(fromPath);
  const scopes = tsConfigs.filter((scope) => inScopeDir(fromPath, scope.scopeDir)).sort((a, b) => {
    if (b.scopeDir.length !== a.scopeDir.length) return b.scopeDir.length - a.scopeDir.length;
    if (a.kind !== b.kind) {
      if (preferJs) return a.kind === "jsconfig" ? -1 : 1;
      return a.kind === "tsconfig" ? -1 : 1;
    }
    return a.scopeDir.localeCompare(b.scopeDir);
  });
  for (const scope of scopes) {
    const entries = Object.entries(scope.paths);
    if (entries.length === 0) continue;
    let bestScore = null;
    let bestMatches = [];
    for (const [pattern, templates] of entries) {
      const m = matchPattern(pattern, spec);
      if (!m) continue;
      if (!bestScore || m.prefixLen > bestScore.prefixLen || m.prefixLen === bestScore.prefixLen && m.suffixLen > bestScore.suffixLen) {
        bestScore = { prefixLen: m.prefixLen, suffixLen: m.suffixLen };
        bestMatches = [{ capture: m.capture, templates }];
      } else if (m.prefixLen === bestScore.prefixLen && m.suffixLen === bestScore.suffixLen) {
        bestMatches.push({ capture: m.capture, templates });
      }
    }
    if (bestMatches.length > 0) {
      const hits = [];
      for (const match of bestMatches) {
        for (const template of match.templates) {
          const base = applyTemplate(template, match.capture);
          if (THIRD_PARTY_SEGMENT_RE2.test(base)) continue;
          const hit = resolveCandidate(base, fileSet);
          if (hit) hits.push(hit);
        }
      }
      const targets = dedupeSorted(hits);
      if (targets.length > 0) {
        return { targets, ambiguous: targets.length > 1, via: "tsconfig-path" };
      }
    }
  }
  for (const scope of scopes) {
    if (scope.baseUrl === void 0) continue;
    const base = joinPosix(scope.baseUrl, spec);
    if (THIRD_PARTY_SEGMENT_RE2.test(base)) continue;
    const hit = resolveCandidate(base, fileSet);
    if (hit) return { targets: [hit], ambiguous: false, via: "tsconfig-baseurl" };
  }
  return null;
}
function resolveOhPackageImport(spec, fromPath, fileSet, ohPackages, resolveCandidate) {
  if (ohPackages.length === 0) return null;
  const byDir = new Map(ohPackages.map((pkg) => [pkg.scopeDir, pkg]));
  const scopes = ohPackages.filter((scope) => inScopeDir(fromPath, scope.scopeDir)).sort((a, b) => b.scopeDir.length - a.scopeDir.length || a.scopeDir.localeCompare(b.scopeDir));
  const resolveInTarget = (targetBase, subpath) => {
    if (THIRD_PARTY_SEGMENT_RE2.test(targetBase)) return null;
    if (subpath === null) {
      const targetPkg = byDir.get(targetBase);
      if (targetPkg?.main) {
        const hit = resolveCandidate(targetPkg.main, fileSet, ["Index.ets"]);
        if (hit) return hit;
      }
      return resolveCandidate(targetBase, fileSet, ["Index.ets"]);
    }
    return resolveCandidate(joinPosix(targetBase, subpath), fileSet, ["Index.ets"]);
  };
  for (const scope of scopes) {
    const deps = Object.entries(scope.dependencies).sort(
      (a, b) => b[0].length - a[0].length || a[0].localeCompare(b[0])
    );
    for (const [depName, targetBase] of deps) {
      if (spec === depName) {
        const hit = resolveInTarget(targetBase, null);
        if (hit) return { targets: [hit], ambiguous: false, via: "oh-package" };
      } else if (spec.startsWith(`${depName}/`)) {
        const hit = resolveInTarget(targetBase, spec.slice(depName.length + 1));
        if (hit) return { targets: [hit], ambiguous: false, via: "oh-package" };
      }
    }
  }
  for (const pkg of ohPackages) {
    if (!pkg.name) continue;
    if (spec === pkg.name) {
      const hit = resolveInTarget(pkg.scopeDir, null);
      if (hit) return { targets: [hit], ambiguous: false, via: "oh-package" };
    } else if (spec.startsWith(`${pkg.name}/`)) {
      const hit = resolveInTarget(pkg.scopeDir, spec.slice(pkg.name.length + 1));
      if (hit) return { targets: [hit], ambiguous: false, via: "oh-package" };
    }
  }
  return null;
}
function resolvePackageExportsImport(spec, fromPath, fileSet, packageExports, resolveCandidate) {
  const candidates = packageExports.filter((pkg) => spec === pkg.name || spec.startsWith(`${pkg.name}/`)).sort((a, b) => {
    if (b.name.length !== a.name.length) return b.name.length - a.name.length;
    const aAnc = Number(inScopeDir(fromPath, a.dir));
    const bAnc = Number(inScopeDir(fromPath, b.dir));
    if (aAnc !== bAnc) return bAnc - aAnc;
    return b.dir.length - a.dir.length || a.dir.localeCompare(b.dir);
  });
  for (const pkg of candidates) {
    const subpath = spec === pkg.name ? "." : `./${spec.slice(pkg.name.length + 1)}`;
    let bestPrefix = -1;
    let bestSuffix = -1;
    let bestMatches = [];
    for (const [exportKey, templates] of Object.entries(pkg.exports)) {
      const m = matchPattern(exportKey, subpath);
      if (!m) continue;
      if (m.prefixLen > bestPrefix || m.prefixLen === bestPrefix && m.suffixLen > bestSuffix) {
        bestPrefix = m.prefixLen;
        bestSuffix = m.suffixLen;
        bestMatches = [{ capture: m.capture, templates }];
      } else if (m.prefixLen === bestPrefix && m.suffixLen === bestSuffix) {
        bestMatches.push({ capture: m.capture, templates });
      }
    }
    if (bestMatches.length === 0) continue;
    const hits = [];
    for (const match of bestMatches) {
      for (const template of match.templates) {
        const base = applyTemplate(template, match.capture);
        if (THIRD_PARTY_SEGMENT_RE2.test(base)) continue;
        const hit = resolveCandidate(base, fileSet);
        if (hit) hits.push(hit);
      }
    }
    const targets = dedupeSorted(hits);
    if (targets.length > 0) {
      return { targets, ambiguous: targets.length > 1, via: "package-exports" };
    }
  }
  return null;
}
function resolveAliasImport(spec, fromPath, fileSet, config, resolveCandidate) {
  if (!config || !spec) return null;
  if (/^@(ohos|kit)\./.test(spec)) return null;
  if (spec === "." || spec === ".." || spec.startsWith("./") || spec.startsWith("../")) {
    return null;
  }
  const tsHit = resolveTsPaths(spec, fromPath, fileSet, config.tsConfigs, resolveCandidate);
  if (tsHit) return tsHit;
  const ohHit = resolveOhPackageImport(spec, fromPath, fileSet, config.ohPackages, resolveCandidate);
  if (ohHit) return ohHit;
  const pkgHit = resolvePackageExportsImport(
    spec,
    fromPath,
    fileSet,
    config.packageExports,
    resolveCandidate
  );
  if (pkgHit) return pkgHit;
  return null;
}

// src/extract.ts
import { readFile as readFile3 } from "fs/promises";
import { createRequire } from "module";
import path3 from "path";
import { fileURLToPath } from "url";
import { Language, Parser, Query } from "web-tree-sitter";
var require2 = createRequire(import.meta.url);
var WASM_DIR = path3.dirname(require2.resolve("tree-sitter-wasms/out/tree-sitter-typescript.wasm"));
var GRAMMAR_NAMES = {
  arkts: "tree-sitter-arkts",
  typescript: "tree-sitter-typescript",
  tsx: "tree-sitter-tsx",
  javascript: "tree-sitter-javascript",
  python: "tree-sitter-python",
  go: "tree-sitter-go",
  rust: "tree-sitter-rust",
  java: "tree-sitter-java",
  cpp: "tree-sitter-cpp",
  c: "tree-sitter-c"
};
var EXT_TO_LANG = {
  ".ets": "arkts",
  ".ts": "typescript",
  ".tsx": "tsx",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".pyi": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".cxx": "cpp",
  ".c++": "cpp",
  ".hpp": "cpp",
  ".hxx": "cpp",
  ".hh": "cpp",
  ".h": "cpp",
  ".ipp": "cpp",
  ".tpp": "cpp",
  ".inl": "cpp",
  ".c": "c"
};
function languageForFile(filePath) {
  const ext = path3.extname(filePath).toLowerCase();
  return EXT_TO_LANG[ext] ?? null;
}
var TS_SYMBOL_QUERY = `
    (function_declaration) @function
    (generator_function_declaration) @function
    (method_definition) @method
    (class_declaration) @class
    (interface_declaration) @interface
    (type_alias_declaration) @type
    (enum_declaration) @enum
    (variable_declarator) @variable
    (public_field_definition) @field
    (abstract_class_declaration) @class
  `;
var QUERIES = {
  arkts: `
    (struct_declaration) @class
    (function_declaration) @function
    (generator_function_declaration) @function
    (method_definition) @method
    (class_declaration) @class
    (abstract_class_declaration) @class
    (interface_declaration) @interface
    (type_alias_declaration) @type
    (enum_declaration) @enum
    (variable_declarator) @variable
    (public_field_definition) @field
  `,
  typescript: TS_SYMBOL_QUERY,
  tsx: TS_SYMBOL_QUERY,
  // JS shares the same query surface; type-related patterns simply never match.
  javascript: `
    (function_declaration) @function
    (generator_function_declaration) @function
    (method_definition) @method
    (class_declaration) @class
    (variable_declarator) @variable
  `,
  python: `
    (function_definition) @function
    (class_definition) @class
  `,
  go: `
    (function_declaration) @function
    (method_declaration) @method
    (type_spec) @type
  `,
  rust: `
    (function_item) @function
    (function_signature_item) @method
    (struct_item) @class
    (enum_item) @enum
    (trait_item) @interface
  `,
  java: `
    (class_declaration) @class
    (interface_declaration) @interface
    (enum_declaration) @enum
    (method_declaration) @method
    (constructor_declaration) @method
  `,
  // C++ grammar (superset of C — also serves .h headers). function names
  // live inside the declarator chain, so patterns stay broad and names,
  // kinds and signatures are resolved in code (cppNameOf / kindFor /
  // signatureFor). Top-level `declaration` covers prototypes, constructors
  // and globals; field_declaration covers class-body members.
  cpp: `
    (function_definition) @function
    (class_specifier body: (_)) @class
    (struct_specifier body: (_)) @class
    (enum_specifier body: (_)) @enum
    (type_definition) @type
    (alias_declaration) @type
    (namespace_definition) @module
    (field_declaration) @field
    (declaration) @variable
  `,
  // Plain C: same core nodes minus C++-only namespace/alias forms.
  c: `
    (function_definition) @function
    (struct_specifier body: (_)) @class
    (enum_specifier body: (_)) @enum
    (type_definition) @type
    (field_declaration) @field
    (declaration) @variable
  `
};
var CAPTURE_KINDS = {
  function: { kind: "function" },
  method: { kind: "method" },
  class: { kind: "class" },
  interface: { kind: "interface" },
  type: { kind: "type" },
  enum: { kind: "enum" },
  variable: { kind: "variable" },
  field: { kind: "field" },
  module: { kind: "module" }
};
var TS_IMPORT_QUERY = `
    (import_statement) @import
    (export_statement) @reexport
  `;
var IMPORT_QUERIES = {
  arkts: `(import_statement) @import (export_statement) @reexport`,
  typescript: TS_IMPORT_QUERY,
  tsx: TS_IMPORT_QUERY,
  javascript: `
    (import_statement) @import
    (export_statement) @reexport
  `,
  python: `
    (import_from_statement) @import
    (import_statement) @import
  `,
  go: `
    (import_spec) @import
  `,
  rust: `
    (use_declaration) @use
  `,
  java: `
    (import_declaration) @import
  `,
  // C/C++: #include "local.hpp" — quoted form resolves in-repo; <system>
  // captures too but yields null and is dropped by the extractor.
  cpp: `
    (preproc_include) @import
  `,
  c: `
    (preproc_include) @import
  `
};
var TS_CALL_QUERY = `
    (call_expression function: (identifier) @call)
    (call_expression function: (member_expression property: (property_identifier) @call))
    (new_expression constructor: (identifier) @call)
  `;
var CALL_QUERIES = {
  arkts: `
    (call_expression function: (identifier) @call)
    (call_expression function: (member_expression property: (property_identifier) @call))
    (arkui_component_expression function: (identifier) @call)
    (new_expression constructor: (identifier) @call)
  `,
  typescript: TS_CALL_QUERY,
  tsx: TS_CALL_QUERY,
  javascript: `
    (call_expression function: (identifier) @call)
    (call_expression function: (member_expression property: (property_identifier) @call))
    (new_expression constructor: (identifier) @call)
  `,
  python: `
    (call function: (identifier) @call)
    (call function: (attribute attribute: (identifier) @call))
  `,
  go: `
    (call_expression function: (identifier) @call)
    (call_expression function: (selector_expression field: (field_identifier) @call))
  `,
  rust: `
    (call_expression function: (identifier) @call)
    (call_expression function: (field_expression field: (field_identifier) @call))
    (call_expression function: (scoped_identifier name: (identifier) @call))
  `,
  java: `
    (method_invocation name: (identifier) @call)
    (object_creation_expression type: (type_identifier) @call)
  `,
  cpp: `
    (call_expression function: (identifier) @call)
    (call_expression function: (field_expression field: (field_identifier) @call))
    (call_expression function: (qualified_identifier name: (identifier) @call))
  `,
  c: `
    (call_expression function: (identifier) @call)
    (call_expression function: (field_expression field: (field_identifier) @call))
  `
};
var TS_CALLABLE_NODES = /* @__PURE__ */ new Set([
  "function_declaration",
  "generator_function_declaration",
  "method_definition",
  "function_expression",
  "arrow_function"
]);
var CALLABLE_NODES = {
  arkts: /* @__PURE__ */ new Set(["function_declaration", "generator_function_declaration", "method_definition", "function_expression", "arrow_function"]),
  typescript: TS_CALLABLE_NODES,
  tsx: TS_CALLABLE_NODES,
  javascript: /* @__PURE__ */ new Set([
    "function_declaration",
    "generator_function_declaration",
    "method_definition",
    "function_expression",
    "arrow_function"
  ]),
  python: /* @__PURE__ */ new Set(["function_definition"]),
  go: /* @__PURE__ */ new Set(["function_declaration", "method_declaration", "func_literal"]),
  rust: /* @__PURE__ */ new Set(["function_item", "function_signature_item"]),
  java: /* @__PURE__ */ new Set(["method_declaration", "constructor_declaration"]),
  cpp: /* @__PURE__ */ new Set(["function_definition", "lambda_expression"]),
  c: /* @__PURE__ */ new Set(["function_definition"])
};
var parserPromise = null;
async function getParser() {
  if (!parserPromise) {
    parserPromise = (async () => {
      const wasm = path3.join(path3.dirname(require2.resolve("web-tree-sitter")), "tree-sitter.wasm");
      await Parser.init({ locateFile: () => wasm });
      const p = new Parser();
      return p;
    })();
  }
  return parserPromise;
}
var languageCache = /* @__PURE__ */ new Map();
function getLanguage(id) {
  let entry = languageCache.get(id);
  if (!entry) {
    entry = getParser().then(async () => {
      const grammarPath = id === "arkts" ? fileURLToPath(new URL("../grammars/tree-sitter-arkts.wasm", import.meta.url)) : path3.join(WASM_DIR, `${GRAMMAR_NAMES[id]}.wasm`);
      const bytes = await readFile3(grammarPath);
      return Language.load(bytes);
    });
    languageCache.set(id, entry);
  }
  return entry;
}
var plans = /* @__PURE__ */ new Map();
function queriesFor(lang, id) {
  const existing = plans.get(lang);
  if (existing) return existing;
  const queries = [];
  try {
    for (const pattern of [QUERIES[id], IMPORT_QUERIES[id], CALL_QUERIES[id]]) {
      queries.push(new Query(lang, pattern));
    }
    plans.set(lang, queries);
    return queries;
  } catch (error) {
    for (const query of queries) query.delete();
    throw error;
  }
}
var planOwners = /* @__PURE__ */ new Set();
function ownExtractionQueries() {
  const owner = /* @__PURE__ */ Symbol();
  planOwners.add(owner);
  return () => {
    if (planOwners.delete(owner) && !planOwners.size) clearExtractionQueries();
  };
}
function clearExtractionQueries() {
  for (const queries of plans.values()) for (const query of queries) query.delete();
  plans.clear();
}
function encodeSymbolComponent(value) {
  return encodeURIComponent(value).replace(
    /[!'()*~]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}
async function extractAll(code, id, file = "") {
  const lang = await getLanguage(id);
  const parser = await getParser();
  const [symbolQuery, importQuery, callQuery] = queriesFor(lang, id);
  parser.setLanguage(lang);
  const tree = parser.parse(code);
  if (!tree) throw new Error(`tree-sitter parse returned null for a ${id} source`);
  try {
    const diagnostic = parseDiagnostic(tree.rootNode);
    const drafts = [];
    {
      const captures = symbolQuery.captures(tree.rootNode);
      for (const cap of captures) {
        const def = CAPTURE_KINDS[cap.name];
        if (!def) continue;
        const node = cap.node;
        if (id === "arkts" && !reliableArktsNode(node)) continue;
        if (def.kind === "variable" && !isModuleLevelVariable(id, node)) continue;
        const name2 = nameOf(id, node);
        if (!name2) continue;
        drafts.push({
          symbol: {
            name: name2,
            kind: kindFor(id, node, def.kind),
            line: id === "arkts" ? arktsDeclarationStart(node) : node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
            exported: isExported(id, node),
            signature: signatureFor(id, node),
            ...id === "arkts" ? { decorators: arktsDecorators(node) } : {}
          },
          node
        });
      }
    }
    const dedupedDrafts = dedupeDrafts(drafts);
    const symbols = assignSymbolIds(file, dedupedDrafts, id);
    const symbolByNodeId = /* @__PURE__ */ new Map();
    dedupedDrafts.forEach((draft, index) => symbolByNodeId.set(draft.node.id, symbols[index]));
    const importDetails = [];
    {
      for (const cap of importQuery.captures(tree.rootNode)) {
        if (id === "arkts" && !reliableArktsNode(cap.node)) continue;
        for (const info of importInfoFor(id, cap.node)) importDetails.push(info);
      }
    }
    if (id === "typescript" || id === "tsx" || id === "javascript") {
      recordModuleExports(tree.rootNode, symbols, dedupedDrafts, importDetails, /\.(?:cjs|cts)$/i.test(file));
    }
    const imports = importDetails.map((info) => info.specifier);
    const calls = [];
    const importedNames = new Set(importDetails.filter((i) => i.kind === "import").flatMap((i) => i.bindings.map((b) => b.local)));
    const scopeBindings = /* @__PURE__ */ new Map();
    {
      const seen = /* @__PURE__ */ new Set();
      for (const cap of callQuery.captures(tree.rootNode)) {
        if (id === "arkts" && (!reliableArktsNode(cap.node) || isArkuiModifier(cap.node) || isArktsMetadataCall(cap.node))) continue;
        const name2 = cap.node.text.trim();
        if (!name2) continue;
        const line = cap.node.startPosition.row + 1;
        const callable = enclosingCallableNode(id, cap.node);
        const from = callable ? callableNameOf(id, callable) : "";
        const fromId = callable ? nearestDraftId(callable, symbolByNodeId) : null;
        const offset = cap.node.startIndex;
        if (seen.has(offset)) continue;
        seen.add(offset);
        const qualifier = qualifierOf(cap.node);
        const referenceName = qualifier ?? name2;
        const shadowedImport = (id === "typescript" || id === "tsx" || id === "javascript") && importedNames.has(referenceName) && shadowsImport(cap.node, referenceName, scopeBindings, qualifier === null);
        calls.push({
          name: name2,
          line,
          offset,
          from,
          fromId,
          qualifier,
          ...shadowedImport ? { shadowedImport: true } : {},
          ...id === "arkts" && isArkuiCall(cap.node) ? { context: "arkui" } : {}
        });
      }
    }
    calls.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
    symbols.sort(
      (a, b) => a.line - b.line || a.endLine - b.endLine || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)
    );
    if (diagnostic.status === "partial" && !symbols.length && !importDetails.length) diagnostic.status = "failed";
    return { symbols, imports, importDetails, calls, diagnostic };
  } finally {
    tree.delete();
  }
}
function parseDiagnostic(root) {
  const diagnostic = { status: root.hasError ? "partial" : "parsed", errorCount: 0, missingCount: 0, issues: [] };
  if (!root.hasError) return diagnostic;
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node.type === "ERROR" || node.isMissing) {
      if (node.isMissing) diagnostic.missingCount++;
      else diagnostic.errorCount++;
      if (diagnostic.issues.length < 3) diagnostic.issues.push({ kind: node.isMissing ? "MISSING" : "ERROR", line: node.startPosition.row + 1 });
    }
    for (let i = node.childCount - 1; i >= 0; i--) {
      const child = node.child(i);
      if (child) stack.push(child);
    }
  }
  return diagnostic;
}
function reliableArktsNode(node) {
  if (node.hasError) return false;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "ERROR") return false;
    if (["struct_declaration", "class_declaration", "function_declaration", "method_definition"].includes(parent.type) && parent.hasError) return false;
  }
  return true;
}
function arktsDecoratorNodes(node) {
  const nodes = node.namedChildren.filter((child) => child?.type === "decorator");
  for (let prev = node.previousNamedSibling; prev?.type === "decorator"; prev = prev.previousNamedSibling) nodes.unshift(prev);
  if (node.parent?.type === "export_statement") {
    nodes.unshift(...node.parent.namedChildren.filter((child) => child?.type === "decorator"));
  }
  return [...new Map(nodes.map((decorator) => [decorator.id, decorator])).values()];
}
function arktsDecorators(node) {
  return arktsDecoratorNodes(node).map((decorator) => collapseSpace(decorator.text));
}
function arktsDeclarationStart(node) {
  return Math.min(node.startPosition.row, ...arktsDecoratorNodes(node).map((decorator) => decorator.startPosition.row)) + 1;
}
function isArkuiCall(node) {
  if (node.parent?.type === "arkui_component_expression") return true;
  if (node.parent?.type !== "call_expression") return false;
  if (!/^[A-Z]/.test(node.text)) return false;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "arkui_children") return true;
    if (parent.type === "arrow_function" || parent.type === "function_expression") return false;
    if (parent.type === "method_definition" || parent.type === "function_declaration") {
      return parent.type === "method_definition" && nameOf("arkts", parent) === "build" && parent.parent?.type === "struct_body" || arktsDecorators(parent).some((text) => /^@Builder\b/.test(text));
    }
  }
  return false;
}
function isArkuiModifier(node) {
  if (node.parent?.type !== "member_expression") return false;
  let receiver = node.parent.childForFieldName("object");
  while (receiver?.type === "call_expression") {
    const callee = receiver.childForFieldName("function");
    if (callee?.type === "identifier") return isArkuiCall(callee);
    if (callee?.type !== "member_expression") return false;
    receiver = callee.childForFieldName("object");
  }
  return receiver?.type === "arkui_component_expression" || receiver?.type === "leading_dot_expression";
}
function isArktsMetadataCall(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "decorator") return true;
    if (parent.type === "arguments") return false;
    if (parent.type === "leading_dot_expression") return true;
    if (CALLABLE_NODES.arkts.has(parent.type)) return false;
  }
  return false;
}
function dedupeDrafts(drafts) {
  const sorted = [...drafts].sort(
    (a, b) => a.symbol.line - b.symbol.line || a.node.startIndex - b.node.startIndex
  );
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const draft of sorted) {
    if (seen.has(draft.node.id)) continue;
    seen.add(draft.node.id);
    out.push(draft);
  }
  return out;
}
var MATCHABLE_OWNER_KINDS = /* @__PURE__ */ new Set([
  "class",
  "interface",
  "trait",
  "module",
  "namespace",
  "impl"
]);
function scopeKindOf(language, kind) {
  switch (kind) {
    case "class":
      return "class";
    case "interface":
      return language === "rust" ? "trait" : "interface";
    case "function":
      return "function";
    case "method":
      return "method";
    case "module":
      return language === "cpp" ? "namespace" : "module";
    default:
      return "owner";
  }
}
function segmentOf(entry) {
  return `${entry.kind}:${encodeSymbolComponent(entry.name)}@${entry.ordinal}`;
}
function assignSymbolIds(file, drafts, language) {
  const entries = drafts.map((draft, index) => ({
    kind: scopeKindOf(language, draft.symbol.kind),
    name: draft.symbol.name,
    startIndex: draft.node.startIndex,
    endIndex: draft.node.endIndex,
    parent: -1,
    ordinal: 1,
    scopeKey: "",
    draftIndex: index
  }));
  const entryByNodeId = /* @__PURE__ */ new Map();
  drafts.forEach((draft, index) => entryByNodeId.set(draft.node.id, index));
  const entriesByName = /* @__PURE__ */ new Map();
  entries.forEach((entry, index) => {
    const list = entriesByName.get(entry.name);
    if (list) list.push(index);
    else entriesByName.set(entry.name, [index]);
  });
  const syntheticByKey = /* @__PURE__ */ new Map();
  const resolveOwner = (desc, parent, selfIndex) => {
    const matches = entriesByName.get(desc.name);
    const typed = matches?.find((index2) => {
      if (index2 === selfIndex) return false;
      const entry = entries[index2];
      if (!MATCHABLE_OWNER_KINDS.has(entry.kind)) return false;
      if (entry.parent !== parent) return false;
      return desc.kind === "owner" || entry.kind === desc.kind;
    });
    if (typed !== void 0) return typed;
    const key = `${parent}\0${desc.kind}\0${desc.name}`;
    const existing = syntheticByKey.get(key);
    if (existing !== void 0) return existing;
    const index = entries.length;
    entries.push({
      kind: desc.kind,
      name: desc.name,
      startIndex: Number.MAX_SAFE_INTEGER,
      endIndex: Number.MAX_SAFE_INTEGER,
      parent,
      ordinal: 1,
      scopeKey: "",
      draftIndex: -1
    });
    syntheticByKey.set(key, index);
    return index;
  };
  drafts.forEach((draft, index) => {
    let parent = -1;
    for (let node = draft.node.parent; node; node = node.parent) {
      const owner = entryByNodeId.get(node.id);
      if (owner !== void 0) {
        parent = owner;
        break;
      }
    }
    for (const desc of ownerScopeOf(language, draft.node)) {
      parent = resolveOwner(desc, parent, index);
    }
    entries[index].parent = parent;
  });
  assignOrdinals(entries);
  return drafts.map((draft, index) => {
    const entry = entries[index];
    const chain = [];
    for (let node = entries[entry.parent]; node; node = entries[node.parent]) {
      chain.push(node);
    }
    chain.reverse();
    const scope = chain.map((node) => ({
      kind: node.kind,
      name: node.name,
      ordinal: node.ordinal
    }));
    const segments = [...chain.map(segmentOf), segmentOf(entry)];
    return {
      ...draft.symbol,
      file,
      id: `sym:v1:${encodeSymbolComponent(file)}#${segments.join("/")}`,
      scope,
      ordinal: entry.ordinal
    };
  });
}
function assignOrdinals(entries) {
  const depthCache = /* @__PURE__ */ new Map();
  const depthOf = (index) => {
    const cached = depthCache.get(index);
    if (cached !== void 0) return cached;
    const parent = entries[index].parent;
    const value = parent >= 0 ? depthOf(parent) + 1 : 0;
    depthCache.set(index, value);
    return value;
  };
  const byDepth = /* @__PURE__ */ new Map();
  let maxDepth = 0;
  for (let index = 0; index < entries.length; index++) {
    const depth = depthOf(index);
    maxDepth = Math.max(maxDepth, depth);
    const list = byDepth.get(depth);
    if (list) list.push(index);
    else byDepth.set(depth, [index]);
  }
  for (let depth = 0; depth <= maxDepth; depth++) {
    const groups = /* @__PURE__ */ new Map();
    for (const index of byDepth.get(depth) ?? []) {
      const entry = entries[index];
      const parentKey = entry.parent >= 0 ? entries[entry.parent].scopeKey : "";
      const key = `${parentKey}\0${entry.kind}\0${entry.name}`;
      const list = groups.get(key);
      if (list) list.push(index);
      else groups.set(key, [index]);
    }
    for (const group of groups.values()) {
      group.sort((a, b) => {
        const left = entries[a];
        const right = entries[b];
        return left.startIndex - right.startIndex || left.endIndex - right.endIndex || left.kind.localeCompare(right.kind) || left.name.localeCompare(right.name);
      });
      group.forEach((index, position) => {
        const entry = entries[index];
        entry.ordinal = position + 1;
        const segment = segmentOf(entry);
        entry.scopeKey = entry.parent >= 0 ? `${entries[entry.parent].scopeKey}/${segment}` : segment;
      });
    }
  }
}
function ownerScopeOf(language, node) {
  if (language === "go") return goReceiverOwners(node);
  if (language === "rust") return rustImplOwners(node);
  if (language === "cpp" || language === "c") return cppQualifiedOwners(node);
  return [];
}
function goReceiverOwners(node) {
  if (node.type !== "method_declaration") return [];
  const receiver = node.childForFieldName("receiver");
  const type = receiver ? findDescendant(receiver, "type_identifier") : null;
  return type ? [{ kind: "class", name: type.text.trim() }] : [];
}
function rustImplOwners(node) {
  if (node.type !== "function_item" && node.type !== "function_signature_item") return [];
  let impl = null;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "impl_item") {
      impl = parent;
      break;
    }
    if (parent.type === "trait_item" || CALLABLE_NODES.rust.has(parent.type)) return [];
  }
  if (!impl) return [];
  const type = impl.childForFieldName("type");
  const targetName = type ? findDescendant(type, "type_identifier")?.text.trim() : void 0;
  const traitName = impl.childForFieldName("trait")?.text.trim();
  const name2 = targetName && traitName ? `${traitName} for ${targetName}` : targetName ?? traitName;
  return name2 ? [{ kind: "impl", name: name2 }] : [];
}
function cppQualifiedOwners(node) {
  const declarator = cppDeclaratorQid(node);
  if (!declarator) return [];
  return cppQualifiedSegments(declarator).slice(0, -1).map((name2) => ({ kind: "owner", name: name2 }));
}
function cppDeclaratorQid(node) {
  let current = node.childForFieldName?.("declarator");
  while (current) {
    if (current.type === "qualified_identifier") return current;
    if (!current.type.includes("declarator")) return null;
    current = current.childForFieldName?.("declarator") ?? current.namedChildren[0] ?? null;
  }
  return null;
}
function cppQualifiedSegments(qualified) {
  const scope = qualified.childForFieldName("scope");
  const name2 = qualified.childForFieldName("name");
  const head = scope ? [scope.text.trim()] : [];
  const tail = name2?.type === "qualified_identifier" ? cppQualifiedSegments(name2) : [name2?.text.trim() ?? ""];
  return [...head, ...tail].filter(Boolean);
}
function findDescendant(node, type) {
  if (node.type === type) return node;
  for (const child of node.namedChildren) {
    if (!child) continue;
    const nested = findDescendant(child, type);
    if (nested) return nested;
  }
  return null;
}
function nearestDraftId(node, symbols) {
  for (let current = node; current; current = current.parent) {
    const symbol = symbols.get(current.id);
    if (symbol) return symbol.id;
  }
  return null;
}
async function extractSymbols(code, id) {
  return (await extractAll(code, id)).symbols;
}
function nameOf(id, node) {
  if (id === "cpp" || id === "c") return cppNameOf(node);
  const field = node.childForFieldName?.("name");
  if (field) return field.text.trim();
  return "";
}
function cppNameOf(node) {
  const nameField = node.childForFieldName?.("name");
  if (nameField) return nameField.text.trim();
  if (node.type === "type_definition") {
    return node.childForFieldName?.("declarator")?.text.trim() ?? "";
  }
  let declarator = node.childForFieldName?.("declarator");
  if (declarator?.type === "init_declarator") {
    declarator = declarator.childForFieldName?.("declarator");
  }
  if (declarator) {
    let current = declarator;
    while (current) {
      if (current.type === "function_declarator" || current.type === "pointer_declarator" || current.type === "array_declarator" || current.type === "reference_declarator" || current.type === "parenthesized_declarator" || current.type === "init_declarator") {
        current = current.childForFieldName?.("declarator") ?? current.namedChildren[0] ?? null;
        continue;
      }
      if (current.type === "qualified_identifier") {
        return cppQualifiedSegments(current).at(-1) ?? "";
      }
      if (current.type === "identifier" || current.type === "field_identifier" || current.type === "type_identifier") {
        return current.text.trim();
      }
      break;
    }
  }
  return "";
}
function enclosingCallableNode(id, node) {
  const callable = CALLABLE_NODES[id];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (callable.has(parent.type)) return parent;
  }
  return null;
}
function callableNameOf(id, callable) {
  const named = nameOf(id, callable);
  if (named) return named;
  const declaration = callable.parent;
  if (declaration?.type === "variable_declarator") {
    return declaration.childForFieldName?.("name")?.text.trim() ?? "";
  }
  return "";
}
function qualifierOf(node) {
  const parent = node.parent;
  if (!parent) return null;
  let receiver;
  switch (parent.type) {
    case "member_expression":
    case "method_invocation":
    case "attribute":
      receiver = parent.childForFieldName("object");
      break;
    case "selector_expression":
      receiver = parent.childForFieldName("operand");
      break;
    case "field_expression":
      receiver = parent.childForFieldName("value") ?? parent.childForFieldName("argument");
      break;
    case "qualified_identifier":
    case "scoped_identifier":
      receiver = parent.childForFieldName("scope") ?? parent.childForFieldName("path");
      break;
    default:
      return null;
  }
  const text = receiver?.text.replace(/\s+/g, " ").trim();
  return text ? text : null;
}
function collectBindings(n, names) {
  if (!n) return;
  switch (n.type) {
    case "identifier":
    case "shorthand_property_identifier_pattern":
      names.add(n.text);
      break;
    case "required_parameter":
    case "optional_parameter":
      collectBindings(n.childForFieldName("pattern"), names);
      break;
    case "assignment_pattern":
    case "object_assignment_pattern":
      collectBindings(n.childForFieldName("left"), names);
      break;
    case "pair_pattern":
      collectBindings(n.childForFieldName("value"), names);
      break;
    case "formal_parameters":
    case "object_pattern":
    case "array_pattern":
    case "rest_pattern":
      for (const child of n.namedChildren) collectBindings(child, names);
  }
}
function shadowsImport(node, name2, cache, bare) {
  for (let n = node.parent; n && n.type !== "program"; n = n.parent) {
    if (!TS_CALLABLE_NODES.has(n.type) && n.type !== "statement_block" && n.type !== "catch_clause") continue;
    let scope = cache.get(n.id);
    if (!scope) {
      scope = { values: /* @__PURE__ */ new Set(), functions: /* @__PURE__ */ new Set() };
      collectBindings(n.childForFieldName("parameters") ?? n.childForFieldName("parameter"), scope.values);
      if (n.type === "statement_block") for (const stmt of n.namedChildren) {
        if (stmt?.type === "function_declaration" || stmt?.type === "generator_function_declaration") {
          collectBindings(stmt.childForFieldName("name"), scope.functions);
        } else if (stmt?.type === "lexical_declaration" || stmt?.type === "variable_declaration") {
          for (const decl of stmt.namedChildren) if (decl?.type === "variable_declarator") collectBindings(decl.childForFieldName("name"), scope.values);
        }
      }
      cache.set(n.id, scope);
    }
    if (scope.values.has(name2)) return true;
    if (scope.functions.has(name2)) return !bare;
  }
  return false;
}
function importInfoFor(id, node) {
  const line = node.startPosition.row + 1;
  switch (node.type) {
    case "import_statement":
      return id === "python" ? pythonModuleImports(node, line) : tsJsImports(node, line);
    case "export_statement":
      return tsJsReexport(node, line);
    case "import_from_statement":
      return pythonFromImport(node, line);
    case "import_spec":
      return goImport(node, line);
    case "use_declaration":
      return rustUse(node, line);
    case "import_declaration":
      return javaImport(node, line);
    case "preproc_include": {
      const specifier = stripQuotes(node.childForFieldName("path")?.text);
      return specifier ? [{ specifier, line, kind: "include", bindings: [] }] : [];
    }
    default:
      return [];
  }
}
function tsJsImports(node, line) {
  const specifier = stripQuotes(node.childForFieldName("source")?.text);
  if (!specifier) return [];
  return [{ specifier, line, kind: "import", bindings: importClauseBindings(node) }];
}
function importClauseBindings(node) {
  const bindings = [];
  const clause = node.namedChildren.find((child) => child?.type === "import_clause");
  if (!clause) return bindings;
  for (const child of clause.namedChildren) {
    if (!child) continue;
    if (child.type === "identifier") {
      bindings.push({ imported: "default", local: child.text.trim(), kind: "default" });
    } else if (child.type === "namespace_import") {
      const local = child.namedChildren.find((c) => c?.type === "identifier")?.text.trim();
      if (local) bindings.push({ imported: "*", local, kind: "namespace" });
    } else if (child.type === "named_imports") {
      for (const spec of child.namedChildren) {
        if (spec?.type !== "import_specifier") continue;
        const imported = spec.childForFieldName("name")?.text.trim();
        if (!imported) continue;
        const alias = spec.childForFieldName("alias")?.text.trim();
        bindings.push({ imported, local: alias ?? imported, kind: "named" });
      }
    }
  }
  return bindings;
}
function clauseBindings(node) {
  const bindings = [];
  const clause = node.namedChildren.find((child) => child?.type === "export_clause");
  for (const spec of clause?.namedChildren ?? []) {
    if (spec?.type !== "export_specifier") continue;
    const imported = spec.childForFieldName("name")?.text.trim();
    if (!imported) continue;
    const alias = spec.childForFieldName("alias")?.text.trim();
    bindings.push({ imported, local: alias ?? imported, kind: "named" });
  }
  return bindings;
}
function recordModuleExports(root, symbols, drafts, imports, commonJs) {
  const byLocal = /* @__PURE__ */ new Map();
  for (const [i, symbol] of symbols.entries()) {
    if (symbol.scope.length) continue;
    let wrapper = drafts[i].node.parent;
    if (wrapper?.type === "lexical_declaration" || wrapper?.type === "variable_declaration") wrapper = wrapper.parent;
    if (wrapper?.type !== "program" && !(wrapper?.type === "export_statement" && wrapper.parent?.type === "program")) continue;
    const list = byLocal.get(symbol.name);
    if (list) list.push(symbol);
    else byLocal.set(symbol.name, [symbol]);
    if (!symbol.exported) continue;
    symbol.exportNames = [wrapper?.children.some((n) => n?.type === "default") ? "default" : symbol.name];
  }
  const commonBindings = /* @__PURE__ */ new Map();
  if (commonJs && !byLocal.has("exports") && !byLocal.has("module")) {
    for (const stmt of root.namedChildren) {
      const expr = stmt?.type === "expression_statement" ? stmt.firstNamedChild : null;
      if (expr?.type !== "assignment_expression" && expr?.type !== "augmented_assignment_expression") continue;
      const lhs = expr.childForFieldName("left");
      const receiver = lhs?.childForFieldName("object")?.text.replace(/\s/g, "");
      const prop = lhs?.childForFieldName("property");
      if (lhs?.type === "identifier" && lhs.text === "exports" || receiver === "module" && prop?.text === "exports") {
        commonBindings.clear();
        break;
      }
      if (receiver !== "exports" && receiver !== "module.exports") continue;
      if (lhs?.type !== "member_expression" || prop?.type !== "property_identifier") {
        commonBindings.clear();
        break;
      }
      const rhs = expr.childForFieldName("right");
      if (expr.type === "assignment_expression" && rhs?.type === "identifier") commonBindings.set(prop.text, rhs.text);
      else commonBindings.delete(prop.text);
    }
  }
  for (const [exposed, local] of commonBindings) {
    for (const symbol of byLocal.get(local) ?? []) {
      symbol.exported = true;
      (symbol.exportNames ??= []).push(exposed);
    }
  }
  for (const stmt of root.namedChildren) {
    if (stmt?.type !== "export_statement" || stmt.childForFieldName("source")) continue;
    const value = stmt.childForFieldName("value");
    const bindings = value?.type === "identifier" ? [{ imported: value.text, local: "default" }] : clauseBindings(stmt);
    for (const { imported: local, local: exposed } of bindings) {
      if (!local) continue;
      const declarations = byLocal.get(local);
      if (declarations) {
        for (const symbol of declarations) {
          symbol.exported = true;
          const names = symbol.exportNames ??= [];
          if (!names.includes(exposed)) names.push(exposed);
        }
      } else {
        for (const info of imports.filter((row) => row.kind === "import")) {
          for (const binding of info.bindings.filter((b) => b.local === local)) {
            imports.push({
              specifier: info.specifier,
              line: stmt.startPosition.row + 1,
              kind: "reexport",
              bindings: [{ ...binding, local: exposed }]
            });
          }
        }
      }
    }
  }
}
function tsJsReexport(node, line) {
  const specifier = stripQuotes(node.childForFieldName("source")?.text);
  if (!specifier) return [];
  const bindings = clauseBindings(node);
  const namespaceExport = node.namedChildren.find((child) => child?.type === "namespace_export");
  const local = namespaceExport?.namedChildren.find((c) => c?.type === "identifier")?.text.trim();
  if (local) bindings.push({ imported: "*", local, kind: "namespace" });
  return [{ specifier, line, kind: "reexport", bindings }];
}
function pythonModuleImports(node, line) {
  const out = [];
  for (const nameNode of node.childrenForFieldName("name")) {
    if (!nameNode) continue;
    if (nameNode.type === "aliased_import") {
      const moduleName = nameNode.childForFieldName("name")?.text.trim();
      const specifier = dottedToPath(moduleName);
      if (!specifier) continue;
      const alias = nameNode.childForFieldName("alias")?.text.trim();
      out.push({
        specifier,
        line,
        kind: "import",
        bindings: [
          { imported: moduleName ?? null, local: alias ?? moduleName ?? "", kind: "namespace" }
        ]
      });
    } else if (nameNode.type === "dotted_name") {
      const moduleName = nameNode.text.trim();
      const specifier = dottedToPath(moduleName);
      if (!specifier) continue;
      out.push({
        specifier,
        line,
        kind: "import",
        bindings: [{ imported: null, local: moduleName.split(".")[0] ?? moduleName, kind: "package" }]
      });
    }
  }
  return out;
}
function pythonFromImport(node, line) {
  const raw = node.childForFieldName("module_name")?.text;
  if (raw == null) return [];
  const specifier = raw.startsWith(".") ? pythonRelative(raw) : dottedToPath(raw);
  if (!specifier) return [];
  const moduleNode = node.childForFieldName("module_name");
  const bindings = [];
  for (const nameNode of node.namedChildren) {
    if (!nameNode || nameNode.id === moduleNode?.id) continue;
    if (nameNode.type === "aliased_import") {
      const imported = nameNode.childForFieldName("name")?.text.trim();
      if (!imported) continue;
      const alias = nameNode.childForFieldName("alias")?.text.trim();
      bindings.push({ imported, local: alias ?? lastDotSegment(imported), kind: "named" });
    } else if (nameNode.type === "dotted_name") {
      const imported = nameNode.text.trim();
      bindings.push({ imported, local: lastDotSegment(imported), kind: "named" });
    } else if (nameNode.type === "wildcard_import") {
      bindings.push({ imported: "*", local: "*", kind: "glob" });
    }
  }
  return [{ specifier, line, kind: "import", bindings }];
}
function goImport(node, line) {
  const specifier = stripQuotes(node.childForFieldName("path")?.text);
  if (!specifier) return [];
  const nameNode = node.childForFieldName("name");
  let binding;
  if (!nameNode) {
    binding = { imported: null, local: lastSlashSegment(specifier), kind: "package" };
  } else if (nameNode.type === "dot") {
    binding = { imported: "*", local: ".", kind: "glob" };
  } else {
    binding = { imported: null, local: nameNode.text.trim(), kind: "package" };
  }
  return [{ specifier, line, kind: "import", bindings: [binding] }];
}
function rustUse(node, line) {
  const argument = node.childForFieldName("argument");
  if (!argument) return [];
  const base = argument.type === "use_as_clause" ? argument.childForFieldName("path") : argument;
  const specifier = rustUsePath(base?.text ?? argument.text);
  if (!specifier) return [];
  return [{ specifier, line, kind: "use", bindings: rustBindings(argument) }];
}
function rustBindings(node) {
  switch (node.type) {
    case "scoped_identifier": {
      const imported = node.childForFieldName("name")?.text.trim();
      return imported ? [{ imported, local: imported, kind: "named" }] : [];
    }
    case "identifier": {
      const name2 = node.text.trim();
      return name2 ? [{ imported: name2, local: name2, kind: "named" }] : [];
    }
    case "use_as_clause": {
      const path15 = node.childForFieldName("path");
      const alias = node.childForFieldName("alias")?.text.trim();
      const imported = path15 ? rustLeafName(path15) : null;
      return imported && alias ? [{ imported, local: alias, kind: "named" }] : [];
    }
    case "scoped_use_list": {
      const bindings = [];
      for (const item of node.childForFieldName("list")?.namedChildren ?? []) {
        if (item) bindings.push(...rustBindings(item));
      }
      return bindings;
    }
    case "use_wildcard":
      return [{ imported: "*", local: "*", kind: "glob" }];
    default:
      return [];
  }
}
function rustLeafName(node) {
  if (node.type === "identifier") return node.text.trim();
  return node.childForFieldName("name")?.text.trim() ?? null;
}
function javaImport(node, line) {
  const path15 = node.namedChildren.find((child) => child?.type === "scoped_identifier");
  const specifier = dottedToPath(path15?.text);
  if (!specifier) return [];
  const wildcard = node.namedChildren.some((child) => child?.type === "asterisk");
  if (wildcard) {
    return [
      { specifier, line, kind: "import", bindings: [{ imported: "*", local: "*", kind: "glob" }] }
    ];
  }
  const imported = path15?.childForFieldName("name")?.text.trim() ?? lastSlashSegment(specifier);
  const isStatic = /^import\s+static\b/.test(node.text);
  return [
    {
      specifier,
      line,
      kind: "import",
      bindings: [{ imported, local: imported, kind: isStatic ? "static" : "named" }]
    }
  ];
}
function lastDotSegment(value) {
  return value.split(".").pop() ?? value;
}
function lastSlashSegment(value) {
  return value.split("/").pop() ?? value;
}
function rustUsePath(text) {
  if (!text) return null;
  const base = text.split("{")[0].trim();
  if (!base) return null;
  const parts = base.split("::").filter(Boolean);
  if (parts[0] === "crate") parts.shift();
  return parts.map((p) => p === "super" ? ".." : p === "self" ? "." : p).join("/");
}
function stripQuotes(text) {
  if (text == null || text.length < 2) return null;
  const first = text[0];
  const last = text[text.length - 1];
  if (first === "'" && last === "'" || first === '"' && last === '"') {
    return text.slice(1, -1);
  }
  return null;
}
function dottedToPath(text) {
  if (!text) return null;
  return text.trim().replace(/\./g, "/");
}
function pythonRelative(raw) {
  const dots = raw.match(/^\.+/)?.[0].length ?? 0;
  const rest = raw.slice(dots).replace(/\./g, "/");
  const prefix = dots === 1 ? "./" : "../".repeat(dots - 1);
  return prefix + rest;
}
function signatureFor(id, node) {
  const sig = rawSignature(id, node);
  return sig.length > 80 ? `${sig.slice(0, 77)}...` : sig;
}
function rawSignature(id, node) {
  const name2 = nameOf(id, node);
  if (id === "rust" && ["struct_item", "enum_item", "trait_item"].includes(node.type)) return name2;
  if (id === "arkts" && node.type === "struct_declaration") return `struct ${name2}`;
  if (id === "arkts" && node.type === "public_field_definition") {
    return `${name2}${collapseSpace(node.childForFieldName("type")?.text ?? "")}`;
  }
  const params = node.childForFieldName?.("parameters") ?? node.namedChildren.find(
    (c) => c?.type === "formal_parameters" || c?.type === "method_parameters" || c?.type === "parameters" || c?.type === "parameter_list"
  );
  if (params) {
    return `${name2}${collapseSpace(params.text)}`;
  }
  if (id === "cpp" || id === "c") {
    let current = node.childForFieldName?.("declarator");
    while (current) {
      if (current.type === "function_declarator") {
        const list = current.childForFieldName?.("parameters");
        return list ? `${name2}${collapseSpace(list.text)}` : name2;
      }
      current = current.childForFieldName?.("declarator") ?? current.namedChildren[0] ?? null;
      if (current && !current.type.includes("declarator") && current.type !== "identifier" && current.type !== "qualified_identifier" && current.type !== "field_identifier") break;
    }
  }
  const first = node.namedChildren[0];
  return first ? collapseSpace(first.text) : name2;
}
function collapseSpace(text) {
  return text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").replace(/ ,/g, ",").replace(/,\)/g, ")").trim();
}
function isModuleLevelVariable(id, node) {
  if (id === "cpp" || id === "c") {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (parent.type === "function_definition" || parent.type === "compound_statement") return false;
      if (parent.type === "translation_unit" || parent.type === "declaration_list" || parent.type === "field_declaration_list") return true;
    }
    return false;
  }
  const declaration = node.parent;
  const container = declaration?.parent;
  return container?.type === "program" || container?.type === "export_statement";
}
function isExported(id, node) {
  if (id === "python") {
    return node.parent?.type === "module";
  }
  if (id === "go") {
    const name2 = nameOf(id, node);
    return !!name2 && /^[A-Z]/.test(name2);
  }
  if (id === "rust") {
    return node.namedChildren.some(
      (c) => c?.type === "visibility_modifier" && c.text === "pub"
    );
  }
  if (id === "java") {
    if (node.parent?.type === "interface_body") return true;
    return node.namedChildren.some((c) => c?.type === "modifiers" && /\bpublic\b/.test(c?.text ?? ""));
  }
  if (id === "cpp" || id === "c") {
    return cppIsExported(node);
  }
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "export_statement") return true;
    if (parent.type === "statement_block" || parent.type === "class_body" || parent.type === "struct_body") return false;
    if (parent.type === "program") return false;
  }
  return false;
}
function cppIsExported(node) {
  const isStatic = node.namedChildren.some(
    (c) => c?.type === "storage_class_specifier" && c.text === "static"
  );
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "field_declaration_list") {
      const body = parent;
      const structKind = body.parent?.type === "struct_specifier" ? "struct" : "class";
      let current = structKind === "struct" ? "public" : "private";
      for (let up = node; up && up.id !== body.id; up = up.parent) {
        const next = up.parent;
        if (next?.type === "field_declaration_list") {
          const siblingIndex = next.namedChildren.findIndex((c) => c?.id === up.id);
          const accessBefore = next.namedChildren.slice(0, siblingIndex).filter((c) => c?.type === "access_specifier");
          if (accessBefore.length > 0) {
            current = accessBefore.at(-1).text.replace(":", "").trim();
          }
        }
      }
      return current === "public" && !isStatic;
    }
    if (parent.type === "translation_unit") return !isStatic;
  }
  return !isStatic;
}
function kindFor(id, node, kind) {
  if (id === "python" && kind === "function") {
    const inClassBody = node.parent?.type === "block" && node.parent?.parent?.type === "class_definition";
    if (inClassBody) return "method";
  }
  if (id === "go" && node.type === "type_spec") {
    const type = node.childForFieldName("type")?.type;
    if (type === "struct_type") return "class";
    if (type === "interface_type") return "interface";
    return "type";
  }
  if (id === "rust" && node.type === "function_item") {
    const inImpl = node.parent?.type === "declaration_list" && node.parent?.parent?.type === "impl_item";
    if (inImpl) return "method";
  }
  if ((id === "cpp" || id === "c") && (kind === "variable" || kind === "field")) {
    let current = node.childForFieldName?.("declarator");
    while (current) {
      if (current.type === "function_declarator") {
        return node.parent?.type === "field_declaration_list" ? "method" : "function";
      }
      current = current.childForFieldName?.("declarator") ?? current.namedChildren[0] ?? null;
    }
    return node.type === "field_declaration" ? "field" : "variable";
  }
  if ((id === "cpp" || id === "c") && node.type === "function_definition") {
    if (node.parent?.type === "field_declaration_list") return "method";
  }
  return kind;
}
async function parseFileToSymbols(filePath, repoRoot, code) {
  const lang = languageForFile(filePath);
  if (!lang) return [];
  const text = code ?? await readFile3(filePath, "utf8");
  const rel = path3.relative(repoRoot, filePath).split(path3.sep).join("/");
  const { symbols } = await extractAll(text, lang, rel);
  return symbols;
}

// src/scan.ts
import { readFile as readFile4, readdir, stat as stat3, statfs } from "fs/promises";
import { readFileSync } from "fs";
import path4 from "path";
import ignore from "ignore";
var DEFAULT_EXCLUDED_DIRS = [
  "node_modules",
  "oh_modules",
  ".git",
  ".idea",
  ".vscode",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".cache",
  "target",
  "vendor",
  ".dsh-code-index"
];
var SUPPORTED_EXTS = /* @__PURE__ */ new Set([
  ".ets",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".pyi",
  ".go",
  ".rs",
  ".java",
  ".cpp",
  ".cc",
  ".cxx",
  ".c++",
  ".hpp",
  ".hxx",
  ".hh",
  ".h",
  ".ipp",
  ".tpp",
  ".inl",
  ".c"
]);
function ignoredByGitLayers(layers, relativePath, isDirectory) {
  let ignored = false;
  for (const { base, matcher } of layers) {
    const scoped = base ? path4.posix.relative(base, relativePath) : relativePath;
    if (!scoped || scoped === ".." || scoped.startsWith("../")) continue;
    const result = matcher.test(isDirectory ? `${scoped.replace(/\/$/, "")}/` : scoped);
    if (result.ignored || result.unignored) ignored = result.ignored;
  }
  return ignored;
}
function isGitIgnoredPath(root, relativePath, cache = /* @__PURE__ */ new Map(), isDirectory = relativePath.endsWith("/")) {
  const rel = relativePath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
  if (!rel) return false;
  const parts = rel.split("/");
  const layers = [];
  for (let depth = 0; depth < parts.length; depth += 1) {
    const base = parts.slice(0, depth).join("/");
    const ignoreFile = path4.join(root, base, ".gitignore");
    try {
      const rules = readFileSync(ignoreFile, "utf8");
      const previous = cache.get(ignoreFile);
      const matcher = previous?.rules === rules ? previous.matcher : ignore().add(rules);
      if (matcher !== previous?.matcher) cache.set(ignoreFile, { rules, matcher });
      layers.push({ base, matcher });
    } catch {
      cache.delete(ignoreFile);
    }
    const probe = parts.slice(0, depth + 1).join("/");
    if (ignoredByGitLayers(layers, probe, depth < parts.length - 1 || isDirectory)) return true;
  }
  return false;
}
var LOCAL_FS = /* @__PURE__ */ new Set([16914836, 61267, 1481003842, 2435016766]);
async function localDevice(root) {
  if (process.platform !== "linux") return;
  try {
    const fs = await statfs(root);
    if (LOCAL_FS.has(fs.type >>> 0)) return (await stat3(root, { bigint: true })).dev;
  } catch {
  }
}
function sourceStat(st, dev) {
  const mtimeMs = Number(st.mtimeNs / 1000000000n) * 1e3 + Number(st.mtimeNs % 1000000000n) / 1e6;
  const now = Date.now();
  const quiet = st.ctimeNs > 0n && st.ctimeNs / 1000000n < BigInt(now - 2e3) && Math.abs(now - (performance.timeOrigin + performance.now())) < 1e3;
  return { mtimeMs, ...dev === st.dev && st.ino !== 0n && quiet ? {
    stableRevision: [dev, st.ino, st.size, st.ctimeNs, st.mtimeNs].join(":")
  } : {} };
}
async function scanRepoWithConfigs(root, options = {}) {
  const excluded = /* @__PURE__ */ new Set([...DEFAULT_EXCLUDED_DIRS, ...options.excludeDirs ?? []]);
  const files = [];
  const configFiles = [];
  const device = await localDevice(root);
  const queue = [[root, "", []]];
  while (queue.length) {
    const [absDir, relDir, inherited] = queue.pop();
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    let layers = inherited;
    if (entries.some((entry) => entry.name === ".gitignore")) {
      try {
        const rules = await readFile4(path4.join(absDir, ".gitignore"), "utf8");
        layers = [...inherited, { base: relDir, matcher: ignore().add(rules) }];
      } catch {
      }
    }
    const pending = [];
    for (const entry of entries) {
      const abs = path4.join(absDir, entry.name);
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (excluded.has(entry.name)) continue;
        if (!ignoredByGitLayers(layers, rel, true)) queue.push([abs, rel, layers]);
      } else if (entry.isFile() && !ignoredByGitLayers(layers, rel, false)) {
        const isSource = SUPPORTED_EXTS.has(path4.extname(entry.name).toLowerCase());
        const isConfig = CONFIG_BASENAMES.has(entry.name);
        if (!isSource && !isConfig) continue;
        pending.push(stat3(abs, { bigint: true }).then((st) => {
          const row = { abs, rel, ...sourceStat(st, device) };
          if (isSource) files.push(row);
          if (isConfig) configFiles.push(row);
        }, () => {
        }));
        if (pending.length === 16) {
          await Promise.all(pending);
          pending.length = 0;
        }
      }
    }
    await Promise.all(pending);
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  configFiles.sort((a, b) => a.rel.localeCompare(b.rel));
  return { files, configFiles };
}
async function scanRepo(root, options = {}) {
  return (await scanRepoWithConfigs(root, options)).files;
}

// src/store.ts
import { mkdir, readFile as readFile5, realpath, rename, rm, stat as stat4, writeFile } from "fs/promises";
import os from "os";
import path5 from "path";
import { createHash as createHash2, randomUUID } from "crypto";

// src/types.ts
var REPO_INDEX_SCHEMA_VERSION = 6;
function symbolCount(index) {
  return index.files.reduce((n, f) => n + f.symbols.length, 0);
}

// src/store.ts
var CACHE_DIR_NAME = ".dsh-code-index";
var DATA_DIR_SUBPATH = ["data", "code-index"];
var INDEXES_DIR_NAME = "indexes";
var REGISTRY_FILE_NAME = "registry.json";
var CACHE_REGISTRY_VERSION = 1;
var MAX_SESSIONS_PER_ENTRY = 32;
var RETRYABLE_RENAME_CODES = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
function cacheKeyForRoot(root) {
  const resolved = path5.resolve(root);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
function cacheHashForRoot(root) {
  return createHash2("sha1").update(cacheKeyForRoot(root)).digest("hex").slice(0, 12);
}
function resolveDefaultDataDir(dshHomePath) {
  if (typeof dshHomePath === "function") {
    try {
      const resolved = dshHomePath(...DATA_DIR_SUBPATH);
      if (typeof resolved === "string" && resolved.trim()) return path5.resolve(resolved.trim());
    } catch {
    }
  }
  const envHome = process.env.DSH_HOME?.trim();
  const dshHome = envHome ? path5.resolve(envHome) : path5.join(os.homedir(), ".dsh");
  return path5.resolve(dshHome, ...DATA_DIR_SUBPATH);
}
function repoCacheDir(root) {
  return path5.join(path5.resolve(root), CACHE_DIR_NAME);
}
function repoCachePath(root) {
  return defaultCachePath(root, repoCacheDir(root));
}
function resolveCacheLocation(root, options = {}) {
  const hash = cacheHashForRoot(root);
  const customDir = options.cacheDir?.trim();
  if (customDir) {
    const dataDir2 = path5.resolve(customDir);
    const indexesDir2 = path5.join(dataDir2, INDEXES_DIR_NAME);
    return {
      mode: "custom",
      dataDir: dataDir2,
      indexesDir: indexesDir2,
      cachePath: path5.join(indexesDir2, `${hash}.json`),
      registryPath: path5.join(dataDir2, REGISTRY_FILE_NAME),
      hash
    };
  }
  if (options.storageMode === "repo") {
    const indexesDir2 = repoCacheDir(root);
    return {
      mode: "repo",
      dataDir: null,
      indexesDir: indexesDir2,
      cachePath: path5.join(indexesDir2, `${hash}.json`),
      registryPath: null,
      hash
    };
  }
  const dataDir = resolveDefaultDataDir(options.dshHomePath);
  const indexesDir = path5.join(dataDir, INDEXES_DIR_NAME);
  return {
    mode: "dsh-data",
    dataDir,
    indexesDir,
    cachePath: path5.join(indexesDir, `${hash}.json`),
    registryPath: path5.join(dataDir, REGISTRY_FILE_NAME),
    hash
  };
}
function defaultCachePath(root, cacheDir) {
  const dir = cacheDir ?? path5.join(resolveDefaultDataDir(), INDEXES_DIR_NAME);
  return path5.join(dir, `${cacheHashForRoot(root)}.json`);
}
function legacyCachePath(root, cacheDir) {
  const dir = cacheDir ?? path5.join(resolveDefaultDataDir(), INDEXES_DIR_NAME);
  const hash = createHash2("sha1").update(root).digest("hex").slice(0, 12);
  return path5.join(dir, `${hash}.json`);
}
async function loadIndex(cachePath) {
  try {
    const raw = await readFile5(cachePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.root !== "string" || !Array.isArray(parsed.files)) return null;
    if (parsed.schemaVersion !== REPO_INDEX_SCHEMA_VERSION) return null;
    return healSymbolFiles(parsed);
  } catch {
    return null;
  }
}
function healSymbolFiles(index) {
  for (const file of index.files) {
    for (const symbol of file.symbols) {
      if (!symbol.file) symbol.file = file.path;
    }
  }
  return index;
}
async function atomicWriteJson(targetPath, payload) {
  await mkdir(path5.dirname(targetPath), { recursive: true });
  const temporaryPath = `${targetPath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, JSON.stringify(payload, null, 2), { encoding: "utf8", flag: "wx" });
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temporaryPath, targetPath);
        return;
      } catch (error) {
        const code = error?.code;
        if (attempt >= 4 || !code || !RETRYABLE_RENAME_CODES.has(code)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
      }
    }
  } finally {
    await rm(temporaryPath, { force: true });
  }
}
async function saveIndex(cachePath, index) {
  await atomicWriteJson(cachePath, index);
}
async function readGitWorktreeMetadata(canonicalRoot) {
  const fallbackName = path5.basename(canonicalRoot) || canonicalRoot;
  const gitMarker = path5.join(canonicalRoot, ".git");
  try {
    const markerStat = await stat4(gitMarker);
    if (markerStat.isDirectory()) {
      const common = await realpath(gitMarker).catch(() => path5.resolve(gitMarker));
      return { gitCommonDir: common, isWorktree: false, repoName: fallbackName };
    }
    if (markerStat.isFile()) {
      const raw = await readFile5(gitMarker, "utf8");
      const match = /^gitdir:\s*(.+)$/im.exec(raw);
      if (!match?.[1]) return { gitCommonDir: null, isWorktree: false, repoName: fallbackName };
      const gitDir = path5.resolve(canonicalRoot, match[1].trim());
      try {
        const commonRel = (await readFile5(path5.join(gitDir, "commondir"), "utf8")).trim();
        if (commonRel) {
          const rawCommon = path5.resolve(gitDir, commonRel);
          const gitCommonDir = await realpath(rawCommon).catch(() => rawCommon);
          const repoName = path5.basename(path5.dirname(gitCommonDir)) || fallbackName;
          return { gitCommonDir, isWorktree: true, repoName };
        }
      } catch {
      }
      const resolvedGitDir = await realpath(gitDir).catch(() => gitDir);
      return { gitCommonDir: resolvedGitDir, isWorktree: false, repoName: fallbackName };
    }
  } catch {
  }
  return { gitCommonDir: null, isWorktree: false, repoName: fallbackName };
}
function emptyRegistry(now = Date.now()) {
  return { version: CACHE_REGISTRY_VERSION, updatedAt: now, entries: {} };
}
async function loadCacheRegistry(registryPath) {
  try {
    const raw = await readFile5(registryPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== CACHE_REGISTRY_VERSION || typeof parsed.entries !== "object" || parsed.entries === null || Array.isArray(parsed.entries)) {
      return emptyRegistry();
    }
    return {
      version: CACHE_REGISTRY_VERSION,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      entries: { ...parsed.entries }
    };
  } catch {
    return emptyRegistry();
  }
}
async function saveCacheRegistry(registryPath, registry) {
  await atomicWriteJson(registryPath, registry);
}
var registryWriteQueues = /* @__PURE__ */ new Map();
function withRegistryLock(registryPath, fn) {
  const lockKey = cacheKeyForRoot(registryPath);
  const previous = registryWriteQueues.get(lockKey) ?? Promise.resolve();
  const next = previous.then(fn);
  const tail = next.then(cleanup, cleanup);
  function cleanup() {
    if (registryWriteQueues.get(lockKey) === tail) registryWriteQueues.delete(lockKey);
  }
  registryWriteQueues.set(lockKey, tail);
  return next;
}
async function recordCacheAccess(location, input) {
  if (!location.registryPath || !location.dataDir) return null;
  const registryPath = location.registryPath;
  const dataDir = location.dataDir;
  const now = input.now ?? Date.now();
  const canonicalRoot = path5.normalize(path5.resolve(input.canonicalRoot));
  const key = cacheKeyForRoot(canonicalRoot);
  const git2 = await readGitWorktreeMetadata(canonicalRoot);
  const relIndexFile = path5.relative(dataDir, location.cachePath).split(path5.sep).join("/");
  return withRegistryLock(registryPath, async () => {
    const registry = await loadCacheRegistry(registryPath);
    const prior = registry.entries[location.hash];
    const existing = prior && prior.key === key ? prior : void 0;
    const sessions = existing?.sessions ? { ...existing.sessions } : {};
    const sessionId = input.sessionId?.trim();
    if (sessionId) {
      const prevSession = sessions[sessionId];
      sessions[sessionId] = {
        ...input.cwd ? { cwd: input.cwd } : prevSession?.cwd ? { cwd: prevSession.cwd } : {},
        firstSeenAt: prevSession?.firstSeenAt ?? now,
        lastSeenAt: now
      };
    }
    const orderedSessionIds = Object.entries(sessions).sort((a, b) => b[1].lastSeenAt - a[1].lastSeenAt || a[0].localeCompare(b[0])).slice(0, MAX_SESSIONS_PER_ENTRY).map(([id]) => id);
    const boundedSessions = {};
    for (const id of orderedSessionIds) boundedSessions[id] = sessions[id];
    const entry = {
      key,
      hash: location.hash,
      canonicalRoot,
      indexFile: relIndexFile,
      git: git2,
      sessionIds: orderedSessionIds,
      sessions: boundedSessions,
      createdAt: existing?.createdAt ?? now,
      lastAccessedAt: now,
      lastIndexedAt: input.index ? input.index.generatedAt : existing?.lastIndexedAt ?? null,
      ...input.index ? { fileCount: input.index.files.length, symbolCount: symbolCount(input.index) } : existing?.fileCount !== void 0 ? { fileCount: existing.fileCount, symbolCount: existing.symbolCount } : {}
    };
    registry.entries[location.hash] = entry;
    registry.updatedAt = now;
    await saveCacheRegistry(registryPath, registry);
    return entry;
  });
}
async function pruneCacheRegistry(dataDir, options = {}) {
  const resolvedDataDir = path5.resolve(dataDir);
  const registryPath = path5.join(resolvedDataDir, REGISTRY_FILE_NAME);
  const removeMissingRepos = options.removeMissingRepos ?? true;
  const now = options.now ?? Date.now();
  return withRegistryLock(registryPath, async () => {
    const registry = await loadCacheRegistry(registryPath);
    const removedHashes = [];
    let removedSessions = 0;
    let dirty = false;
    for (const [hash, entry] of Object.entries(registry.entries)) {
      if (options.activeSessionIds) {
        const retainedIds = entry.sessionIds.filter((id) => options.activeSessionIds.has(id));
        if (retainedIds.length !== entry.sessionIds.length) {
          removedSessions += entry.sessionIds.length - retainedIds.length;
          entry.sessionIds = retainedIds;
          const nextSessions = {};
          for (const id of retainedIds) {
            if (entry.sessions[id]) nextSessions[id] = entry.sessions[id];
          }
          entry.sessions = nextSessions;
          dirty = true;
        }
      }
      let shouldRemove = false;
      if (removeMissingRepos) {
        try {
          await stat4(entry.canonicalRoot);
        } catch (error) {
          if (error?.code === "ENOENT") shouldRemove = true;
        }
      }
      if (!shouldRemove && options.maxAgeMs !== void 0 && now - entry.lastAccessedAt > options.maxAgeMs && entry.sessionIds.length === 0) {
        shouldRemove = true;
      }
      if (shouldRemove) {
        delete registry.entries[hash];
        removedHashes.push(hash);
        dirty = true;
        const target = path5.resolve(resolvedDataDir, entry.indexFile);
        const rel = path5.relative(resolvedDataDir, target);
        if (rel && !rel.startsWith("..") && !path5.isAbsolute(rel)) {
          await rm(target, { force: true }).catch(() => void 0);
        }
      }
    }
    if (dirty) {
      registry.updatedAt = now;
      await saveCacheRegistry(registryPath, registry);
    }
    return { removedHashes, removedSessions };
  });
}

// src/buildIndex.ts
var observedRevisions = /* @__PURE__ */ new WeakMap();
async function buildIndex(root, options = {}, previous = null, forcePaths = /* @__PURE__ */ new Set()) {
  return refreshIndex(root, options, previous, forcePaths, false);
}
async function refreshIndex(root, options, previous, forcePaths, normalized) {
  if (previous?.schemaVersion !== REPO_INDEX_SCHEMA_VERSION || cacheKeyForRoot(previous.root) !== cacheKeyForRoot(root)) previous = null;
  const { files: scanned, configFiles } = await scanRepoWithConfigs(root, options);
  const resolution = await loadResolutionConfig(root, configFiles, previous?.resolution, forcePaths, scanned);
  const prevByPath = new Map(previous?.files.map((f) => [f.path, f]));
  const files = [];
  const BATCH = 16;
  for (let i = 0; i < scanned.length; i += BATCH) {
    const rows = await Promise.all(scanned.slice(i, i + BATCH).map(async (f) => {
      const lang = languageForFile(f.abs);
      if (!lang) return null;
      const cached = prevByPath.get(f.rel);
      const canReuse = cached && cached.lang === lang && cached.diagnostic?.status !== "failed" && !forcePaths.has(f.rel) && !forcePaths.has("*");
      const needsHealing = canReuse && !normalized && cached.symbols.some((s) => s.file !== f.rel);
      if (canReuse && !needsHealing && f.stableRevision && observedRevisions.get(cached) === f.stableRevision) {
        return cached;
      }
      let bytes;
      try {
        bytes = await readFile6(f.abs);
      } catch {
        return failed("source-unavailable");
      }
      const digest = sourceDigest(bytes);
      if (canReuse && cached.sourceDigest === digest) {
        const same = !needsHealing && cached.mtimeMs === f.mtimeMs ? cached : {
          ...cached,
          mtimeMs: f.mtimeMs,
          ...needsHealing ? { symbols: cached.symbols.map((s) => ({ ...s, file: f.rel })) } : {}
        };
        if (f.stableRevision) observedRevisions.set(same, f.stableRevision);
        return same;
      }
      try {
        const result = await extractAll(bytes.toString("utf8"), lang, f.rel);
        const row = {
          ...result,
          path: f.rel,
          mtimeMs: f.mtimeMs,
          lang,
          sourceDigest: digest,
          symbols: result.symbols.map((s) => ({ ...s, file: f.rel }))
        };
        const stable = cached?.sourceDigest === digest && isDeepStrictEqual(cached, row) ? cached : row;
        if (f.stableRevision) observedRevisions.set(stable, f.stableRevision);
        return stable;
      } catch {
        return failed("parser-failed");
      }
      function failed(reason) {
        return {
          path: f.rel,
          mtimeMs: f.mtimeMs,
          lang,
          symbols: [],
          calls: [],
          imports: [],
          importDetails: [],
          diagnostic: { status: "failed", errorCount: 0, missingCount: 0, issues: [], reason }
        };
      }
    }));
    for (const file of rows) if (file) files.push(file);
  }
  const excludedDirs = [...DEFAULT_EXCLUDED_DIRS, ...options.excludeDirs ?? []];
  if (previous && previous.resolution === resolution && previous.files.length === files.length && files.every((f, i) => f === previous.files[i]) && excludedDirs.length === previous.excludedDirs.length && excludedDirs.every((s, i) => s === previous.excludedDirs[i])) return previous;
  return {
    schemaVersion: REPO_INDEX_SCHEMA_VERSION,
    root,
    generatedAt: Date.now(),
    files,
    excludedDirs,
    ...resolution ? { resolution } : {}
  };
}
async function buildIndexWithCache(root, options = {}, cacheDir, forcePaths = /* @__PURE__ */ new Set(), memorySnapshot) {
  const cachePath = defaultCachePath(root, cacheDir);
  let prev = memorySnapshot ?? await loadIndex(cachePath);
  let loadedLegacy = false;
  if (!prev) {
    const oldPath = legacyCachePath(root, cacheDir);
    if (oldPath !== cachePath) {
      prev = await loadIndex(oldPath);
      loadedLegacy = prev !== null;
    }
  }
  if (!prev) {
    const inRepoDir = repoCacheDir(root);
    if (cacheKeyForRoot(path6.dirname(cachePath)) !== cacheKeyForRoot(inRepoDir)) {
      for (const candidate of [repoCachePath(root), legacyCachePath(root, inRepoDir)]) {
        if (candidate === cachePath) continue;
        prev = await loadIndex(candidate);
        if (prev) {
          loadedLegacy = true;
          break;
        }
      }
    }
  }
  const fresh = await refreshIndex(root, options, prev, forcePaths, true);
  if (fresh !== prev || loadedLegacy || memorySnapshot && !(await stat5(cachePath).catch(() => null))?.isFile()) {
    await saveIndex(cachePath, fresh);
  }
  return fresh;
}
async function findRepoRoot(startDir, maxLevels = 12) {
  let dir = path6.resolve(startDir);
  for (let level = 0; level < maxLevels; level++) {
    try {
      await stat5(path6.join(dir, ".git"));
      return dir;
    } catch {
    }
    const parent = path6.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

// src/integrity.ts
function indexIntegrityWarnings(index) {
  const affected = index.files.filter((file) => file.diagnostic && file.diagnostic.status !== "parsed");
  if (!affected.length) return [];
  const partial = affected.filter((file) => file.diagnostic.status === "partial").length;
  return [
    `index incomplete: ${partial} partial, ${affected.length - partial} failed; inspect code_index`,
    ...affected.slice(0, 3).map((file) => {
      const diagnostic = file.diagnostic;
      const location = diagnostic.issues[0]?.line;
      return `${file.path.slice(0, 100)}${location ? `:${location}` : ""}: ${diagnostic.status} (${diagnostic.reason ?? `${diagnostic.errorCount} ERROR, ${diagnostic.missingCount} MISSING`})`;
    })
  ];
}

// src/test-leads.ts
import { readFile as readFile7, stat as stat6 } from "fs/promises";
import path7 from "path";
var JS_TEST_EXTS = /* @__PURE__ */ new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
var PY_TEST_EXTS = /* @__PURE__ */ new Set([".py", ".pyi"]);
function quoteArg(value) {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
}
function isPlainObject3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function ancestorDirs(relFile) {
  const dirs = [];
  let dir = path7.posix.dirname(relFile);
  for (; ; ) {
    const clean = dir === "." ? "" : dir;
    dirs.push(clean);
    if (!clean) break;
    const parent = path7.posix.dirname(clean);
    dir = parent === clean ? "" : parent;
  }
  return dirs;
}
function detectJsRunnerFromPackage(pkg) {
  const scripts = isPlainObject3(pkg.scripts) ? pkg.scripts : void 0;
  const scriptTexts = [scripts?.test, scripts?.["test:unit"]].filter(
    (v) => typeof v === "string"
  );
  for (const script of scriptTexts) {
    const hasVitest = /\bvitest\b/i.test(script);
    const hasJest = /\bjest\b/i.test(script);
    if (hasVitest && !hasJest) return "vitest";
    if (hasJest && !hasVitest) return "jest";
  }
  const deps = {
    ...isPlainObject3(pkg.dependencies) ? pkg.dependencies : {},
    ...isPlainObject3(pkg.devDependencies) ? pkg.devDependencies : {}
  };
  const hasVitestDep = "vitest" in deps;
  const hasJestDep = "jest" in deps || "ts-jest" in deps;
  if (hasVitestDep && !hasJestDep) return "vitest";
  if (hasJestDep && !hasVitestDep) return "jest";
  return null;
}
function detectCargoPackageName(toml) {
  let section = "";
  for (const rawLine of toml.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec) {
      section = sec[1].trim();
      continue;
    }
    if (section === "package") {
      const match = /^name\s*=\s*["']([^"']+)["']/.exec(line);
      if (match) return match[1].trim();
    }
  }
  return void 0;
}
function hasPytestConfig(toml) {
  for (const rawLine of toml.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    if (/^\[tool\.pytest(?:\.[^\]]+)?\]$/.test(line)) return true;
    if (/\bpytest\b/i.test(line)) return true;
  }
  return false;
}
function hasGoModule(goMod) {
  return goMod.split(/\r?\n/).some((raw) => /^\s*module\s+\S+/.test(raw.replace(/\/\/.*$/, "")));
}
async function deriveCommandLeads(root, tests) {
  if (tests.length === 0) return { leads: [], hasUnresolvedRunner: false };
  const fileTextCache = /* @__PURE__ */ new Map();
  const readRel = (relPath) => {
    const existing = fileTextCache.get(relPath);
    if (existing) return existing;
    const pending = readFile7(path7.join(root, ...relPath.split("/")), "utf8").catch(() => null);
    fileTextCache.set(relPath, pending);
    return pending;
  };
  const fileExistsCache = /* @__PURE__ */ new Map();
  const existsRel = (relPath) => {
    const existing = fileExistsCache.get(relPath);
    if (existing) return existing;
    const pending = stat6(path7.join(root, ...relPath.split("/"))).then((st) => st.isFile()).catch(() => false);
    fileExistsCache.set(relPath, pending);
    return pending;
  };
  const rootPm = async (pkg) => {
    const pmField = typeof pkg?.packageManager === "string" ? pkg.packageManager : "";
    if (pmField.startsWith("pnpm@")) return "pnpm";
    if (pmField.startsWith("yarn@")) return "yarn";
    if (await existsRel("pnpm-lock.yaml")) return "pnpm";
    if (await existsRel("yarn.lock")) return "yarn";
    return "npx";
  };
  let hasUnresolvedRunner = false;
  const leads = [];
  for (const test of tests) {
    const normalized = test.file.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!normalized || normalized.startsWith("/") || /(^|\/)\.\.(\/|$)/.test(normalized)) {
      hasUnresolvedRunner = true;
      leads.push({ ...test });
      continue;
    }
    const ext = path7.posix.extname(normalized).toLowerCase();
    const dirs = ancestorDirs(normalized);
    let commandLead;
    if (JS_TEST_EXTS.has(ext)) {
      for (const dir of dirs) {
        const pkgPath = dir ? `${dir}/package.json` : "package.json";
        const raw = await readRel(pkgPath);
        if (raw === null) continue;
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          continue;
        }
        if (!isPlainObject3(parsed)) continue;
        const runner = detectJsRunnerFromPackage(parsed);
        if (!runner) continue;
        const pm = await rootPm(parsed);
        const targetRel = dir ? path7.posix.relative(dir, normalized) : normalized;
        const quoted = quoteArg(targetRel);
        if (dir === "") {
          if (runner === "vitest") {
            commandLead = pm === "pnpm" ? `pnpm vitest run ${quoted}` : pm === "yarn" ? `yarn vitest run ${quoted}` : `npx vitest run ${quoted}`;
          } else {
            commandLead = pm === "pnpm" ? `pnpm exec jest ${quoted}` : pm === "yarn" ? `yarn jest ${quoted}` : `npx jest ${quoted}`;
          }
        } else {
          const quotedDir = quoteArg(dir);
          if (runner === "vitest") {
            commandLead = pm === "pnpm" ? `pnpm --dir ${quotedDir} exec vitest run ${quoted}` : `npx --prefix ${quotedDir} vitest run ${quoted}`;
          } else {
            commandLead = pm === "pnpm" ? `pnpm --dir ${quotedDir} exec jest ${quoted}` : `npx --prefix ${quotedDir} jest ${quoted}`;
          }
        }
        break;
      }
    } else if (PY_TEST_EXTS.has(ext)) {
      for (const dir of dirs) {
        const tomlPath = dir ? `${dir}/pyproject.toml` : "pyproject.toml";
        const raw = await readRel(tomlPath);
        if (raw === null) continue;
        if (!hasPytestConfig(raw)) continue;
        commandLead = dir === "" ? `pytest ${quoteArg(normalized)}` : `pytest -c ${quoteArg(tomlPath)} ${quoteArg(normalized)}`;
        break;
      }
    } else if (ext === ".go") {
      const hasGoWork = await existsRel("go.work");
      for (const dir of dirs) {
        const modPath = dir ? `${dir}/go.mod` : "go.mod";
        const raw = await readRel(modPath);
        if (raw === null || !hasGoModule(raw)) continue;
        const testDir = path7.posix.dirname(normalized);
        const pkgRel = dir ? path7.posix.relative(dir, testDir) : testDir === "." ? "" : testDir;
        const pkgTarget = pkgRel ? `./${pkgRel}` : ".";
        if (dir === "") {
          commandLead = `go test ${quoteArg(pkgTarget)}`;
        } else if (hasGoWork) {
          commandLead = `go test ${quoteArg(`./${testDir}`)}`;
        } else {
          commandLead = `cd ${quoteArg(dir)} && go test ${quoteArg(pkgTarget)}`;
        }
        break;
      }
    } else if (ext === ".rs") {
      for (const dir of dirs) {
        const cargoPath = dir ? `${dir}/Cargo.toml` : "Cargo.toml";
        const raw = await readRel(cargoPath);
        if (raw === null) continue;
        const pkgName = detectCargoPackageName(raw);
        if (!pkgName && !raw.includes("[package]")) continue;
        const relInCrate = dir ? path7.posix.relative(dir, normalized) : normalized;
        const pkgFlag = pkgName ? ` -p ${quoteArg(pkgName)}` : "";
        if (relInCrate.startsWith("tests/")) {
          const testName = path7.posix.basename(relInCrate, ".rs");
          commandLead = `cargo test${pkgFlag} --test ${quoteArg(testName)}`;
        } else {
          const stem = path7.posix.basename(relInCrate, ".rs");
          if (stem && stem !== "lib" && stem !== "main" && stem !== "mod") {
            commandLead = `cargo test${pkgFlag} ${quoteArg(stem)}`;
          } else {
            commandLead = `cargo test${pkgFlag}`;
          }
        }
        break;
      }
    }
    if (!commandLead) hasUnresolvedRunner = true;
    leads.push(commandLead ? { ...test, commandLead } : { ...test });
  }
  return { leads, hasUnresolvedRunner };
}

// src/repomap.ts
import path8 from "path";
var KIND_WEIGHT = {
  class: 1,
  interface: 1,
  type: 0.8,
  function: 0.8,
  method: 0.7,
  enum: 0.9,
  variable: 0.25,
  field: 0.2,
  import: 0.05,
  module: 0.3
};
var TEST_PATH_RE = /(^|\/)(tests?|__tests__)(\/|$)|\.(?:spec|test)\.(?:[cm]?[jt]sx?|ets)$|(^|\/)(?:test_[^/]+\.py|[^/]+_test\.(?:py|go))$/;
function scoreFile(file) {
  let score = 0;
  for (const sym of file.symbols) {
    score += KIND_WEIGHT[sym.kind] ?? 0.3;
    if (sym.exported) score += 0.3;
  }
  score /= 1 + file.symbols.length * 0.04;
  if (TEST_PATH_RE.test(file.path)) score *= 0.2;
  return score;
}
function rankRepoMap(index, options = {}) {
  const topFiles = options.topFiles ?? 24;
  const perFile = options.symbolsPerFile ?? 18;
  const density = /* @__PURE__ */ new Map();
  for (const f of index.files) {
    if (f.symbols.length > 0) density.set(f.path, scoreFile(f));
  }
  const centrality = referencePageRank(index.files, density, index.resolution);
  const ranked = index.files.filter((f) => f.symbols.length > 0).map((f) => ({
    file: f,
    score: (density.get(f.path) ?? 0) + REF_WEIGHT * (centrality.get(f.path) ?? 0)
  })).sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path)).slice(0, topFiles);
  return ranked.map(({ file, score }) => ({
    path: file.path,
    score,
    symbols: file.symbols.slice(0, perFile).map((s) => ({
      name: s.name,
      kind: s.kind,
      line: s.line,
      signature: s.signature
    }))
  }));
}
var REF_WEIGHT = 0.5;
var DAMPING = 0.85;
var CONVERGENCE_TOL = 1e-6;
var MAX_ITERATIONS = 100;
function referencePageRank(files, density, resolution) {
  const nodes = files.filter((f) => density.has(f.path)).map((f) => f.path);
  const n = nodes.length;
  if (n === 0) return /* @__PURE__ */ new Map();
  if (n === 1) return /* @__PURE__ */ new Map([[nodes[0], 1]]);
  const totalDensity = nodes.reduce((sum, p) => sum + (density.get(p) ?? 0), 0);
  const teleport = nodes.map((p) => (density.get(p) ?? 0) / totalDensity);
  const fileSet = new Set(nodes);
  const out = /* @__PURE__ */ new Map();
  for (const file of files) {
    if (!fileSet.has(file.path)) continue;
    const targets = out.get(file.path) ?? /* @__PURE__ */ new Set();
    for (const spec of file.imports ?? []) {
      for (const target of resolveImportTargets(spec, file.path, fileSet, resolution)) {
        if (target !== file.path) targets.add(target);
      }
    }
    out.set(file.path, targets);
  }
  const incoming = /* @__PURE__ */ new Map();
  for (const [from, targets] of out) {
    if (targets.size === 0) continue;
    const weight = 1 / targets.size;
    const fromIdx = nodes.indexOf(from);
    for (const target of targets) {
      const list = incoming.get(target) ?? [];
      list.push([fromIdx, weight]);
      incoming.set(target, list);
    }
  }
  let rank = teleport.slice();
  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    let danglingMass = 0;
    for (let i = 0; i < n; i++) {
      if (!out.get(nodes[i])?.size) danglingMass += rank[i];
    }
    const next = new Array(n);
    let delta = 0;
    for (let i = 0; i < n; i++) {
      let flow = 0;
      for (const [fromIdx, weight] of incoming.get(nodes[i]) ?? []) {
        flow += rank[fromIdx] * weight;
      }
      next[i] = (1 - DAMPING) * teleport[i] + DAMPING * (flow + danglingMass * teleport[i]);
      delta += Math.abs(next[i] - rank[i]);
    }
    rank = next;
    if (delta < CONVERGENCE_TOL) break;
  }
  const result = /* @__PURE__ */ new Map();
  for (let i = 0; i < n; i++) result.set(nodes[i], rank[i]);
  return result;
}
function resolveImportDetailed(spec, fromPath, fileSet, resolution) {
  if (!spec) return { target: null, suffixSkipped: false };
  if (/^@(ohos|kit)\./.test(spec)) return { target: null, suffixSkipped: false };
  if (spec === "." || spec === ".." || spec.startsWith("./") || spec.startsWith("../")) {
    const base = path8.posix.normalize(path8.posix.join(path8.posix.dirname(fromPath), spec));
    const hit = candidateFor(base, fileSet);
    return hit ? { target: hit, targets: [hit], suffixSkipped: false, via: "relative" } : { target: null, suffixSkipped: false };
  }
  if (resolution) {
    const aliased = resolveAliasImport(spec, fromPath, fileSet, resolution, candidateFor);
    if (aliased) {
      if (aliased.ambiguous) {
        return {
          target: null,
          targets: aliased.targets,
          suffixSkipped: false,
          ambiguous: true,
          via: aliased.via
        };
      }
      return {
        target: aliased.targets[0],
        targets: aliased.targets,
        suffixSkipped: false,
        ambiguous: false,
        via: aliased.via
      };
    }
  }
  const segments = spec.split("/").filter(Boolean);
  for (let skip = 0; skip < segments.length; skip++) {
    const hit = candidateFor(segments.slice(skip).join("/"), fileSet);
    if (hit) {
      return {
        target: hit,
        targets: [hit],
        suffixSkipped: skip > 0,
        ...skip > 0 ? { via: "suffix-fallback" } : {}
      };
    }
  }
  return { target: null, suffixSkipped: false };
}
function resolveImport(spec, fromPath, fileSet, resolution) {
  return resolveImportDetailed(spec, fromPath, fileSet, resolution).target;
}
function resolveImportTargets(spec, fromPath, fileSet, resolution) {
  const detailed = resolveImportDetailed(spec, fromPath, fileSet, resolution);
  if (detailed.targets && detailed.targets.length > 0) return detailed.targets;
  return detailed.target ? [detailed.target] : [];
}
function candidateFor(base, fileSet, extraIndexNames = []) {
  if (fileSet.has(base)) return base;
  if (fileSet.has(`${base}.ets`) && [...SUPPORTED_EXTS].some((ext) => ext !== ".ets" && fileSet.has(`${base}${ext}`))) return null;
  for (const ext of SUPPORTED_EXTS) {
    if (fileSet.has(`${base}${ext}`)) return `${base}${ext}`;
  }
  const aliased = tsSourceForJsSpecifier(base, fileSet);
  if (aliased) return aliased;
  if (fileSet.has(`${base}/index.ets`) && [...SUPPORTED_EXTS].some((ext) => ext !== ".ets" && fileSet.has(`${base}/index${ext}`))) return null;
  for (const ext of SUPPORTED_EXTS) {
    if (fileSet.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
    if (fileSet.has(`${base}/__init__${ext}`)) return `${base}/__init__${ext}`;
  }
  for (const indexName of extraIndexNames) {
    const candidate = base ? `${base}/${indexName}` : indexName;
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}
function tsSourceForJsSpecifier(base, fileSet) {
  const match = /\.(js|jsx|mjs|cjs)$/.exec(base);
  if (!match) return null;
  const stem = base.slice(0, base.length - match[0].length);
  const candidates = match[1] === "jsx" ? [".tsx", ".ts"] : match[1] === "mjs" ? [".mts", ".ts"] : match[1] === "cjs" ? [".cts", ".ts"] : [".ts", ".tsx"];
  for (const ext of candidates) {
    if (fileSet.has(`${stem}${ext}`)) return `${stem}${ext}`;
  }
  return null;
}
function renderRepoMap(entries, options = {}) {
  const maxChars = options.maxChars ?? 3200;
  const lines = ["# repo map"];
  let totalSymbols = 0;
  for (const e of entries) {
    totalSymbols += e.symbols.length;
    lines.push(`## ${e.path} (${e.symbols.length})`);
    for (const s of e.symbols) {
      const label = s.signature || s.name;
      lines.push(`  ${s.kind} ${label} :${s.line}`);
    }
  }
  let text = lines.join("\n");
  if (text.length > maxChars) {
    text = `${text.slice(0, maxChars)}
\u2026 truncated`;
  }
  return totalSymbols > 0 ? text : "";
}

// src/refgraph.ts
var MAX_REEXPORT_DEPTH = 3;
function buildSymbolTable(index) {
  const table = /* @__PURE__ */ new Map();
  for (const file of index.files) {
    for (const symbol of file.symbols) {
      const list = table.get(symbol.name);
      if (list) list.push(symbol);
      else table.set(symbol.name, [symbol]);
    }
  }
  for (const list of table.values()) {
    list.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  }
  return table;
}
function callerCounts(index) {
  const counts = /* @__PURE__ */ new Map();
  for (const file of index.files) {
    for (const call of file.calls ?? []) {
      counts.set(call.name, (counts.get(call.name) ?? 0) + 1);
    }
  }
  return counts;
}
function formatResolutionVia(via, reexportDepth = 0) {
  const aliasPart = via && via !== "relative" && via !== "suffix-fallback" ? via : void 0;
  if (aliasPart && reexportDepth > 0) return `${aliasPart}+reexport(${reexportDepth})`;
  if (aliasPart) return aliasPart;
  if (reexportDepth > 0) return `reexport(${reexportDepth})`;
  return void 0;
}
var snapshots = /* @__PURE__ */ new WeakMap();
function registerQuerySnapshot(index) {
  if (!snapshots.has(index)) snapshots.set(index, {});
  return index;
}
function countsForQuery(index) {
  const state2 = snapshots.get(index) ?? {};
  return state2.counts ??= callerCounts(index);
}
function relationsFor(index, state2) {
  if (!state2.relations) {
    const sites = [];
    const graph = compileGraph(
      index,
      DEFAULT_MAX_CANDIDATES,
      state2.names ??= buildSymbolTable(index),
      (file, call, edges) => sites.push({ file, call, edges })
    );
    state2.relations = { graph, sites };
  }
  return state2.relations;
}
function graphForQuery(index) {
  const state2 = snapshots.get(index);
  return state2 ? relationsFor(index, state2).graph : buildReferenceGraph(index);
}
function addSite(map, name2, site) {
  const bucket = map.get(name2);
  if (bucket) bucket.push(site);
  else map.set(name2, [site]);
}
function symbolRefs(index, symbol, limit = 200) {
  const { defs, callers, callees } = queryRefs(index, symbol, limit, "both");
  return { defs, callers, callees };
}
function queryRefs(index, symbol, limit, direction) {
  const state2 = snapshots.get(index) ?? {};
  const names = state2.names ??= buildSymbolTable(index);
  const { graph, sites } = relationsFor(index, state2);
  const callers = [];
  const callees = [];
  let callerCount = 0;
  let calleeCount = 0;
  if (direction === "both" || direction === "callers") {
    if (!state2.callers) {
      state2.callers = /* @__PURE__ */ new Map();
      for (const site of sites) {
        const targets = new Set(site.edges.map((edge) => graph.symbolsById.get(edge.targetId).name));
        if (site.file.lang !== "arkts" && !("shadowedImport" in site.call && site.call.shadowedImport) && !names.has(site.call.name)) targets.add(site.call.name);
        for (const name2 of targets) addSite(state2.callers, name2, site);
      }
      for (const bucket of state2.callers.values()) bucket.sort((a, b) => a.file.path.localeCompare(b.file.path) || a.call.line - b.call.line || a.call.from.localeCompare(b.call.from));
    }
    const hits = state2.callers.get(symbol) ?? [];
    callerCount = hits.length;
    for (const { file, call, edges } of hits.slice(0, limit)) {
      const via = edges.find((edge) => edge.via)?.via;
      callers.push({ file: file.path, from: call.from, line: call.line, ...via ? { via } : {} });
    }
  }
  if (direction === "both" || direction === "callees") {
    if (!state2.callees) {
      state2.callees = /* @__PURE__ */ new Map();
      for (const site of sites) addSite(state2.callees, site.call.from, site);
    }
    const groups = /* @__PURE__ */ new Map();
    for (const { file, call, edges } of state2.callees.get(symbol) ?? []) {
      let group = groups.get(call.name);
      if (!group) groups.set(call.name, group = { line: call.line, targets: /* @__PURE__ */ new Set() });
      const targets = edges.length ? edges.map((edge) => graph.symbolsById.get(edge.targetId)) : file.lang === "arkts" || "shadowedImport" in call && call.shadowedImport ? [] : names.get(call.name) ?? [];
      for (const target of targets) group.targets.add(target);
      group.via ??= edges.find((edge) => edge.via)?.via;
    }
    calleeCount = groups.size;
    const ordered = [...groups].sort(([a, av], [b, bv]) => av.line - bv.line || a.localeCompare(b));
    for (const [name2, group] of ordered.slice(0, limit)) callees.push({
      name: name2,
      line: group.line,
      targets: dedupeSymbols([...group.targets]),
      ...group.via ? { via: group.via } : {}
    });
  }
  return { defs: [...names.get(symbol) ?? []], callers, callees, callerCount, calleeCount };
}
var DEFAULT_MAX_CANDIDATES = 8;
function buildReferenceGraph(index, options = {}) {
  return compileGraph(index, options.maxCandidatesPerCall ?? DEFAULT_MAX_CANDIDATES, buildSymbolTable(index));
}
function compileGraph(index, maxCandidates, symbolsByName, onSite) {
  const symbolsById = /* @__PURE__ */ new Map();
  const filesByPath = /* @__PURE__ */ new Map();
  for (const file of index.files) {
    filesByPath.set(file.path, file);
    for (const symbol of file.symbols) symbolsById.set(symbol.id, symbol);
  }
  const fileSet = new Set(index.files.map((file) => file.path));
  const outgoing = /* @__PURE__ */ new Map();
  const incoming = /* @__PURE__ */ new Map();
  const moduleLevelEdges = [];
  const ambiguousMap = /* @__PURE__ */ new Map();
  const recordAmbiguous = (hit) => {
    const key = `${hit.file}\0${hit.specifier}`;
    if (!ambiguousMap.has(key)) ambiguousMap.set(key, hit);
  };
  for (const file of index.files) {
    for (const call of file.calls ?? []) {
      const edges = resolveCallTargetsFor(
        fileSet,
        filesByPath,
        file,
        call,
        symbolsByName,
        index.resolution,
        maxCandidates,
        recordAmbiguous
      );
      onSite?.(file, call, edges);
      if (edges.length === 0) continue;
      if (call.fromId) {
        appendEdges(outgoing, call.fromId, edges);
      } else {
        moduleLevelEdges.push(...edges);
      }
      for (const edge of edges) appendEdges(incoming, edge.targetId, [edge]);
    }
  }
  const ambiguousAliases = [...ambiguousMap.values()].sort(
    (a, b) => a.file.localeCompare(b.file) || a.specifier.localeCompare(b.specifier)
  );
  return { symbolsById, outgoing, incoming, moduleLevelEdges, ambiguousAliases };
}
function resolveCallTargets(index, file, call, symbolsByName, maxCandidates = DEFAULT_MAX_CANDIDATES) {
  const fileSet = new Set(index.files.map((f) => f.path));
  const filesByPath = new Map(index.files.map((f) => [f.path, f]));
  return resolveCallTargetsFor(
    fileSet,
    filesByPath,
    file,
    call,
    symbolsByName,
    index.resolution,
    maxCandidates
  );
}
function isWildcardReexport(info) {
  return info.kind === "reexport" && (info.bindings.length === 0 || info.bindings.some((b) => b.kind === "glob"));
}
function isEsmModule(file) {
  return file.lang === "typescript" || file.lang === "tsx" || file.lang === "javascript";
}
function visibleFromModule(def, file) {
  return !isEsmModule(file) && file.lang !== "arkts" && !file.path.endsWith(".ets") || def.exported && def.scope.length === 0;
}
var moduleSurfaces = /* @__PURE__ */ new WeakMap();
function moduleSurface(file, files) {
  let cache = moduleSurfaces.get(files);
  if (!cache) moduleSurfaces.set(files, cache = /* @__PURE__ */ new Map());
  let surface = cache.get(file);
  if (surface) return surface;
  const visible = file.symbols.filter((s) => visibleFromModule(s, file));
  const names = /* @__PURE__ */ new Map();
  for (const sym of visible) for (const name2 of sym.exportNames ?? [sym.name]) {
    const list = names.get(name2);
    if (list) list.push(sym);
    else names.set(name2, [sym]);
  }
  surface = { names, legacyDefault: file.symbols.some((s) => s.exportNames !== void 0) ? void 0 : visible.filter((s) => s.exported) };
  cache.set(file, surface);
  return surface;
}
function resolveExportedSymbols(modulePath, wantedName, isDefault, fileSet, filesByPath, resolution, depth, visited, inheritedAliasVia, inheritedAmbiguous, onAmbiguous) {
  const moduleFile = filesByPath.get(modulePath);
  if (!moduleFile) return [];
  const name2 = isDefault ? "default" : wantedName;
  const visitKey = `${modulePath}\0${name2}`;
  if (visited.has(visitKey)) return [];
  visited.add(visitKey);
  try {
    const surface = moduleSurface(moduleFile, filesByPath);
    const direct = surface.names.get(name2) ?? (isDefault && surface.legacyDefault ? surface.names.get(wantedName) : void 0) ?? [];
    const matches = (defs, exact) => defs.map((symbol) => ({
      symbol,
      reexportDepth: depth,
      exactEligible: exact && !inheritedAmbiguous,
      ambiguousAlias: inheritedAmbiguous,
      aliasVia: inheritedAliasVia
    }));
    if (direct.length) return matches(direct, !isDefault);
    if (depth < MAX_REEXPORT_DEPTH) {
      const reexports = (moduleFile.importDetails ?? []).filter((r) => r.kind === "reexport");
      const named = reexports.flatMap((r) => r.bindings.filter((b) => b.local === name2 && b.imported && b.imported !== "*").map((b) => ({ re: r, imported: b.imported, wildcard: false })));
      const hops = named.length || isDefault ? named : reexports.filter(isWildcardReexport).map((re) => ({ re, imported: name2, wildcard: true }));
      const found = [];
      for (const { re, imported, wildcard } of hops) {
        const next = resolveImportDetailed(re.specifier, modulePath, fileSet, resolution);
        const targets = next.targets ?? (next.target ? [next.target] : []);
        if (next.ambiguous) onAmbiguous?.({ file: modulePath, specifier: re.specifier, candidates: targets, via: toAliasVia(next.via) });
        const nextDefault = imported === "default";
        for (const target of targets) {
          for (const hit of resolveExportedSymbols(
            target,
            nextDefault ? wantedName : imported,
            nextDefault,
            fileSet,
            filesByPath,
            resolution,
            depth + 1,
            visited,
            inheritedAliasVia ?? toAliasVia(next.via),
            inheritedAmbiguous || Boolean(next.ambiguous),
            onAmbiguous
          )) {
            found.push({ ...hit, exactEligible: hit.exactEligible && !wildcard && !next.suffixSkipped && !nextDefault });
          }
        }
      }
      if (found.length || named.length) return found;
    }
    return isDefault && surface.legacyDefault ? matches(surface.legacyDefault, false) : [];
  } finally {
    visited.delete(visitKey);
  }
}
function toAliasVia(via) {
  return via && via !== "relative" && via !== "suffix-fallback" ? via : void 0;
}
function resolveReexportModuleClosure(startModules, fileSet, filesByPath, resolution, initialAliasVia, initialAmbiguous, onAmbiguous) {
  const visited = /* @__PURE__ */ new Map();
  const queue = startModules.map((p) => ({
    path: p,
    depth: 0,
    aliasVia: initialAliasVia,
    ambiguousAlias: initialAmbiguous
  }));
  while (queue.length > 0) {
    const current = queue.shift();
    const prev = visited.get(current.path);
    if (prev && prev.depth <= current.depth) continue;
    visited.set(current.path, {
      depth: current.depth,
      aliasVia: current.aliasVia,
      ambiguousAlias: current.ambiguousAlias
    });
    if (current.depth >= MAX_REEXPORT_DEPTH) continue;
    const file = filesByPath.get(current.path);
    if (!file) continue;
    for (const re of file.importDetails ?? []) {
      if (re.kind !== "reexport") continue;
      const resolved = resolveImportDetailed(re.specifier, current.path, fileSet, resolution);
      const targets = resolved.targets ?? (resolved.target ? [resolved.target] : []);
      if (targets.length === 0) continue;
      if (resolved.ambiguous) {
        onAmbiguous?.({
          file: current.path,
          specifier: re.specifier,
          candidates: targets,
          via: toAliasVia(resolved.via)
        });
      }
      const nextAlias = current.aliasVia ?? toAliasVia(resolved.via);
      const nextAmbiguous = current.ambiguousAlias || Boolean(resolved.ambiguous);
      for (const nextPath of targets) {
        queue.push({
          path: nextPath,
          depth: current.depth + 1,
          aliasVia: nextAlias,
          ambiguousAlias: nextAmbiguous
        });
      }
    }
  }
  return visited;
}
function resolveCallTargetsFor(fileSet, filesByPath, file, call, symbolsByName, resolution, maxCandidates, onAmbiguous) {
  if (call.shadowedImport) return [];
  const named = symbolsByName.get(call.name) ?? [];
  const qualified = call.qualifier !== null;
  const imports = (file.importDetails ?? []).filter((info) => info.kind !== "reexport");
  if (!qualified) {
    const locals = named.filter(
      (s) => s.file === file.path && lexicallyVisible(s, call) && (call.context !== "arkui" || s.signature.startsWith("struct ") || s.decorators?.some((text) => /^@Builder\b/.test(text)))
    );
    if (locals.length > 0) {
      const unique2 = locals.length === 1;
      const owned = unique2 && isStructuralOwner(call, locals[0]);
      const provenance = owned && call.fromId !== null ? "structural-owner" : "local-unique";
      return toEdges(
        locals,
        call,
        file.path,
        provenance,
        owned ? "exact" : "name-only",
        maxCandidates
      );
    }
    const boundMatches = [];
    let directBinding = true;
    let defaultBinding = false;
    for (const info of imports) {
      for (const binding of info.bindings) {
        if (binding.local !== call.name) continue;
        const isDefault = binding.kind === "default" || binding.imported === "default";
        if (!isDefault && !isExplicitBinding(binding)) continue;
        const resolved = resolveImportDetailed(info.specifier, file.path, fileSet, resolution);
        const targets = resolved.targets ?? (resolved.target ? [resolved.target] : []);
        if (targets.length === 0) continue;
        if (resolved.suffixSkipped) directBinding = false;
        if (resolved.ambiguous) {
          directBinding = false;
          onAmbiguous?.({
            file: file.path,
            specifier: info.specifier,
            candidates: targets,
            via: toAliasVia(resolved.via)
          });
        }
        if (isDefault) defaultBinding = true;
        const aliasVia = toAliasVia(resolved.via);
        const wantedName = isDefault ? binding.local : binding.imported;
        for (const target of targets) {
          const hits = resolveExportedSymbols(
            target,
            wantedName,
            isDefault,
            fileSet,
            filesByPath,
            resolution,
            0,
            /* @__PURE__ */ new Set(),
            aliasVia,
            Boolean(resolved.ambiguous),
            onAmbiguous
          );
          boundMatches.push(...hits);
        }
      }
    }
    if (boundMatches.length > 0) {
      const uniqueSymbols = dedupeSymbols(boundMatches.map((m) => m.symbol));
      const bestById = /* @__PURE__ */ new Map();
      for (const match of boundMatches) {
        const prev = bestById.get(match.symbol.id);
        if (!prev || match.exactEligible && !prev.exactEligible || match.reexportDepth < prev.reexportDepth) {
          bestById.set(match.symbol.id, match);
        }
      }
      const allExactEligible = boundMatches.every((m) => m.exactEligible && !m.ambiguousAlias);
      const anyAmbiguous = boundMatches.some((m) => m.ambiguousAlias);
      const label = uniqueSymbols.length === 1 && directBinding && !defaultBinding && allExactEligible && !anyAmbiguous ? "exact" : "import-scoped";
      const viaById = /* @__PURE__ */ new Map();
      for (const [id, match] of bestById) {
        const via = formatResolutionVia(match.aliasVia, match.reexportDepth);
        viaById.set(id, {
          ...via ? { via } : {},
          ...match.ambiguousAlias ? { ambiguousAlias: true } : {}
        });
      }
      return toEdgesWithMeta(
        uniqueSymbols,
        call,
        file.path,
        "explicit-import-binding",
        label,
        maxCandidates,
        viaById
      );
    }
    if (call.context === "arkui") return [];
    const moduleEntries = /* @__PURE__ */ new Map();
    for (const info of imports) {
      const resolved = resolveImportDetailed(info.specifier, file.path, fileSet, resolution);
      const targets = resolved.targets ?? (resolved.target ? [resolved.target] : []);
      if (targets.length === 0) continue;
      if (resolved.ambiguous) {
        onAmbiguous?.({
          file: file.path,
          specifier: info.specifier,
          candidates: targets,
          via: toAliasVia(resolved.via)
        });
      }
      const closure = resolveReexportModuleClosure(
        targets,
        fileSet,
        filesByPath,
        resolution,
        toAliasVia(resolved.via),
        Boolean(resolved.ambiguous),
        onAmbiguous
      );
      for (const [modPath, meta] of closure) {
        if (modPath === file.path) continue;
        const prev = moduleEntries.get(modPath);
        if (!prev || meta.depth < prev.depth) moduleEntries.set(modPath, meta);
      }
    }
    const imported = named.filter((s) => moduleEntries.has(s.file) && visibleFromModule(s, filesByPath.get(s.file)));
    if (imported.length > 0) {
      const viaById = /* @__PURE__ */ new Map();
      for (const sym of imported) {
        const meta = moduleEntries.get(sym.file);
        const via = formatResolutionVia(meta.aliasVia, meta.depth);
        viaById.set(sym.id, {
          ...via ? { via } : {},
          ...meta.ambiguousAlias ? { ambiguousAlias: true } : {}
        });
      }
      return toEdgesWithMeta(
        imported,
        call,
        file.path,
        "resolved-import-module",
        "import-scoped",
        maxCandidates,
        viaById
      );
    }
  }
  if (qualified) {
    const qualifier = call.qualifier;
    const namespaceHits = [];
    for (const info of imports) {
      const namespaceBound = info.bindings.some(
        (b) => (b.kind === "namespace" || b.kind === "package") && b.local === qualifier
      );
      const reexportNamespaceBound = !namespaceBound && info.bindings.some((b) => b.kind === "named" && b.local === qualifier);
      if (!namespaceBound && !reexportNamespaceBound) {
        if (info.bindings.length > 0) continue;
        if (specifierLastSegment(info.specifier) !== qualifier) continue;
      }
      const resolved = resolveImportDetailed(info.specifier, file.path, fileSet, resolution);
      const targets = resolved.targets ?? (resolved.target ? [resolved.target] : []);
      if (targets.length === 0) continue;
      if (resolved.ambiguous) {
        onAmbiguous?.({
          file: file.path,
          specifier: info.specifier,
          candidates: targets,
          via: toAliasVia(resolved.via)
        });
      }
      const initialAlias = toAliasVia(resolved.via);
      const initialAmbiguous = Boolean(resolved.ambiguous);
      const starts = [];
      if (reexportNamespaceBound) {
        const binding = info.bindings.find((b) => b.kind === "named" && b.local === qualifier);
        for (const barrel of targets) {
          for (const re of filesByPath.get(barrel)?.importDetails ?? []) {
            if (re.kind !== "reexport" || !re.bindings.some((b) => b.kind === "namespace" && b.local === binding.imported)) continue;
            const next = resolveImportDetailed(re.specifier, barrel, fileSet, resolution);
            const paths = next.targets ?? (next.target ? [next.target] : []);
            if (next.ambiguous) onAmbiguous?.({ file: barrel, specifier: re.specifier, candidates: paths, via: toAliasVia(next.via) });
            for (const path15 of paths) starts.push({ path: path15, depth: 1, alias: initialAlias ?? toAliasVia(next.via), ambiguous: initialAmbiguous || Boolean(next.ambiguous) });
          }
        }
      } else {
        for (const path15 of targets) starts.push({ path: path15, depth: 0, alias: initialAlias, ambiguous: initialAmbiguous });
      }
      for (const start of starts) {
        namespaceHits.push(...resolveExportedSymbols(
          start.path,
          call.name,
          call.name === "default",
          fileSet,
          filesByPath,
          resolution,
          start.depth,
          /* @__PURE__ */ new Set(),
          start.alias,
          start.ambiguous,
          onAmbiguous
        ));
      }
    }
    if (namespaceHits.length) {
      const meta = new Map(namespaceHits.map((hit) => [hit.symbol.id, {
        via: formatResolutionVia(hit.aliasVia, hit.reexportDepth),
        ambiguousAlias: hit.ambiguousAlias
      }]));
      return toEdgesWithMeta(namespaceHits.map((h) => h.symbol), call, file.path, "namespace-import", "import-scoped", maxCandidates, meta);
    }
  }
  if (named.length > 0) {
    return toEdges(named, call, file.path, "global-name", "name-only", maxCandidates);
  }
  return [];
}
function toEdges(candidates, call, filePath, provenance, resolution, maxCandidates) {
  return toEdgesWithMeta(candidates, call, filePath, provenance, resolution, maxCandidates);
}
function toEdgesWithMeta(candidates, call, filePath, provenance, resolution, maxCandidates, metaById) {
  const unique2 = dedupeSymbols(candidates);
  const count = unique2.length;
  const cap = maxCandidates > 0 ? Math.floor(maxCandidates) : 0;
  return unique2.slice(0, cap).map((target) => {
    const meta = metaById?.get(target.id);
    return {
      sourceId: call.fromId,
      targetId: target.id,
      callSite: { file: filePath, line: call.line, ...call.offset === void 0 ? {} : { offset: call.offset } },
      name: call.name,
      provenance,
      resolution,
      candidateCount: count,
      ...meta?.via ? { via: meta.via } : {},
      ...meta?.ambiguousAlias ? { ambiguousAlias: true } : {}
    };
  });
}
function appendEdges(map, key, edges) {
  const list = map.get(key);
  if (list) list.push(...edges);
  else map.set(key, [...edges]);
}
function dedupeSymbols(candidates) {
  const sorted = [...candidates].sort(compareSymbols);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const symbol of sorted) {
    if (seen.has(symbol.id)) continue;
    seen.add(symbol.id);
    out.push(symbol);
  }
  return out;
}
function compareSymbols(a, b) {
  return a.file.localeCompare(b.file) || a.line - b.line || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
function lexicallyVisible(candidate, call) {
  if (call.fromId) {
    const ownerPath = pathAfterHash(call.fromId);
    const scopePath = containerPath(candidate.id);
    if (scopePath === "") return true;
    return ownerPath === scopePath || ownerPath.startsWith(`${scopePath}/`);
  }
  if (candidate.scope.length === 0) return true;
  return candidate.line <= call.line && call.line <= candidate.endLine;
}
function isStructuralOwner(call, target) {
  if (!call.fromId) return containerPath(target.id) === "";
  if (target.id === call.fromId) return true;
  return containerPath(target.id) === pathAfterHash(call.fromId);
}
function pathAfterHash(id) {
  const hash = id.indexOf("#");
  return hash >= 0 ? id.slice(hash + 1) : id;
}
function containerPath(id) {
  const full = pathAfterHash(id);
  const slash = full.lastIndexOf("/");
  return slash >= 0 ? full.slice(0, slash) : "";
}
function isExplicitBinding(binding) {
  return binding.imported != null && binding.imported !== "*" && binding.imported !== "default";
}
function specifierLastSegment(specifier) {
  const clean = specifier.split(/[?#]/)[0] ?? specifier;
  const segment = clean.split("/").filter(Boolean).pop() ?? clean;
  return segment.replace(/\.[A-Za-z0-9]+$/, "");
}

// src/search.ts
function matchScore(name2, query) {
  const q = query.toLowerCase();
  const n = name2.toLowerCase();
  if (n === q) return 1;
  if (n.startsWith(q)) return 0.8;
  if (n.includes(q)) return 0.5;
  if (q.length >= 3 && isSubsequence(q, n)) return 0.3;
  return 0;
}
function isSubsequence(query, name2) {
  let i = 0;
  for (const ch of name2) {
    if (ch === query[i]) i++;
    if (i === query.length) return true;
  }
  return false;
}
function searchSymbols(index, filter, limit = 50, refs = countsForQuery(index)) {
  const q = (filter.query ?? "").trim();
  const filePat = filter.file?.trim().toLowerCase();
  const hits = [];
  for (const file of index.files) {
    if (filePat && !file.path.toLowerCase().includes(filePat)) continue;
    for (const sym of file.symbols) {
      if (filter.kind && sym.kind !== filter.kind) continue;
      if (filter.exportedOnly && !sym.exported) continue;
      const score = q ? matchScore(sym.name, q) : 0.4;
      if (q && score === 0) continue;
      hits.push({ ...sym, score });
    }
  }
  hits.sort((a, b) => {
    const ab = Number(b.exported) - Number(a.exported) || b.score - a.score || (refs.get(b.name) ?? 0) - (refs.get(a.name) ?? 0) || a.name.localeCompare(b.name) || a.file.localeCompare(b.file);
    return ab;
  });
  return hits.slice(0, limit);
}
function renderHit(hit) {
  const exportMark = hit.exported ? "export " : "";
  const sig = hit.signature || hit.name;
  const score = hit.score < 1 ? ` [${hit.score.toFixed(2)}]` : "";
  return `${exportMark}${hit.kind} ${sig}${score} \u2014 ${hit.file}:${hit.line}`;
}

// src/health.ts
function buildModuleGraph(index) {
  const nodes = index.files.map((file) => file.path).sort((a, b) => a.localeCompare(b));
  const fileSet = new Set(nodes);
  const edges = /* @__PURE__ */ new Map();
  for (const file of index.files) {
    const targets = /* @__PURE__ */ new Set();
    for (const spec of file.imports ?? []) {
      for (const target of resolveImportTargets(spec, file.path, fileSet, index.resolution)) {
        if (target !== file.path) targets.add(target);
      }
    }
    edges.set(file.path, targets);
  }
  return { nodes, edges };
}
function findCycles(index) {
  const { nodes, edges } = buildModuleGraph(index);
  const discovery = /* @__PURE__ */ new Map();
  const low = /* @__PURE__ */ new Map();
  const onStack = /* @__PURE__ */ new Set();
  const stack = [];
  const components = [];
  let counter = 0;
  const visit = (node) => {
    discovery.set(node, counter);
    low.set(node, counter);
    counter++;
    stack.push(node);
    onStack.add(node);
    for (const next of edges.get(node) ?? []) {
      if (!discovery.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), discovery.get(next)));
      }
    }
    if (low.get(node) === discovery.get(node)) {
      const component = [];
      for (; ; ) {
        const member = stack.pop();
        onStack.delete(member);
        component.push(member);
        if (member === node) break;
      }
      if (component.length > 1) components.push(component.sort());
    }
  };
  for (const node of nodes) {
    if (!discovery.has(node)) visit(node);
  }
  components.sort((a, b) => a[0].localeCompare(b[0]));
  return components;
}
var ENTRY_RE = /(^|\/)(index|main|cli|app|server|mod|lib|__init__)\.[A-Za-z0-9]+$|(^|\/)(bin|cmd|scripts)\/|\.config\.[A-Za-z0-9]+$/;
var TEST_RE = /(^|\/)(tests?|__tests__)(\/|$)|\.(?:spec|test)\.(?:[cm]?[jt]sx?|ets)$|(^|\/)(?:test_[^/]+\.py|[^/]+_test\.(?:py|go))$/;
function findOrphanModules(index) {
  const { nodes, edges } = buildModuleGraph(index);
  const incoming = /* @__PURE__ */ new Map();
  for (const targets of edges.values()) {
    for (const target of targets) incoming.set(target, (incoming.get(target) ?? 0) + 1);
  }
  const withSymbols = new Set(
    index.files.filter((file) => file.symbols.length > 0).map((file) => file.path)
  );
  return nodes.filter(
    (path15) => withSymbols.has(path15) && (incoming.get(path15) ?? 0) === 0 && (edges.get(path15)?.size ?? 0) === 0 && !ENTRY_RE.test(path15) && !TEST_RE.test(path15)
  );
}

// src/git-diff.ts
import { execFile } from "child_process";
import { readFile as readFile8 } from "fs/promises";
import path9 from "path";
var HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
var HEADER_PATH_PREFIX_RE = /^[ab]\//;
var MAX_BUFFER = 64 * 1024 * 1024;
function newDraft() {
  return {
    oldPath: null,
    newPath: null,
    gitOldPath: null,
    gitNewPath: null,
    sawOldHeader: false,
    sawNewHeader: false,
    renameFrom: null,
    renameTo: null,
    newFile: false,
    deletedFile: false,
    hunks: [],
    sawHunk: false
  };
}
function parseUnifiedDiff(text) {
  const changes = [];
  let draft = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      if (draft) changes.push(finalize(draft));
      draft = newDraft();
      const [rawOld, rawNew] = splitDiffGitPaths(line.slice("diff --git ".length));
      draft.gitOldPath = rawOld === null ? null : parseHeaderPath(rawOld);
      draft.gitNewPath = rawNew === null ? null : parseHeaderPath(rawNew);
      continue;
    }
    if (!draft) {
      if (!isFileLine(line)) continue;
      draft = newDraft();
    }
    if (line.startsWith("new file mode ")) {
      draft.newFile = true;
    } else if (line.startsWith("deleted file mode ")) {
      draft.deletedFile = true;
    } else if (line.startsWith("rename from ")) {
      draft.renameFrom = parseRawPath(line.slice("rename from ".length));
    } else if (line.startsWith("rename to ")) {
      draft.renameTo = parseRawPath(line.slice("rename to ".length));
    } else if (!draft.sawHunk && line.startsWith("--- ")) {
      draft.oldPath = parseHeaderPath(line.slice(4));
      draft.sawOldHeader = true;
    } else if (!draft.sawHunk && line.startsWith("+++ ")) {
      draft.newPath = parseHeaderPath(line.slice(4));
      draft.sawNewHeader = true;
    } else if (line.startsWith("@@ ")) {
      const hunk = parseHunk(line);
      if (hunk) {
        draft.hunks.push(hunk);
        draft.sawHunk = true;
      }
    }
  }
  if (draft) changes.push(finalize(draft));
  return changes;
}
function isFileLine(line) {
  return line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("@@ ") || line.startsWith("new file mode ") || line.startsWith("deleted file mode ") || line.startsWith("rename from ") || line.startsWith("rename to ");
}
function finalize(draft) {
  let oldPath = draft.renameFrom ?? (draft.sawOldHeader ? draft.oldPath : draft.gitOldPath);
  let newPath = draft.renameTo ?? (draft.sawNewHeader ? draft.newPath : draft.gitNewPath);
  if (draft.newFile) oldPath = null;
  if (draft.deletedFile) newPath = null;
  let status = "modified";
  if (draft.newFile || oldPath === null && newPath !== null && draft.renameFrom === null) {
    status = "added";
  } else if (draft.deletedFile || newPath === null && oldPath !== null && draft.renameTo === null) {
    status = "deleted";
  } else if (draft.renameFrom !== null || draft.renameTo !== null) {
    status = "renamed";
  }
  return { oldPath, newPath, status, hunks: draft.hunks };
}
function splitDiffGitPaths(rest) {
  const tokens = [];
  let index = 0;
  while (index < rest.length && tokens.length < 2) {
    while (index < rest.length && rest[index] === " ") index++;
    if (index >= rest.length) break;
    const start = index;
    if (rest[index] === '"') {
      index++;
      while (index < rest.length) {
        if (rest[index] === "\\") index += 2;
        else if (rest[index] === '"') {
          index++;
          break;
        } else index++;
      }
    } else {
      while (index < rest.length && rest[index] !== " ") index++;
    }
    tokens.push(rest.slice(start, index));
  }
  return [tokens[0] ?? null, tokens[1] ?? null];
}
function parseHunk(line) {
  const match = HUNK_RE.exec(line);
  if (!match) return null;
  const oldCount = match[2];
  const newCount = match[4];
  return {
    oldStart: Number(match[1]),
    oldLines: oldCount === void 0 ? 1 : Number(oldCount),
    newStart: Number(match[3]),
    newLines: newCount === void 0 ? 1 : Number(newCount)
  };
}
function parseHeaderPath(raw) {
  let value = raw;
  const tab = value.indexOf("	");
  if (tab >= 0) value = value.slice(0, tab);
  value = value.trim();
  if (value === "/dev/null") return null;
  if (value.startsWith('"')) value = unquoteGitPath(value);
  value = value.replace(HEADER_PATH_PREFIX_RE, "");
  return value.length > 0 ? value : null;
}
function parseRawPath(raw) {
  let value = raw.trim();
  if (value.startsWith('"')) value = unquoteGitPath(value);
  return value.length > 0 ? value : null;
}
function unquoteGitPath(value) {
  const inner = value.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== "\\") {
      bytes.push(...Buffer.from(ch, "utf8"));
      continue;
    }
    i++;
    const esc = inner[i];
    if (esc === void 0) break;
    if (esc >= "0" && esc <= "7") {
      let octal = esc;
      let next = inner[i + 1];
      while (octal.length < 3 && next !== void 0 && next >= "0" && next <= "7") {
        octal += next;
        i++;
        next = inner[i + 1];
      }
      bytes.push(parseInt(octal, 8));
      continue;
    }
    switch (esc) {
      case "n":
        bytes.push(10);
        break;
      case "t":
        bytes.push(9);
        break;
      case "r":
        bytes.push(13);
        break;
      case "f":
        bytes.push(12);
        break;
      case "v":
        bytes.push(11);
        break;
      case "b":
        bytes.push(8);
        break;
      case "a":
        bytes.push(7);
        break;
      case '"':
        bytes.push(34);
        break;
      case "\\":
        bytes.push(92);
        break;
      default:
        bytes.push(...Buffer.from(esc, "utf8"));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}
function requireSafeRef(ref, label) {
  if (ref.length === 0) throw new Error(`${label} must not be empty`);
  if (ref.startsWith("-")) throw new Error(`${label} must not start with '-': ${ref}`);
}
function runGit(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, encoding: "utf8", maxBuffer: MAX_BUFFER }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}
async function resolveGitRef(root, ref) {
  requireSafeRef(ref, "baseRef");
  const commit = (await runGit(["rev-parse", "--verify", `${ref}^{commit}`], root)).trim();
  if (!/^[a-f0-9]{40,64}$/i.test(commit)) throw new Error("invalid baseline commit");
  return commit;
}
async function readWorkingTreeDiff(root, baseRef) {
  requireSafeRef(baseRef, "baseRef");
  const tracked = await runGit(
    ["diff", "--no-ext-diff", "--find-renames", "--unified=0", baseRef, "--", "."],
    root
  );
  const untracked = await runGit(["ls-files", "--others", "--exclude-standard", "-z", "--"], root);
  const changes = parseUnifiedDiff(tracked);
  const untrackedFiles = [];
  for (const rawPath of untracked.split("\0")) {
    if (rawPath.length === 0) continue;
    const normalized = rawPath.replace(/\\/g, "/");
    if (normalized === ".dsh-code-index" || normalized.startsWith(".dsh-code-index/")) continue;
    try {
      const content = await readFile8(path9.resolve(root, normalized), "utf8");
      const lines = content.length === 0 ? 0 : content.split(/\r?\n/).length - (content.endsWith("\n") ? 1 : 0);
      untrackedFiles.push({ path: normalized, content, lines });
    } catch {
    }
  }
  const paired = /* @__PURE__ */ new Set();
  for (const change of changes) {
    if (change.status !== "deleted" || change.oldPath === null) continue;
    let oldContent;
    try {
      oldContent = await runGit(["show", `${baseRef}:${change.oldPath}`], root);
    } catch {
      continue;
    }
    const match = untrackedFiles.find((file) => !paired.has(file.path) && file.content === oldContent);
    if (!match) continue;
    change.newPath = match.path;
    change.status = "renamed";
    change.hunks = [];
    paired.add(match.path);
  }
  for (const file of untrackedFiles) {
    if (paired.has(file.path)) continue;
    changes.push({
      oldPath: null,
      newPath: file.path,
      status: "added",
      hunks: file.lines > 0 ? [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: file.lines }] : []
    });
  }
  return renderNormalizedDiff(changes);
}
function renderNormalizedDiff(changes) {
  return changes.map((change) => {
    const oldPath = change.oldPath ?? change.newPath;
    const newPath = change.newPath ?? change.oldPath;
    const lines = [`diff --git ${diffToken(`a/${oldPath}`)} ${diffToken(`b/${newPath}`)}`];
    if (change.status === "added") lines.push("new file mode 100644");
    if (change.status === "deleted") lines.push("deleted file mode 100644");
    if (change.status === "renamed") {
      lines.push("similarity index 100%", `rename from ${diffToken(change.oldPath)}`, `rename to ${diffToken(change.newPath)}`);
    } else {
      lines.push(`--- ${change.oldPath === null ? "/dev/null" : diffToken(`a/${change.oldPath}`)}`);
      lines.push(`+++ ${change.newPath === null ? "/dev/null" : diffToken(`b/${change.newPath}`)}`);
    }
    for (const hunk of change.hunks) {
      const oldCount = hunk.oldLines === 1 ? "" : `,${hunk.oldLines}`;
      const newCount = hunk.newLines === 1 ? "" : `,${hunk.newLines}`;
      lines.push(`@@ -${hunk.oldStart}${oldCount} +${hunk.newStart}${newCount} @@`);
    }
    return `${lines.join("\n")}
`;
  }).join("");
}
function diffToken(value) {
  return /[\s"]/.test(value) ? `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : value;
}
async function readGitFileAtRef(root, ref, repoRelativePath) {
  requireSafeRef(ref, "ref");
  try {
    return await runGit(["show", `${ref}:${repoRelativePath}`], root);
  } catch {
    return null;
  }
}

// src/change-context.ts
import path10 from "path";

// src/evidence-summary.ts
function summarizeEvidence(index, options) {
  const status = { parsed: 0, partial: 0, failed: 0, unknown: 0 };
  const diagnostics = [];
  for (const file of index.files) {
    const diagnostic = file.diagnostic;
    status[diagnostic?.status ?? "unknown"]++;
    if (diagnostic && diagnostic.status !== "parsed") diagnostics.push({
      file: file.path,
      status: diagnostic.status,
      ...diagnostic.issues[0] ? { line: diagnostic.issues[0].line } : {},
      ...diagnostic.reason ? { reason: diagnostic.reason } : {}
    });
  }
  diagnostics.sort((a, b) => a.file.localeCompare(b.file));
  const relationships = { exact: 0, "import-scoped": 0, "name-only": 0 };
  for (const resolution of options.resolutions) relationships[resolution]++;
  const gaps = [...options.gaps ?? []];
  if (status.partial || status.failed) gaps.push({ kind: "index-incomplete", code: "parse-diagnostics", source: "indexed-file.diagnostic" });
  if (status.unknown) gaps.push({ kind: "unavailable", code: "parse-status-unknown", source: "indexed-file.diagnostic" });
  const result = {
    scope: "indexed-static-only",
    basis: options.basis ?? "context-pack",
    index: {
      ...status,
      ...diagnostics.length ? { diagnostics: diagnostics.slice(0, 3) } : {},
      ...diagnostics.length > 3 ? { diagnosticsOmitted: diagnostics.length - 3 } : {}
    },
    relationships,
    tests: { candidates: new Set(options.testFiles).size, verification: "not-run" }
  };
  if (options.graph && options.seeds?.length) {
    const graph = options.graph;
    const seeds = [...new Map(options.seeds.map((seed) => [seed.id, seed])).values()];
    const zero = seeds.filter((seed) => !graph.incoming.get(seed.id)?.length).map((seed) => ({ file: seed.file, line: seed.line, name: seed.name }));
    result.callers = {
      checkedSymbols: seeds.length,
      zero: zero.slice(0, 3),
      ...zero.length > 3 ? { zeroOmitted: zero.length - 3 } : {}
    };
    const unresolved = [];
    for (const seed of seeds) {
      const edges = graph.outgoing.get(seed.id) ?? [];
      for (const call of index.files.find((file) => file.path === seed.file)?.calls ?? []) {
        if (call.fromId !== seed.id) continue;
        if (!edges.some((edge) => edge.callSite.file === seed.file && edge.callSite.line === call.line && edge.callSite.offset === call.offset && edge.name === call.name)) {
          unresolved.push({ file: seed.file, line: call.line, name: call.name });
        }
      }
    }
    if (unresolved.length) {
      result.unresolved = {
        count: unresolved.length,
        sites: unresolved.slice(0, 3),
        ...unresolved.length > 3 ? { sitesOmitted: unresolved.length - 3 } : {}
      };
      gaps.push({ kind: "not-found", code: "unresolved-call-targets", source: "indexed-call-sites" });
    }
    const seedFiles = new Set(seeds.map((seed) => seed.file));
    const ambiguousFiles = /* @__PURE__ */ new Set();
    for (const seed of seeds) {
      for (const edge of graph.incoming.get(seed.id) ?? []) {
        if (edge.ambiguousAlias) ambiguousFiles.add(edge.callSite.file);
      }
      for (const edge of graph.outgoing.get(seed.id) ?? []) {
        if (edge.ambiguousAlias) ambiguousFiles.add(edge.callSite.file);
      }
    }
    for (const hit of graph.ambiguousAliases ?? []) {
      if (seedFiles.has(hit.file)) ambiguousFiles.add(hit.file);
    }
    for (const file of [...ambiguousFiles].sort((a, b) => a.localeCompare(b))) {
      gaps.push({ kind: "ambiguous", code: "ambiguous-alias", source: "alias-resolution", file });
    }
  }
  if (gaps.length) result.gaps = [...new Map(gaps.map((gap) => [JSON.stringify(gap), gap])).values()];
  return result;
}
function renderEvidenceSummary(summary) {
  const i = summary.index;
  const r = summary.relationships;
  const lines = [
    `Evidence (indexed static scope; unscanned files not assessed):`,
    `Index: ${i.parsed} parsed, ${i.partial} partial, ${i.failed} failed, ${i.unknown} unknown.`,
    `Selected relationship items: exact ${r.exact}, import-scoped ${r["import-scoped"]}, name-only ${r["name-only"]}.`,
    `Tests: ${summary.tests.candidates} candidate(s), not run; not verified coverage.`
  ];
  for (const d of i.diagnostics ?? []) lines.push(`Parse: ${d.file}${d.line ? `:${d.line}` : ""} ${d.status}${d.reason ? ` (${d.reason})` : ""}.`);
  if (i.diagnosticsOmitted) lines.push(`More parse diagnostics: ${i.diagnosticsOmitted}; inspect code_index.`);
  if (summary.callers?.zero.length) lines.push(`0 callers for ${summary.callers.zero.map((s) => `${s.name} (${s.file}:${s.line})`).join(", ")}: none found in current index/static resolution; not proof of no callers.`);
  if (summary.callers?.zeroOmitted) lines.push(`0 callers for ${summary.callers.zeroOmitted} other checked declaration(s) in indexed static scope only; not proof of no callers. Locations omitted for budget.`);
  if (summary.unresolved) lines.push(`Unresolved call sites: ${summary.unresolved.count}; target unknown, external not established.`);
  if (summary.gaps?.length) lines.push(`Evidence gaps: ${[...new Set(summary.gaps.map((g) => `${g.kind}/${g.code}`))].join(", ")}.`);
  return lines.join("\n");
}
function compactEvidence(summary) {
  const { diagnostics, diagnosticsOmitted, ...counts } = summary.index;
  const omitted = (diagnostics?.length ?? 0) + (diagnosticsOmitted ?? 0);
  return {
    ...summary,
    index: { ...counts, ...omitted ? { diagnosticsOmitted: omitted } : {} },
    ...summary.callers ? { callers: {
      checkedSymbols: summary.callers.checkedSymbols,
      zero: [],
      ...summary.callers.zero.length || summary.callers.zeroOmitted ? { zeroOmitted: summary.callers.zero.length + (summary.callers.zeroOmitted ?? 0) } : {}
    } } : {},
    ...summary.unresolved ? { unresolved: { count: summary.unresolved.count, sites: [], sitesOmitted: summary.unresolved.count } } : {}
  };
}

// src/change-context.ts
var LABEL_STRENGTH = {
  exact: 3,
  "import-scoped": 2,
  "name-only": 1
};
var ENTRY_KINDS = /* @__PURE__ */ new Set(["function", "method", "class"]);
var ENTRY_FILE_RE = /(^|\/)(main|index|cli|server|app)\.[^./]+$/;
var TEST_RE2 = /(^|\/)(tests?|__tests__)(\/|$)|\.(?:spec|test)\.(?:[cm]?[jt]sx?|ets)$|(^|\/)(?:test_[^/]+\.py|[^/]+_test\.(?:py|go))$/;
function changeContextInputFromArgs(args, root) {
  const hasDiff = typeof args.diff === "string" && args.diff.trim().length > 0;
  const hasFiles = Array.isArray(args.files) && args.files.length > 0;
  const hasSymbols = Array.isArray(args.symbols) && args.symbols.length > 0;
  if ([hasDiff, hasFiles, hasSymbols].filter(Boolean).length > 1) {
    throw new Error("pass only one of diff, files, symbols");
  }
  const suppliedBaseRef = typeof args.baseRef === "string" && args.baseRef.length > 0 ? args.baseRef : void 0;
  if (hasDiff) {
    return suppliedBaseRef === void 0 ? { kind: "diff", root, text: args.diff } : { kind: "diff", root, text: args.diff, baseRef: suppliedBaseRef };
  }
  if (hasFiles) return { kind: "files", files: args.files.map(requireSafePath) };
  if (hasSymbols) return { kind: "symbols", symbolIds: [...args.symbols] };
  return { kind: "git", root, baseRef: suppliedBaseRef ?? "HEAD" };
}
function requireSafePath(raw) {
  const value = raw.replace(/\\/g, "/").trim();
  if (value.length === 0) throw new Error("file path must not be empty");
  if (value.startsWith("/") || /^[A-Za-z]:\//.test(value)) {
    throw new Error(`absolute file path not allowed: ${raw}`);
  }
  if (/(^|\/)\.\.(\/|$)/.test(value)) throw new Error(`path must stay inside the repo: ${raw}`);
  return value.replace(/^\.\//, "");
}
function clamp(value, lo, hi, fallback) {
  if (value === void 0 || !Number.isFinite(value)) return fallback;
  return Math.min(hi, Math.max(lo, Math.floor(value)));
}
function weakest(labels) {
  let out = "exact";
  for (const label of labels) {
    if (LABEL_STRENGTH[label] < LABEL_STRENGTH[out]) out = label;
  }
  return out;
}
function symbolLabel(symbol) {
  return `${symbol.kind} ${symbol.signature || symbol.name}`;
}
async function buildChangeContext(index, input, options = {}) {
  const maxDepth = clamp(options.maxDepth, 1, 6, 3);
  const maxImpact = clamp(options.maxImpact, 1, 200, 40);
  const maxPaths = clamp(options.maxPaths, 1, 50, 10);
  const maxTests = clamp(options.maxTests, 1, 100, 20);
  const graph = graphForQuery(index);
  const moduleGraph = buildModuleGraph(index);
  const filesByPath = new Map(index.files.map((file) => [file.path, file]));
  const fileSet = new Set(filesByPath.keys());
  const incomingCount = /* @__PURE__ */ new Map();
  for (const [id, edges] of graph.incoming) incomingCount.set(id, edges.length);
  const warnings = indexIntegrityWarnings(index);
  const changedByKey = /* @__PURE__ */ new Map();
  const unmapped = [];
  const changedFiles = /* @__PURE__ */ new Set();
  const commandRoot = input.kind === "git" || input.kind === "diff" ? input.root : index.root;
  if (path10.resolve(commandRoot) !== path10.resolve(index.root)) {
    warnings.push(
      `command root ${path10.resolve(commandRoot)} differs from indexed root ${index.root}; using the cached index`
    );
  }
  const addChanged = (symbol, change, side, focusLine) => {
    const key = `${side}:${symbol.id}`;
    if (!changedByKey.has(key)) changedByKey.set(key, {
      symbol,
      change,
      side,
      resolution: "exact",
      ...focusLine === void 0 ? {} : { focusLine }
    });
  };
  const addUnmapped = (file, side, ranges, reason) => {
    if (ranges.length > 0) unmapped.push({ file, side, ranges, reason });
  };
  let baseRef;
  if (input.kind === "files") {
    for (const filePath of input.files) {
      const file = filesByPath.get(filePath);
      if (!file) {
        warnings.push(`file not in index: ${filePath}`);
        continue;
      }
      changedFiles.add(file.path);
      for (const symbol of file.symbols) addChanged(symbol, "modified", "current");
      if (file.symbols.length === 0) warnings.push(`no indexed symbols in changed file: ${filePath}`);
    }
  } else if (input.kind === "symbols") {
    for (const id of input.symbolIds) {
      const symbol = graph.symbolsById.get(id);
      if (!symbol) {
        warnings.push(`symbol not in index: ${id}`);
        continue;
      }
      changedFiles.add(symbol.file);
      addChanged(symbol, "modified", "current");
    }
  } else {
    let text;
    if (input.kind === "git") {
      baseRef = await resolveGitRef(input.root, input.baseRef);
      text = await readWorkingTreeDiff(input.root, baseRef);
    } else {
      text = input.text;
      if (input.baseRef !== void 0) {
        try {
          baseRef = await resolveGitRef(input.root, input.baseRef);
        } catch {
          warnings.push(`baseline unavailable: ${input.baseRef}`);
        }
      }
    }
    const changes = parseUnifiedDiff(text).map((change) => ({
      ...change,
      oldPath: change.oldPath === null ? null : requireSafePath(change.oldPath),
      newPath: change.newPath === null ? null : requireSafePath(change.newPath)
    }));
    if (changes.length === 0) warnings.push("no changes found in the diff");
    const baseSymbolsCache = /* @__PURE__ */ new Map();
    const readBaseSymbols = (filePath) => {
      const cached = baseSymbolsCache.get(filePath);
      if (cached) return cached;
      const pending = (async () => {
        if (baseRef === void 0) return null;
        const content = await readGitFileAtRef(commandRoot, baseRef, filePath);
        if (content === null) return null;
        const lang = languageForFile(filePath);
        if (!lang) return null;
        const extracted = await extractAll(content, lang, filePath);
        if (extracted.diagnostic.status !== "parsed") warnings.push(`base ${filePath.slice(0, 100)}: ${extracted.diagnostic.status} parse; change mapping incomplete`);
        return extracted.symbols;
      })();
      baseSymbolsCache.set(filePath, pending);
      return pending;
    };
    const symbolsByPath = new Map(index.files.map((file) => [file.path, file.symbols]));
    await mapDiffChanges(
      changes,
      symbolsByPath,
      addChanged,
      addUnmapped,
      changedFiles,
      readBaseSymbols,
      warnings
    );
  }
  const changedSymbols = [...changedByKey.values()].sort(compareChanged);
  const callerById = /* @__PURE__ */ new Map();
  for (const changed of changedSymbols) {
    for (const edge of graph.incoming.get(changed.symbol.id) ?? []) {
      if (edge.sourceId === null) continue;
      const caller = graph.symbolsById.get(edge.sourceId);
      if (!caller) continue;
      const row = {
        symbol: caller,
        depth: 1,
        via: hopOf(edge),
        resolution: edge.resolution
      };
      const existing = callerById.get(caller.id);
      if (!existing || LABEL_STRENGTH[row.resolution] > LABEL_STRENGTH[existing.resolution]) {
        callerById.set(caller.id, row);
      }
    }
  }
  const allCallers = [...callerById.values()].sort(compareBySymbol);
  const changedIds = new Set(changedSymbols.map((changed) => changed.symbol.id));
  const impactById = /* @__PURE__ */ new Map();
  {
    const depthById = /* @__PURE__ */ new Map();
    const strengthById = /* @__PURE__ */ new Map();
    for (const id of changedIds) {
      depthById.set(id, 0);
      strengthById.set(id, "exact");
    }
    let frontier = [...changedIds];
    for (let depth = 0; depth < maxDepth; depth++) {
      const next = [];
      for (const id of frontier) {
        const pathStrength = strengthById.get(id) ?? "exact";
        for (const edge of graph.incoming.get(id) ?? []) {
          if (edge.sourceId === null || changedIds.has(edge.sourceId)) continue;
          const caller = graph.symbolsById.get(edge.sourceId);
          if (!caller) continue;
          const cumulative = weakest([pathStrength, edge.resolution]);
          const row = {
            symbol: caller,
            depth: depth + 1,
            via: hopOf(edge),
            resolution: cumulative
          };
          const seen = depthById.get(edge.sourceId);
          if (seen === void 0) {
            depthById.set(edge.sourceId, depth + 1);
            strengthById.set(edge.sourceId, cumulative);
            next.push(edge.sourceId);
            if (depth + 1 >= 2) impactById.set(edge.sourceId, row);
          } else if (seen === depth + 1) {
            const previous = strengthById.get(edge.sourceId) ?? "exact";
            if (LABEL_STRENGTH[cumulative] > LABEL_STRENGTH[previous]) {
              strengthById.set(edge.sourceId, cumulative);
              if (depth + 1 >= 2) impactById.set(edge.sourceId, row);
            }
          }
        }
      }
      frontier = next;
    }
  }
  const focusFiles = new Set(options.focusFiles ?? []);
  const focusIds = /* @__PURE__ */ new Set();
  if (focusFiles.size) {
    const impactAncestors = new Map([...allCallers, ...impactById.values()].map((row) => [row.symbol.id, row]));
    for (const row of impactById.values()) if (focusFiles.has(row.symbol.file)) {
      let cursor = row;
      for (let depth = 0; cursor && depth < maxDepth; depth++) {
        focusIds.add(cursor.symbol.id);
        cursor = impactAncestors.get(cursor.via.toId);
      }
    }
  }
  const allImpact = [...impactById.values()].sort((a, b) => Number(focusIds.has(b.symbol.id)) - Number(focusIds.has(a.symbol.id)) || compareByDepthThenSymbol(a, b));
  const allPaths = [];
  const pathKey = /* @__PURE__ */ new Set();
  for (const changed of changedSymbols) {
    for (const found of pathsToEntryPoints(changed.symbol, graph, incomingCount, maxDepth)) {
      const key = `${found.entry.id}\0${found.changed.id}`;
      if (pathKey.has(key)) continue;
      pathKey.add(key);
      allPaths.push(found);
    }
  }
  allPaths.sort(comparePaths);
  const importDependents = collectImportDependents(index, moduleGraph, fileSet, changedFiles);
  const allTests = collectAffectedTests(
    index,
    moduleGraph,
    changedFiles,
    changedSymbols,
    [...allCallers, ...allImpact],
    importDependents
  );
  const truncated = {
    callers: allCallers.length > maxImpact,
    dependents: importDependents.length > maxImpact,
    paths: allPaths.length > maxPaths,
    impact: allImpact.length > maxImpact,
    tests: allTests.length > maxTests
  };
  const result = {
    root: index.root,
    source: input.kind,
    ...baseRef !== void 0 ? { baseRef } : {},
    changed: changedSymbols,
    unmapped: unmapped.sort(compareUnmapped),
    directCallers: allCallers.slice(0, maxImpact),
    importDependents: importDependents.slice(0, maxImpact),
    paths: allPaths.slice(0, maxPaths),
    impact: allImpact.slice(0, maxImpact),
    tests: allTests.slice(0, maxTests),
    warnings,
    truncated
  };
  const gaps = [];
  if (!changedSymbols.length) gaps.push({ kind: "not-found", code: "no-changed-symbols", source: "diff-or-selection" });
  if (!allTests.length) gaps.push({ kind: "not-found", code: "no-test-candidates", source: "indexed-test-discovery" });
  if (Object.values(truncated).some(Boolean)) gaps.push({ kind: "selection-limit", code: "analysis-row-cap", source: "change-analysis" });
  for (const entry of result.unmapped.slice(0, 3)) gaps.push({
    kind: entry.reason === "base-content-unavailable" ? "unavailable" : "not-found",
    code: entry.reason,
    source: entry.reason === "base-content-unavailable" ? "baseline-content" : "diff-symbol-mapping",
    file: entry.file,
    side: entry.side
  });
  const ambiguousFiles = /* @__PURE__ */ new Set();
  for (const row of [...result.directCallers, ...result.impact]) {
    if (row.via.ambiguousAlias) ambiguousFiles.add(row.via.callSite.file);
  }
  for (const pathRow of result.paths) {
    for (const hop of pathRow.hops) {
      if (hop.ambiguousAlias) ambiguousFiles.add(hop.callSite.file);
    }
  }
  for (const dependent of result.importDependents) {
    if (dependent.ambiguousAlias) ambiguousFiles.add(dependent.file);
  }
  const relevantFiles = /* @__PURE__ */ new Set([
    ...changedFiles,
    ...result.directCallers.map((r) => r.symbol.file),
    ...result.importDependents.map((d) => d.file),
    ...result.tests.map((t) => t.file)
  ]);
  for (const hit of graph.ambiguousAliases) {
    if (relevantFiles.has(hit.file) || hit.candidates.some((c) => changedFiles.has(c))) {
      ambiguousFiles.add(hit.file);
    }
  }
  for (const file of [...ambiguousFiles].sort((a, b) => a.localeCompare(b))) {
    gaps.push({ kind: "ambiguous", code: "ambiguous-alias", source: "alias-resolution", file });
  }
  result.evidence = summarizeEvidence(index, {
    graph,
    basis: "change-analysis",
    seeds: changedSymbols.filter((row) => row.side === "current").map((row) => row.symbol),
    resolutions: [...result.directCallers, ...result.impact, ...result.importDependents, ...result.paths].map((row) => row.resolution),
    testFiles: result.tests.map((row) => row.file),
    gaps
  });
  return result;
}
function hopOf(edge) {
  return {
    fromId: edge.sourceId,
    toId: edge.targetId,
    callSite: { ...edge.callSite },
    resolution: edge.resolution,
    reason: edge.provenance,
    ...edge.via ? { via: edge.via } : {},
    ...edge.ambiguousAlias ? { ambiguousAlias: true } : {}
  };
}
async function mapDiffChanges(changes, symbolsByPath, addChanged, addUnmapped, changedFiles, readBaseSymbols, warnings) {
  for (const change of changes) {
    const { oldPath, newPath, hunks } = change;
    if (newPath) changedFiles.add(newPath);
    if (oldPath) changedFiles.add(oldPath);
    const identity = (symbol) => JSON.stringify([
      symbol.kind,
      symbol.name,
      symbol.scope.map((owner) => [owner.kind, owner.name])
    ]);
    const oldSymbols = oldPath === null ? [] : await readBaseSymbols(oldPath);
    const count = (symbols, symbol) => symbols.filter((candidate) => identity(candidate) === identity(symbol)).length;
    const currentSymbols = newPath !== null && change.status !== "deleted" ? symbolsByPath.get(newPath) : void 0;
    if (newPath !== null && change.status !== "deleted") {
      const currentRanges = hunks.filter((hunk) => hunk.newLines > 0).map((hunk) => ({
        startLine: hunk.newStart,
        endLine: hunk.newStart + Math.max(hunk.newLines, 1) - 1
      }));
      if (currentRanges.length > 0 && currentSymbols) {
        for (const range of currentRanges) {
          for (const symbol of currentSymbols) {
            if (!intersects(symbol, range)) continue;
            let classification = "unclassified";
            if (change.status === "added") classification = "added";
            else if (oldSymbols !== null && count(currentSymbols, symbol) === 1) {
              const matches = count(oldSymbols, symbol);
              classification = matches === 0 ? "added" : matches === 1 ? "modified" : "unclassified";
            }
            addChanged(symbol, classification, "current", Math.max(symbol.line, range.startLine));
          }
        }
        const missed = currentRanges.filter(
          (range) => !currentSymbols.some((symbol) => intersects(symbol, range))
        );
        addUnmapped(newPath, "current", missed, "outside-symbol");
      } else if (currentRanges.length > 0) {
        addUnmapped(newPath, "current", currentRanges, "outside-symbol");
      }
      if (change.status === "renamed" && hunks.length === 0) {
        for (const symbol of currentSymbols ?? []) addChanged(symbol, "renamed", "current");
        if (oldPath !== null) {
          const oldSymbols2 = await readBaseSymbols(oldPath);
          if (oldSymbols2 === null) {
            warnings.push(`rename baseline unavailable: ${oldPath}`);
          } else {
            for (const symbol of oldSymbols2) addChanged(symbol, "renamed", "base");
          }
        }
      }
    }
    const deletionHunks = hunks.filter((hunk) => hunk.oldLines > 0);
    if (deletionHunks.length > 0 && oldPath !== null) {
      const oldRanges = deletionHunks.map((hunk) => ({
        startLine: hunk.oldStart,
        endLine: hunk.oldStart + Math.max(hunk.oldLines, 1) - 1
      }));
      if (oldSymbols === null) {
        addUnmapped(oldPath, "base", oldRanges, "base-content-unavailable");
      } else {
        for (const range of oldRanges) {
          for (const symbol of oldSymbols) {
            if (!intersects(symbol, range)) continue;
            const matches = count(currentSymbols ?? [], symbol);
            if (change.status === "deleted" || matches === 0 && count(oldSymbols, symbol) === 1) {
              addChanged(symbol, "deleted", "base", Math.max(symbol.line, range.startLine));
            } else if (matches > 1 || count(oldSymbols, symbol) > 1) {
              addChanged(symbol, "unclassified", "base");
            } else if (hunks.some((hunk) => hunk.newLines === 0 && intersects(symbol, {
              startLine: hunk.oldStart,
              endLine: hunk.oldStart + hunk.oldLines - 1
            }))) addChanged(symbol, "modified", "base");
          }
        }
        const missed = oldRanges.filter(
          (range) => !oldSymbols.some((symbol) => intersects(symbol, range))
        );
        addUnmapped(oldPath, "base", missed, "outside-symbol");
      }
    }
    if (change.status === "renamed" && hunks.length === 0) {
      warnings.push(`renamed with no content change: ${oldPath} -> ${newPath}`);
    }
  }
}
function intersects(symbol, range) {
  return symbol.line <= range.endLine && symbol.endLine >= range.startLine;
}
function pathsToEntryPoints(changed, graph, incomingCount, maxDepth) {
  const isEntry = (symbol) => {
    if (ENTRY_FILE_RE.test(symbol.file)) return true;
    if (!symbol.exported) return false;
    if (symbol.kind === "variable") {
      return symbol.scope.length === 0 || (incomingCount.get(symbol.id) ?? 0) === 0;
    }
    if (ENTRY_KINDS.has(symbol.kind)) return true;
    return (incomingCount.get(symbol.id) ?? 0) === 0;
  };
  const found = [];
  const depthById = /* @__PURE__ */ new Map([[changed.id, 0]]);
  const strengthById = /* @__PURE__ */ new Map([[changed.id, "exact"]]);
  const nextEdge = /* @__PURE__ */ new Map();
  const entryIds = /* @__PURE__ */ new Set();
  const queue = [changed.id];
  while (queue.length > 0) {
    const node = queue.shift();
    const nodeDepth = depthById.get(node) ?? 0;
    if (nodeDepth >= maxDepth) continue;
    const nodeStrength = strengthById.get(node) ?? "exact";
    for (const edge of graph.incoming.get(node) ?? []) {
      if (edge.sourceId === null) continue;
      const candidateDepth = nodeDepth + 1;
      const cumulative = weakest([nodeStrength, edge.resolution]);
      const existingDepth = depthById.get(edge.sourceId);
      if (existingDepth === void 0) {
        depthById.set(edge.sourceId, candidateDepth);
        strengthById.set(edge.sourceId, cumulative);
        nextEdge.set(edge.sourceId, hopOf(edge));
        queue.push(edge.sourceId);
      } else if (existingDepth === candidateDepth) {
        const existingStrength = strengthById.get(edge.sourceId) ?? "exact";
        if (LABEL_STRENGTH[cumulative] > LABEL_STRENGTH[existingStrength]) {
          strengthById.set(edge.sourceId, cumulative);
          nextEdge.set(edge.sourceId, hopOf(edge));
          queue.push(edge.sourceId);
        }
      }
      const entry = graph.symbolsById.get(edge.sourceId);
      if (entry && isEntry(entry)) entryIds.add(edge.sourceId);
    }
  }
  for (const entryId of entryIds) {
    const entry = graph.symbolsById.get(entryId);
    if (!entry) continue;
    const hops = [];
    let cursor = entryId;
    const guard = /* @__PURE__ */ new Set();
    while (cursor !== changed.id && !guard.has(cursor)) {
      guard.add(cursor);
      const hop = nextEdge.get(cursor);
      if (!hop) break;
      hops.push(hop);
      cursor = hop.toId;
    }
    if (cursor === changed.id && hops.length > 0) {
      found.push({
        entry,
        changed,
        hops,
        resolution: weakest(hops.map((hop) => hop.resolution))
      });
    }
  }
  return found;
}
function collectImportDependents(index, moduleGraph, fileSet, changedFiles) {
  const filesByPath = new Map(index.files.map((file) => [file.path, file]));
  const reverse = /* @__PURE__ */ new Map();
  for (const [from, targets] of moduleGraph.edges) {
    for (const target of targets) {
      const importers = reverse.get(target) ?? /* @__PURE__ */ new Set();
      importers.add(from);
      reverse.set(target, importers);
    }
  }
  const augmented = /* @__PURE__ */ new Set([...fileSet, ...changedFiles]);
  const reverseReexports = /* @__PURE__ */ new Map();
  for (const file of index.files) {
    for (const info of file.importDetails ?? []) {
      if (info.kind !== "reexport") continue;
      const resolved = resolveImportDetailed(info.specifier, file.path, augmented, index.resolution);
      const targets = resolved.targets ?? (resolved.target ? [resolved.target] : []);
      if (targets.length === 0) continue;
      const aliasVia = resolved.via && resolved.via !== "relative" && resolved.via !== "suffix-fallback" ? resolved.via : void 0;
      const wildcard = info.bindings.length === 0 || info.bindings.some((b) => b.kind === "glob");
      const exportedBindings = wildcard ? "*" : info.bindings.filter((b) => b.imported && b.imported !== "*").map((b) => ({ imported: b.imported, local: b.local }));
      for (const target of targets) {
        const list = reverseReexports.get(target) ?? [];
        list.push({
          barrelFile: file.path,
          exportedBindings,
          aliasVia,
          ambiguousAlias: Boolean(resolved.ambiguous)
        });
        reverseReexports.set(target, list);
      }
    }
  }
  let reverseImports = null;
  const reverseImportIndex = () => {
    if (reverseImports) return reverseImports;
    const map = /* @__PURE__ */ new Map();
    for (const file of index.files) {
      for (const info of file.importDetails ?? []) {
        for (const target of resolveImportTargets(info.specifier, file.path, augmented, index.resolution)) {
          const importers = map.get(target) ?? /* @__PURE__ */ new Set();
          importers.add(file.path);
          map.set(target, importers);
        }
      }
    }
    reverseImports = map;
    return map;
  };
  const dependents = [];
  const seen = /* @__PURE__ */ new Set();
  for (const changedFile of [...changedFiles].sort((a, b) => a.localeCompare(b))) {
    const importers = new Set(reverse.get(changedFile) ?? []);
    let resolutionSet = fileSet;
    if (!fileSet.has(changedFile)) {
      resolutionSet = augmented;
      for (const importerPath of reverseImportIndex().get(changedFile) ?? []) {
        importers.add(importerPath);
      }
    }
    for (const importerPath of [...importers].sort((a, b) => a.localeCompare(b))) {
      const importer = filesByPath.get(importerPath);
      if (!importer) continue;
      const match = specifierMatchFor(importer, changedFile, resolutionSet, index.resolution);
      if (match === null) continue;
      const key = `${importerPath}\0${changedFile}\0${match.specifier}`;
      if (seen.has(key)) continue;
      seen.add(key);
      dependents.push({
        file: importerPath,
        changedFile,
        specifier: match.specifier,
        resolution: "import-scoped",
        ...match.via ? { via: match.via } : {},
        ...match.ambiguousAlias ? { ambiguousAlias: true } : {}
      });
    }
    const barrelReach = /* @__PURE__ */ new Map();
    const queue = [];
    const initialExposed = (bindings) => bindings === "*" ? "*" : new Set(bindings.map((b) => b.local));
    const propagateExposed = (inner, outer) => {
      if (outer === "*") return inner === "*" ? "*" : new Set(inner);
      const out = /* @__PURE__ */ new Set();
      for (const b of outer) {
        if (inner === "*" || inner.has(b.imported)) out.add(b.local);
      }
      return out;
    };
    for (const edge of reverseReexports.get(changedFile) ?? []) {
      if (edge.barrelFile === changedFile) continue;
      const exposed = initialExposed(edge.exportedBindings);
      if (exposed !== "*" && exposed.size === 0) continue;
      queue.push({
        file: edge.barrelFile,
        depth: 1,
        exportedNames: exposed,
        aliasVia: edge.aliasVia,
        ambiguousAlias: edge.ambiguousAlias
      });
    }
    const visitedBarrels = /* @__PURE__ */ new Set([changedFile]);
    while (queue.length > 0) {
      const current = queue.shift();
      const prev = barrelReach.get(current.file);
      if (prev && prev.depth <= current.depth) {
        if (prev.exportedNames !== "*") {
          if (current.exportedNames === "*") prev.exportedNames = "*";
          else for (const name2 of current.exportedNames) prev.exportedNames.add(name2);
        }
        continue;
      }
      barrelReach.set(current.file, {
        depth: current.depth,
        exportedNames: current.exportedNames === "*" ? "*" : new Set(current.exportedNames),
        aliasVia: current.aliasVia,
        ambiguousAlias: current.ambiguousAlias
      });
      if (current.depth >= MAX_REEXPORT_DEPTH || visitedBarrels.has(current.file)) continue;
      visitedBarrels.add(current.file);
      for (const nextEdge of reverseReexports.get(current.file) ?? []) {
        if (nextEdge.barrelFile === changedFile || visitedBarrels.has(nextEdge.barrelFile)) continue;
        const nextExposed = propagateExposed(current.exportedNames, nextEdge.exportedBindings);
        if (nextExposed !== "*" && nextExposed.size === 0) continue;
        queue.push({
          file: nextEdge.barrelFile,
          depth: current.depth + 1,
          exportedNames: nextExposed,
          aliasVia: nextEdge.aliasVia ?? current.aliasVia,
          ambiguousAlias: current.ambiguousAlias || nextEdge.ambiguousAlias
        });
      }
    }
    for (const [barrelFile, exposure] of barrelReach) {
      const barrelImporters = new Set(reverse.get(barrelFile) ?? []);
      for (const importerPath of [...barrelImporters].sort((a, b) => a.localeCompare(b))) {
        if (importerPath === changedFile) continue;
        const importer = filesByPath.get(importerPath);
        if (!importer) continue;
        for (const info of importer.importDetails ?? []) {
          if (info.kind === "reexport") continue;
          const resolved = resolveImportDetailed(
            info.specifier,
            importer.path,
            resolutionSet,
            index.resolution
          );
          const targets = resolved.targets ?? (resolved.target ? [resolved.target] : []);
          if (!targets.includes(barrelFile)) continue;
          const overlaps = exposure.exportedNames === "*" || info.bindings.length === 0 || info.bindings.some(
            (b) => b.kind === "namespace" || b.kind === "glob" || b.kind === "default" || b.imported !== null && exposure.exportedNames !== "*" && exposure.exportedNames.has(b.imported)
          );
          if (!overlaps) continue;
          const importerAlias = resolved.via && resolved.via !== "relative" && resolved.via !== "suffix-fallback" ? resolved.via : void 0;
          const via = formatResolutionVia(importerAlias ?? exposure.aliasVia, exposure.depth);
          const key = `${importerPath}\0${changedFile}\0${info.specifier}`;
          if (seen.has(key)) continue;
          seen.add(key);
          dependents.push({
            file: importerPath,
            changedFile,
            specifier: info.specifier,
            resolution: "import-scoped",
            ...via ? { via } : {},
            ...exposure.ambiguousAlias || resolved.ambiguous ? { ambiguousAlias: true } : {}
          });
        }
      }
    }
  }
  return dependents.sort(
    (a, b) => a.file.localeCompare(b.file) || a.changedFile.localeCompare(b.changedFile) || a.specifier.localeCompare(b.specifier)
  );
}
function specifierMatchFor(file, target, fileSet, resolution) {
  for (const info of file.importDetails ?? []) {
    if (info.kind === "reexport") continue;
    const detailed = resolveImportDetailed(info.specifier, file.path, fileSet, resolution);
    const targets = detailed.targets ?? (detailed.target ? [detailed.target] : []);
    if (targets.includes(target)) {
      const via = formatResolutionVia(detailed.via, 0);
      return {
        specifier: info.specifier,
        ...via ? { via } : {},
        ...detailed.ambiguous ? { ambiguousAlias: true } : {}
      };
    }
  }
  for (const spec of file.imports ?? []) {
    const detailed = resolveImportDetailed(spec, file.path, fileSet, resolution);
    const targets = detailed.targets ?? (detailed.target ? [detailed.target] : []);
    if (targets.includes(target)) {
      const via = formatResolutionVia(detailed.via, 0);
      return {
        specifier: spec,
        ...via ? { via } : {},
        ...detailed.ambiguous ? { ambiguousAlias: true } : {}
      };
    }
  }
  return null;
}
var TEST_RANK = {
  "changed-test": 0,
  "imports-changed-file": 1,
  "imports-impact-file": 2,
  "references-symbol-name": 3,
  "path-convention": 4
};
function collectSeedTests(index, seeds) {
  const moduleGraph = buildModuleGraph(index);
  const changedFiles = new Set(seeds.map((seed) => seed.file));
  const fileSet = new Set(index.files.map((file) => file.path));
  const importDependents = collectImportDependents(index, moduleGraph, fileSet, changedFiles);
  return collectAffectedTests(
    index,
    moduleGraph,
    changedFiles,
    seeds.map((symbol) => ({ symbol, side: "current", change: "unclassified", resolution: "exact" })),
    [],
    importDependents
  );
}
function collectAffectedTests(index, moduleGraph, changedFiles, changedSymbols, impactRows, importDependents = []) {
  const changedNames = new Set(changedSymbols.map((changed) => changed.symbol.name));
  const impactFileDepth = /* @__PURE__ */ new Map();
  for (const row of impactRows) {
    const previous = impactFileDepth.get(row.symbol.file);
    if (previous === void 0 || row.depth < previous) {
      impactFileDepth.set(row.symbol.file, row.depth);
    }
  }
  const dependentTestFiles = new Set(importDependents.map((dep) => dep.file));
  const changedStems = new Set([...changedFiles].map(pathStem));
  const tests = [];
  for (const file of index.files) {
    if (!TEST_RE2.test(file.path)) continue;
    const imports = moduleGraph.edges.get(file.path) ?? /* @__PURE__ */ new Set();
    if (changedFiles.has(file.path)) {
      tests.push({ file: file.path, resolution: "exact", reason: "changed-test", distance: 0 });
      continue;
    }
    const changedImport = [...imports].find(
      (target) => changedFiles.has(target) && target !== file.path
    );
    if (changedImport !== void 0 || dependentTestFiles.has(file.path)) {
      tests.push({
        file: file.path,
        resolution: "import-scoped",
        reason: "imports-changed-file",
        distance: 1
      });
      continue;
    }
    const impactImports = [...imports].filter((target) => impactFileDepth.has(target)).sort((a, b) => (impactFileDepth.get(a) ?? 0) - (impactFileDepth.get(b) ?? 0));
    if (impactImports.length > 0) {
      tests.push({
        file: file.path,
        resolution: "import-scoped",
        reason: "imports-impact-file",
        distance: impactFileDepth.get(impactImports[0]) ?? 2
      });
      continue;
    }
    if ((file.calls ?? []).some((call) => changedNames.has(call.name))) {
      tests.push({
        file: file.path,
        resolution: "name-only",
        reason: "references-symbol-name",
        distance: 1
      });
      continue;
    }
    if (changedStems.has(pathStem(file.path))) {
      tests.push({ file: file.path, resolution: "name-only", reason: "path-convention" });
    }
  }
  return tests.sort(
    (a, b) => TEST_RANK[a.reason] - TEST_RANK[b.reason] || (a.distance ?? Number.MAX_SAFE_INTEGER) - (b.distance ?? Number.MAX_SAFE_INTEGER) || a.file.localeCompare(b.file)
  );
}
function pathStem(filePath) {
  const base = filePath.split("/").pop() ?? filePath;
  return base.replace(/\.[A-Za-z0-9]+$/, "").replace(/\.(?:test|spec)$/, "").replace(/^test_/, "").replace(/_test$/, "");
}
function compareChanged(a, b) {
  return a.side.localeCompare(b.side) || a.symbol.file.localeCompare(b.symbol.file) || a.symbol.line - b.symbol.line || a.symbol.id.localeCompare(b.symbol.id);
}
function compareBySymbol(a, b) {
  return a.symbol.file.localeCompare(b.symbol.file) || a.symbol.line - b.symbol.line || a.symbol.id.localeCompare(b.symbol.id);
}
function compareByDepthThenSymbol(a, b) {
  return a.depth - b.depth || LABEL_STRENGTH[b.resolution] - LABEL_STRENGTH[a.resolution] || compareBySymbol(a, b);
}
function comparePaths(a, b) {
  return a.entry.file.localeCompare(b.entry.file) || a.entry.line - b.entry.line || a.changed.file.localeCompare(b.changed.file) || a.changed.line - b.changed.line || a.entry.id.localeCompare(b.entry.id);
}
function compareUnmapped(a, b) {
  return a.file.localeCompare(b.file) || a.side.localeCompare(b.side);
}
function renderChangeContext(result, maxChars = 12e3) {
  const sections = [
    {
      title: "CHANGED",
      rows: result.changed.map(
        (changed) => `${changed.change} ${changed.side === "base" ? "base " : ""}${symbolLabel(changed.symbol)} ${changed.symbol.file}:${changed.symbol.line} [${changed.resolution}]`
      )
    },
    {
      title: "DIRECT CALLERS",
      rows: result.directCallers.map(
        (row) => `${symbolLabel(row.symbol)} ${row.symbol.file}:${row.symbol.line} (called at ${row.via.callSite.file}:${row.via.callSite.line}) [${row.resolution}${row.via.via ? `; via: ${row.via.via}` : ""}]`
      )
    },
    {
      title: "IMPORT DEPENDENTS",
      rows: result.importDependents.map(
        (dependent) => `${dependent.file} imports ${dependent.changedFile} ('${dependent.specifier}') [${dependent.resolution}${dependent.via ? `; via: ${dependent.via}` : ""}]`
      )
    },
    {
      title: "SHORTEST PATHS TO ENTRY POINTS",
      rows: result.paths.map(
        (symbolPath) => `${symbolPath.entry.file}:${symbolPath.entry.line} ${symbolLabel(symbolPath.entry)} \u2192 ${symbolPath.changed.file}:${symbolPath.changed.line} ${symbolLabel(symbolPath.changed)} (${symbolPath.hops.length} hop(s)) [${symbolPath.resolution}]`
      )
    },
    {
      title: "TRANSITIVE IMPACT",
      rows: result.impact.map(
        (row) => `depth ${row.depth}: ${symbolLabel(row.symbol)} ${row.symbol.file}:${row.symbol.line} (reached via ${row.via.callSite.file}:${row.via.callSite.line}) [${row.resolution}${row.via.via ? `; via: ${row.via.via}` : ""}]`
      )
    },
    {
      title: "LIKELY AFFECTED TESTS",
      rows: result.tests.map(
        (test) => `${test.file} (candidate; not run; coverage unverified; ${test.reason}${test.distance !== void 0 ? `, distance ${test.distance}` : ""}) [${test.resolution}]`
      )
    },
    {
      title: "UNMAPPED",
      rows: result.unmapped.map(
        (entry) => `${entry.file} ${entry.side} lines ${entry.ranges.map((range) => `${range.startLine}-${range.endLine}`).join(", ")} (${entry.reason})`
      )
    }
  ];
  const summary = `change context \u2014 source: ${result.source}${result.baseRef !== void 0 ? ` (base ${result.baseRef})` : ""}: ${result.changed.length} changed symbol(s)`;
  const warningLines = result.warnings.map((warning) => `- ${warning}`);
  let evidenceText = result.evidence ? renderEvidenceSummary(result.evidence) : "";
  const render = (kept) => {
    const lines = [summary];
    sections.forEach((section, index) => {
      if (section.rows.length === 0) {
        lines.push(`${section.title}: ${section.title === "DIRECT CALLERS" ? "(none found in current indexed static scope)" : "(none)"}`);
        return;
      }
      lines.push(`${section.title}:`);
      const take = kept[index] ?? 0;
      for (let row = 0; row < take; row++) lines.push(`  ${section.rows[row]}`);
      if (take < section.rows.length) lines.push(`  \u2026 (${section.rows.length - take} more)`);
    });
    if (evidenceText) lines.push(evidenceText);
    lines.push("WARNINGS:");
    if (warningLines.length === 0) lines.push("  (none)");
    else for (const warning of warningLines) lines.push(`  ${warning}`);
    return lines.join("\n");
  };
  const flattened = [];
  sections.forEach((section, index) => {
    section.rows.forEach((text) => flattened.push({ section: index, text }));
  });
  const countsFor = (count) => {
    const kept = sections.map(() => 0);
    for (let index = 0; index < count; index++) kept[flattened[index].section]++;
    return kept;
  };
  const total = flattened.length;
  if (render(countsFor(0)).length > maxChars) evidenceText = "";
  const full = render(sections.map((section) => section.rows.length));
  if (full.length <= maxChars) return full;
  const truncationNote = "\n\u2026 truncated rows to fit the character cap (raise maxChars or narrow the change)";
  const headerOnly = render(countsFor(0));
  if (headerOnly.length > maxChars) {
    throw new Error(
      `maxChars ${maxChars} is below the renderer minimum ${headerOnly.length} (section headers and warnings cannot be kept)`
    );
  }
  if (headerOnly.length + truncationNote.length > maxChars) return headerOnly;
  const fits = (count) => render(countsFor(count)).length + truncationNote.length <= maxChars;
  let lo = 0;
  let hi = total;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  let out = render(countsFor(lo));
  if (lo < total) out += truncationNote;
  return out;
}

// src/context-terms.ts
var STOP_WORDS = /* @__PURE__ */ new Set(
  [
    "a",
    "an",
    "and",
    "are",
    "be",
    "by",
    "does",
    "for",
    "from",
    "how",
    "in",
    "is",
    "it",
    "my",
    "of",
    "on",
    "or",
    "the",
    "this",
    "to",
    "what",
    "where",
    "why",
    "with",
    "src",
    "lib",
    "test",
    "tests",
    "spec",
    "fix",
    "explain",
    "please",
    "help",
    "current",
    "change",
    "changes",
    "code",
    "repo",
    "repository",
    "function",
    "symbol",
    "git"
  ]
);
var CONCEPT_TERMS = [
  [/忽略|白名单|嵌套规则|gitignore/iu, "ignore git"],
  [/扫描/u, "scan"],
  [/索引/u, "index scan"],
  [/监听|watcher/iu, "watch"],
  [/刷新/u, "refresh"],
  [/工具/u, "tool"],
  [/配置/u, "config"],
  [/加载/u, "load"],
  [/空白|空格/u, "whitespace"],
  [/启动/u, "startup"]
];
function contextTerms(text) {
  const concepts = CONCEPT_TERMS.filter(([pattern]) => pattern.test(text)).map(([, terms]) => terms).join(" ");
  return [...new Set(`${concepts} ${text}`.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length >= 3 && !STOP_WORDS.has(term)).flatMap((term) => [
    term,
    ...term.length > 5 && term.endsWith("ing") ? [term.slice(0, -3)] : [],
    ...term.length > 5 && term.endsWith("ed") ? [term.slice(0, -1), term.slice(0, -2)] : [],
    ...term.length > 4 && term.endsWith("s") ? [term.slice(0, -1)] : []
  ]))];
}

// src/source-excerpts.ts
import { readFile as readFile9, realpath as realpath2, stat as stat7 } from "fs/promises";
import path11 from "path";
function sourceReader(index) {
  const cache = /* @__PURE__ */ new Map();
  return async (file, side, ref) => {
    const key = `${side}:${ref ?? ""}:${file}`;
    if (!cache.has(key)) cache.set(key, (async () => {
      if (side === "base") {
        if (!ref) return null;
        const code = await readGitFileAtRef(index.root, ref, file);
        return code === null ? null : code.split(/\r?\n/);
      }
      const indexed = index.files.find((entry) => entry.path === file);
      if (!indexed) return null;
      try {
        const root = await realpath2(index.root);
        const target = await realpath2(path11.join(root, file));
        const relative = path11.relative(root, target);
        if (relative.startsWith("..") || path11.isAbsolute(relative)) return null;
        const before = await stat7(target);
        if (before.size > 1e6 || before.mtimeMs !== indexed.mtimeMs) return null;
        const bytes = await readFile9(target);
        if (!indexed.sourceDigest || sourceDigest(bytes) !== indexed.sourceDigest) return null;
        const after = await stat7(target);
        if (after.mtimeMs !== before.mtimeMs || after.size !== before.size) return null;
        return bytes.toString("utf8").split(/\r?\n/);
      } catch {
        return null;
      }
    })());
    return cache.get(key);
  };
}
function excerptVariants(lines, symbol, side = "current", ref, focusLine = symbol.line) {
  const base = { file: symbol.file, side, ...ref ? { ref } : {} };
  const signature = {
    ...base,
    startLine: symbol.line,
    endLine: symbol.line,
    mode: "signature",
    signature: symbol.signature
  };
  if (!lines || symbol.line < 1 || symbol.endLine > lines.length) return [signature];
  const ranges = [
    { start: symbol.line, end: symbol.endLine, mode: "complete" },
    { start: Math.max(symbol.line, focusLine - 3), end: Math.min(symbol.endLine, focusLine + 5), mode: "window" },
    { start: symbol.line, end: Math.min(symbol.endLine, symbol.line + 2), mode: "window" }
  ];
  const seen = /* @__PURE__ */ new Set();
  const variants = [];
  for (const range of ranges) {
    const key = `${range.start}:${range.end}`;
    if (seen.has(key) || range.end < range.start) continue;
    seen.add(key);
    const code = lines.slice(range.start - 1, range.end).join("\n");
    if (code.length > 1600 || range.end - range.start >= 80) continue;
    variants.push({
      ...base,
      startLine: range.start,
      endLine: range.end,
      mode: range.mode,
      code,
      ...range.mode === "window" ? { signature: symbol.signature } : {}
    });
  }
  return [...variants, signature];
}
function subtractExcerpt(excerpt, selected) {
  if (excerpt.code === void 0) return [excerpt];
  const covered = selected.filter((item) => item.code !== void 0 && item.file === excerpt.file && item.side === excerpt.side && item.ref === excerpt.ref);
  const lines = excerpt.code.split("\n");
  const fragments = [];
  let start = null;
  for (let line = excerpt.startLine; line <= excerpt.endLine + 1; line++) {
    const include = line <= excerpt.endLine && !covered.some((item) => line >= item.startLine && line <= item.endLine);
    if (include && start === null) start = line;
    if (!include && start !== null) {
      fragments.push({
        ...excerpt,
        startLine: start,
        endLine: line - 1,
        mode: start === excerpt.startLine && line - 1 === excerpt.endLine ? excerpt.mode : "window",
        code: lines.slice(start - excerpt.startLine, line - excerpt.startLine).join("\n")
      });
      start = null;
    }
  }
  return fragments;
}

// src/context-pack.ts
function renderContextPack(pack) {
  const rows = [`Task context \u2014 ${pack.route}`, `Repo/worktree: ${pack.root}`, `Task: ${pack.task}`];
  for (const item of pack.items) {
    const location = item.file ? ` ${item.file}:${item.startLine ?? 1}-${item.endLine ?? item.startLine ?? 1}` : "";
    rows.push(`
${item.kind}: ${item.name ?? item.text ?? ""}${location}${item.side ? ` [${item.side}${item.ref ? ` @${item.ref}` : ""}]` : ""}`);
    rows.push(`Reason: ${item.reason}`);
    if (item.change) rows.push(`Change: ${item.change}`);
    if (item.resolution) rows.push(`Relationship provenance: ${item.resolution}${item.provenance ? `; ${item.provenance}` : ""}`);
    if (item.code !== void 0) {
      if (item.signature) rows.push(`Declaration: ${item.signature}`);
      rows.push(`Source (${item.mode}):
${item.code}`);
    } else if (item.mode === "signature") rows.push(`Signature only: ${item.signature || "(source unavailable within budget)"}`);
  }
  if (pack.evidence) rows.push(`
${renderEvidenceSummary(pack.evidence)}`);
  if (pack.gaps.length) rows.push(`
Gaps: ${pack.gaps.join("; ")}`);
  rows.push(`Budget: ${pack.budget.usedChars} / ${pack.budget.budgetChars} chars${pack.budget.truncated ? " (bounded output; see evidence/gaps)" : ""}`);
  return rows.join("\n");
}
function account(pack) {
  for (let i = 0; i < 8; i++) {
    const textChars = renderContextPack(pack).length;
    const packChars = JSON.stringify(pack).length;
    if (pack.budget.usedChars === textChars && pack.budget.packChars === packChars) break;
    pack.budget.usedChars = textChars;
    pack.budget.packChars = packChars;
  }
}
async function selectContextPack(index, context, budgetChars, maxFiles = 12, graph = graphForQuery(index)) {
  const read = sourceReader(index);
  const candidates = [];
  const selection = /* @__PURE__ */ new Map();
  const seen = /* @__PURE__ */ new Set();
  const gaps = ["test candidates are static leads, not verified coverage", ...context.warnings];
  const unavailable = /* @__PURE__ */ new Set();
  const queryTerms = new Set(context.route.queries.flatMap(contextTerms));
  const primaryFiles = new Set(context.primarySymbols.map((seed) => seed.symbol.file));
  const fileSet = new Set(index.files.map((file) => file.path));
  const source = async (symbol, kind, reason, extra = {}, focus, priority = 50) => {
    const side = extra.side ?? "current";
    const key = `${side}:${extra.ref ?? ""}:${kind}:${symbol.file}:${symbol.line}:${symbol.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    const lines = await read(symbol.file, side, extra.ref);
    if (!lines) unavailable.add(`${side}:${symbol.file}`);
    if (side === "current" && (focus === void 0 || focus <= symbol.line + 5) && lines && (symbol.kind === "function" || symbol.kind === "method")) {
      const calls = index.files.find((file) => file.path === symbol.file)?.calls ?? [];
      const relevant = calls.filter((call) => call.line > symbol.line && call.line <= symbol.endLine).map((call) => {
        const terms = contextTerms(call.name).filter((term) => queryTerms.has(term)).length;
        return { line: call.line, terms, score: terms * 4 + (context.primarySymbols.some((seed) => seed.symbol.name === call.name) ? 3 : 0) + (/\b(?:if|return|while)\b/.test(lines[call.line - 1]) ? 2 : 0) };
      }).filter((call) => call.terms > 0).sort((a, b) => b.score - a.score || a.line - b.line);
      focus = relevant[0]?.line ?? focus;
    }
    candidates.push({
      priority,
      range: { start: symbol.line, end: symbol.endLine },
      protected: kind === "primary" && (symbol.kind === "function" || symbol.kind === "method" || context.route.exactSymbolNames.includes(symbol.name)) || kind === "change" || (kind === "caller" || kind === "callee") && (priority >= 75 || context.route.mentionedFiles.some((file) => symbol.file.toLowerCase() === file.toLowerCase() || symbol.file.toLowerCase().endsWith(`/${file.toLowerCase()}`))) || kind === "test" && priority >= 60,
      variants: excerptVariants(lines, symbol, side, extra.ref, focus).map((excerpt) => ({
        ...excerpt,
        ...symbol.id === "" && excerpt.mode === "complete" ? { mode: "window" } : {},
        kind,
        name: symbol.name,
        reason,
        ...extra
      }))
    });
  };
  for (const [rank, primary] of context.primarySymbols.entries()) {
    const changed = context.changeContext?.changed.find((row) => row.side === "current" && row.symbol.id === primary.symbol.id);
    await source(primary.symbol, "primary", primary.reason, changed ? { change: changed.change } : {}, changed?.focusLine, rank < 4 ? 100 : 45);
  }
  for (const changed of context.changeContext?.changed ?? []) {
    if (changed.side === "current" && context.primarySymbols.some((seed) => seed.symbol.id === changed.symbol.id)) continue;
    await source(changed.symbol, "change", "declaration intersects Git change", {
      side: changed.side,
      ...changed.side === "base" ? { ref: context.changeContext.baseRef } : {},
      change: changed.change
    }, changed.focusLine, changed.side === "current" ? 80 : 40);
  }
  const stem = (file) => file.split("/").at(-1).replace(/\.(?:spec|test)(?=\.)/i, "").replace(/\.[^.]+$/, "");
  const seedStems = new Set([...primaryFiles].map(stem));
  const sortedTests = [...context.testEvidence].sort((a, b) => Number(seedStems.has(stem(b.file))) - Number(seedStems.has(stem(a.file))));
  for (const [rank, test] of sortedTests.entries()) {
    const file = index.files.find((row) => row.path === test.file);
    const seedNames = new Set(context.primarySymbols.map((seed) => seed.symbol.name));
    for (const imported of file.importDetails ?? []) {
      const targets = resolveImportTargets(imported.specifier, file.path, fileSet, index.resolution);
      if (targets.some((target) => primaryFiles.has(target))) {
        for (const binding of imported.bindings) seedNames.add(binding.local);
      }
    }
    const call = file.calls?.find((call2) => seedNames.has(call2.name));
    const lines = await read(file.path, "current");
    const symbol = file.symbols.find((symbol2) => call && symbol2.line <= call.line && symbol2.endLine >= call.line);
    const changedTest = context.changeContext?.changed.some((row) => row.side === "current" && row.symbol.file === test.file);
    const reason = test.reason === "imports-changed-file" ? "test imports primary seed file" : test.reason === "changed-test" ? changedTest ? "test declaration intersects Git change" : "primary seed is a test file" : test.reason;
    await source(
      symbol ?? {
        id: "",
        name: test.file,
        file: test.file,
        line: Math.max(1, (call?.line ?? 1) - 3),
        endLine: Math.min(lines?.length ?? 1, (call?.line ?? 1) + 5),
        signature: "",
        scope: [],
        ordinal: 1,
        kind: "function",
        exported: false
      },
      "test",
      `candidate test (not verified coverage): ${reason}`,
      { resolution: test.resolution, provenance: test.reason === "changed-test" && !changedTest ? "primary seed file; not Git change evidence" : test.reason },
      call?.line,
      rank < 2 ? 60 : 30
    );
  }
  for (const primary of context.primarySymbols.slice(0, 4)) {
    for (const direction of ["caller", "callee"]) {
      const edges = direction === "caller" ? graph.incoming.get(primary.symbol.id) : graph.outgoing.get(primary.symbol.id);
      const strongEdges = (edges ?? []).filter((edge) => edge.resolution !== "name-only").sort((a, b) => a.resolution.localeCompare(b.resolution) || a.callSite.file.localeCompare(b.callSite.file) || a.callSite.line - b.callSite.line);
      for (const edge of strongEdges.slice(0, 4)) {
        const symbol = graph.symbolsById.get(direction === "caller" ? edge.sourceId ?? "" : edge.targetId);
        if (symbol && !context.primarySymbols.some((seed) => seed.symbol.id === symbol.id)) {
          await source(
            symbol,
            direction,
            `direct ${direction} of ${primary.symbol.name}`,
            { resolution: edge.resolution, provenance: edge.provenance },
            direction === "caller" ? edge.callSite.line : symbol.line,
            75
          );
        }
      }
    }
    const file = index.files.find((file2) => file2.path === primary.symbol.file);
    const lines = await read(file.path, "current");
    const body = lines?.slice(primary.symbol.line - 1, primary.symbol.endLine).join("\n") ?? primary.symbol.signature;
    const relevantImports = (file.importDetails ?? []).filter((imported) => imported.bindings.some((binding) => {
      const escaped = binding.local.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^A-Za-z0-9_$])${escaped}(?=$|[^A-Za-z0-9_$])`).test(body);
    }));
    for (const imported of relevantImports.slice(0, 3)) {
      const offset = lines?.slice(imported.line - 1, imported.line + 11).findIndex((line) => line.includes(imported.specifier)) ?? -1;
      const endLine = offset < 0 ? imported.line : imported.line + offset;
      await source(
        {
          ...primary.symbol,
          ...offset < 0 ? { id: "" } : {},
          name: imported.specifier,
          line: imported.line,
          endLine,
          signature: ""
        },
        "import",
        `import binding referenced in primary source ${primary.symbol.file}`,
        { resolution: "import-scoped", provenance: "import statement" },
        void 0,
        35
      );
    }
  }
  const mentioned = (file) => context.route.mentionedFiles.some((path15) => file.toLowerCase() === path15.toLowerCase() || file.toLowerCase().endsWith(`/${path15.toLowerCase()}`));
  const isTest = (file) => /(^|\/)(tests?|__tests__)(\/|$)|\.(?:spec|test)\./i.test(file);
  const impactSources = (context.changeContext?.impact ?? []).filter((row) => row.via.resolution !== "name-only").sort((a, b) => Number(mentioned(b.symbol.file)) - Number(mentioned(a.symbol.file)) || Number(isTest(a.symbol.file)) - Number(isTest(b.symbol.file)) || a.depth - b.depth);
  for (const row of impactSources.slice(0, 4)) {
    if (!context.primarySymbols.some((seed) => seed.symbol.id === row.symbol.id)) {
      await source(row.symbol, "caller", `candidate transitive caller at depth ${row.depth}; weakest path: ${row.resolution}`, {
        resolution: row.resolution,
        provenance: row.via.reason
      }, row.via.callSite.line, 70);
    }
  }
  for (const relation of context.relationships) candidates.push({ priority: 20, variants: [{
    kind: "relationship",
    text: relation.text,
    reason: "bounded primary graph neighborhood",
    resolution: relation.resolution,
    provenance: relation.provenance
  }] });
  if (!context.primarySymbols.length) for (const file of context.relevantFiles.slice(0, 4)) {
    candidates.push({ priority: 10, variants: [{ kind: "file", file: file.path, reason: file.reason }] });
  }
  if (!context.primarySymbols.length) gaps.push("no strong primary symbol; specify a symbol, path, or failing behavior");
  if (!context.testEvidence.length) gaps.push("no related indexed test found");
  gaps.push(...context.warnings);
  const initialGaps = [];
  if (context.warnings.some((warning) => warning.startsWith("index incomplete:"))) initialGaps.push("index incomplete; inspect code_index");
  if (context.route.includeChangeContext && !context.changeContext) initialGaps.push("change context unavailable; source: change-analysis");
  if (!initialGaps.length) initialGaps.push("indexed static only");
  const pack = {
    version: 1,
    root: index.root,
    task: context.task.slice(0, 120),
    route: context.route.kind,
    items: [],
    gaps: initialGaps,
    budget: { budgetChars, usedChars: 0, packChars: 0, truncated: context.task.length > 120 }
  };
  const fits = () => {
    account(pack);
    return Math.max(pack.budget.usedChars, pack.budget.packChars) <= budgetChars;
  };
  if (!fits()) {
    pack.task = "";
    fits();
  }
  if (!fits()) {
    pack.gaps = pack.gaps.filter((gap) => gap.startsWith("index incomplete"));
    fits();
  }
  if (!fits()) throw new Error("budget too small for repository identity");
  let budgetLimited = false;
  let fileLimited = false;
  for (const entry of candidates.sort((a, b) => b.priority - a.priority)) {
    const { variants } = entry;
    let added = false;
    for (const candidate of variants) {
      if (context.primarySymbols.length > 4 && candidate.code !== void 0 && JSON.stringify(candidate).length > Math.max(600, Math.floor(budgetChars / 8))) {
        budgetLimited = true;
        continue;
      }
      const fragments = candidate.code !== void 0 ? subtractExcerpt(candidate, pack.items.filter((item) => item.code !== void 0)).map((fragment) => ({ ...candidate, ...fragment })) : [candidate];
      if (!fragments.length) continue;
      pack.items.push(...fragments);
      const fileCount = new Set(pack.items.flatMap((item) => item.file ? [item.file] : [])).size;
      const withinBudget = fits();
      if (withinBudget && fileCount <= maxFiles) {
        for (const item of fragments) selection.set(item, entry);
        added = true;
        if (candidate.mode === "signature") pack.budget.truncated = true;
        break;
      }
      if (!withinBudget) budgetLimited = true;
      if (fileCount > maxFiles) fileLimited = true;
      pack.items.splice(pack.items.length - fragments.length);
    }
    if (!added) pack.budget.truncated = true;
  }
  for (const item of pack.items) if (item.file && unavailable.has(`${item.side}:${item.file}`)) {
    gaps.push(`source unavailable (reader rejected): ${item.file} (${item.side})`);
  }
  for (const gap of [...new Set(gaps)].slice(0, 4)) {
    pack.gaps.push(gap.slice(0, 140));
    if (!fits()) pack.gaps.pop();
  }
  account(pack);
  while (Math.max(pack.budget.usedChars, pack.budget.packChars) > budgetChars && pack.items.length) {
    pack.items.pop();
    budgetLimited = true;
    pack.budget.truncated = true;
    account(pack);
  }
  const summary = () => {
    const detected = [];
    if (!context.primarySymbols.length) detected.push({ kind: "not-found", code: "no-primary-symbol", source: "task-selection" });
    if (!context.testEvidence.length) detected.push({ kind: "not-found", code: "no-test-candidates", source: "indexed-test-discovery" });
    if (context.route.includeChangeContext && !context.changeContext) detected.push({ kind: "unavailable", code: "change-context-unavailable", source: "change-analysis" });
    if (context.task.length > 120) detected.push({ kind: "selection-limit", code: "task-summary-shortened", source: "task-summary" });
    if (fileLimited) detected.push({ kind: "selection-limit", code: "max-files", source: "pack-selection" });
    if (budgetLimited) detected.push({ kind: "budget", code: "pack-selection-trimmed", source: "text-and-json-budget" });
    const missingWindowLines = pack.items.some((item) => {
      const range = selection.get(item)?.range;
      if (item.mode !== "window" || !range) return false;
      let next = range.start;
      const covered = pack.items.filter((other) => other.code !== void 0 && other.file === item.file && other.side === item.side && other.ref === item.ref).sort((a, b) => a.startLine - b.startLine);
      for (const other of covered) {
        if (other.startLine > next) break;
        next = Math.max(next, other.endLine + 1);
      }
      return next <= range.end;
    });
    if (missingWindowLines) detected.push({ kind: "selection-limit", code: "bounded-source-window", source: "source-excerpts" });
    for (const item of pack.items) if (item.file && unavailable.has(`${item.side}:${item.file}`)) detected.push({
      kind: "unavailable",
      code: "source-reader-rejected",
      source: "source-reader",
      file: item.file,
      side: item.side
    });
    const seeds = context.primarySymbols.filter((seed) => pack.items.some((item) => item.kind === "primary" && item.file === seed.symbol.file && item.name === seed.symbol.name && item.side === "current")).map((seed) => seed.symbol);
    return summarizeEvidence(index, {
      graph: context.route.includeRelationships ? graph : void 0,
      seeds,
      resolutions: pack.items.flatMap((item) => item.resolution && item.kind !== "test" ? [item.resolution] : []),
      testFiles: pack.items.flatMap((item) => item.kind === "test" && item.file ? [item.file] : []),
      gaps: detected
    });
  };
  const removable = [...pack.items].filter((item) => !selection.get(item)?.protected).sort((a, b) => (selection.get(a)?.priority ?? 0) - (selection.get(b)?.priority ?? 0));
  const originalItems = [...pack.items];
  const originalTruncated = pack.budget.truncated;
  const originalBudgetLimited = budgetLimited;
  pack.evidence = summary();
  if (!fits()) pack.evidence = compactEvidence(summary());
  while (!fits() && removable.length) {
    const item = removable.shift();
    pack.items.splice(pack.items.indexOf(item), 1);
    budgetLimited = true;
    pack.budget.truncated = true;
    pack.evidence = compactEvidence(summary());
  }
  if (!fits()) {
    delete pack.evidence;
    pack.items = originalItems;
    pack.budget.truncated = originalTruncated;
    budgetLimited = originalBudgetLimited;
    if (pack.items.some((item) => item.kind === "test" && item.reason.includes("not verified coverage"))) {
      pack.gaps = pack.gaps.filter((gap) => gap !== "test candidates are static leads, not verified coverage");
    }
    const note = "budget: summary omitted";
    pack.gaps.push(note);
    if (!fits()) pack.gaps.pop();
  } else {
    const compact = pack.evidence;
    pack.evidence = summary();
    if (!fits()) pack.evidence = compact;
  }
  account(pack);
  return pack;
}

// src/context.ts
var TEST_PATH_RE2 = /(^|\/)(tests?|__tests__)(\/|$)|\.(?:spec|test)\.(?:[cm]?[jt]sx?|ets)$|(^|\/)(?:test_[^/]+\.py|[^/]+_test\.(?:py|go))$/i;
var FILE_TOKEN_RE = /[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+/g;
var CODE_TOKEN_RE = /[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)?/g;
var PROSE_SYMBOL_WORDS = /* @__PURE__ */ new Set([
  "config",
  "configuration",
  "loading",
  "startup",
  "file",
  "files",
  "path",
  "directory",
  "index",
  "scan",
  "tool",
  "flow",
  "coverage",
  "error",
  "errors",
  "impact",
  "source",
  "keep",
  "other",
  "behavior",
  "scope",
  "root"
]);
var CHANGE_RE = /\b(fix|bug|broken|breaks?|change|changed|current|working\s+tree|regression|impact|modified|duplicate|fails?|failure)\b/i;
var TEST_RE3 = /\b(test|tests|spec|specs|failing|assert|coverage)\b/i;
var ARCH_RE = /\b(architecture|architectural|flow|loading|authentication|authorization|plugin|startup|overview|pipeline|lifecycle|design|works?)\b/i;
var EXPLORE_RE = /\b(where|implement|add|feature|introduce|entry\s+point|similar|explore|understand|locate)\b/i;
function unique(values, key) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const value of values) {
    const id = key(value);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(value);
  }
  return out;
}
function clamp2(value, min, max, fallback) {
  if (value === void 0 || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}
function wordBoundary(name2) {
  return new RegExp(`(^|[^A-Za-z0-9_$])${name2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^A-Za-z0-9_$])`);
}
function isTestFile(file) {
  return TEST_PATH_RE2.test(file);
}
function fileMentionMatches(file, mentions) {
  const lower = file.toLowerCase();
  return mentions.some((mention) => {
    const normalized = mention.replace(/\\/g, "/").toLowerCase();
    return lower === normalized || lower.endsWith(`/${normalized}`);
  });
}
function routeTask(task, index) {
  const text = task.trim();
  const mentionedFiles = unique(text.match(FILE_TOKEN_RE) ?? [], (value) => value.toLowerCase()).map((value) => value.replace(/\\/g, "/")).filter((value) => !index || index.files.some((file) => fileMentionMatches(file.path, [value])));
  const identifiers = text.replace(FILE_TOKEN_RE, (value) => /[\\/]/.test(value) || /\.(?:[cm]?[jt]sx?|ets|pyi?|go|rs|java|c(?:pp|c|xx)?|h(?:pp|xx)?|json|md|ya?ml|toml)$/i.test(value) || index?.files.some((file) => fileMentionMatches(file.path, [value])) ? " " : value).replace(/(?:[A-Za-z]:)?(?:[A-Za-z0-9_.-]+[\\/])+[A-Za-z0-9_.*?\\/-]*/g, " ");
  const explicitlyNamed = (name2) => {
    if (!wordBoundary(name2).test(identifiers)) return false;
    const escaped = name2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const syntax = new RegExp("`" + escaped + "`|[\"\u201C\u2018']" + escaped + `["\u201D\u2019']|\\b${escaped}\\s*\\(|(?:\\b(?:function|symbol|method)\\s+|(?:\u51FD\u6570|\u7B26\u53F7|\u65B9\u6CD5)\\s*)${escaped}(?=$|[^A-Za-z0-9_$])|(?:\\b(?:find|locate|lookup)\\s+|(?:\u67E5\u627E|\u5BFB\u627E|\u5B9A\u4F4D)\\s*)${escaped}\\s*(?:[?!.\u3002\uFF1F]|$)|(^|[^A-Za-z0-9_$])${escaped}\\s*(?:\u51FD\u6570|\u7B26\u53F7|\u65B9\u6CD5|function\\b|symbol\\b|method\\b)`, "i").test(identifiers);
    if (syntax) return true;
    if (STOP_WORDS.has(name2.toLowerCase())) return false;
    const words = (identifiers.match(CODE_TOKEN_RE) ?? []).filter((word) => !STOP_WORDS.has(word.toLowerCase()));
    return !PROSE_SYMBOL_WORDS.has(name2.toLowerCase()) || words.length <= 1;
  };
  const exactSymbolNames = index ? unique(
    index.files.flatMap((file) => file.symbols.map((symbol) => symbol.name)),
    (name2) => name2
  ).filter(explicitlyNamed).sort((a, b) => b.length - a.length || a.localeCompare(b)) : [];
  const codeTokens = unique(
    (identifiers.match(CODE_TOKEN_RE) ?? []).map((token) => token.replace(/^[^A-Za-z_$]+|[^A-Za-z0-9_$]+$/g, "")).filter((token) => token.length >= 3 && !STOP_WORDS.has(token.toLowerCase())),
    (token) => token.toLowerCase()
  );
  const queries = unique(
    [...exactSymbolNames, ...contextTerms(identifiers), ...codeTokens.filter((token) => !exactSymbolNames.includes(token))],
    (value) => value.toLowerCase()
  ).slice(0, 12);
  const intent = identifiers.replace(/(?:不要|无需|不必|禁止)(?:再|实际)?(?:修改代码|修改|编辑|修复|运行测试|测试|提交|发布)/gu, "");
  const chineseChange = /修复|排查(?:错误|异常|问题)|修改(?:代码|实现|逻辑)|变更|影响(?:范围|分析)?|回归|报错|异常/u.test(intent);
  const chineseTest = /(?:查找|寻找|定位|补充|分析|运行|验证)(?:相关|候选|单元|集成)?测试|测试覆盖/u.test(intent);
  const chineseArchitecture = /架构|调用流程|调用链|工作原理|生命周期/u.test(intent);
  const chineseExplore = /查找|定位|实现|理解|追踪|分析原因|解释原因/u.test(intent);
  const kind = chineseChange ? "change" : chineseTest ? "test" : TEST_RE3.test(intent) || mentionedFiles.some(isTestFile) ? "test" : CHANGE_RE.test(intent) ? "change" : exactSymbolNames.length > 0 ? "symbol" : chineseArchitecture ? "architecture" : EXPLORE_RE.test(intent) || chineseExplore ? "exploration" : ARCH_RE.test(intent) ? "architecture" : "ambiguous";
  const includeChangeContext = kind === "change" || kind === "test";
  const includeRelationships = kind !== "ambiguous";
  const sources = /* @__PURE__ */ new Set();
  if (kind === "change" || kind === "test") sources.add("change context");
  if (kind === "architecture" || kind === "exploration" || kind === "ambiguous") {
    sources.add("repo map");
  }
  if (queries.length > 0) sources.add("ranked search");
  if (includeRelationships) sources.add("call graph");
  if (mentionedFiles.length > 0) sources.add("file relevance");
  if (sources.size === 0) sources.add("repo map");
  return {
    kind,
    queries,
    mentionedFiles,
    exactSymbolNames,
    sources: [...sources],
    includeChangeContext,
    includeRelationships
  };
}
function routeScore(route, hit) {
  const queryTerms = new Set(route.queries.flatMap(contextTerms));
  const names = contextTerms(hit.name).filter((term) => queryTerms.has(term));
  const signature = contextTerms(hit.signature).filter((term) => queryTerms.has(term) && !names.includes(term));
  const path15 = contextTerms(hit.file).filter((term) => queryTerms.has(term) && !names.includes(term) && !signature.includes(term));
  let score = names.length * 24 + signature.length * 4 + path15.length * 2 + hit.score * 5;
  if (route.exactSymbolNames.includes(hit.name)) score += 200;
  if (fileMentionMatches(hit.file, route.mentionedFiles)) score += 30;
  if (hit.kind === "function" || hit.kind === "method") score += 30;
  if (isTestFile(hit.file) && !fileMentionMatches(hit.file, route.mentionedFiles) && !route.exactSymbolNames.includes(hit.name)) score -= 45;
  return score;
}
function gatherPrimarySymbols(index, route, maxSymbols, changedIds, changedFiles, refs) {
  const hits = [];
  const queryTerms = new Set(route.queries.flatMap(contextTerms));
  for (const file of index.files) for (const symbol of file.symbols) {
    const terms = contextTerms(`${symbol.name} ${symbol.signature} ${file.path}`);
    const matched = terms.filter((term) => queryTerms.has(term)).length;
    if (route.exactSymbolNames.includes(symbol.name) || matched > 0 || fileMentionMatches(file.path, route.mentionedFiles)) {
      hits.push({ ...symbol, score: route.exactSymbolNames.includes(symbol.name) ? 1 : Math.min(0.8, matched * 0.2) });
    }
  }
  for (const query of route.queries) {
    hits.push(...searchSymbols(index, { query }, Math.max(maxSymbols * 3, 20), refs));
  }
  const byId = /* @__PURE__ */ new Map();
  for (const hit of hits) {
    const exact = route.exactSymbolNames.includes(hit.name);
    const overlap = contextTerms(`${hit.name} ${hit.signature} ${hit.file}`).filter((term) => queryTerms.has(term)).length;
    if (!exact && route.kind === "ambiguous" && queryTerms.size > 1 && overlap < 2) continue;
    let score = routeScore(route, hit);
    const changeRelevant = !isTestFile(hit.file) || route.kind === "test" || exact || fileMentionMatches(hit.file, route.mentionedFiles);
    if (changeRelevant && changedIds.has(hit.id)) score += 60;
    else if (changeRelevant && changedFiles.has(hit.file)) score += 8;
    if (route.kind === "test" && isTestFile(hit.file)) score += 15;
    const candidate = {
      symbol: hit,
      score,
      provenance: exact ? "exact" : "lexical",
      reason: exact ? "task names this symbol" : "matches task terms"
    };
    const previous = byId.get(hit.id);
    if (!previous || candidate.score > previous.score) byId.set(hit.id, candidate);
  }
  if (!byId.size && (route.kind === "architecture" || route.kind === "exploration")) {
    for (const entry of rankRepoMap(index, { topFiles: 2, symbolsPerFile: 2 })) {
      for (const symbol of index.files.find((file) => file.path === entry.path)?.symbols.slice(0, 2) ?? []) {
        byId.set(symbol.id, { symbol, score: 5, provenance: "lexical", reason: "bounded architecture entry lead" });
      }
    }
  }
  if (route.includeChangeContext) {
    const matchedFiles = new Set([...byId.values()].map((candidate) => candidate.symbol.file));
    for (const file of index.files) {
      if (matchedFiles.size && !matchedFiles.has(file.path)) continue;
      for (const symbol of file.symbols) {
        if (!changedIds.has(symbol.id)) continue;
        if (byId.has(symbol.id)) continue;
        byId.set(symbol.id, {
          symbol,
          score: 72,
          provenance: "lexical",
          reason: "declaration intersects current change"
        });
      }
    }
  }
  const definitionMatch = (candidate) => contextTerms(`${candidate.symbol.name} ${candidate.symbol.signature}`).some((term) => queryTerms.has(term));
  const hasDefinitionMatch = [...byId.values()].some(definitionMatch);
  return [...byId.values()].filter((candidate) => candidate.provenance === "exact" || candidate.score >= 20).filter((candidate) => !hasDefinitionMatch || definitionMatch(candidate) || candidate.reason === "declaration intersects current change" || fileMentionMatches(candidate.symbol.file, route.mentionedFiles)).sort(
    (a, b) => b.score - a.score || Number(b.provenance === "exact") - Number(a.provenance === "exact") || a.symbol.file.localeCompare(b.symbol.file) || a.symbol.line - b.symbol.line || a.symbol.id.localeCompare(b.symbol.id)
  ).slice(0, maxSymbols);
}
function edgeText(graph, edge, direction) {
  const source = edge.sourceId ? graph.symbolsById.get(edge.sourceId) : void 0;
  const target = graph.symbolsById.get(edge.targetId);
  const sourceText = source ? `${source.name} (${source.file}:${source.line})` : "module";
  const targetText = target ? `${target.name} (${target.file}:${target.line})` : edge.name;
  const arrow = direction === "caller" ? `${sourceText} \u2192 ${targetText}` : `${sourceText} \u2192 ${targetText}`;
  return `${arrow} at ${edge.callSite.file}:${edge.callSite.line} [${edge.resolution}; ${edge.provenance}]`;
}
function collectRelationships(graph, primary) {
  const rows = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (edge, direction, priority) => {
    const key = `${edge.sourceId ?? "module"}:${edge.targetId}:${edge.callSite.file}:${edge.callSite.line}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      key,
      text: edgeText(graph, edge, direction),
      resolution: edge.resolution,
      provenance: edge.provenance,
      priority
    });
  };
  for (const candidate of primary) {
    const bounded = (edges) => [...edges].sort((a, b) => a.resolution.localeCompare(b.resolution) || a.callSite.file.localeCompare(b.callSite.file) || a.callSite.line - b.callSite.line).slice(0, 8);
    for (const edge of bounded(graph.incoming.get(candidate.symbol.id) ?? [])) add(edge, "caller", 100);
    for (const edge of bounded(graph.outgoing.get(candidate.symbol.id) ?? [])) add(edge, "callee", 90);
  }
  return rows.sort(
    (a, b) => b.priority - a.priority || a.resolution.localeCompare(b.resolution) || a.text.localeCompare(b.text)
  );
}
function addFile(files, path15, score, reason) {
  const previous = files.get(path15);
  if (!previous || score > previous.score) files.set(path15, { path: path15, score, reason });
}
function gatherFiles(index, route, primary, change, maxFiles) {
  const files = /* @__PURE__ */ new Map();
  for (const file of index.files) {
    const base = Math.min(scoreFile(file), 8);
    if (route.kind === "architecture" || route.kind === "exploration" || route.kind === "ambiguous") {
      addFile(files, file.path, base, "structural importance");
    }
    if (fileMentionMatches(file.path, route.mentionedFiles)) addFile(files, file.path, 120, "task-mentioned file");
  }
  for (const candidate of primary) {
    addFile(files, candidate.symbol.file, candidate.score + 45, "primary symbol");
  }
  if (change) {
    for (const changed of change.changed) addFile(files, changed.symbol.file, 115, "current change");
    for (const dependent of change.importDependents) addFile(files, dependent.file, 65, "import dependent");
    for (const test of change.tests) addFile(files, test.file, 75, "likely affected test");
    for (const pathRow of change.paths) {
      addFile(files, pathRow.entry.file, 60, "entry path");
      addFile(files, pathRow.changed.file, 90, "changed path");
    }
  }
  if (!primary.length) for (const entry of rankRepoMap(index, { topFiles: maxFiles * 2, symbolsPerFile: 8 })) {
    addFile(files, entry.path, Math.min(35, entry.score + 10), "repo map");
  }
  return [...files.values()].sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, maxFiles);
}
function confidenceOf(primary, relationships, change) {
  const out = { exact: 0, "import-scoped": 0, "name-only": 0 };
  for (const symbol of primary) if (symbol.provenance === "exact") out.exact++;
  for (const relation of relationships) out[relation.resolution]++;
  if (change) {
    for (const row of [...change.directCallers, ...change.impact]) out[row.resolution]++;
    for (const dependent of change.importDependents) out[dependent.resolution]++;
    for (const test of change.tests) out[test.resolution]++;
  }
  return out;
}
async function buildTaskContext(index, task, options = {}) {
  const budgetChars = clamp2(options.budgetChars, 300, 2e4, 5e3);
  const maxFiles = clamp2(options.maxFiles, 1, 50, 12);
  const maxSymbols = clamp2(options.maxSymbols, 1, 50, 10);
  const route = routeTask(task, index);
  let changeContext = null;
  const warnings = indexIntegrityWarnings(index);
  if (route.includeChangeContext) {
    try {
      changeContext = await buildChangeContext(index, {
        kind: "git",
        root: index.root,
        baseRef: "HEAD"
      }, { focusFiles: index.files.filter((file) => fileMentionMatches(file.path, route.mentionedFiles)).map((file) => file.path) });
      warnings.push(...changeContext.warnings);
    } catch (error) {
      warnings.push(`change context unavailable: ${error.message ?? String(error)}`);
    }
  }
  const changedIds = new Set((changeContext?.changed ?? []).map((entry) => entry.symbol.id));
  const changedFiles = new Set((changeContext?.changed ?? []).map((entry) => entry.symbol.file));
  const primarySymbols = gatherPrimarySymbols(
    index,
    route,
    maxSymbols,
    changedIds,
    changedFiles,
    countsForQuery(index)
  );
  const taskFiles = new Set(primarySymbols.filter((seed) => seed.reason !== "declaration intersects current change").map((seed) => seed.symbol.file));
  if (changeContext && taskFiles.size) {
    const changed = changeContext.changed.filter((row) => taskFiles.has(row.symbol.file));
    const changedIds2 = new Set(changed.map((row) => row.symbol.id));
    const directCallers = changeContext.directCallers.filter((row) => changedIds2.has(row.via.toId));
    const reachable = /* @__PURE__ */ new Set([...changedIds2, ...directCallers.map((row) => row.symbol.id)]);
    const impact = [...changeContext.impact].sort((a, b) => a.depth - b.depth).filter((row) => {
      if (!reachable.has(row.via.toId)) return false;
      reachable.add(row.symbol.id);
      return true;
    });
    changeContext = {
      ...changeContext,
      changed,
      directCallers,
      impact,
      tests: collectSeedTests(index, changed.map((row) => row.symbol)),
      importDependents: changeContext.importDependents.filter((row) => taskFiles.has(row.changedFile)),
      paths: changeContext.paths.filter((row) => changedIds2.has(row.changed.id))
    };
  }
  const graph = route.includeRelationships ? graphForQuery(index) : null;
  const relationships = graph ? collectRelationships(graph, primarySymbols) : [];
  if (changeContext) {
    const existing = new Set(relationships.map((row) => row.key));
    for (const row of changeContext.directCallers) {
      const key = `change:${row.symbol.id}:${row.via.callSite.file}:${row.via.callSite.line}`;
      if (existing.has(key)) continue;
      existing.add(key);
      relationships.push({
        key,
        text: `${row.symbol.name} (${row.symbol.file}:${row.symbol.line}) \u2192 changed symbol at ${row.via.callSite.file}:${row.via.callSite.line} [${row.resolution}; ${row.via.reason}]`,
        resolution: row.resolution,
        provenance: row.via.reason,
        priority: 110
      });
    }
    relationships.sort((a, b) => b.priority - a.priority || a.text.localeCompare(b.text));
  }
  const relevantFiles = gatherFiles(index, route, primarySymbols, changeContext, maxFiles);
  const testEvidence = unique([
    ...collectSeedTests(index, primarySymbols.filter((seed) => seed.provenance === "exact" || seed.score >= 20).map((seed) => seed.symbol)),
    ...changeContext?.tests ?? []
  ], (test) => test.file).slice(0, 8);
  const tests = testEvidence.map((test) => test.file);
  const confidence = confidenceOf(primarySymbols, relationships, changeContext);
  const partial = {
    root: index.root,
    task,
    route,
    primarySymbols,
    relevantFiles,
    relationships,
    changeContext,
    tests,
    testEvidence,
    confidence,
    warnings
  };
  const pack = await selectContextPack(index, partial, budgetChars, maxFiles, graph ?? void 0);
  const selected = (file, name2, kind) => pack.items.some((item) => item.file === file && (!name2 || item.name === name2) && (!kind || item.kind === kind));
  const selectedRelationships = relationships.filter((row) => pack.items.some((item) => item.text === row.text));
  const selectedChange = changeContext ? {
    ...changeContext,
    evidence: pack.evidence,
    changed: changeContext.changed.filter((row) => pack.items.some((item) => item.file === row.symbol.file && item.name === row.symbol.name && item.side === row.side && item.change === row.change)),
    unmapped: [],
    directCallers: [],
    importDependents: [],
    paths: [],
    impact: [],
    tests: changeContext.tests.filter((test) => selected(test.file, void 0, "test")),
    warnings: pack.gaps
  } : null;
  return {
    ...partial,
    pack,
    route: {
      ...route,
      exactSymbolNames: route.exactSymbolNames.filter((name2) => pack.items.some((item) => item.name === name2)),
      mentionedFiles: route.mentionedFiles.filter((file) => pack.items.some((item) => item.file && fileMentionMatches(item.file, [file])))
    },
    primarySymbols: primarySymbols.filter((seed) => selected(seed.symbol.file, seed.symbol.name, "primary")),
    relevantFiles: relevantFiles.filter((file) => selected(file.path)),
    relationships: selectedRelationships,
    changeContext: selectedChange,
    tests: tests.filter((file) => selected(file, void 0, "test")),
    testEvidence: testEvidence.filter((test) => selected(test.file, void 0, "test")),
    confidence: confidenceOf([], selectedRelationships, null),
    warnings: pack.gaps,
    budget: { usedChars: pack.budget.usedChars, budgetChars, truncated: pack.budget.truncated }
  };
}
function renderTaskContext(result) {
  return renderContextPack(result.pack);
}

// src/tools.ts
import { defineTool } from "@deepseek-ai/dsh-tools";
import path14 from "path";

// src/config.ts
import Schema from "@deepseek-ai/schemastery";
var Config = Schema.object({
  excludeDirs: Schema.array(Schema.string()).default([]).volatile(),
  mapTopFiles: Schema.number().default(24).volatile(),
  mapMaxChars: Schema.number().default(3200).volatile(),
  mapTtlMs: Schema.number().default(6e4).volatile(),
  autoInject: Schema.boolean().default(true).volatile(),
  codeHealth: Schema.boolean().default(false).volatile(),
  toolSurface: Schema.string().default("full").volatile(),
  externalWatch: Schema.boolean().default(true).volatile(),
  watchDebounceMs: Schema.number().default(120).volatile(),
  storageMode: Schema.string().default("dsh-data").volatile(),
  cacheDir: Schema.string().default("").volatile()
});
var DEFAULTS = {
  excludeDirs: [],
  mapTopFiles: 24,
  mapMaxChars: 3200,
  mapTtlMs: 6e4,
  autoInject: true,
  codeHealth: false,
  toolSurface: "full",
  externalWatch: true,
  watchDebounceMs: 120,
  storageMode: "dsh-data",
  cacheDir: ""
};
var state = { current: { ...DEFAULTS } };
function applyConfig(partial) {
  const resolved = partial ? Object.fromEntries(Object.entries(partial).map(([key, value]) => [key, unwrapVolatile(value)])) : void 0;
  state.current = {
    ...DEFAULTS,
    ...resolved ?? {},
    excludeDirs: [...DEFAULTS.excludeDirs, ...resolved?.excludeDirs ?? []]
  };
  if (!Number.isFinite(state.current.mapTopFiles) || state.current.mapTopFiles < 1) {
    state.current.mapTopFiles = DEFAULTS.mapTopFiles;
  }
  if (!Number.isFinite(state.current.mapMaxChars) || state.current.mapMaxChars < 200) {
    state.current.mapMaxChars = DEFAULTS.mapMaxChars;
  }
  if (!Number.isFinite(state.current.mapTtlMs) || state.current.mapTtlMs < 1e3) {
    state.current.mapTtlMs = DEFAULTS.mapTtlMs;
  }
  if (state.current.toolSurface !== "full" && state.current.toolSurface !== "compact") {
    state.current.toolSurface = DEFAULTS.toolSurface;
  }
  if (typeof state.current.externalWatch !== "boolean") state.current.externalWatch = DEFAULTS.externalWatch;
  if (!Number.isFinite(state.current.watchDebounceMs) || state.current.watchDebounceMs < 20) {
    state.current.watchDebounceMs = DEFAULTS.watchDebounceMs;
  }
  if (state.current.storageMode !== "dsh-data" && state.current.storageMode !== "repo") {
    state.current.storageMode = DEFAULTS.storageMode;
  }
  state.current.cacheDir = typeof state.current.cacheDir === "string" ? state.current.cacheDir.trim() : DEFAULTS.cacheDir;
}
function unwrapVolatile(value) {
  if (typeof value !== "object" || value === null || !("get" in value) || typeof value.get !== "function") {
    return value;
  }
  return value.get();
}
function getConfig() {
  return state.current;
}
function indexOptions() {
  return { excludeDirs: state.current.excludeDirs };
}

// src/repo-context.ts
import { realpath as realpath3 } from "fs/promises";
import path12 from "path";
import chokidar from "chokidar";
function ignoredRelativePath(rel, options) {
  const components = rel.split(/[\\/]+/).filter(Boolean);
  const excluded = /* @__PURE__ */ new Set([...DEFAULT_EXCLUDED_DIRS, ...options.excludeDirs ?? []]);
  return components.some((component) => excluded.has(component));
}
async function canonicalRepoRoot(root) {
  const resolved = await realpath3(path12.resolve(root));
  return path12.normalize(resolved);
}
function freezeSnapshot(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freezeSnapshot(child);
  Object.freeze(value);
}
var RepoContextManager = class {
  contexts = /* @__PURE__ */ new Map();
  options;
  disposed = false;
  shutdown;
  closing = /* @__PURE__ */ new Set();
  watcherExclusions;
  constructor(options) {
    this.watcherExclusions = JSON.stringify(options.indexOptions().excludeDirs ?? []);
    this.options = {
      indexOptions: options.indexOptions,
      resolveCacheLocation: options.resolveCacheLocation ?? ((repoRoot) => resolveCacheLocation(repoRoot)),
      watch: options.watch ?? true,
      debounceMs: Math.max(20, options.debounceMs ?? 120),
      maxContexts: Math.max(1, options.maxContexts ?? 4),
      onRefresh: options.onRefresh
    };
  }
  async get(root, force = false, session) {
    if (this.disposed) throw new Error("repo context manager is disposed");
    const canonical = await canonicalRepoRoot(root);
    if (this.disposed) throw new Error("repo context manager is disposed");
    const key = cacheKeyForRoot(canonical);
    let context = this.contexts.get(key);
    if (!context) {
      context = {
        root: canonical,
        index: null,
        lastCacheLocation: null,
        lastRefreshAt: 0,
        dirtyFiles: /* @__PURE__ */ new Set(),
        ignoreMatcherCache: /* @__PURE__ */ new Map(),
        watcher: null,
        debounceTimer: null,
        refresh: null,
        disposed: false,
        generation: 0,
        lastUsedAt: Date.now()
      };
      this.contexts.set(key, context);
      this.attachWatcher(context);
      this.evictInactive();
    } else {
      this.contexts.delete(key);
      this.contexts.set(key, context);
      context.lastUsedAt = Date.now();
    }
    let index = await this.refresh(context, force, false);
    while (!context.disposed && context.dirtyFiles.size > 0) {
      if (context.refresh) index = await context.refresh;
      else index = await this.refresh(context, false, false);
    }
    if (this.disposed) throw new Error("repo context manager is disposed");
    const location = context.lastCacheLocation ?? this.options.resolveCacheLocation(context.root);
    await recordCacheAccess(location, {
      canonicalRoot: context.root,
      index,
      sessionId: session?.sessionId,
      cwd: session?.cwd
    }).catch(() => null);
    return index;
  }
  getContext(root) {
    const key = cacheKeyForRoot(path12.resolve(root));
    return this.contexts.get(key);
  }
  dispose() {
    if (this.shutdown) return this.shutdown;
    this.disposed = true;
    const contexts = [...this.contexts.values()];
    this.contexts.clear();
    this.shutdown = Promise.all([...this.closing, ...contexts.map((context) => this.disposeContext(context))]).then(() => {
    });
    return this.shutdown;
  }
  closeInBackground(work) {
    const closing = work.catch((error) => {
      console.warn("[dsh-code-index] watcher cleanup failed:", error);
    });
    this.closing.add(closing);
    void closing.then(() => this.closing.delete(closing));
  }
  reconfigure(options) {
    if (this.disposed) return;
    if (options.debounceMs !== void 0) this.options.debounceMs = Math.max(20, options.debounceMs);
    const exclusions = JSON.stringify(this.options.indexOptions().excludeDirs ?? []);
    const watch = options.watch ?? this.options.watch;
    if (watch === this.options.watch && exclusions === this.watcherExclusions) return;
    this.options.watch = watch;
    this.watcherExclusions = exclusions;
    for (const context of this.contexts.values()) {
      if (context.debounceTimer) clearTimeout(context.debounceTimer);
      context.debounceTimer = null;
      const watcher = context.watcher;
      context.watcher = null;
      if (watcher) this.closeInBackground(watcher.close());
      if (watch) this.attachWatcher(context);
    }
  }
  async refresh(context, force = false, recordBackground = true) {
    if (context.refresh) {
      const index = await context.refresh;
      return force && !context.disposed ? this.refresh(context, true, recordBackground) : index;
    }
    const generation = context.generation;
    const dirty = force ? /* @__PURE__ */ new Set(["*"]) : new Set(context.dirtyFiles);
    context.dirtyFiles.clear();
    const location = this.options.resolveCacheLocation(context.root);
    const options = this.options.indexOptions();
    const exclusions = JSON.stringify(options.excludeDirs ?? []);
    const previous = context.lastCacheLocation?.cachePath === location.cachePath ? context.index : null;
    const promise = buildIndexWithCache(context.root, options, location.indexesDir, dirty, previous).then((index) => {
      freezeSnapshot(index);
      if (!context.disposed && context.generation === generation) {
        if (this.options.resolveCacheLocation(context.root).cachePath !== location.cachePath || JSON.stringify(this.options.indexOptions().excludeDirs ?? []) !== exclusions) {
          context.dirtyFiles.add("");
          return index;
        }
        context.index = index;
        context.lastCacheLocation = location;
        context.lastRefreshAt = Date.now();
        if (recordBackground && location.registryPath) {
          void recordCacheAccess(location, { canonicalRoot: context.root, index }).catch(() => null);
        }
        this.options.onRefresh?.(context.root, index);
      }
      return index;
    }).finally(() => {
      if (context.refresh === promise) context.refresh = null;
      if (!context.disposed && context.dirtyFiles.size > 0) this.scheduleRefresh(context);
    });
    context.refresh = promise;
    return promise;
  }
  attachWatcher(context) {
    if (!this.options.watch) return;
    const options = this.options.indexOptions();
    const ignored = (absolute, stats) => {
      const rel = path12.relative(context.root, absolute);
      return rel === ".." || rel.startsWith(`..${path12.sep}`) || path12.isAbsolute(rel) || ignoredRelativePath(rel, options) || stats !== void 0 && isGitIgnoredPath(context.root, rel, context.ignoreMatcherCache, stats.isDirectory());
    };
    const watcher = chokidar.watch(context.root, {
      ignored,
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: { stabilityThreshold: 60, pollInterval: 20 },
      followSymlinks: false
    });
    context.watcher = watcher;
    watcher.on("all", (event, absolute) => {
      if (context.disposed || context.watcher !== watcher || !["add", "change", "unlink"].includes(event)) return;
      const rel = path12.relative(context.root, absolute).split(path12.sep).join("/");
      if (!rel || ignoredRelativePath(rel, this.options.indexOptions()) || isGitIgnoredPath(context.root, rel, context.ignoreMatcherCache)) return;
      if (path12.posix.basename(rel) !== ".gitignore" && !SUPPORTED_EXTS.has(path12.extname(rel).toLowerCase()) && !isResolutionConfigPath(rel, context.index?.resolution?.configFiles)) return;
      context.dirtyFiles.add(rel);
      this.scheduleRefresh(context);
    });
    watcher.on("error", (error) => {
      if (!context.disposed) console.warn(`[dsh-code-index] watcher failed for ${context.root}: ${String(error)}`);
    });
  }
  scheduleRefresh(context) {
    if (context.disposed || this.disposed) return;
    if (context.debounceTimer) clearTimeout(context.debounceTimer);
    context.debounceTimer = setTimeout(() => {
      context.debounceTimer = null;
      void this.refresh(context).catch((error) => {
        if (!context.disposed) console.warn(`[dsh-code-index] refresh failed for ${context.root}: ${String(error)}`);
      });
    }, this.options.debounceMs);
  }
  evictInactive() {
    while (this.contexts.size > this.options.maxContexts) {
      const oldest = this.contexts.entries().next().value;
      if (!oldest) return;
      this.contexts.delete(oldest[0]);
      this.closeInBackground(this.disposeContext(oldest[1]));
    }
  }
  async disposeContext(context) {
    context.disposed = true;
    context.generation++;
    if (context.debounceTimer) clearTimeout(context.debounceTimer);
    context.debounceTimer = null;
    const watcher = context.watcher;
    context.watcher = null;
    try {
      await watcher?.close();
    } finally {
      await context.refresh?.catch(() => void 0);
    }
    context.dirtyFiles.clear();
    context.ignoreMatcherCache.clear();
    context.index = null;
  }
};

// src/impact-xray-model.ts
var XRAY_LIMITS = { nodes: 32, edges: 48, paths: 12, evidenceChars: 900, metadataBytes: 96e3 };

// src/impact-xray.ts
async function buildImpactXray(index, result) {
  const view = {
    card: "impact-xray",
    version: 2,
    root: result.root,
    source: result.source,
    nodes: [],
    edges: [],
    tests: [],
    imports: [],
    paths: [],
    unmapped: [],
    gaps: result.warnings.slice(0, 12),
    truncated: false,
    bounds: { analysis: { ...result.truncated }, projection: false, totals: {
      changed: result.changed.length,
      callers: result.directCallers.length,
      impact: result.impact.length,
      imports: result.importDependents.length,
      tests: result.tests.length,
      paths: result.paths.length,
      unmapped: result.unmapped.length
    } }
  };
  const read = sourceReader(index);
  if (result.evidence) {
    view.evidence = result.evidence;
    view.gaps.push(...renderEvidenceSummary(result.evidence).split("\n"));
  }
  const files = new Map(index.files.map((f) => [f.path, f]));
  const symbols = new Map(index.files.flatMap((f) => f.symbols.map((s) => [s.id, s])));
  const changedFiles = new Set(result.changed.map((r) => r.symbol.file).concat(result.unmapped.map((r) => r.file)));
  const impactFiles = new Set([...result.directCallers, ...result.impact].map((r) => r.symbol.file));
  const fileSet = /* @__PURE__ */ new Set([...files.keys(), ...changedFiles]);
  const testFiles = new Set(result.tests.map((t) => t.file));
  const changed = new Set(result.changed.filter((r) => r.side === "current").map((r) => r.symbol.id));
  const depths = new Map([...result.directCallers, ...result.impact].map((r) => [r.symbol.id, r.depth]));
  const nodes = /* @__PURE__ */ new Map();
  const clip = () => {
    view.bounds.projection = true;
  };
  const evidence = async (file, line, type, side = "current") => {
    const ref = side === "base" ? result.baseRef : void 0;
    const entry = { file, line, startLine: Math.max(1, line - 2), side, type, ...ref ? { ref } : {} };
    const lines = await read(file, side, ref);
    if (!lines) return { ...entry, gap: "source-unavailable" };
    if (line < 1 || line > lines.length) return { ...entry, gap: "line-unavailable" };
    const code = lines.slice(entry.startLine - 1, line + 3).join("\n");
    return code.length <= XRAY_LIMITS.evidenceChars ? { ...entry, code } : { ...entry, gap: "source-budget" };
  };
  const addNode = async (s, reason, side = "current", extra = {}) => {
    const id = `${side}:${s.id}`;
    if (nodes.has(id)) return id;
    if (view.nodes.length >= XRAY_LIMITS.nodes) {
      clip();
      return null;
    }
    const isChanged = side === "base" || changed.has(s.id);
    const node = {
      id,
      name: s.name,
      kind: s.kind,
      file: s.file,
      line: s.line,
      changed: isChanged,
      category: isChanged ? "change" : testFiles.has(s.file) ? "test" : (depths.get(s.id) ?? 1) > 1 ? "impact" : "caller",
      depth: isChanged ? 0 : depths.get(s.id) ?? 1,
      reason,
      evidence: await evidence(s.file, s.line, "declaration", side),
      ...extra
    };
    nodes.set(id, node);
    view.nodes.push(node);
    return id;
  };
  for (const row of result.changed.slice(0, 12)) await addNode(
    row.symbol,
    result.source === "files" || result.source === "symbols" ? "explicit-selection" : "diff-mapping",
    row.side,
    { change: row.change }
  );
  if (result.changed.length > 12) clip();
  const hopKeys = /* @__PURE__ */ new Map();
  const keyOf = (hop) => JSON.stringify([hop.fromId, hop.toId, hop.callSite, hop.resolution, hop.reason]);
  const hops = [...result.directCallers, ...result.impact].map((r) => r.via).concat(result.paths.flatMap((r) => r.hops));
  for (const hop of hops) {
    const key = keyOf(hop);
    if (hopKeys.has(key)) continue;
    if (view.edges.length >= 32) {
      clip();
      continue;
    }
    const from = hop.fromId === null ? void 0 : symbols.get(hop.fromId), to = symbols.get(hop.toId);
    if (!from || !to) {
      view.gaps.push("endpoint-unavailable");
      continue;
    }
    const missing = new Set([from.id, to.id].filter((id) => !nodes.has(`current:${id}`))).size;
    if (view.nodes.length + missing > 24) {
      clip();
      continue;
    }
    const fromId = await addNode(from, hop.reason), toId = await addNode(to, hop.reason);
    if (fromId && toId) {
      const id = `call:${view.edges.length}`;
      view.edges.push({
        id,
        from: fromId,
        to: toId,
        kind: "call",
        resolution: hop.resolution,
        reason: hop.reason,
        evidence: await evidence(hop.callSite.file, hop.callSite.line, "call-site")
      });
      hopKeys.set(key, id);
    }
  }
  for (const p of result.paths.slice(0, XRAY_LIMITS.paths)) {
    const edgeIds = p.hops.map((h) => hopKeys.get(keyOf(h))).filter((id) => id !== void 0);
    view.paths.push({
      id: `path:${view.paths.length}`,
      from: p.entry.name,
      to: p.changed.name,
      edgeIds,
      resolution: p.resolution,
      omitted: edgeIds.length !== p.hops.length
    });
  }
  if (result.paths.length > XRAY_LIMITS.paths) clip();
  const fileNode = async (file, line = 1, reason = "module", supplied) => {
    const side = files.has(file) ? "current" : "base";
    const id = `file:${side}:${file}`;
    if (nodes.has(id)) return id;
    if (view.nodes.length >= XRAY_LIMITS.nodes) {
      clip();
      return null;
    }
    const n = {
      id,
      name: file,
      kind: "module",
      file,
      line,
      changed: changedFiles.has(file),
      category: testFiles.has(file) ? "test" : "module",
      reason,
      evidence: supplied ?? await evidence(file, line, "declaration", side)
    };
    nodes.set(id, n);
    view.nodes.push(n);
    return id;
  };
  for (const row of result.importDependents.slice(0, 8)) {
    const site = files.get(row.file)?.importDetails?.find((i) => i.specifier === row.specifier);
    const from = await fileNode(row.file, site?.line ?? 1, "import-dependent");
    const to = await fileNode(row.changedFile, 1, "changed-module");
    let edgeId;
    if (site && from && to && view.edges.length < XRAY_LIMITS.edges) {
      edgeId = `import:${view.edges.length}`;
      view.edges.push({
        id: edgeId,
        from,
        to,
        kind: "import",
        resolution: row.resolution,
        reason: "imports-changed-file",
        evidence: await evidence(row.file, site.line, "import-site")
      });
    } else view.gaps.push("import-site-unavailable");
    view.imports.push({ ...row, ...edgeId ? { edgeId } : {} });
  }
  for (const row of result.tests.slice(0, 8)) {
    const file = files.get(row.file);
    const targets = row.reason === "imports-changed-file" ? changedFiles : row.reason === "imports-impact-file" ? impactFiles : /* @__PURE__ */ new Set();
    const site = file?.importDetails?.find((i) => resolveImportTargets(i.specifier, row.file, fileSet, index.resolution).some((target) => targets.has(target)));
    const call = row.reason === "references-symbol-name" ? file?.calls?.find((c) => result.changed.some((s) => s.symbol.name === c.name)) : void 0;
    const line = site?.line ?? call?.line ?? 1;
    const e = await evidence(row.file, line, site ? "import-site" : "test-lead");
    const nodeId = await fileNode(row.file, line, row.reason, e);
    if (nodeId) {
      const n = nodes.get(nodeId);
      n.reason = row.reason;
      n.resolution = row.resolution;
      n.evidence = e;
      n.line = line;
    }
    view.tests.push({ ...row, ...nodeId ? { nodeId } : {} });
  }
  if (result.importDependents.length > 8 || result.tests.length > 8) clip();
  for (const row of result.unmapped.slice(0, 8)) view.unmapped.push({
    ...row,
    ranges: row.ranges.slice(0, 16),
    evidence: await evidence(row.file, row.ranges[0]?.startLine ?? 1, "unmapped-change", row.side)
  });
  if (result.unmapped.length > 8 || result.unmapped.some((r) => r.ranges.length > 16)) clip();
  const crossPackage = computeCrossPackageImpact(index, result, 12);
  if (crossPackage.length > 0) {
    view.crossPackageImpact = crossPackage;
    view.gaps.push(`Cross-package impact: ${crossPackage.slice(0, 4).map(formatCrossPackageImpact).join("; ")}`);
  }
  view.gaps = [...new Set(view.gaps)].slice(0, 20);
  view.truncated = view.bounds.projection || Object.values(result.truncated).some(Boolean);
  if (Buffer.byteLength(JSON.stringify(view)) > XRAY_LIMITS.metadataBytes) {
    delete view.crossPackageImpact;
    for (const e of [...view.nodes.map((n) => n.evidence), ...view.edges.map((e2) => e2.evidence), ...view.unmapped.map((u) => u.evidence)]) {
      delete e.code;
      e.gap = "source-budget";
    }
    clip();
    view.truncated = true;
    if (Buffer.byteLength(JSON.stringify(view)) > XRAY_LIMITS.metadataBytes) return {
      card: "impact-xray",
      version: 2,
      root: "",
      source: result.source,
      nodes: [],
      edges: [],
      tests: [],
      imports: [],
      gaps: ["metadata-budget"],
      truncated: true
    };
  }
  return view;
}

// src/review-brief.ts
import { execFile as execFile2 } from "child_process";
import { realpath as realpath4 } from "fs/promises";
import path13 from "path";
var REVIEW_LIMITS = {
  changes: 24,
  relations: 40,
  tests: 20,
  warnings: 12,
  cycles: 4,
  crossPackage: 12
};
var MAX_CYCLE_DISPLAY_FILES = 5;
function git(root, args) {
  return new Promise((resolve, reject) => {
    execFile2("git", args, {
      cwd: root,
      encoding: "utf8",
      timeout: 3e3,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
  });
}
async function repositoryInfo(index, change) {
  const repository = {
    root: index.root,
    head: null,
    baseRef: change.baseRef ?? null,
    dirty: null,
    indexedAt: index.generatedAt,
    observedAt: Date.now(),
    snapshot: "non-atomic"
  };
  if (change.source === "diff") return repository;
  try {
    const top = (await git(index.root, ["rev-parse", "--show-toplevel"])).trim();
    if (await realpath4(top) !== await realpath4(index.root)) return repository;
    try {
      const head = (await git(index.root, ["rev-parse", "--verify", "HEAD^{commit}"])).trim();
      if (/^[a-f0-9]{40,64}$/i.test(head)) repository.head = head;
    } catch {
    }
    try {
      repository.dirty = (await git(index.root, [
        "status",
        "--porcelain=v1",
        "-z",
        "--untracked-files=normal",
        "--",
        ".",
        ":(exclude).dsh-code-index"
      ])).length > 0;
    } catch {
    }
  } catch {
  }
  repository.observedAt = Date.now();
  return repository;
}
function detectChangedCycles(index, change) {
  const changedFiles = /* @__PURE__ */ new Set();
  for (const row of change.changed) {
    if (row.side === "current") changedFiles.add(row.symbol.file);
  }
  for (const row of change.unmapped) {
    if (row.side === "current") changedFiles.add(row.file);
  }
  if (changedFiles.size === 0) return [];
  const warnings = [];
  for (const cycle of findCycles(index)) {
    const touched = cycle.filter((file) => changedFiles.has(file)).sort((a, b) => a.localeCompare(b));
    if (touched.length === 0) continue;
    const untouched = cycle.filter((file) => !changedFiles.has(file)).sort((a, b) => a.localeCompare(b));
    const ordered = [...touched, ...untouched];
    const shown = ordered.slice(0, MAX_CYCLE_DISPLAY_FILES);
    warnings.push({
      files: shown,
      changedFiles: touched,
      totalFiles: cycle.length,
      truncated: cycle.length > shown.length
    });
  }
  return warnings.slice(0, REVIEW_LIMITS.cycles);
}
function formatCycleWarning(entry) {
  const chain = entry.files.join(" -> ");
  return `cycle-warning: ${chain}${entry.truncated ? ` (+${entry.totalFiles - entry.files.length} more)` : ""}`;
}
function shortRef(ref) {
  if (!ref) return null;
  return /^[a-f0-9]{13,}$/i.test(ref) ? ref.slice(0, 12) : ref;
}
function compactIso(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}
function renderReviewBrief(brief) {
  if (brief.status === "omitted") return "Review Brief omitted: budget. Static only; tests not run.";
  const r = brief.repository, s = brief.summary;
  const headShort = shortRef(r.head);
  const baseShort = shortRef(r.baseRef);
  const gitLine = headShort && baseShort && r.head === r.baseRef ? `Git: HEAD=base ${headShort}; dirty=${r.dirty ?? "unknown"}` : `Git: HEAD=${headShort ?? "n/a"}; base=${baseShort ?? "n/a"}; dirty=${r.dirty ?? "unknown"}`;
  const idxTime = compactIso(r.indexedAt);
  const obsTime = compactIso(r.observedAt);
  const timeLine = Math.abs(r.observedAt - r.indexedAt) < 6e4 ? `Time: ${idxTime}` : `Time: indexed ${idxTime}; observed ${obsTime}`;
  const indexParts = [];
  if (s.index.parsed) indexParts.push(`${s.index.parsed} parsed`);
  if (s.index.partial) indexParts.push(`${s.index.partial} partial`);
  if (s.index.failed) indexParts.push(`${s.index.failed} failed`);
  if (s.index.unknown) indexParts.push(`${s.index.unknown} unknown`);
  const lines = [
    "Review Brief [static-only; non-atomic; tests not-run]",
    `Repo: ${r.root}`,
    gitLine,
    timeLine,
    `Scope(${s.source}): ${s.changes} changes, ${s.relations} relations, ${s.tests} tests${s.unmapped ? `, ${s.unmapped} unmapped` : ""} | Index: ${indexParts.join(", ") || "0"}`
  ];
  if (s.relations === 0) lines.push("0 static relations (not proof of no callers or runtime impact).");
  for (const row of brief.changes) {
    lines.push(
      `Change: ${row.change} ${row.name} ${row.file}:${row.startLine}-${row.endLine} [${row.side}${row.ref ? ` @${shortRef(row.ref)}` : ""}; ${row.mode}]`,
      row.code ?? `Signature (${row.sourceGap}): ${row.signature ?? ""}`
    );
  }
  for (const row of brief.relations) {
    if (row.kind === "call") {
      const loc = row.via.callSite.file === row.file ? `${row.file}:${row.line}@${row.via.callSite.line}` : `${row.file}:${row.line} @${row.via.callSite.file}:${row.via.callSite.line}`;
      const grade = row.depth === 1 || row.via.resolution === row.resolution ? row.resolution : `path ${row.resolution}; hop ${row.via.resolution}`;
      lines.push(`Impact(d${row.depth}): ${row.name} ${loc} [${grade}; ${row.via.reason}${row.via.via ? `; via: ${row.via.via}` : ""}]`);
    } else {
      lines.push(`Import: ${row.file} -> ${row.changedFile} (${row.specifier}) [${row.resolution}${row.via ? `; via: ${row.via}` : ""}]`);
    }
  }
  if (brief.crossPackageImpact?.length) {
    lines.push("Cross-package impact:");
    for (const row of brief.crossPackageImpact) lines.push(`  ${formatCrossPackageImpact(row)}`);
  }
  for (const row of brief.tests) {
    lines.push(`Test(not-run): ${row.file} [${row.resolution}; ${row.reason}]${row.commandLead ? ` \u2014 lead: ${row.commandLead}` : ""}`);
  }
  for (const warning of brief.warnings) lines.push(`Warning: ${warning}`);
  const omittedParts = [];
  if (brief.omitted.changes) omittedParts.push(`${brief.omitted.changes} changes`);
  if (brief.omitted.relations) omittedParts.push(`${brief.omitted.relations} relations`);
  if (brief.omitted.tests) omittedParts.push(`${brief.omitted.tests} tests`);
  if (brief.omitted.warnings) omittedParts.push(`${brief.omitted.warnings} warnings`);
  if (brief.omitted.sourceBodies) omittedParts.push(`${brief.omitted.sourceBodies} source bodies`);
  if (omittedParts.length > 0) lines.push(`Omitted: ${omittedParts.join(", ")}`);
  if (brief.gaps.length > 0) lines.push(`Gaps: ${brief.gaps.join("; ")}`);
  lines.push(`Budget: ${brief.budget.usedChars}/${brief.budget.limit}`);
  return lines.join("\n");
}
function account2(brief) {
  for (let n = 0; n < 8; n++) {
    const output = { text: renderReviewBrief(brief), brief };
    const used = JSON.stringify(output).length;
    if (used === brief.budget.usedChars) return output;
    brief.budget.usedChars = used;
  }
  return { text: renderReviewBrief(brief), brief };
}
async function buildReviewBrief(index, change, budgetChars = 5e3) {
  if (path13.resolve(index.root) !== path13.resolve(change.root)) throw new Error("review root mismatch");
  const limit = Number.isFinite(budgetChars) ? Math.max(300, Math.min(2e4, Math.floor(budgetChars))) : 5e3;
  const fallback = () => account2({
    version: 1,
    status: "omitted",
    scope: "indexed-static-only",
    verification: "not-run",
    gaps: ["budget: all evidence and repository metadata omitted"],
    budget: { limit, usedChars: 0 }
  });
  const repository = await repositoryInfo(index, change);
  const indexStatus = { parsed: 0, partial: 0, failed: 0, unknown: 0 };
  for (const file of index.files) indexStatus[file.diagnostic?.status ?? "unknown"]++;
  const relations = [...change.directCallers, ...change.impact].map((row) => ({
    kind: "call",
    name: row.symbol.name,
    file: row.symbol.file,
    line: row.symbol.line,
    depth: row.depth,
    resolution: row.resolution,
    via: row.via
  }));
  relations.push(...change.importDependents.map((row) => ({ kind: "import", ...row })));
  const { leads: testLeads, hasUnresolvedRunner } = await deriveCommandLeads(index.root, change.tests);
  const baseTests = testLeads.map(({ commandLead: _omit, ...rest }) => rest);
  const cycles = detectChangedCycles(index, change);
  const cycleWarningTexts = cycles.map(formatCycleWarning);
  const allWarnings = [...cycleWarningTexts, ...change.warnings];
  const crossPackages = computeCrossPackageImpact(index, change, REVIEW_LIMITS.crossPackage);
  const upstreamGaps = new Set(change.evidence?.gaps?.map((gap) => gap.code) ?? []);
  upstreamGaps.add("non-atomic-snapshot");
  if (change.source === "diff") upstreamGaps.add("git-metadata-not-collected-for-inline-diff");
  else {
    if (!repository.head) upstreamGaps.add("HEAD-unavailable");
    if (repository.dirty === null) upstreamGaps.add("dirty-status-unavailable");
  }
  if (change.unmapped.length) upstreamGaps.add("unmapped-changes");
  if (change.paths.length) upstreamGaps.add("entry-paths-omitted");
  if (Object.values(change.truncated).some(Boolean)) upstreamGaps.add("upstream-analysis-truncated");
  if (indexStatus.partial || indexStatus.failed) upstreamGaps.add("parse-diagnostics");
  if (indexStatus.unknown) upstreamGaps.add("parse-status-unknown");
  if (!change.changed.length) upstreamGaps.add("no-changed-symbols");
  if (!change.tests.length) upstreamGaps.add("no-test-candidates");
  if (hasUnresolvedRunner) upstreamGaps.add("verification-command-unavailable");
  if (relations.some((row) => row.kind === "call" ? Boolean(row.via.ambiguousAlias) : Boolean(row.ambiguousAlias))) {
    upstreamGaps.add("ambiguous-alias");
  }
  if (change.changed.length > REVIEW_LIMITS.changes || relations.length > REVIEW_LIMITS.relations || change.tests.length > REVIEW_LIMITS.tests || allWarnings.length > REVIEW_LIMITS.warnings) upstreamGaps.add("projection-row-cap");
  const brief = {
    version: 1,
    status: "bounded",
    scope: "indexed-static-only",
    verification: "not-run",
    repository,
    summary: {
      source: change.source,
      changes: change.changed.length,
      relations: relations.length,
      tests: change.tests.length,
      unmapped: change.unmapped.length,
      index: indexStatus
    },
    changes: [],
    relations: [],
    tests: [],
    warnings: [],
    gaps: [],
    omitted: { changes: 0, relations: 0, tests: 0, warnings: 0, sourceBodies: 0 },
    budget: { limit, usedChars: 0 }
  };
  let commandLeadTrimmed = false;
  let crossPackageTrimmed = false;
  const output = () => {
    brief.omitted = {
      changes: change.changed.length - brief.changes.length,
      relations: relations.length - brief.relations.length,
      tests: change.tests.length - brief.tests.length,
      warnings: allWarnings.length - brief.warnings.length,
      sourceBodies: change.changed.length - brief.changes.filter((row) => row.code !== void 0).length
    };
    const gaps = new Set(upstreamGaps);
    if (Object.values(brief.omitted).some(Boolean)) gaps.add("evidence-omitted");
    if (commandLeadTrimmed) gaps.add("command-lead-budget");
    if (crossPackageTrimmed) gaps.add("cross-package-impact-budget");
    for (const row of brief.changes) {
      if (row.sourceGap) {
        gaps.add(row.sourceGap);
        gaps.add("signature-only");
      }
      if (row.mode === "window") gaps.add("source-window");
    }
    brief.gaps = [...gaps].sort();
    return account2(brief);
  };
  const fits = () => output().brief.budget.usedChars <= limit;
  if (!fits()) return fallback();
  const add = (rows, row) => {
    rows.push(row);
    if (fits()) return true;
    rows.pop();
    return false;
  };
  if (baseTests[0]) add(brief.tests, { ...baseTests[0] });
  if (relations[0]) add(brief.relations, relations[0]);
  const read = sourceReader(index);
  for (const row of change.changed.slice(0, REVIEW_LIMITS.changes)) {
    const lines = await read(row.symbol.file, row.side, row.side === "base" ? change.baseRef : void 0);
    const sourceAvailable = lines !== null && row.symbol.line >= 1 && row.symbol.endLine >= row.symbol.line && row.symbol.endLine <= lines.length;
    for (const variant of excerptVariants(lines, row.symbol, row.side, row.side === "base" ? change.baseRef : void 0, row.focusLine)) {
      const candidate = {
        ...variant,
        name: row.symbol.name,
        change: row.change,
        ...variant.mode === "signature" ? { sourceGap: !sourceAvailable ? "source-unavailable" : "source-budget" } : {}
      };
      if (add(brief.changes, candidate)) break;
    }
  }
  for (let n = 0; n < Math.max(REVIEW_LIMITS.relations, REVIEW_LIMITS.tests); n++) {
    const relation = relations[n], test = baseTests[n];
    if (n < REVIEW_LIMITS.relations && relation && !brief.relations.includes(relation)) add(brief.relations, relation);
    if (n < REVIEW_LIMITS.tests && test && !brief.tests.some((t) => t.file === test.file && t.reason === test.reason)) add(brief.tests, { ...test });
  }
  for (const warning of allWarnings.slice(0, REVIEW_LIMITS.warnings)) add(brief.warnings, warning);
  if (cycles.length > 0) {
    brief.cycleWarnings = [];
    for (const cycle of cycles) {
      if (!add(brief.cycleWarnings, cycle)) break;
    }
    if (brief.cycleWarnings.length === 0) delete brief.cycleWarnings;
  }
  if (crossPackages.length > 0) {
    brief.crossPackageImpact = [];
    for (const row of crossPackages) {
      if (!add(brief.crossPackageImpact, row)) {
        crossPackageTrimmed = true;
        if (!fits()) crossPackageTrimmed = false;
        break;
      }
    }
    if (brief.crossPackageImpact.length < crossPackages.length && !crossPackageTrimmed) {
      crossPackageTrimmed = true;
      if (!fits()) crossPackageTrimmed = false;
    }
    if (brief.crossPackageImpact.length === 0) delete brief.crossPackageImpact;
  }
  const leadByFile = new Map(testLeads.map((lead) => [lead.file, lead.commandLead]));
  for (const row of brief.tests) {
    const lead = leadByFile.get(row.file);
    if (!lead) continue;
    row.commandLead = lead;
    if (!fits()) {
      delete row.commandLead;
      commandLeadTrimmed = true;
      if (!fits()) commandLeadTrimmed = false;
    }
  }
  return JSON.parse(JSON.stringify(output()));
}

// src/tools.ts
var activeRepoContexts = null;
var activeHostDataDirResolver;
function activateRepoContextManager(manager) {
  activeRepoContexts = manager;
}
function clearRepoContextManager(manager) {
  if (activeRepoContexts === manager) activeRepoContexts = null;
}
function setHostDataDirResolver(resolver) {
  activeHostDataDirResolver = resolver;
}
function clearHostDataDirResolver(resolver) {
  if (activeHostDataDirResolver === resolver) activeHostDataDirResolver = void 0;
}
function resolveConfiguredCacheLocation(root) {
  const cfg = getConfig();
  return resolveCacheLocation(root, {
    storageMode: cfg.storageMode,
    cacheDir: cfg.cacheDir,
    dshHomePath: activeHostDataDirResolver
  });
}
async function getIndex(root, force = false, session) {
  if (activeRepoContexts) return registerQuerySnapshot(await activeRepoContexts.get(root, force, session));
  const canonical = await canonicalRepoRoot(root).catch(() => path14.resolve(root));
  const location = resolveConfiguredCacheLocation(canonical);
  const index = await buildIndexWithCache(
    canonical,
    indexOptions(),
    location.indexesDir,
    force ? /* @__PURE__ */ new Set(["*"]) : void 0
  );
  await recordCacheAccess(location, {
    canonicalRoot: canonical,
    index,
    sessionId: session?.sessionId,
    cwd: session?.cwd
  }).catch(() => null);
  return index;
}
function invalidateIndexCache() {
}
function sessionRefFromExec(exec) {
  const session = exec.agent?.session ?? exec.session;
  const rawId = session?.header?.id ?? session?.id;
  const sessionId = typeof rawId === "string" && rawId.trim() ? rawId.trim() : void 0;
  const cwd = session?.header?.cwd ?? exec.cwd;
  return { sessionId, cwd };
}
async function resolveRoot(arg, exec) {
  const cwd = exec.agent?.session?.header?.cwd ?? exec.session?.header?.cwd ?? exec.cwd;
  const base = arg ?? cwd ?? process.cwd();
  const root = await findRepoRoot(base);
  if (!root) throw new Error(`no git repository found from ${path14.resolve(base)}`);
  return root;
}
function hitsToSearchMeta(hits) {
  const byFile = /* @__PURE__ */ new Map();
  for (const raw of hits) {
    const hit = raw;
    if (!hit.file || typeof hit.line !== "number") continue;
    const label = `${hit.kind ?? ""} ${hit.signature || hit.name || ""}`.trim();
    const list = byFile.get(hit.file) ?? [];
    list.push({ lineNumber: hit.line, line: label });
    byFile.set(hit.file, list);
  }
  return {
    shape: "matches",
    files: [...byFile.entries()].map(([path15, matches]) => ({ path: path15, matches })),
    truncated: false,
    total: hits.length
  };
}
function searchCardFromMeta(meta) {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return void 0;
  const record = meta;
  if (record.shape !== "matches" || !Array.isArray(record.files)) return void 0;
  const files = record.files.filter(
    (entry) => typeof entry === "object" && entry !== null && !Array.isArray(entry)
  );
  return {
    card: "search",
    shape: "matches",
    files,
    truncated: record.truncated === true,
    total: typeof record.total === "number" ? record.total : 0
  };
}
var tools = [
  defineTool({
    name: "code_index",
    description: "Inspect or rebuild the code index (auto-builds on first query). Returns repo path, counts, languages, and parse warnings.",
    parameters: {
      action: {
        type: "string",
        enum: ["status", "build"],
        description: '"status" (default) or "build" (rescan).'
      },
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      try {
        const root = await resolveRoot(args.repoRoot, exec);
        const session = sessionRefFromExec(exec);
        const index = await getIndex(root, args.action === "build", session);
        const canonical = await canonicalRepoRoot(root).catch(() => path14.resolve(root));
        const location = resolveConfiguredCacheLocation(canonical);
        const registry = location.registryPath ? await loadCacheRegistry(location.registryPath) : null;
        const entry = registry?.entries[location.hash];
        const linkedCount = entry?.sessionIds.length ?? 0;
        const sessionLine = linkedCount > 0 ? `sessions: ${linkedCount} linked${session.sessionId ? ` (current: ${session.sessionId})` : ""}` : session.sessionId ? `session: ${session.sessionId}` : null;
        const total = index.files.reduce((n, f) => n + f.symbols.length, 0);
        const langs = new Set(index.files.map((f) => f.lang));
        return [
          `repo: ${root}`,
          `files indexed: ${index.files.length}`,
          `symbols: ${total}`,
          `languages: ${[...langs].join(", ")}`,
          `cache: ${location.cachePath} (${location.mode})`,
          ...sessionLine ? [sessionLine] : [],
          index.files.length === 0 ? "no supported files found" : "index up to date",
          ...indexIntegrityWarnings(index)
        ].join("\n");
      } catch (error) {
        return `code_index: ${error.message ?? String(error)}`;
      }
    }
  }),
  defineTool({
    name: "code_symbols",
    description: "Filter symbols by name/path/kind/export and return sym:v1:... IDs (for code_change_context.symbols). Ranked: exported, score, caller fan-in, name.",
    parameters: {
      query: {
        type: "string",
        description: "Name substring (case-insensitive)."
      },
      file: {
        type: "string",
        description: 'Relative path substring, e.g. "src/core".'
      },
      kind: {
        type: "string",
        enum: ["function", "method", "class", "interface", "type", "enum", "variable", "field"],
        description: "Symbol kind."
      },
      exportedOnly: {
        type: "boolean",
        description: "Exported symbols only."
      },
      limit: {
        type: "number",
        description: "Max rows (default 50)."
      },
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      }
    },
    output: {
      schema: { type: "array" },
      render: (_args, value) => value.map((v) => ({
        type: "text",
        text: `${renderHit(v)}
  id: ${String(v.id)}`
      })),
      presentationMeta: (_args, value) => hitsToSearchMeta(value)
    },
    presentCall: (args) => ({
      card: "generic",
      title: args.kind ? `List ${args.kind} symbols` : "List symbols",
      kind: "search",
      rawInput: { query: args.query, file: args.file, kind: args.kind }
    }),
    presentResult: (_args, result) => searchCardFromMeta(result.meta),
    async execute(args, exec) {
      const root = await resolveRoot(args.repoRoot, exec);
      const index = await getIndex(root, false, sessionRefFromExec(exec));
      const hits = searchSymbols(
        index,
        { query: args.query, file: args.file, kind: args.kind, exportedOnly: args.exportedOnly },
        args.limit ?? 50
      );
      return hits;
    }
  }),
  defineTool({
    name: "code_search",
    description: "Ranked symbol lookup by name (exact > prefix > substring > subsequence; exported/fan-in first). No IDs; use code_symbols for IDs.",
    parameters: {
      query: {
        type: "string",
        required: true,
        description: "Symbol name or fragment."
      },
      limit: {
        type: "number",
        description: "Max hits (default 20)."
      },
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      }
    },
    output: {
      schema: { type: "array" },
      render: (_args, value) => value.map((v) => ({
        type: "text",
        text: renderHit(v)
      })),
      presentationMeta: (_args, value) => hitsToSearchMeta(value)
    },
    presentCall: (args) => ({
      card: "generic",
      title: `Search "${args.query}"`,
      kind: "search",
      rawInput: { query: args.query }
    }),
    presentResult: (_args, result) => searchCardFromMeta(result.meta),
    async execute(args, exec) {
      const root = await resolveRoot(args.repoRoot, exec);
      const index = await getIndex(root, false, sessionRefFromExec(exec));
      const hits = searchSymbols(index, { query: args.query }, args.limit ?? 20);
      return hits;
    }
  }),
  defineTool({
    name: "code_map",
    description: "Bounded ranked repo map (density + import PageRank). Call only if system prompt lacks a map or for another repoRoot.",
    parameters: {
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    async execute(args, exec) {
      try {
        const root = await resolveRoot(args.repoRoot, exec);
        const index = await getIndex(root, false, sessionRefFromExec(exec));
        const cfg = getConfig();
        const map = renderRepoMap(
          rankRepoMap(index, { topFiles: cfg.mapTopFiles }),
          { maxChars: cfg.mapMaxChars }
        );
        if (!map) return "no indexable symbols found in this repo";
        return map;
      } catch (error) {
        return `code_index: ${error.message ?? String(error)}`;
      }
    }
  }),
  defineTool({
    name: "code_refs",
    description: "Trace symbol callers/callees with file:line via binding-, alias-, and re-export-aware resolution ([via: ...] provenance).",
    parameters: {
      symbol: {
        type: "string",
        required: true,
        description: "Symbol name (case-sensitive)."
      },
      direction: {
        type: "string",
        enum: ["callers", "callees", "both"],
        description: 'Default "both".'
      },
      limit: {
        type: "number",
        description: "Max rows/side (default 50)."
      },
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    presentCall: (args) => ({
      card: "generic",
      title: `Refs ${args.symbol}`,
      kind: "search",
      rawInput: { symbol: args.symbol, direction: args.direction }
    }),
    async execute(args, exec) {
      try {
        const root = await resolveRoot(args.repoRoot, exec);
        const index = await getIndex(root, false, sessionRefFromExec(exec));
        const direction = args.direction ?? "both";
        const refs = queryRefs(index, args.symbol, args.limit ?? 50, direction);
        const count = (shown, total) => shown === total ? String(total) : `${shown} of ${total} shown`;
        const lines = [];
        if (refs.defs.length > 0) {
          lines.push("definitions:");
          for (const def of refs.defs) {
            lines.push(`  ${def.kind} ${def.signature || def.name} \u2014 ${def.file}:${def.line}`);
          }
        } else {
          lines.push(`no definition of "${args.symbol}" in this repo`);
        }
        if (direction === "callers" || direction === "both") {
          lines.push("", `callers (${count(refs.callers.length, refs.callerCount)}):`);
          if (refs.callerCount === 0) lines.push("  (none found in current index/static resolution; not proof of no callers)");
          for (const caller of refs.callers) {
            lines.push(`  ${caller.file}:${caller.line}${caller.from ? ` in ${caller.from}` : ""}${caller.via ? ` [via: ${caller.via}]` : ""}`);
          }
        }
        if (direction === "callees" || direction === "both") {
          lines.push("", `callees (${count(refs.callees.length, refs.calleeCount)}):`);
          if (refs.calleeCount === 0) lines.push("  (none)");
          for (const callee of refs.callees) {
            const target = callee.targets[0];
            lines.push(
              `  ${callee.name} :${callee.line}${target ? ` \u2192 ${target.file}:${target.line}` : " (unresolved in current index; external not established)"}${callee.via ? ` [via: ${callee.via}]` : ""}`
            );
          }
        }
        return lines.join("\n");
      } catch (error) {
        return `code_refs: ${error.message ?? String(error)}`;
      }
    }
  }),
  defineTool({
    name: "code_change_context",
    description: "Static change blast-radius: changed symbols, callers (where caller invokes changed symbol), import dependents, entry paths, impact, and unrun candidate tests. Defaults to working tree vs baseRef.",
    parameters: {
      outputFormat: {
        type: "string",
        enum: ["text", "xray", "review"],
        description: '"text" (default), "review" (bounded Review Brief), or "xray" (same model text + Desktop graph; omit unless visual X-Ray requested).'
      },
      budgetChars: {
        type: "number",
        description: "Review only: char budget 300..20000 (default 5000)."
      },
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      },
      diff: {
        type: "string",
        description: "Inline unified diff (exclusive with files/symbols); no Git runs without baseRef."
      },
      baseRef: {
        type: "string",
        description: 'Git base ref (default "HEAD"); baseline for deletions.'
      },
      files: {
        type: "array",
        items: { type: "string" },
        description: "Repo-relative changed files (exclusive with diff/symbols)."
      },
      symbols: {
        type: "array",
        items: { type: "string" },
        description: "sym:v1:... IDs from code_symbols ONLY (never names or file::name); exclusive with diff/files."
      },
      maxDepth: {
        type: "number",
        description: "Depth 1..6 (default 3)."
      },
      maxImpact: {
        type: "number",
        description: "Max caller/impact/dep rows 1..200 (default 40)."
      },
      maxPaths: {
        type: "number",
        description: "Max entry paths 1..50 (default 10)."
      },
      maxTests: {
        type: "number",
        description: "Max test rows 1..100 (default 20)."
      }
    },
    output: {
      schema: { oneOf: [{ type: "string" }, { type: "object", additionalProperties: true }] },
      render: (_args, value) => [{ type: "text", text: typeof value === "string" ? value : String(value.text) }],
      presentationMeta: (_args, value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value.xray ?? null : null
    },
    presentCall: (args) => ({
      card: "generic",
      title: "Change context",
      kind: "search",
      rawInput: {
        baseRef: args.baseRef,
        files: args.files,
        symbols: args.symbols,
        diff: args.diff !== void 0 ? "(inline diff)" : void 0
      }
    }),
    async execute(args, exec) {
      try {
        const root = await resolveRoot(args.repoRoot, exec);
        const index = await getIndex(root, false, sessionRefFromExec(exec));
        const input = changeContextInputFromArgs(args, root);
        const result = await buildChangeContext(index, input, {
          maxDepth: args.maxDepth,
          maxImpact: args.maxImpact,
          maxPaths: args.maxPaths,
          maxTests: args.maxTests
        });
        if (args.outputFormat === "review") {
          return JSON.parse(JSON.stringify(await buildReviewBrief(index, result, args.budgetChars)));
        }
        if (args.outputFormat === "xray") {
          const xray = await buildImpactXray(index, result);
          let text = renderChangeContext(result);
          if (text.length > 24e3) {
            text = text.slice(0, 23800).split("\n").slice(0, -1).join("\n") + "\n[X-Ray text budget reached; default text output remains available.]";
            if (xray.bounds) xray.bounds.text = true;
          }
          return { text, xray: JSON.parse(JSON.stringify(xray)) };
        }
        return renderChangeContext(result);
      } catch (error) {
        return `code_change_context: ${error.message ?? String(error)}`;
      }
    }
  }),
  defineTool({
    name: "code_context",
    description: "Bounded structural context for a plain-language task: ranked source excerpts, call/import relations, Git changes, candidate tests, and gaps.",
    parameters: {
      outputFormat: {
        type: "string",
        enum: ["text", "pack"],
        description: '"text" (default); "pack" yields same model text + raw ContextPack DTO (Host API only).'
      },
      task: {
        type: "string",
        required: true,
        description: "Plain-language task or question."
      },
      budgetChars: {
        type: "number",
        description: "Char budget 300..20000 (default 5000)."
      },
      maxFiles: {
        type: "number",
        description: "Max files (default 12)."
      },
      maxSymbols: {
        type: "number",
        description: "Max primary symbols (default 10)."
      },
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      }
    },
    output: {
      schema: { oneOf: [{ type: "string" }, { type: "object", additionalProperties: true }] },
      render: (_args, value) => [{ type: "text", text: typeof value === "string" ? value : renderContextPack(value) }]
    },
    presentCall: (args) => ({
      card: "generic",
      title: "Task context",
      kind: "search",
      rawInput: { task: args.task, budgetChars: args.budgetChars }
    }),
    async execute(args, exec) {
      try {
        if (typeof args.task !== "string" || args.task.trim().length === 0) {
          throw new Error("task must be a non-empty string");
        }
        const root = await resolveRoot(args.repoRoot, exec);
        const index = await getIndex(root, false, sessionRefFromExec(exec));
        const result = await buildTaskContext(index, args.task, {
          budgetChars: args.budgetChars,
          maxFiles: args.maxFiles,
          maxSymbols: args.maxSymbols
        });
        return args.outputFormat === "pack" ? JSON.parse(JSON.stringify(result.pack)) : renderTaskContext(result);
      } catch (error) {
        return `code_context: ${(error.message ?? String(error)).slice(0, 240)}`;
      }
    }
  }),
  defineTool({
    name: "code_health",
    description: "Report import-graph cycles and orphan modules (excluding entry points and tests).",
    parameters: {
      limit: {
        type: "number",
        description: "Max rows per section (default 50)."
      },
      repoRoot: {
        type: "string",
        description: "Repo path (default: session)."
      }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }]
    },
    presentCall: () => ({ card: "generic", title: "Code health", kind: "read" }),
    async execute(args, exec) {
      try {
        const root = await resolveRoot(args.repoRoot, exec);
        const index = await getIndex(root, false, sessionRefFromExec(exec));
        const limit = args.limit ?? 50;
        const cycles = findCycles(index);
        const orphans = findOrphanModules(index);
        const lines = [`repo health \u2014 ${index.files.length} files`];
        lines.push("", `circular dependencies (${cycles.length}):`);
        if (cycles.length === 0) lines.push("  (none)");
        for (const cycle of cycles.slice(0, limit)) lines.push(`  ${cycle.join(" \u2192 ")}`);
        lines.push("", `orphan modules (${orphans.length}):`);
        if (orphans.length === 0) lines.push("  (none)");
        for (const orphan of orphans.slice(0, limit)) lines.push(`  ${orphan}`);
        return lines.join("\n");
      } catch (error) {
        return `code_health: ${error.message ?? String(error)}`;
      }
    }
  })
];

// src/settings.ts
import Schema2 from "@deepseek-ai/schemastery";
var SETTINGS_NAMESPACE = "code-index";
var settingsSchema = Schema2.object({
  excludeDirs: Schema2.array(Schema2.string()).default([]),
  mapTopFiles: Schema2.number().default(24),
  mapMaxChars: Schema2.number().default(3200),
  mapTtlMs: Schema2.number().default(6e4),
  autoInject: Schema2.boolean().default(true),
  codeHealth: Schema2.boolean().default(false),
  toolSurface: Schema2.string().default("full"),
  externalWatch: Schema2.boolean().default(true),
  watchDebounceMs: Schema2.number().default(120),
  storageMode: Schema2.string().default("dsh-data"),
  cacheDir: Schema2.string().default("")
});
function registerSettings(getService, pluginConfig, onResolved, fiber) {
  const service = getService("settings");
  if (!service) return void 0;
  if (service.configure) {
    const dispose = service.configure({ auto: false }, fiber);
    onResolved(pluginConfig ?? {});
    return typeof dispose === "function" ? dispose : void 0;
  }
  const scope = service.register(SETTINGS_NAMESPACE, settingsSchema, {
    base: pluginConfig ?? {}
  });
  onResolved(scope.get());
  return scope.watch((next) => {
    onResolved(next);
  });
}

// src/index.ts
var name = "dsh-code-index";
var inject = ["tools", "systemPrompt"];
function hostHomePathResolver(ctx) {
  return (...segments) => {
    const service = ctx.get?.("dshHomePath") ?? ctx.dshHomePath;
    if (typeof service !== "function") return "";
    const resolved = service(...segments);
    return typeof resolved === "string" ? resolved : "";
  };
}
function apply(ctx, pluginConfig) {
  applyConfig(pluginConfig);
  invalidateIndexCache();
  ctx.effect(() => {
    const disposers = [];
    const homePathResolver = hostHomePathResolver(ctx);
    setHostDataDirResolver(homePathResolver);
    const repoContexts = new RepoContextManager({
      indexOptions,
      resolveCacheLocation: resolveConfiguredCacheLocation,
      watch: getConfig().externalWatch,
      debounceMs: getConfig().watchDebounceMs
    });
    activateRepoContextManager(repoContexts);
    let mounted = true;
    const maps = /* @__PURE__ */ new Map();
    let rendered = /* @__PURE__ */ new WeakMap();
    const registrations = /* @__PURE__ */ new Map();
    function promptText(rawContext) {
      if (!mounted || !getConfig().autoInject) return "";
      const context = rawContext;
      const session = context.agent?.session ?? context.session;
      const base = session?.header?.cwd ?? process.cwd();
      const rawId = session?.header?.id ?? session?.id;
      const sessionId = typeof rawId === "string" && rawId.trim() ? rawId.trim() : void 0;
      const key = cacheKeyForRoot(base);
      const entry = maps.get(key) ?? { at: -Infinity, text: "", pending: /* @__PURE__ */ new Set() };
      maps.delete(key);
      maps.set(key, entry);
      if (maps.size > 4) maps.delete(maps.keys().next().value);
      if (Date.now() - entry.at >= getConfig().mapTtlMs && !entry.pending.has(sessionId)) {
        const request = entry.latest = {};
        entry.pending.add(sessionId);
        void (async () => {
          let text = "";
          try {
            const root = await findRepoRoot(base);
            if (!root || maps.get(key) !== entry) return;
            const index = await repoContexts.get(root, false, { sessionId, cwd: base });
            if (maps.get(key) !== entry || entry.latest !== request) return;
            const cached = rendered.get(index);
            if (cached !== void 0) {
              text = cached;
              return;
            }
            const cfg = getConfig();
            const map = renderRepoMap(rankRepoMap(index, { topFiles: cfg.mapTopFiles }), { maxChars: cfg.mapMaxChars });
            text = map ? `Project: ${index.root}
${map}

(summary: ${index.files.length} files, ${symbolCount(index)} symbols)` : "";
            rendered.set(index, text);
          } catch {
          } finally {
            entry.pending.delete(sessionId);
            if (maps.get(key) === entry && entry.latest === request) {
              entry.text = text;
              entry.at = Date.now();
            }
          }
        })();
      }
      return entry.text;
    }
    function reconcile() {
      const cfg = getConfig();
      function set(name2, enabled, register) {
        const remove = registrations.get(name2);
        if (enabled && !remove) registrations.set(name2, register());
        if (!enabled && remove) {
          remove();
          registrations.delete(name2);
        }
      }
      for (const tool of tools) {
        const visible = (cfg.toolSurface === "full" || ["code_index", "code_context", "code_health"].includes(tool.name)) && (tool.name !== "code_health" || cfg.codeHealth);
        set(tool.name, visible, () => ctx.tools.register(tool));
      }
      set("code-index:repo-map", cfg.autoInject, () => ctx.systemPrompt.section({
        name: "code-index:repo-map",
        order: 60,
        text: promptText
      }));
    }
    const updateConfig = (next) => {
      if (!mounted) return;
      applyConfig(next);
      maps.clear();
      rendered = /* @__PURE__ */ new WeakMap();
      repoContexts.reconfigure({ watch: getConfig().externalWatch, debounceMs: getConfig().watchDebounceMs });
      reconcile();
    };
    reconcile();
    console.log("[dsh-code-index] plugin loaded");
    if (ctx.inject) {
      const injected = ctx.inject(["settings"], (settingsCtx) => {
        settingsCtx.effect(() => registerSettings(
          (name2) => settingsCtx.get(name2),
          pluginConfig,
          (resolved) => updateConfig(resolved),
          ctx.fiber
        ));
      });
      if (typeof injected === "function") disposers.push(injected);
    }
    const removeVolatileListener = ctx.on?.("loader/volatile-update", () => updateConfig(pluginConfig));
    if (removeVolatileListener) disposers.push(removeVolatileListener);
    const releaseQueries = ownExtractionQueries();
    return () => {
      const errors = [];
      mounted = false;
      for (const dispose of [...disposers, ...registrations.values()].reverse()) {
        try {
          dispose();
        } catch (error) {
          errors.push(error);
        }
      }
      clearRepoContextManager(repoContexts);
      clearHostDataDirResolver(homePathResolver);
      void repoContexts.dispose().catch((error) => {
        console.warn("[dsh-code-index] manager teardown failed:", error);
      }).finally(releaseQueries);
      maps.clear();
      console.log("[dsh-code-index] plugin unloaded");
      if (errors.length > 0) throw new AggregateError(errors, "failed to unload dsh-code-index");
    };
  });
}
export {
  CACHE_DIR_NAME,
  CACHE_REGISTRY_VERSION,
  CONFIG_BASENAMES,
  Config,
  DATA_DIR_SUBPATH,
  DEFAULT_EXCLUDED_DIRS,
  INDEXES_DIR_NAME,
  MAX_REEXPORT_DEPTH,
  REGISTRY_FILE_NAME,
  REPO_INDEX_SCHEMA_VERSION,
  REVIEW_LIMITS,
  SUPPORTED_EXTS,
  WORKSPACE_CONFIG_BASENAMES,
  XRAY_LIMITS,
  apply,
  buildChangeContext,
  buildImpactXray,
  buildIndex,
  buildIndexWithCache,
  buildModuleGraph,
  buildReferenceGraph,
  buildReviewBrief,
  buildSymbolTable,
  buildTaskContext,
  callerCounts,
  changeContextInputFromArgs,
  computeCrossPackageImpact,
  defaultCachePath,
  deriveCommandLeads,
  extractAll,
  extractSymbols,
  findCycles,
  findOrphanModules,
  findRepoRoot,
  formatCrossPackageImpact,
  formatPackageLabel,
  formatResolutionVia,
  indexIntegrityWarnings,
  inject,
  isResolutionConfigPath,
  languageForFile,
  loadCacheRegistry,
  loadIndex,
  loadResolutionConfig,
  loadWorkspacePackages,
  name,
  packageForFile,
  parseFileToSymbols,
  parseJsoncOrJson5,
  parseUnifiedDiff,
  pruneCacheRegistry,
  rankRepoMap,
  readGitFileAtRef,
  readGitWorktreeMetadata,
  readWorkingTreeDiff,
  recordCacheAccess,
  renderChangeContext,
  renderContextPack,
  renderEvidenceSummary,
  renderHit,
  renderRepoMap,
  renderReviewBrief,
  renderTaskContext,
  repoCacheDir,
  repoCachePath,
  resolveAliasImport,
  resolveCacheLocation,
  resolveCallTargets,
  resolveDefaultDataDir,
  resolveImport,
  resolveImportDetailed,
  resolveImportTargets,
  routeTask,
  saveCacheRegistry,
  saveIndex,
  scanRepo,
  scanRepoWithConfigs,
  scoreFile,
  searchSymbols,
  symbolCount,
  symbolRefs,
  tools
};
//# sourceMappingURL=index.js.map