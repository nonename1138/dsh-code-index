import * as _deepseek_ai_dsh_tools from '@deepseek-ai/dsh-tools';
import Schema from '@deepseek-ai/schemastery';

/** Shared data model for dsh-code-index. */
/** On-disk cache layout version. Bump when persisted graph/symbol shapes change. */
declare const REPO_INDEX_SCHEMA_VERSION: 6;
type SymbolKind = 'function' | 'method' | 'class' | 'interface' | 'type' | 'enum' | 'variable' | 'field' | 'import' | 'module';
/** Stable, file-qualified symbol identity: `sym:v1:<file>#<scope>/<segment>`. */
type SymbolId = string;
/** Vocabulary for one scope segment in a qualified symbol id. */
type ScopeKind = 'module' | 'namespace' | 'class' | 'interface' | 'trait' | 'impl' | 'function' | 'method' | 'owner';
interface SymbolScopePart {
    kind: ScopeKind;
    name: string;
    /** 1-based among sibling scope owners with the same kind and name. */
    ordinal: number;
}
interface SymbolInfo {
    /** ArkTS decorators as written; their source lines belong to the definition. */
    decorators?: string[];
    /** Stable qualified id; unique within a RepoIndex. */
    id: SymbolId;
    /** Symbol name (identifier / type id / member name). */
    name: string;
    kind: SymbolKind;
    /** Repo-relative path of the containing file, always forward-slash. */
    file: string;
    /** 1-based start line. */
    line: number;
    /** 1-based end line (inclusive). */
    endLine: number;
    /** Normalized public/export status by language; Rust: unrestricted `pub` only. */
    exported: boolean;
    /** Names this declaration exposes through a JS/TS module, including aliases/default. */
    exportNames?: string[];
    /** Short human-readable signature, e.g. `greet(name: string)` — empty when n/a. */
    signature: string;
    /** Owners only; excludes the symbol itself. Empty at module level. */
    scope: SymbolScopePart[];
    /** 1-based among symbols with the same scope, kind, and name. */
    ordinal: number;
}
/** One name bound by an import statement, with its local alias. */
interface ImportBinding {
    /** Imported name: "foo" | "default" | "*" | null (namespace/package). */
    imported: string | null;
    /** Name visible in this file (alias when renamed). */
    local: string;
    kind: 'named' | 'default' | 'namespace' | 'package' | 'static' | 'glob';
}
/** Structured form of one import/include/use site. */
interface ImportInfo {
    specifier: string;
    line: number;
    kind: 'import' | 'reexport' | 'include' | 'use';
    bindings: ImportBinding[];
}
/** One call site: callee name, line, and enclosing function ('' = module level). */
interface CallInfo {
    /** ArkUI syntax requires an explicit/local binding; no global name guessing. */
    context?: 'arkui';
    /** Callee name as written (identifier, member/property, or qualified tail). */
    name: string;
    /** 1-based line of the call expression. */
    line: number;
    /** File-local start index of the captured callee, not an identity across edits. */
    offset?: number;
    /** True when a local value (e.g. a parameter) hides the matching JS/TS import. */
    shadowedImport?: true;
    /** Enclosing function/method name, or '' for a module-level call. */
    from: string;
    /** Structural owner from AST containment; null at module level. */
    fromId: SymbolId | null;
    /** Receiver/namespace text when available: `ns.foo()` -> "ns"; bare -> null. */
    qualifier: string | null;
}
interface IndexedFile {
    /** Digest of the exact bytes parsed (never the source body). */
    sourceDigest?: string;
    /** Syntax/read completeness, not a typecheck or HarmonyOS runtime verdict. */
    diagnostic?: ParseDiagnostic;
    /** Repo-relative path (forward-slash). */
    path: string;
    lang: string;
    /** fs mtime of the source file at index time (milliseconds). */
    mtimeMs: number;
    symbols: SymbolInfo[];
    /** Derived compatibility view of {@link importDetails} specifiers. */
    imports?: string[];
    /** Structured import/include/use sites with their name bindings. */
    importDetails?: ImportInfo[];
    /** Call sites found in this file (callee + line + enclosing function).
     *  Optional because caches written before call-graph support lack it. */
    calls?: CallInfo[];
}
interface ParseDiagnostic {
    status: 'parsed' | 'partial' | 'failed';
    errorCount: number;
    missingCount: number;
    issues: Array<{
        kind: 'ERROR' | 'MISSING';
        line: number;
    }>;
    reason?: 'source-unavailable' | 'parser-failed';
}
interface TrackedConfigFile {
    /** Repo-relative POSIX path. */
    path: string;
    mtimeMs: number;
}
interface TsConfigAliasScope {
    /** Repo-relative directory containing the config ('' for repo root). */
    scopeDir: string;
    kind: 'tsconfig' | 'jsconfig';
    /** Repo-relative POSIX baseUrl directory ('' for repo root), if set. */
    baseUrl?: string;
    /** Pattern -> repo-relative target templates (e.g. 'src/*'). */
    paths: Record<string, string[]>;
}
interface PackageExportsScope {
    dir: string;
    name: string;
    /** Export subpath ('.', './utils', './features/*') -> repo-relative target templates. */
    exports: Record<string, string[]>;
}
interface OhPackageScope {
    scopeDir: string;
    name?: string;
    /** Repo-relative entry file from `main`, if specified. */
    main?: string;
    /** Local relative depName -> repo-relative target path (dir or file). */
    dependencies: Record<string, string>;
}
type WorkspaceSource = 'pnpm-workspace' | 'package-workspaces' | 'cargo-workspace' | 'go-work' | 'harmony-build-profile';
interface WorkspacePackage {
    /** Repo-relative POSIX directory prefix ('' for repo root, e.g. 'packages/core'). */
    dirPrefix: string;
    /** Package or module name from manifest, falling back to dirPrefix. */
    name: string;
    source: WorkspaceSource;
}
interface CrossPackageImpact {
    fromPackage: string;
    fromDir: string;
    toPackage: string;
    toDir: string;
    refs: number;
    callRefs: number;
    importRefs: number;
}
interface ResolutionConfig {
    configFiles: TrackedConfigFile[];
    tsConfigs: TsConfigAliasScope[];
    packageExports: PackageExportsScope[];
    ohPackages: OhPackageScope[];
    workspacePackages?: WorkspacePackage[];
}
interface RepoIndex {
    /** Persisted layout version; see {@link REPO_INDEX_SCHEMA_VERSION}. */
    schemaVersion: typeof REPO_INDEX_SCHEMA_VERSION;
    /** Absolute source root this index describes. */
    root: string;
    /** Unix ms when the index was generated. */
    generatedAt: number;
    files: IndexedFile[];
    excludedDirs: string[];
    /** Lightweight path-alias and manifest rules (no source bodies persisted). */
    resolution?: ResolutionConfig;
}
declare function symbolCount(index: RepoIndex): number;
/** Optional config consumed by the index build pipeline. */
interface IndexOptions {
    /** Extra directories to exclude, appended to the defaults. */
    excludeDirs?: string[];
    /** Minimum mtime delta (ms) that forces a re-extract in refresh mode. */
    staleToleranceMs?: number;
}

