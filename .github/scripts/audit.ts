// Audits the production dependencies in a lockfile with `pnpm audit --prod`.
//
// Without `--base` it fails when the lockfile has any vulnerability: that is the run on main and
// on a schedule, whose failure opens or updates the issue. With `--base` it also audits the base
// lockfile and fails only on the vulnerabilities the head adds, so an advisory published today
// does not fail a pull request that did not bring it in. Vulnerabilities already in the base are
// listed in the report, and the ones the head removes are listed as fixed.
//
// A vulnerability is one advisory on one package, however many paths reach it. Adding another
// path to a package that is already vulnerable is not counted as new, since the package is
// already in the tree; bringing in a package with an advisory the base does not have is.
//
// The report goes to stdout, to `--report` when given, and to the step summary on GitHub Actions.
// The `result` output is `clean`, `vulnerabilities`, `new-vulnerabilities`, or `error` when the
// audit itself could not run, and `fingerprint` identifies the set of vulnerabilities found, so
// the workflow can tell whether the open issue already says the same thing.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Finding = {
  version: string;
  paths: string[];
};

type Advisory = {
  id: number;
  title: string;
  module_name: string;
  patched_versions: string;
  severity: string;
  github_advisory_id?: string;
  url: string;
  findings: Finding[];
};

type Vulnerability = {
  key: string;
  severity: string;
  moduleName: string;
  title: string;
  patchedVersions: string;
  url: string;
  versions: string[];
  paths: string[];
};

const severityOrder = ["critical", "high", "moderate", "low", "info"];

function parseArgs(argv: string[]): { base?: string; head: string; report?: string } {
  const args: { base?: string; head: string; report?: string } = { head: "pnpm-lock.yaml" };
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    const value = argv[index + 1];
    if (name !== "--base" && name !== "--head" && name !== "--report") {
      throw new Error(`知らない引数です: ${name}`);
    }
    if (value === undefined) {
      throw new Error(`${name} の値がありません`);
    }
    index += 1;
    if (name === "--base") args.base = value;
    if (name === "--head") args.head = value;
    if (name === "--report") args.report = value;
  }
  return args;
}

