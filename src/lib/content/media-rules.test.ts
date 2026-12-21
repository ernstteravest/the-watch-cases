import { describe, expect, it } from "vitest";
import { products } from "@/catalog/products";
import {
  checkImageSize,
  checkUploadRequest,
  cleanAlt,
  detectedImageMime,
  isSlotPath,
  looksLikeMp4,
  uploadFolder,
  uploadPath,
} from "./media-rules";
import { getSlot, mediaSlots } from "./media-slots";
import { publicMediaUrl, storagePattern, uploadedImage } from "./media-url";

const photo = getSlot("media.home.bandDuo")!;
const film = getSlot("media.home.heroFilm")!;

describe("media slots", () => {
  it("have unique keys the database accepts, in an existing section", () => {
    const keys = mediaSlots.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of mediaSlots) {
      expect(s.key).toMatch(/^media\.[a-zA-Z0-9.-]+$/);
      expect(["home", "product"]).toContain(s.section);
    }
  });

  it("cover every product photo", () => {
    for (const p of products) for (const img of p.images) expect(getSlot(img.slot), img.slot).toBeDefined();
  });

  it("give each film a still image", () => {
    for (const s of mediaSlots) if (s.kind === "video") expect(getSlot(s.poster)?.kind, s.key).toBe("image");
  });
});

describe("upload paths", () => {
  it("puts uploads in the slot's own folder with a safe name", () => {
    expect(uploadFolder("media.home.heroFilm")).toBe("uploads/home-herofilm");
    expect(uploadFolder("media.design.cognac-racing-green")).toBe("uploads/design-cognac-racing-green");
    const path = uploadPath("media.home.bandDuo", "image/jpeg", "6F1C-AB../x");
    expect(path).toBe("uploads/home-bandduo/6f1c-abx.jpg");
    expect(path).toMatch(/^[a-z0-9][a-z0-9/_.-]*$/);
  });

  it("only accepts files directly in the slot's folder", () => {
    expect(isSlotPath("media.home.bandDuo", "uploads/home-bandduo/abc-123.jpg")).toBe(true);
    expect(isSlotPath("media.home.bandDuo", "uploads/home-heroposter/abc.jpg")).toBe(false);
    expect(isSlotPath("media.home.bandDuo", "uploads/home-bandduo/../x/abc.jpg")).toBe(false);
    expect(isSlotPath("media.home.bandDuo", "uploads/home-bandduo/abc.svg")).toBe(false);
  });
});

describe("checkUploadRequest", () => {
  it("accepts photos for photo slots and films for film slots", () => {
    expect(checkUploadRequest(photo, "image/webp", 1000)).toEqual({ ok: true, mime: "image/webp" });
    expect(checkUploadRequest(film, "video/mp4", 1000)).toEqual({ ok: true, mime: "video/mp4" });
    expect(checkUploadRequest(photo, "video/mp4", 1000).ok).toBe(false);
    expect(checkUploadRequest(film, "image/jpeg", 1000).ok).toBe(false);
    expect(checkUploadRequest(photo, "image/svg+xml", 1000).ok).toBe(false);
  });

  it("refuses files that are too large or empty", () => {
    expect(checkUploadRequest(photo, "image/jpeg", 10 * 1024 * 1024).ok).toBe(true);
    expect(checkUploadRequest(photo, "image/jpeg", 10 * 1024 * 1024 + 1).ok).toBe(false);
    expect(checkUploadRequest(film, "video/mp4", 50 * 1024 * 1024 + 1).ok).toBe(false);
    expect(checkUploadRequest(photo, "image/jpeg", 0).ok).toBe(false);
  });
});

describe("file checks", () => {
  it("recognises MP4 by its contents", () => {
    const mp4 = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    expect(looksLikeMp4(mp4)).toBe(true);
    expect(looksLikeMp4(new TextEncoder().encode("<html><body>hi"))).toBe(false);
  });

  it("maps photo formats and refuses others", () => {
    expect(detectedImageMime({ format: "jpeg" })).toBe("image/jpeg");
    expect(detectedImageMime({ format: "heif", compression: "av1" })).toBe("image/avif");
    expect(detectedImageMime({ format: "heif", compression: "hevc" })).toBeNull();
    expect(detectedImageMime({ format: "svg" })).toBeNull();
    expect(detectedImageMime({ format: "gif" })).toBeNull();
  });

  it("requires a large enough photo", () => {
    expect(checkImageSize(photo, 1600, 900)).toBeNull();
    expect(checkImageSize(photo, 1200, 900)).toContain("1600");
    expect(checkImageSize(photo, undefined, 900)).not.toBeNull();
    expect(checkImageSize(film, 4000, 3000)).not.toBeNull();
  });

  it("cleans descriptions", () => {
    expect(cleanAlt("  Een\nbox\t in  leer ")).toBe("Een box in leer");
    expect(cleanAlt("x".repeat(400))).toHaveLength(300);
    expect(cleanAlt(null)).toBe("");
  });
});

describe("media urls", () => {
  it("builds public addresses only for safe paths", () => {
    expect(publicMediaUrl("https://abc.supabase.co/", "uploads/home-bandduo/a.jpg")).toBe(
      "https://abc.supabase.co/storage/v1/object/public/site-media/uploads/home-bandduo/a.jpg",
    );
    expect(publicMediaUrl("https://abc.supabase.co", "../secret")).toBeNull();
    expect(publicMediaUrl("https://abc.supabase.co", "a/../../b.jpg")).toBeNull();
    expect(publicMediaUrl("https://abc.supabase.co", "Uploads/A.jpg")).toBeNull();
  });

  it("gives uploads the shape of a built-in photo, with a sand placeholder", () => {
    const fallback = { src: "/x.jpg", width: 2000, height: 1116 };
    const img = uploadedImage("https://abc.supabase.co/p.jpg", 3000, 2000, fallback);
    expect(img).toMatchObject({ src: "https://abc.supabase.co/p.jpg", width: 3000, height: 2000 });
    expect(img.blurDataURL).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(uploadedImage("https://abc.supabase.co/p.jpg", null, null, fallback)).toMatchObject({ width: 2000, height: 1116 });
  });

  it("allows only the project's own website bucket for next/image", () => {
    expect(storagePattern("https://abc.supabase.co")).toEqual({
      protocol: "https",
      hostname: "abc.supabase.co",
      port: "",
      pathname: "/storage/v1/object/public/site-media/**",
    });
    expect(storagePattern(undefined)).toBeNull();
    expect(storagePattern("not a url")).toBeNull();
    expect(storagePattern("ftp://abc.supabase.co")).toBeNull();
  });
});