/** Build a RepoIndex for a workspace: scan -> extract -> persist. */

/** Refresh a source snapshot without treating an mtime or watcher silence as proof. */
declare function buildIndex(root: string, options?: IndexOptions, previous?: RepoIndex | null, forcePaths?: ReadonlySet<string>): Promise<RepoIndex>;
/** Convenience wrapper: evolve an on-disk cache if `root` exists. */
declare function buildIndexWithCache(root: string, options?: IndexOptions, cacheDir?: string, forcePaths?: ReadonlySet<string>, memorySnapshot?: RepoIndex | null): Promise<RepoIndex>;
/**
 * Locate the git repo root for a path by walking up to the nearest `.git`
 * directory. Bounded walk (max `maxLevels` levels); returns `null` when no
 * repo marker is found — callers must NOT index an untagged directory
 * (the fs root is the classic footgun: indexing `C:\` by accident).
 */
declare function findRepoRoot(startDir: string, maxLevels?: number): Promise<string | null>;

/**
 * Lightweight config-based path alias & local package resolution.
 *
 * Parses repository-local tsconfig/jsconfig (JSONC with comments & trailing
 * commas, extends, baseUrl, paths), package.json local relative exports, and
 * HarmonyOS oh-package.json5 local relative dependencies. Never executes code,
 * never runs full TS type-checking, and never inspects node_modules/oh_modules.
 */

declare const CONFIG_BASENAMES: Set<string>;
type AliasVia = 'tsconfig-path' | 'tsconfig-baseurl' | 'package-exports' | 'oh-package';
interface AliasMatchResult {
    targets: string[];
    ambiguous: boolean;
    via: AliasVia;
}
interface ConfigFileEntry {
    abs: string;
    rel: string;
    mtimeMs: number;
}
type CandidateResolver = (base: string, fileSet: Set<string>, extraIndexNames?: readonly string[]) => string | null;
/** True when `rel` is a tracked or recognized config affecting import resolution. */
declare function isResolutionConfigPath(rel: string, tracked?: readonly TrackedConfigFile[]): boolean;
/**
 * Parse JSON, JSONC (line/block comments + trailing commas), or JSON5 subset
 * (single-quoted strings, unquoted identifier keys, hex/leading-sign numbers).
 * Returns `null` on syntax errors so malformed configs never break indexing.
 */
declare function parseJsoncOrJson5(text: string): unknown;
/**
 * Load and normalize repository-local alias/export/dependency/workspace configs.
 * Re-evaluate external and previously missing extends targets and workspace membership.
 * The small derived result may share its previous identity; do not infer the result from mtimes.
 */
declare function loadResolutionConfig(root: string, discoveredConfigs: readonly ConfigFileEntry[], previous?: ResolutionConfig, _forcePaths?: ReadonlySet<string>, scannedFiles?: readonly ConfigFileEntry[]): Promise<ResolutionConfig | undefined>;
/**
 * Resolve a non-relative import specifier using configured tsconfig/jsconfig
 * paths & baseUrl, HarmonyOS oh-package.json5 local deps, and local package.json
 * exports. Returns `null` when no config rule matches.
 */
declare function resolveAliasImport(spec: string, fromPath: string, fileSet: Set<string>, config: ResolutionConfig | undefined, resolveCandidate: CandidateResolver): AliasMatchResult | null;

/**
 * tree-sitter symbol extraction.
 *
 * Parses a source text with a per-language grammar (web-tree-sitter WASM,
 * static grammars from tree-sitter-wasms) and returns flat SymbolInfo rows.
 *
 * web-tree-sitter 0.25 loads the existing tree-sitter-wasms grammars and the
 * pinned ArkTS ABI-14 asset. See grammars/README.md for provenance.
 */

type LanguageId = 'arkts' | 'typescript' | 'tsx' | 'javascript' | 'python' | 'go' | 'rust' | 'java' | 'cpp' | 'c';
declare function languageForFile(filePath: string): LanguageId | null;
interface ExtractedFile {
    diagnostic: ParseDiagnostic;
    symbols: SymbolInfo[];
    /** Derived compatibility view of {@link importDetails} specifiers. */
    imports: string[];
    /** Structured import/include/use sites with name bindings. */
    importDetails: ImportInfo[];
    /** Call sites, ordered by line: callee name + enclosing function. */
    calls: CallInfo[];
}
declare function extractAll(code: string, id: LanguageId, file?: string): Promise<ExtractedFile>;
/** Symbols only — see extractAll for the combined parse. */
declare function extractSymbols(code: string, id: LanguageId): Promise<SymbolInfo[]>;
/** Compile a symbol query for a code sample (used by tests). */
declare function parseFileToSymbols(filePath: string, repoRoot: string, code?: string): Promise<SymbolInfo[]>;

/** Workspace file discovery with dir exclusions and mtime tracking. */

declare const DEFAULT_EXCLUDED_DIRS: string[];
/** Language-agnostic source extensions we index. */
declare const SUPPORTED_EXTS: Set<string>;
interface ScannedFile {
    /** Absolute path on disk. */
    abs: string;
    /** Repo-relative path (forward-slash). */
    rel: string;
    mtimeMs: number;
    /** Process-local, conservative content revision hint (not a persistent content hash). */
    stableRevision?: string;
}
interface ScanRepoResult {
    files: ScannedFile[];
    configFiles: ScannedFile[];
}
/**
 * Recursively walk `root` and return indexed source files alongside
 * repository-local resolution config files (`tsconfig.json`, `jsconfig.json`,
 * `package.json`, `oh-package.json5`) in a single traversal.
 */
declare function scanRepoWithConfigs(root: string, options?: IndexOptions): Promise<ScanRepoResult>;
/**
 * Recursively walk `root` and return indexed files, skipping excluded dir
 * components at any depth. Uses readdir with `withFileTypes` so we never
 * stat every entry; mtime comes from a targeted stat per candidate file.
 */
declare function scanRepo(root: string, options?: IndexOptions): Promise<ScannedFile[]>;

/** On-disk JSON cache and session/worktree registry for RepoIndex, keyed by canonical repo root. */