// `pnpm audit` reads only the lockfile, so each lockfile is audited alone in a temporary
// directory. That keeps the base and the head comparable, and needs no install.
function audit(lockfile: string): Vulnerability[] {
  const directory = mkdtempSync(join(tmpdir(), "audit-"));
  copyFileSync(lockfile, join(directory, "pnpm-lock.yaml"));
  let stdout: string;
  try {
    stdout = execFileSync("pnpm", ["audit", "--prod", "--json"], {
      cwd: directory,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    // A lockfile with vulnerabilities exits 1 and still prints the JSON. Anything without
    // JSON is the audit failing to run, which the caller reports as an error.
    const failed = error as { stdout?: string; stderr?: string };
    if (failed.stdout === undefined || !failed.stdout.includes("{")) {
      throw new Error(
        `\`pnpm audit\` を実行できませんでした (${lockfile}): ${failed.stderr ?? ""}`.trim(),
      );
    }
    stdout = failed.stdout;
  }
  const parsed = JSON.parse(stdout.slice(stdout.indexOf("{"))) as {
    advisories?: Record<string, Advisory>;
  };
  if (parsed.advisories === undefined) {
    throw new Error(`\`pnpm audit\` の出力に advisories がありません (${lockfile})`);
  }
  return flatten(Object.values(parsed.advisories));
}

function flatten(advisories: Advisory[]): Vulnerability[] {
  const byKey = new Map<string, Vulnerability>();
  for (const advisory of advisories) {
    const key = `${advisory.github_advisory_id ?? advisory.id}|${advisory.module_name}`;
    const vulnerability = byKey.get(key) ?? {
      key,
      severity: advisory.severity,
      moduleName: advisory.module_name,
      title: advisory.title,
      patchedVersions: advisory.patched_versions,
      url: advisory.url,
      versions: [],
      paths: [],
    };
    for (const finding of advisory.findings) {
      if (!vulnerability.versions.includes(finding.version)) {
        vulnerability.versions.push(finding.version);
      }
      for (const path of finding.paths) {
        if (!vulnerability.paths.includes(path)) vulnerability.paths.push(path);
      }
    }
    byKey.set(key, vulnerability);
  }
  return [...byKey.values()].sort((a, b) => {
    const severity = severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity);
    return severity === 0 ? a.moduleName.localeCompare(b.moduleName) : severity;
  });
}

function list(vulnerabilities: Vulnerability[]): string[] {
  return vulnerabilities.flatMap((vulnerability) => [
    `- **${vulnerability.severity}** \`${vulnerability.moduleName}\` ${vulnerability.versions.join(", ")}: ${vulnerability.title} ([advisory](${vulnerability.url})、修正版 ${vulnerability.patchedVersions})`,
    ...vulnerability.paths.map((path) => `  - \`${path}\``),
  ]);
}

function report(
  head: Vulnerability[],
  base: Vulnerability[] | undefined,
): { text: string; result: string } {
  if (base === undefined) {
    if (head.length === 0) {
      return {
        text: "本番の依存パッケージに脆弱性はありませんでした。",
        result: "clean",
      };
    }
    return {
      text: [
        `本番の依存パッケージに脆弱性が ${head.length} 件あります。修正された版へ上げるか、上げられないときは \`pnpm-workspace.yaml\` の \`overrides\` で版を指定してください。`,
        "",
        ...list(head),
      ].join("\n"),
      result: "vulnerabilities",
    };
  }
  const baseKeys = new Set(base.map((vulnerability) => vulnerability.key));
  const headKeys = new Set(head.map((vulnerability) => vulnerability.key));
  const added = head.filter((vulnerability) => !baseKeys.has(vulnerability.key));
  const existing = head.filter((vulnerability) => baseKeys.has(vulnerability.key));
  const fixed = base.filter((vulnerability) => !headKeys.has(vulnerability.key));
  const lines = [
    `この PR で増えた脆弱性 ${added.length} 件、もともとある脆弱性 ${existing.length} 件、この PR で解消した脆弱性 ${fixed.length} 件です。`,
  ];
  if (added.length > 0) {
    lines.push("", "増えた脆弱性:", "", ...list(added));
  }
  if (existing.length > 0) {
    lines.push(
      "",
      "もともとある脆弱性（この PR では落としません。main の定期監査の issue で扱います）:",
      "",
      ...list(existing),
    );
  }
  if (fixed.length > 0) {
    lines.push("", "解消した脆弱性:", "", ...list(fixed));
  }
  return {
    text: lines.join("\n"),
    result: added.length > 0 ? "new-vulnerabilities" : "clean",
  };
}

function fingerprint(vulnerabilities: Vulnerability[]): string {
  const keys = vulnerabilities
    .map((vulnerability) => `${vulnerability.key}|${vulnerability.severity}`)
    .sort()
    .join("\n");
  return createHash("sha256").update(keys).digest("hex");
}

function emit(
  text: string,
  result: string,
  print: string | undefined,
  reportPath: string | undefined,
): void {
  console.log(text);
  if (reportPath !== undefined) writeFileSync(reportPath, `${text}\n`);
  if (process.env.GITHUB_STEP_SUMMARY !== undefined) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  }
  if (process.env.GITHUB_OUTPUT !== undefined) {
    appendFileSync(process.env.GITHUB_OUTPUT, `result=${result}\n`);
    if (print !== undefined) {
      appendFileSync(process.env.GITHUB_OUTPUT, `fingerprint=${print}\n`);
    }
  }
}

let reportPath: string | undefined;
try {
  const args = parseArgs(process.argv.slice(2));
  reportPath = args.report;
  const head = audit(args.head);
  const base = args.base === undefined ? undefined : audit(args.base);
  const { text, result } = report(head, base);
  emit(text, result, fingerprint(head), reportPath);
  if (result !== "clean") process.exitCode = 1;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  emit(`監査を実行できませんでした: ${message}`, "error", undefined, reportPath);
  process.exitCode = 2;
}
