import {
  imageTypes,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  videoTypes,
  type MediaSlot,
} from "./media-slots";

/** Checks for uploads in /beheer/foto-en-film (the server checks the file itself again after upload). */

export type MediaMime = (typeof imageTypes)[number] | (typeof videoTypes)[number];

const extensions: Record<MediaMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "video/mp4": "mp4",
};

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** Storage folder for a slot's uploads, e.g. "uploads/home-herofilm". */
export function uploadFolder(slotKey: string): string {
  return `uploads/${slotKey.replace(/^media\./, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

/** A new, unguessable file name in the slot's folder. */
export function uploadPath(slotKey: string, mime: MediaMime, id: string): string {
  return `${uploadFolder(slotKey)}/${id.toLowerCase().replace(/[^a-z0-9-]/g, "")}.${extensions[mime]}`;
}

/** True when the path is a file directly in this slot's folder. */
export function isSlotPath(slotKey: string, path: string): boolean {
  const folder = uploadFolder(slotKey);
  return path.startsWith(`${folder}/`) && /^[a-z0-9-]+\.(jpg|png|webp|avif|mp4)$/.test(path.slice(folder.length + 1));
}

export type Check = { ok: true; mime: MediaMime } | { ok: false; error: string };

/** Before uploading: the right kind of file for the slot, and not too large. */
export function checkUploadRequest(slot: MediaSlot, type: string, size: number): Check {
  if (slot.kind === "video") {
    if (!(videoTypes as readonly string[]).includes(type)) return { ok: false, error: "Kies een film in MP4-formaat." };
    if (size > MAX_VIDEO_BYTES) return { ok: false, error: `Deze film is te groot (${mb(size)}). Het maximum is ${mb(MAX_VIDEO_BYTES)}.` };
  } else {
    if (!(imageTypes as readonly string[]).includes(type)) return { ok: false, error: "Kies een foto in JPG, PNG, WebP of AVIF." };
    if (size > MAX_IMAGE_BYTES) return { ok: false, error: `Deze foto is te groot (${mb(size)}). Het maximum is ${mb(MAX_IMAGE_BYTES)}.` };
  }
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "Dit bestand is leeg." };
  return { ok: true, mime: type as MediaMime };
}

/** MP4 files start with a "ftyp" box at byte 4. */
export function looksLikeMp4(head: Uint8Array): boolean {
  return head.length >= 12 && String.fromCharCode(...head.slice(4, 8)) === "ftyp";
}

/** The photo type sharp found in the file itself, or null when it isn't an accepted photo. */
export function detectedImageMime(meta: { format?: string; compression?: string }): (typeof imageTypes)[number] | null {
  switch (meta.format) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "heif":
      return meta.compression === "av1" ? "image/avif" : null;
    default:
      return null;
  }
}

/** The photo is large enough for its place on the website. */
export function checkImageSize(slot: MediaSlot, width: number | undefined, height: number | undefined): string | null {
  if (slot.kind !== "image") return "Deze plek is voor een film.";
  if (!width || !height) return "De afmetingen van deze foto konden niet worden gelezen.";
  if (width < slot.minWidth) {
    return `Deze foto is te klein (${width} × ${height} pixels). Voor deze plek is hij minstens ${slot.minWidth} pixels breed.`;
  }
  return null;
}

/** A photo description: one line, at most 300 characters. */
export function cleanAlt(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}