/** Legacy in-repo cache directory name (retained for `storageMode: 'repo'`, migration, and ignore exclusions). */
declare const CACHE_DIR_NAME = ".dsh-code-index";
declare const DATA_DIR_SUBPATH: readonly ["data", "code-index"];
declare const INDEXES_DIR_NAME = "indexes";
declare const REGISTRY_FILE_NAME = "registry.json";
declare const CACHE_REGISTRY_VERSION: 1;
type CacheStorageMode = 'dsh-data' | 'repo';
type DshHomePathResolver = (...segments: string[]) => string;
interface CacheLocationOptions {
    storageMode?: CacheStorageMode;
    cacheDir?: string;
    dshHomePath?: DshHomePathResolver;
}
interface ResolvedCacheLocation {
    mode: 'dsh-data' | 'custom' | 'repo';
    /** Base data directory holding `indexes/` and `registry.json`, or null in `repo` mode. */
    dataDir: string | null;
    /** Directory containing `<hash>.json` index payloads. */
    indexesDir: string;
    /** Full path to this repository's `<hash>.json` index payload. */
    cachePath: string;
    /** Full path to `registry.json`, or null in `repo` mode. */
    registryPath: string | null;
    /** 12-char sha1 cache key hash for this root. */
    hash: string;
}
interface GitWorktreeMetadata {
    /** Canonical Git common dir shared across linked worktrees, or null when unavailable. */
    gitCommonDir: string | null;
    /** True when `<root>/.git` is a file pointing to a linked worktree gitdir. */
    isWorktree: boolean;
    /** Human-readable repository folder name. */
    repoName: string;
}
interface CacheSessionMetadata {
    cwd?: string;
    firstSeenAt: number;
    lastSeenAt: number;
}
interface CacheRegistryEntry {
    key: string;
    hash: string;
    canonicalRoot: string;
    /** Path to the index JSON file relative to the data directory (POSIX separators). */
    indexFile: string;
    git: GitWorktreeMetadata;
    /** Associated DSH session IDs, ordered most-recently-seen first. */
    sessionIds: string[];
    sessions: Record<string, CacheSessionMetadata>;
    createdAt: number;
    lastAccessedAt: number;
    lastIndexedAt: number | null;
    fileCount?: number;
    symbolCount?: number;
}
interface CacheRegistry {
    version: typeof CACHE_REGISTRY_VERSION;
    updatedAt: number;
    entries: Record<string, CacheRegistryEntry>;
}
interface RecordCacheAccessInput {
    canonicalRoot: string;
    index?: RepoIndex;
    sessionId?: string;
    cwd?: string;
    now?: number;
}
interface PruneCacheRegistryOptions {
    /** When supplied, detach any session ID not present in this active set. */
    activeSessionIds?: ReadonlySet<string>;
    /** Remove entries whose `canonicalRoot` no longer exists on disk (default true). */
    removeMissingRepos?: boolean;
    /** Remove entries idle longer than `maxAgeMs` (ms) with no remaining active sessions. */
    maxAgeMs?: number;
    now?: number;
}
interface PruneCacheRegistryResult {
    removedHashes: string[];
    removedSessions: number;
}
/**
 * Resolve the default DSH user data directory for code-index (`~/.dsh/data/code-index`).
 * Prefers the host `dshHomePath` service when mounted, falling back to `DSH_HOME` then `~/.dsh`.
 */
declare function resolveDefaultDataDir(dshHomePath?: DshHomePathResolver): string;
/** Legacy in-repo cache directory: `<repoRoot>/.dsh-code-index`. */
declare function repoCacheDir(root: string): string;
/** Legacy in-repo cache file: `<repoRoot>/.dsh-code-index/<hash>.json`. */
declare function repoCachePath(root: string): string;
/**
 * Resolve the effective cache storage layout for a repository root.
 * Priority: explicit `cacheDir` override > `storageMode: 'repo'` > default `dsh-data`.
 */
declare function resolveCacheLocation(root: string, options?: CacheLocationOptions): ResolvedCacheLocation;
/**
 * Default cache location: `<dshDataDir>/indexes/<hash>.json`, or `<cacheDir>/<hash>.json`
 * when an explicit `cacheDir` is supplied.
 */
declare function defaultCachePath(root: string, cacheDir?: string): string;
declare function loadIndex(cachePath: string): Promise<RepoIndex | null>;
declare function saveIndex(cachePath: string, index: RepoIndex): Promise<void>;
/**
 * Inspect `<canonicalRoot>/.git` without spawning Git subprocesses to distinguish
 * primary repositories from linked worktrees and locate their shared `gitCommonDir`.
 */
declare function readGitWorktreeMetadata(canonicalRoot: string): Promise<GitWorktreeMetadata>;
declare function loadCacheRegistry(registryPath: string): Promise<CacheRegistry>;
declare function saveCacheRegistry(registryPath: string, registry: CacheRegistry): Promise<void>;
/**
 * Record repository/worktree access and optional DSH session association in `registry.json`.
 * Returns null in `repo` storage mode where no central registry is maintained.
 */
declare function recordCacheAccess(location: ResolvedCacheLocation, input: RecordCacheAccessInput): Promise<CacheRegistryEntry | null>;
/**
 * Remove stale cache entries and detached session IDs from a centralized data directory.
 * Intended for explicit maintenance or future session/workspace GC hooks.
 */
declare function pruneCacheRegistry(dataDir: string, options?: PruneCacheRegistryOptions): Promise<PruneCacheRegistryResult>;

/** One summary and at most three file locations. No source or exception dump. */
declare function indexIntegrityWarnings(index: RepoIndex): string[];

/**
 * Bounded, ranked repo map generation — the "aider-style" overview the model
 * can turn to before browsing files. Pure logic, no IO.
 */

interface RepoMapOptions {
    /** Max files to include (default 24). */
    topFiles?: number;
    /** Max symbols per file (default 18). */
    symbolsPerFile?: number;
    /** Hard cap on rendered characters (default 3200). */
    maxChars?: number;
}
interface RepoMapEntry {
    path: string;
    score: number;
    symbols: Array<{
        name: string;
        kind: SymbolKind;
        line: number;
        signature: string;
    }>;
}
/** Density-aware file score: weighted symbols minus bloat; test paths damped. */
declare function scoreFile(file: IndexedFile): number;
/** Rank files, take the top slice, cap per-file symbols. */
declare function rankRepoMap(index: RepoIndex, options?: RepoMapOptions): RepoMapEntry[];
type ImportResolutionVia = 'relative' | AliasVia | 'suffix-fallback';
/** Outcome of {@link resolveImportDetailed}: the target plus how it matched. */
interface ImportResolution {
    /** Single unambiguous target, or null when unresolved or ambiguous. */
    target: string | null;
    /** All matched targets (0 = unresolved, 1 = unique, >1 = ambiguous wildcard). */
    targets?: string[];
    /**
     * True when only the nested-segment suffix fallback matched (Go module paths,
     * Java packages). Callers that must not over-claim can use this to keep a
     * fuzzy match weaker; the NodeNext `.js`/`.jsx`/`.mjs`/`.cjs` → TS-source
     * substitution at skip 0 is a direct hit, not a fallback.
     */
    suffixSkipped: boolean;
    /** True when a wildcard alias/exports rule matched multiple distinct files. */
    ambiguous?: boolean;
    /** Deterministic resolution note explaining how the specifier matched. */
    via?: ImportResolutionVia;
}
/**
 * Resolve a raw import specifier against the indexed file set, reporting both
 * the repo-relative target and whether the nested-segment suffix fallback was
 * needed. Relative specifiers resolve against the importing file; non-relative
 * specifiers first consult repository-local alias/export/oh-package rules, then
 * fall back to root-relative and nested-segment suffix matching.
 */
