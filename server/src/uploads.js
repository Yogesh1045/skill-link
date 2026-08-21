/**
 * File uploads — proof photos and videos, licences, avatars.
 *
 * Everything is written to server/data/uploads on this laptop and served back
 * over the LAN, so a photo a phone takes in the field is visible in the browser
 * a second later without any cloud bucket in between.
 */
import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import { UPLOAD_DIR } from "./store.js";

const ALLOWED = new Set([
  ".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic",
  ".mp4", ".mov", ".m4v", ".webm",
  ".pdf",
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".bin";
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 60 * 1024 * 1024 }, // 60 MB — enough for a short proof video
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED.has(ext)) return cb(new Error(`Unsupported file type: ${ext || "unknown"}`));
    cb(null, true);
  },
});

/** The public URL a client uses to fetch an uploaded file back. */
export const fileUrl = (file) => (file ? `/uploads/${file.filename}` : null);

export const describeFile = (file) =>
  file
    ? {
        url: fileUrl(file),
        name: file.originalname,
        size: file.size,
        kind: file.mimetype?.startsWith("video")
          ? "video"
          : file.mimetype?.startsWith("image")
            ? "image"
            : "document",
      }
    : null;
