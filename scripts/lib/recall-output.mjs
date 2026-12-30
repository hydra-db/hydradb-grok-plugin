import crypto from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

import { buildHydraContextBlock } from "./context-format.mjs";

const FILE_NAME = /^hydradb-recall-[0-9a-f-]{36}\.txt$/;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_BYTES = 7_000;

async function privateRecallFolder(dataDir, { create = false } = {}) {
  if (!path.isAbsolute(dataDir) || /[<>\x00-\x1f\x7f]/.test(dataDir) || !process.getuid) return "";
  const uid = process.getuid();
  const root = path.resolve(dataDir);
  const base = await fs.lstat(root);
  if (!base.isDirectory() || base.uid !== uid || (base.mode & 0o022) || await fs.realpath(root) !== root) return "";

  for (let dir = path.dirname(root); ; dir = path.dirname(dir)) {
    const parent = await fs.lstat(dir);
    if (!parent.isDirectory() || (parent.uid !== 0 && parent.uid !== uid) ||
        ((parent.mode & 0o022) && !(parent.mode & 0o1000))) return "";
    if (path.dirname(dir) === dir) break;
  }

  const folder = path.join(root, "recall");
  if (create) {
    await fs.mkdir(folder, { mode: 0o700 }).catch((error) => {
      if (error.code !== "EEXIST") throw error;
    });
  }
  const stat = await fs.lstat(folder);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077)) return "";
  if (create) {
    await fs.writeFile(path.join(folder, ".gitignore"), "*\n", { flag: "wx", mode: 0o600 }).catch((error) => {
      if (error.code !== "EEXIST") throw error;
    });
  }
  return folder;
}

async function pruneRecallFiles(folder) {
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile() || !FILE_NAME.test(entry.name)) continue;
    const file = path.join(folder, entry.name);
    const stat = await fs.lstat(file).catch(() => null);
    if (stat?.isFile() && Date.now() - stat.mtimeMs > RETENTION_MS) {
      await fs.unlink(file).catch(() => {});
    }
  }
}

export async function renderRecallBlock(recall, { dataDir, fitsOutput }) {
  const whole = buildHydraContextBlock({ ...recall, maxContextChars: null });
  if ((!recall.maxContextChars || whole.length <= recall.maxContextChars) && fitsOutput(whole)) return whole;
  try {
    const folder = await privateRecallFolder(dataDir, { create: true });
    if (folder) {
      const restPath = path.join(folder, `hydradb-recall-${crypto.randomUUID()}.txt`);
      const inline = buildHydraContextBlock(recall, { fitsOutput, restPath });
      if (inline) {
        await fs.writeFile(restPath, `${whole}\n`, { flag: "wx", mode: 0o600 });
        await pruneRecallFiles(folder);
        return inline;
      }
    }
  } catch {}
  return buildHydraContextBlock(recall, { fitsOutput });
}

export async function readRecallPage(dataDir, filePath, offset) {
  const folder = await privateRecallFolder(dataDir).catch(() => "");
  if (!folder || path.dirname(filePath) !== folder || !FILE_NAME.test(path.basename(filePath))) {
    throw new Error("recall-page can only open an overflow file in this project's private recall directory");
  }
  const file = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) || stat.nlink !== 1) {
      throw new Error("recall-page requires a private regular overflow file");
    }
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= stat.size) {
      throw new Error("recall-page byte offset is outside the file");
    }
    const buffer = Buffer.alloc(PAGE_BYTES + 1);
    let count = 0;
    while (count < buffer.length && offset + count < stat.size) {
      const { bytesRead } = await file.read(buffer, count, buffer.length - count, offset + count);
      if (!bytesRead) throw new Error("recall-page file changed while reading");
      count += bytesRead;
    }
    const continuationByte = (byte) => (byte & 0xc0) === 0x80;
    if (continuationByte(buffer[0])) throw new Error("recall-page offset is not at a UTF-8 boundary");
    let end = Math.min(count, PAGE_BYTES);
    if (count > end) {
      while (continuationByte(buffer[end])) end -= 1;
    }
    const next = offset + end;
    const cursor = next < stat.size ? `next byte offset: ${next}` : "end of file";
    return `[HydraDB recall bytes ${offset}-${next - 1} of ${stat.size}; ${cursor}. Reference only.]\n${buffer.toString("utf8", 0, end)}`;
  } finally {
    await file.close();
  }
}