declare function resolveImportDetailed(spec: string, fromPath: string, fileSet: Set<string>, resolution?: ResolutionConfig): ImportResolution;
/** Thin wrapper over {@link resolveImportDetailed} returning just the target. */
declare function resolveImport(spec: string, fromPath: string, fileSet: Set<string>, resolution?: ResolutionConfig): string | null;
/** Return all matched targets for an import (including multi-target ambiguous aliases). */
declare function resolveImportTargets(spec: string, fromPath: string, fileSet: Set<string>, resolution?: ResolutionConfig): string[];
/** Render the ranked map as markdown, hard-truncated to maxChars. */
declare function renderRepoMap(entries: RepoMapEntry[], options?: RepoMapOptions): string;

/** Function-level call graph built from the cached index — pure, no IO. */

declare const MAX_REEXPORT_DEPTH = 3;
/** name -> definitions; several when same-named symbols live in different files. */
declare function buildSymbolTable(index: RepoIndex): Map<string, SymbolInfo[]>;
/** One call site that invokes the queried symbol. */
interface CallerHit {
    file: string;
    line: number;
    from: string;
    via?: string;
}
/** One distinct symbol the queried function calls, with its first call line. */
interface CalleeHit {
    name: string;
    line: number;
    /** In-repo definitions matched by the callee name. */
    targets: SymbolInfo[];
    via?: string;
}
interface SymbolRefs {
    /** Definitions of the queried symbol (empty when only call sites exist). */
    defs: SymbolInfo[];
    callers: CallerHit[];
    callees: CalleeHit[];
}
/** How many call sites reference each name — used to rank search hits. */
declare function callerCounts(index: RepoIndex): Map<string, number>;
/** Format deterministic resolution provenance notes without inventing numeric confidence. */
declare function formatResolutionVia(via?: ImportResolutionVia | AliasVia, reexportDepth?: number): string | undefined;
/**
 * Resolve one symbol to its callers (call sites invoking it anywhere) and its
 * callees (calls made inside the definition, attributed by the extracted
 * enclosing-function name). Uses the provenance-labeled reference graph so
 * path aliases and bounded barrel re-export chains resolve accurately.
 */
declare function symbolRefs(index: RepoIndex, symbol: string, limit?: number): SymbolRefs;
/**
 * How sure the graph is about one resolved edge. Deliberately coarse: the
 * index has no type checker, so `exact` only ever means "one structurally
 * unambiguous target under this index's model".
 */
type ResolutionLabel = 'exact' | 'import-scoped' | 'name-only';
/** Which resolution tier produced an edge — the *why* behind its label. */
type ResolutionProvenance = 'structural-owner' | 'local-unique' | 'explicit-import-binding' | 'namespace-import' | 'resolved-import-module' | 'global-name';
/** Record of a wildcard/alias specifier matching multiple indexed files. */
interface AmbiguousAliasHit {
    file: string;
    specifier: string;
    candidates: string[];
    via?: AliasVia;
}
/** One resolved call edge; one row per candidate target. */
interface ReferenceEdge {
    /** Call's structural owner, or null for a module-level call. */
    sourceId: SymbolId | null;
    targetId: SymbolId;
    callSite: {
        file: string;
        line: number;
        offset?: number;
    };
    /** Callee name as written at the call site. */
    name: string;
    provenance: ResolutionProvenance;
    resolution: ResolutionLabel;
    /** Total candidates produced at this tier (may exceed the emitted edges). */
    candidateCount: number;
    /** Deterministic path-alias / re-export chain explanation, when applicable. */
    via?: string;
    /** True when any hop on this resolution hit an ambiguous wildcard alias. */
    ambiguousAlias?: boolean;
}
/** Adjacency views over the same edge set, plus ownerless call sites. */
interface ReferenceGraph {
    symbolsById: Map<SymbolId, SymbolInfo>;
    /** sourceId -> edges it emits. */
    outgoing: Map<SymbolId, ReferenceEdge[]>;
    /** targetId -> edges that point at it (including module-level calls). */
    incoming: Map<SymbolId, ReferenceEdge[]>;
    /** Edges whose call site has no structural owner. */
    moduleLevelEdges: ReferenceEdge[];
    /** Ambiguous alias/wildcard resolutions observed while building the graph. */
    ambiguousAliases: AmbiguousAliasHit[];
}
interface ReferenceGraphOptions {
    /** Max candidate targets emitted per call site (default 8). */
    maxCandidatesPerCall?: number;
}
/**
 * Build the provenance-labeled reference graph for an index. Pure: reads the
 * cached index only.
 */
declare function buildReferenceGraph(index: RepoIndex, options?: ReferenceGraphOptions): ReferenceGraph;
/**
 * Resolve one call site to zero or more target edges, stopping at the first
 * non-empty resolution tier.
 */
declare function resolveCallTargets(index: RepoIndex, file: IndexedFile, call: CallInfo, symbolsByName: Map<string, SymbolInfo[]>, maxCandidates?: number): ReferenceEdge[];

interface EvidenceLocation {
    file: string;
    line: number;
    name?: string;
}
interface EvidenceGap {
    kind: 'not-found' | 'unavailable' | 'budget' | 'index-incomplete' | 'selection-limit' | 'ambiguous';
    code: string;
    source: string;
    file?: string;
    side?: 'current' | 'base';
}
/** Counts describe indexed files and selected evidence, never runtime completeness. */
interface EvidenceSummary {
    scope: 'indexed-static-only';
    basis: 'context-pack' | 'change-analysis';
    index: {
        parsed: number;
        partial: number;
        failed: number;
        unknown: number;
        diagnostics?: Array<{
            file: string;
            status: 'partial' | 'failed';
            line?: number;
            reason?: string;
        }>;
        diagnosticsOmitted?: number;
    };
    relationships: Record<ResolutionLabel, number>;
    callers?: {
        checkedSymbols: number;
        zero: EvidenceLocation[];
        zeroOmitted?: number;
    };
    unresolved?: {
        count: number;
        sites: EvidenceLocation[];
        sitesOmitted?: number;
    };
    tests: {
        candidates: number;
        verification: 'not-run';
    };
    gaps?: EvidenceGap[];
}
declare function renderEvidenceSummary(summary: EvidenceSummary): string;

