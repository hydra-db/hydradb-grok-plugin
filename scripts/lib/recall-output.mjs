import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { buildHydraContextBlock } from "./context-format.mjs";

const FILE_NAME = /^hydradb-recall-[0-9a-f-]{36}\.txt$/;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

async function privateRecallFolder(dataDir) {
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
  await fs.mkdir(folder, { mode: 0o700 }).catch((error) => {
    if (error.code !== "EEXIST") throw error;
  });
  const stat = await fs.lstat(folder);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077)) return "";
  await fs.writeFile(path.join(folder, ".gitignore"), "*\n", { flag: "wx", mode: 0o600 }).catch((error) => {
    if (error.code !== "EEXIST") throw error;
  });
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
    const folder = await privateRecallFolder(dataDir);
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
