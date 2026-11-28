// TokenScope's entrypoint (Node 22, standard library only).
//
// It reads the sealed snapshot (default /input/snapshot.json, or --input
// <file|directory>), scores every pre-token protocol with the model in
// lib/model.ts, writes the ranked board to /output/board.json and the
// dashboard's data to /output/data.js, copies this repository's dashboard/
// and screenshots/ to /output, and writes /output/dossier.json with the
// vendored make.fun library. The run is deterministic: the same snapshot
// always writes the same bytes, so the grader's two runs agree.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The caps buildDossier is given: the text cap shapes the bytes, the rest only refuse. */
const TEXT_MAX_BYTES = 65_536;
const SHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASH_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function flag(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = flag('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`tokenscope: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`tokenscope: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** A PNG's pixel size from its IHDR chunk, or null for anything that is not a PNG. */
function pngSize(path: string): { width: number; height: number } | null {
  const buf = readFileSync(path);
  if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
if (dashFiles.length === 0) {
  process.stderr.write('tokenscope: dashboard/ is empty: the page is what the judge reads\n');
  process.exit(1);
}
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`tokenscope: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!SHOT_NAME.test(name)) {
    process.stderr.write(`tokenscope: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
const dossierPath = join(out, 'dossier.json');
writeFileSync(dossierPath, buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SHOT_CAPS, dashboard: DASH_CAPS }));

// Verify the output before reporting success: the dossier must parse,
// carry one image per screenshot handed in (the dossier's shape is
// {cover, images, schema, text}), and its text must fit the cap; every
// screenshot must also fit the gate (at most 512 KiB, long side at most
// 1440 px, short side at least 800 px). A bad screenshot fails the run
// here, not at the grader.
const dossier = JSON.parse(readFileSync(dossierPath, 'utf8')) as { cover?: unknown; images?: unknown[]; text?: unknown };
const dossierBytes = statSync(dossierPath).size;
if (!Array.isArray(dossier.images) || dossier.images.length !== shots.length) {
  process.stderr.write(`tokenscope: dossier.json carries ${Array.isArray(dossier.images) ? dossier.images.length : 0} images, but ${shots.length} screenshots were handed in\n`);
  process.exit(1);
}
if (typeof dossier.cover !== 'number' || dossier.cover < 0 || dossier.cover >= shots.length) {
  process.stderr.write(`tokenscope: dossier.json names no valid cover image\n`);
  process.exit(1);
}
if (typeof dossier.text !== 'string' || Buffer.byteLength(dossier.text, 'utf8') > TEXT_MAX_BYTES) {
  process.stderr.write(`tokenscope: dossier.json text is ${typeof dossier.text === 'string' ? Buffer.byteLength(dossier.text, 'utf8') : 'missing'} bytes: the cap is ${TEXT_MAX_BYTES}\n`);
  process.exit(1);
}
for (const name of shots) {
  const path = join(out, 'screenshots', name);
  const bytes = statSync(path).size;
  if (bytes > SHOT_CAPS.max_bytes) {
    process.stderr.write(`tokenscope: screenshots/${name} is ${(bytes / 1024).toFixed(0)} KiB: the gate allows at most 512 KiB\n`);
    process.exit(1);
  }
  const size = pngSize(path);
  if (size !== null) {
    const long = Math.max(size.width, size.height);
    const short = Math.min(size.width, size.height);
    if (long > 1440 || short < 800) {
      process.stderr.write(`tokenscope: screenshots/${name} is ${size.width}x${size.height}: the gate wants a long side at most 1440 px and a short side at least 800 px\n`);
      process.exit(1);
    }
  }
}

process.stdout.write(
  `tokenscope: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `tokenscope: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashFiles.length} files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n` +
    `tokenscope: verified dossier.json (${dossierBytes.toLocaleString()} bytes, ${shots.length} screenshots, ${Buffer.byteLength(dossier.text as string, 'utf8').toLocaleString()} bytes of text) and every screenshot fits the gate\n`,
);