/**
 * Change-aware context (design §3): map a git/working-tree diff (or an explicit
 * file/symbol selection) onto indexed symbols, then walk the provenance-labeled
 * reference graph to surface callers, import dependents, transitive impact,
 * entry-point paths, and likely affected tests.
 *
 * Every relation keeps the reference graph's honest label (`exact` /
 * `import-scoped` / `name-only`); a diff hunk intersecting a symbol's declared
 * line range is the only thing treated as `exact`.
 */

type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed' | 'unclassified';
interface ChangedSymbol {
    symbol: SymbolInfo;
    change: ChangeKind;
    side: 'current' | 'base';
    /** A hunk range intersecting the declaration is structural, not inferred. */
    resolution: 'exact';
    /** First intersecting changed line, used for large-declaration windows. */
    focusLine?: number;
}
interface UnmappedChange {
    file: string;
    side: 'current' | 'base';
    ranges: Array<{
        startLine: number;
        endLine: number;
    }>;
    reason: 'outside-symbol' | 'base-content-unavailable';
}
interface ImpactHop {
    fromId: SymbolId | null;
    toId: SymbolId;
    callSite: ReferenceEdge['callSite'];
    resolution: ResolutionLabel;
    reason: ResolutionProvenance;
    via?: string;
    ambiguousAlias?: boolean;
}
interface ImpactRow {
    symbol: SymbolInfo;
    depth: number;
    via: ImpactHop;
    resolution: ResolutionLabel;
}
interface SymbolPath {
    entry: SymbolInfo;
    changed: SymbolInfo;
    hops: ImpactHop[];
    resolution: ResolutionLabel;
}
interface ImportDependent {
    file: string;
    changedFile: string;
    specifier: string;
    resolution: 'import-scoped';
    via?: string;
    ambiguousAlias?: boolean;
}
interface AffectedTest {
    file: string;
    resolution: ResolutionLabel;
    reason: 'changed-test' | 'imports-changed-file' | 'imports-impact-file' | 'references-symbol-name' | 'path-convention';
    distance?: number;
}
interface ChangeContextResult {
    root: string;
    source: 'git' | 'diff' | 'files' | 'symbols';
    baseRef?: string;
    changed: ChangedSymbol[];
    unmapped: UnmappedChange[];
    directCallers: ImpactRow[];
    importDependents: ImportDependent[];
    paths: SymbolPath[];
    impact: ImpactRow[];
    tests: AffectedTest[];
    warnings: string[];
    evidence?: EvidenceSummary;
    truncated: {
        callers: boolean;
        dependents: boolean;
        paths: boolean;
        impact: boolean;
        tests: boolean;
    };
}
interface CodeChangeContextArgs {
    outputFormat?: 'text' | 'xray' | 'review';
    /** Applies only to the full Review Brief envelope; text/xray retain their contracts. */
    budgetChars?: number;
    repoRoot?: string;
    diff?: string;
    baseRef?: string;
    files?: string[];
    symbols?: SymbolId[];
    maxDepth?: number;
    maxImpact?: number;
    maxPaths?: number;
    maxTests?: number;
}
interface ChangeContextOptions {
    maxDepth?: number;
    maxImpact?: number;
    maxPaths?: number;
    maxTests?: number;
    /** Context Pack selection hint only; does not change graph resolution/walk limits. */
    focusFiles?: readonly string[];
}
/** Normalized input: exactly one selection mode. */
type ChangeContextInput = {
    kind: 'git';
    root: string;
    baseRef: string;
} | {
    kind: 'diff';
    root: string;
    text: string;
    baseRef?: string;
} | {
    kind: 'files';
    files: string[];
} | {
    kind: 'symbols';
    symbolIds: SymbolId[];
};
/** Validate flat tool args and normalize them into one input mode. */
declare function changeContextInputFromArgs(args: Pick<CodeChangeContextArgs, 'diff' | 'baseRef' | 'files' | 'symbols'>, root: string): ChangeContextInput;
declare function buildChangeContext(index: RepoIndex, input: ChangeContextInput, options?: ChangeContextOptions): Promise<ChangeContextResult>;
/**
 * Render the result as fixed skeleton sections. Section headers and warnings
 * are always kept; rows are trimmed to the final character cap, which then
 * appends an explicit truncation line.
 */
declare function renderChangeContext(result: ChangeContextResult, maxChars?: number): string;

/**
 * Lightweight Monorepo / multi-module workspace boundary resolver.
 *
 * Parses pnpm-workspace.yaml, package.json#workspaces, Cargo.toml [workspace],
 * go.work, and HarmonyOS build-profile.json5 to map dirPrefix -> packageName
 * and summarize cross-package impact without extra directory walks.
 */

declare const WORKSPACE_CONFIG_BASENAMES: Set<string>;
/**
 * Collect deterministic directory-prefix -> package-name boundaries from
 * pnpm-workspace.yaml, package.json#workspaces, Cargo.toml, go.work, and
 * HarmonyOS build-profile.json5. Tracks every read manifest in `trackedMap`.
 */
declare function loadWorkspacePackages(root: string, discoveredConfigs: readonly ConfigFileEntry[], scannedFiles: readonly ConfigFileEntry[], trackedMap: Map<string, number>, pkgNameByDir: ReadonlyMap<string, string>, ohNameByDir: ReadonlyMap<string, string>, pkgWorkspacesByDir: ReadonlyMap<string, string[]>): Promise<WorkspacePackage[]>;
/** Longest-prefix workspace package lookup for a repo-relative file path. */
declare function packageForFile(filePath: string, packages: readonly WorkspacePackage[]): WorkspacePackage | null;
/** Summarize cross-package caller and import impacts for multi-package workspaces. */
declare function computeCrossPackageImpact(index: RepoIndex, change: ChangeContextResult, limit?: number): CrossPackageImpact[];
declare function formatPackageLabel(dirPrefix: string, name: string): string;
declare function formatCrossPackageImpact(row: CrossPackageImpact): string;

/**
 * Deterministic minimal-scope verification command leads from repository manifests.
 *
 * Strictly static inspection only — never spawns or executes any test runner.
 * Leaves `commandLead` undefined when no runner can be safely determined.
 */

