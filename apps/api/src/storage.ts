import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileTypeFromBuffer } from "file-type";

const uploadsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../uploads");
const allowedMimes = new Set([
  "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain", "text/markdown", "image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", "image/tiff", "image/heic", "image/heif"
]);

function cleanSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function safeExtension(fileName: string) {
  const ext = path.extname(fileName).toLowerCase().replace(/[^.a-z0-9]/g, "");
  return ext.slice(0, 12) || ".bin";
}

export async function identifyMime(buffer: Buffer, originalName: string, declaredMime?: string) {
  const detected = await fileTypeFromBuffer(buffer);
  let mime = detected?.mime ?? declaredMime ?? "application/octet-stream";
  const ext = path.extname(originalName).toLowerCase();
  if ([".txt", ".md"].includes(ext)) mime = ext === ".md" ? "text/markdown" : "text/plain";
  if (mime === "application/zip" && ext === ".docx") mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (!allowedMimes.has(mime)) throw new Error(`不支持的文件类型：${mime}`);
  return mime;
}

export async function saveUpload(userId: string, projectId: string, file: Express.Multer.File) {
  const mimeType = await identifyMime(file.buffer, file.originalname, file.mimetype);
  const directory = path.join(uploadsRoot, cleanSegment(userId), cleanSegment(projectId), "originals");
  await mkdir(directory, { recursive: true });
  const fileName = `${randomUUID()}${safeExtension(file.originalname)}`;
  const absolutePath = path.join(directory, fileName);
  await writeFile(absolutePath, file.buffer);
  return { storageKey: path.relative(uploadsRoot, absolutePath), mimeType, size: file.buffer.length };
}

export async function saveDerived(storageKey: string, buffer: Buffer) {
  const absolutePath = resolveStorageKey(storageKey);
  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, buffer);
  return storageKey;
}

export function derivedKey(userId: string, projectId: string, groupId: string, fileName: string) {
  return path.join(cleanSegment(userId), cleanSegment(projectId), "derived", cleanSegment(groupId), fileName);
}

export function outputKey(userId: string, projectId: string, fileName: string) {
  return path.join(cleanSegment(userId), cleanSegment(projectId), "outputs", fileName);
}

export function resolveStorageKey(storageKey: string) {
  const absolutePath = path.resolve(uploadsRoot, storageKey);
  if (!absolutePath.startsWith(`${uploadsRoot}${path.sep}`)) throw new Error("非法存储路径");
  return absolutePath;
}

export function readStorage(storageKey: string) {
  return readFile(resolveStorageKey(storageKey));
}