interface ReviewTestLead extends AffectedTest {
    /** Deterministic minimal-scope verification command suggestion (never executed). */
    commandLead?: string;
}
interface CommandLeadBatch {
    leads: ReviewTestLead[];
    hasUnresolvedRunner: boolean;
}
/**
 * Derive deterministic minimal-scope verification command suggestions for
 * candidate tests from nearby manifest files without executing anything.
 */
declare function deriveCommandLeads(root: string, tests: readonly AffectedTest[]): Promise<CommandLeadBatch>;

/** Pure search / filter logic over a RepoIndex — unit-testable, no IO. */

interface SymbolFilter {
    query?: string;
    file?: string;
    kind?: SymbolKind;
    exportedOnly?: boolean;
}
interface RankedHit extends SymbolInfo {
    /** 0..1 relevance. 1 = exact name match; lower = fuzzier. */
    score: number;
}
/** Filter symbols by file/kind/export, then score by name against query (if any). */
declare function searchSymbols(index: RepoIndex, filter: SymbolFilter, limit?: number, refs?: Map<string, number>): RankedHit[];
/** Neat one-line rendering of a hit for terminal/chat output. */
declare function renderHit(hit: RankedHit): string;

/** Import-graph health checks: circular dependencies and orphan modules. */

interface ModuleGraph {
    nodes: string[];
    edges: Map<string, Set<string>>;
}
/** Nodes are indexed files; an edge A -> B means A imports B (self-edges dropped). */
declare function buildModuleGraph(index: RepoIndex): ModuleGraph;
/** Tarjan strongly-connected components of size > 1 — i.e. import cycles. */
declare function findCycles(index: RepoIndex): string[][];
/**
 * Symbol-bearing files that neither import nor are imported by any other file,
 * excluding conventional entry points and tests (which are legitimately
 * unreferenced). A cheap, low-false-positive stand-in for dead-code detection.
 */
declare function findOrphanModules(index: RepoIndex): string[];

/**
 * Unified-diff parsing and a thin `git` adapter.
 *
 * `parseUnifiedDiff` is pure (no IO) so it is unit-testable in isolation; the
 * two readers shell out to `git` exclusively through `execFile` with an argv
 * array — a ref or path is never interpolated into a shell string.
 */
/** One `@@` hunk header; a missing count means 1 (git omits `,1`). */
interface DiffHunk {
    oldStart: number;
    oldLines: number;
    newStart: number;
    newLines: number;
}
/** One file's entry in a unified diff. */
interface FileChange {
    /** Repo-relative path on the base side, or null for an added file. */
    oldPath: string | null;
    /** Repo-relative path on the current side, or null for a deleted file. */
    newPath: string | null;
    status: 'added' | 'modified' | 'deleted' | 'renamed';
    hunks: DiffHunk[];
}
/**
 * Parse `git diff` / `diff -u` output into per-file changes. Handles
 * `diff --git`, `new file mode`, `deleted file mode`, `rename from/to`,
 * `---`/`+++` (including `/dev/null`), and `@@` headers with omitted counts.
 */
declare function parseUnifiedDiff(text: string): FileChange[];
/**
 * Working-tree diff against `baseRef`, rename-aware and hunk-minimal.
 * Includes non-ignored untracked files and reliable exact-content renames.
 */
declare function readWorkingTreeDiff(root: string, baseRef: string): Promise<string>;
/** Read one repo-relative file at a ref; null when the path/ref is absent. */
declare function readGitFileAtRef(root: string, ref: string, repoRelativePath: string): Promise<string | null>;

interface SourceExcerpt {
    file: string;
    startLine: number;
    endLine: number;
    side: 'current' | 'base';
    ref?: string;
    mode: 'complete' | 'window' | 'signature';
    code?: string;
    signature?: string;
}

interface ContextPackItem extends Partial<SourceExcerpt> {
    kind: 'primary' | 'caller' | 'callee' | 'import' | 'test' | 'change' | 'file' | 'relationship';
    name?: string;
    reason: string;
    resolution?: ResolutionLabel;
    provenance?: string;
    change?: string;
    text?: string;
}
/** The only final presentation DTO. Items here have already passed selection. */
interface ContextPack {
    version: 1;
    root: string;
    task: string;
    route: TaskContextResult['route']['kind'];
    items: ContextPackItem[];
    gaps: string[];
    budget: {
        budgetChars: number;
        usedChars: number;
        packChars: number;
        truncated: boolean;
    };
    evidence?: EvidenceSummary;
}
declare function renderContextPack(pack: ContextPack): string;

/**
 * Task-aware structural context orchestration.
 *
 * This module deliberately contains no parser, search index, graph, or git
 * implementation of its own. It ranks the existing primitives into a compact
 * package that answers the question: which code matters for this task?
 */

type ContextTaskKind = 'change' | 'symbol' | 'architecture' | 'test' | 'exploration' | 'ambiguous';
interface ContextRoute {
    kind: ContextTaskKind;
    queries: string[];
    mentionedFiles: string[];
    exactSymbolNames: string[];
    sources: string[];
    includeChangeContext: boolean;
    includeRelationships: boolean;
}
interface ContextOptions {
    budgetChars?: number;
    maxFiles?: number;
    maxSymbols?: number;
}
interface ContextSymbol {
    symbol: SymbolInfo;
    score: number;
    provenance: 'exact' | 'lexical';
    reason: string;
}
interface ContextFile {
    path: string;
    score: number;
    reason: string;
}
interface ContextRelationship {
    text: string;
    resolution: ResolutionLabel;
    priority: number;
    key: string;
    provenance: string;
}
interface ContextConfidence {
    exact: number;
    'import-scoped': number;
    'name-only': number;
}
interface TaskContextResult {
    pack: ContextPack;
    root: string;
    task: string;
    route: ContextRoute;
    primarySymbols: ContextSymbol[];
    relevantFiles: ContextFile[];
    relationships: ContextRelationship[];
    changeContext: ChangeContextResult | null;
    tests: string[];
    testEvidence: AffectedTest[];
    confidence: ContextConfidence;
    warnings: string[];
    budget: {
        usedChars: number;
        budgetChars: number;
        truncated: boolean;
    };
}
/** Classify a task and decide which existing primitives should be composed. */
declare function routeTask(task: string, index?: RepoIndex): ContextRoute;
/** Build a deterministic, bounded context package from the current task. */
declare function buildTaskContext(index: RepoIndex, task: string, options?: ContextOptions): Promise<TaskContextResult>;
/** Text always renders the final selected pack. */
declare function renderTaskContext(result: TaskContextResult): string;

declare const tools: _deepseek_ai_dsh_tools.ToolDefinition[];

/** Browser-safe presentation contract. Persisted v1 PoCs remain readable. */
declare const XRAY_LIMITS: {
    readonly nodes: 32;
    readonly edges: 48;
    readonly paths: 12;
    readonly evidenceChars: 900;
    readonly metadataBytes: 96000;
};
interface XrayEvidence {
    file: string;
    line: number;
    startLine: number;
    side: 'current' | 'base';
    ref?: string;
    type?: 'declaration' | 'call-site' | 'import-site' | 'test-lead' | 'unmapped-change';
    code?: string;
    gap?: string;
}
interface XrayNode {
    id: string;
    name: string;
    kind: string;
    file: string;
    line: number;
    changed: boolean;
    category?: 'change' | 'caller' | 'impact' | 'module' | 'test';
    depth?: number;
    resolution?: ImpactHop['resolution'];
    change?: string;
    reason: string;
    evidence: XrayEvidence;
}
interface XrayEdge {
    id: string;
    from: string;
    to: string;
    kind?: 'call' | 'import';
    resolution: ImpactHop['resolution'];
    reason: string;
    evidence: XrayEvidence;
}
interface XrayPath {
    id: string;
    from: string;
    to: string;
    edgeIds: string[];
    resolution: ImpactHop['resolution'];
    omitted: boolean;
}
interface ImpactXray {
    card: 'impact-xray';
    version: 1 | 2;
    root: string;
    source: ChangeContextResult['source'];
    nodes: XrayNode[];
    edges: XrayEdge[];
    tests: Array<ChangeContextResult['tests'][number] & {
        nodeId?: string;
    }>;
    imports: Array<ChangeContextResult['importDependents'][number] & {
        edgeId?: string;
    }>;
    paths?: XrayPath[];
    unmapped?: Array<ChangeContextResult['unmapped'][number] & {
        evidence: XrayEvidence;
    }>;
    bounds?: {
        analysis: ChangeContextResult['truncated'];
        projection: boolean;
        text?: boolean;
        totals: {
            changed: number;
            callers: number;
            impact: number;
            imports: number;
            tests: number;
            paths: number;
            unmapped: number;
        };
    };
    crossPackageImpact?: CrossPackageImpact[];
    gaps: string[];
    truncated: boolean;
    /** Analysis boundary; projected row limits remain in bounds. */
    evidence?: EvidenceSummary;
}

/** Presentation of existing analysis. Never resolves new function-call edges. */
declare function buildImpactXray(index: RepoIndex, result: ChangeContextResult): Promise<ImpactXray>;

interface ReviewRepository {
    root: string;
    head: string | null;
    baseRef: string | null;
    dirty: boolean | null;
    indexedAt: number;
    observedAt: number;
    snapshot: 'non-atomic';
}
interface ReviewChange extends SourceExcerpt {
    name: string;
    change: ChangeKind;
    sourceGap?: 'source-unavailable' | 'source-budget';
}
type ReviewRelation = {
    kind: 'call';
    name: string;
    file: string;
    line: number;
    depth: number;
    resolution: ResolutionLabel;
    via: ImpactHop;
} | {
    kind: 'import';
    file: string;
    changedFile: string;
    specifier: string;
    resolution: 'import-scoped';
    via?: string;
    ambiguousAlias?: boolean;
};
interface ReviewCycleWarning {
    files: string[];
    changedFiles: string[];
    totalFiles: number;
    truncated: boolean;
}
interface ReviewBase {
    version: 1;
    scope: 'indexed-static-only';
    verification: 'not-run';
    gaps: string[];
    /** Complete {text, brief} JSON character count, not just the rendered text. */
    budget: {
        limit: number;
        usedChars: number;
    };
}
interface ReviewBriefV1 extends ReviewBase {
    status: 'bounded';
    repository: ReviewRepository;
    summary: {
        source: ChangeContextResult['source'];
        changes: number;
        relations: number;
        tests: number;
        unmapped: number;
        index: {
            parsed: number;
            partial: number;
            failed: number;
            unknown: number;
        };
    };
    changes: ReviewChange[];
    relations: ReviewRelation[];
    tests: ReviewTestLead[];
    warnings: string[];
    cycleWarnings?: ReviewCycleWarning[];
    crossPackageImpact?: CrossPackageImpact[];
    /** Counts are relative to the bounded upstream analysis, not the entire repository. */
    omitted: {
        changes: number;
        relations: number;
        tests: number;
        warnings: number;
        sourceBodies: number;
    };
}
interface OmittedReviewBrief extends ReviewBase {
    status: 'omitted';
    repository?: never;
    summary?: never;
    changes?: never;
    relations?: never;
    tests?: never;
    warnings?: never;
    cycleWarnings?: never;
    crossPackageImpact?: never;
    omitted?: never;
}
type ReviewBrief = ReviewBriefV1 | OmittedReviewBrief;
interface ReviewOutput {
    text: string;
    brief: ReviewBrief;
}
declare const REVIEW_LIMITS: {
    readonly changes: 24;
    readonly relations: 40;
    readonly tests: 20;
    readonly warnings: 12;
    readonly cycles: 4;
    readonly crossPackage: 12;
};
declare function renderReviewBrief(brief: ReviewBrief): string;
/** Reads only source excerpts and static manifests for the supplied analysis; never executes candidate tests. */
declare function buildReviewBrief(index: RepoIndex, change: ChangeContextResult, budgetChars?: number): Promise<ReviewOutput>;

/** Plugin configuration: merged once at apply time, read wherever needed. */

/** DSH 0.1.7+ renders fields marked volatile in its per-plugin config forms. */
declare const Config: Schema<Schemastery.ObjectS<NoInfer<{
    excludeDirs: Schema<NoInfer<string[]>, NoInfer<string[]>, "volatile-defined">;
    mapTopFiles: Schema<number, number, "volatile-defined">;
    mapMaxChars: Schema<number, number, "volatile-defined">;
    mapTtlMs: Schema<number, number, "volatile-defined">;
    autoInject: Schema<boolean, boolean, "volatile-defined">;
    codeHealth: Schema<boolean, boolean, "volatile-defined">;
    toolSurface: Schema<string, string, "volatile-defined">;
    externalWatch: Schema<boolean, boolean, "volatile-defined">;
    watchDebounceMs: Schema<number, number, "volatile-defined">;
    storageMode: Schema<string, string, "volatile-defined">;
    cacheDir: Schema<string, string, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    excludeDirs: Schema<NoInfer<string[]>, NoInfer<string[]>, "volatile-defined">;
    mapTopFiles: Schema<number, number, "volatile-defined">;
    mapMaxChars: Schema<number, number, "volatile-defined">;
    mapTtlMs: Schema<number, number, "volatile-defined">;
    autoInject: Schema<boolean, boolean, "volatile-defined">;
    codeHealth: Schema<boolean, boolean, "volatile-defined">;
    toolSurface: Schema<string, string, "volatile-defined">;
    externalWatch: Schema<boolean, boolean, "volatile-defined">;
    watchDebounceMs: Schema<number, number, "volatile-defined">;
    storageMode: Schema<string, string, "volatile-defined">;
    cacheDir: Schema<string, string, "volatile-defined">;
}>>, "plain">;
interface PluginConfig {
    /** Extra directories to exclude from indexing (appended to defaults). */
    excludeDirs?: string[];
    /** Max files in the ranked repo map (code_map / auto section). */
    mapTopFiles?: number;
    /** Hard char cap for rendered maps. */
    mapMaxChars?: number;
    /** Refresh interval for the auto-injected map (ms, min 1000). */
    mapTtlMs?: number;
    /** Set false to disable the auto-injected system section. */
    autoInject?: boolean;
    /** Register the code_health tool (circles / orphans). Off by default. */
    codeHealth?: boolean;
    /** Experimental tool surface; full preserves the complete v0.6 API. */
    toolSurface?: 'full' | 'compact';
    /** Observe source changes made by editors and external tools. */
    externalWatch?: boolean;
    /** Coalesce filesystem events before refreshing affected files. */
    watchDebounceMs?: number;
    /** Where index caches are stored: centralized DSH user data dir (default) or legacy in-repo folder. */
    storageMode?: CacheStorageMode;
    /** Optional custom cache directory override (empty uses `storageMode`). */
    cacheDir?: string;
}

/**
 * dsh-code-index — DeepSeek Harness bundle entry.
 *
 * Registers model-visible tools (code_index / code_symbols / code_search /
 * code_map / code_refs / code_change_context / code_context) plus an opt-in code_health
 * (config.codeHealth) backed by a tree-sitter symbol + call-graph index,
 * and injects a bounded auto-updating repo map for the default workspace
 * into the system prompt.
 */
type Disposer = void | (() => void);
/** Minimal structural Context; the real @deepseek-ai/cordis type is a
 *  runtime dependency we intentionally do not import in the bundle entry. */
interface MinimalContext {
    effect(fn: () => Disposer): void;
    tools: {
        register(t: unknown): () => void;
    };
    get?(name: string): unknown;
    dshHomePath?: unknown;
    inject?(deps: string[], run: (ctx: MinimalContext) => void): unknown;
    on?(event: string, listener: () => void): () => void;
    fiber?: unknown;
    systemPrompt: {
        section(section: {
            name: string;
            order: number;
            text: string | ((context: unknown) => string);
        }): () => void;
    };
}
declare const name = "dsh-code-index";

declare const inject: readonly ["tools", "systemPrompt"];
declare function apply(ctx: MinimalContext, pluginConfig?: PluginConfig): void;

export { type AffectedTest, type AliasMatchResult, type AliasVia, type AmbiguousAliasHit, CACHE_DIR_NAME, CACHE_REGISTRY_VERSION, CONFIG_BASENAMES, type CacheLocationOptions, type CacheRegistry, type CacheRegistryEntry, type CacheSessionMetadata, type CacheStorageMode, type CalleeHit, type CallerHit, type ChangeContextInput, type ChangeContextOptions, type ChangeContextResult, type ChangeKind, type ChangedSymbol, type CodeChangeContextArgs, type CommandLeadBatch, Config, type ContextFile, type ContextOptions, type ContextPack, type ContextPackItem, type ContextRelationship, type ContextRoute, type ContextSymbol, type ContextTaskKind, type CrossPackageImpact, DATA_DIR_SUBPATH, DEFAULT_EXCLUDED_DIRS, type DiffHunk, type DshHomePathResolver, type EvidenceGap, type EvidenceLocation, type EvidenceSummary, type FileChange, type GitWorktreeMetadata, INDEXES_DIR_NAME, type ImpactHop, type ImpactRow, type ImpactXray, type ImportDependent, type ImportResolution, type ImportResolutionVia, type IndexOptions, type IndexedFile, MAX_REEXPORT_DEPTH, type OhPackageScope, type OmittedReviewBrief, type PackageExportsScope, type ParseDiagnostic, type PruneCacheRegistryOptions, type PruneCacheRegistryResult, REGISTRY_FILE_NAME, REPO_INDEX_SCHEMA_VERSION, REVIEW_LIMITS, type RecordCacheAccessInput, type ReferenceEdge, type ReferenceGraph, type RepoIndex, type ResolutionConfig, type ResolutionLabel, type ResolutionProvenance, type ResolvedCacheLocation, type ReviewBrief, type ReviewBriefV1, type ReviewChange, type ReviewCycleWarning, type ReviewOutput, type ReviewRelation, type ReviewRepository, type ReviewTestLead, SUPPORTED_EXTS, type SymbolInfo, type SymbolKind, type SymbolPath, type SymbolRefs, type TaskContextResult, type TrackedConfigFile, type TsConfigAliasScope, type UnmappedChange, WORKSPACE_CONFIG_BASENAMES, type WorkspacePackage, type WorkspaceSource, XRAY_LIMITS, type XrayEdge, type XrayEvidence, type XrayNode, type XrayPath, apply, buildChangeContext, buildImpactXray, buildIndex, buildIndexWithCache, buildModuleGraph, buildReferenceGraph, buildReviewBrief, buildSymbolTable, buildTaskContext, callerCounts, changeContextInputFromArgs, computeCrossPackageImpact, defaultCachePath, deriveCommandLeads, extractAll, extractSymbols, findCycles, findOrphanModules, findRepoRoot, formatCrossPackageImpact, formatPackageLabel, formatResolutionVia, indexIntegrityWarnings, inject, isResolutionConfigPath, languageForFile, loadCacheRegistry, loadIndex, loadResolutionConfig, loadWorkspacePackages, name, packageForFile, parseFileToSymbols, parseJsoncOrJson5, parseUnifiedDiff, pruneCacheRegistry, rankRepoMap, readGitFileAtRef, readGitWorktreeMetadata, readWorkingTreeDiff, recordCacheAccess, renderChangeContext, renderContextPack, renderEvidenceSummary, renderHit, renderRepoMap, renderReviewBrief, renderTaskContext, repoCacheDir, repoCachePath, resolveAliasImport, resolveCacheLocation, resolveCallTargets, resolveDefaultDataDir, resolveImport, resolveImportDetailed, resolveImportTargets, routeTask, saveCacheRegistry, saveIndex, scanRepo, scanRepoWithConfigs, scoreFile, searchSymbols, symbolCount, symbolRefs, tools };
