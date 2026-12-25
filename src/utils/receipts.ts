import { getBlob, getMetadata, ref, type FirebaseStorage } from "firebase/storage";

export interface ReceiptReference {
  receipt?: string | null;
  receiptPath?: string | null;
}

/** Extract only a same-bucket Firebase receipt path; never fetch bearer URLs. */
export function ownedReceiptPath(value: ReceiptReference, uid: string, bucket: string): string | null {
  let path = value.receiptPath || "";
  if (!path && value.receipt) {
    try {
      const url = new URL(value.receipt);
      const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
      if (url.protocol !== "https:" || url.hostname !== "firebasestorage.googleapis.com" ||
          !match || decodeURIComponent(match[1]) !== bucket) return null;
      path = decodeURIComponent(match[2]);
    } catch { return null; }
  }
  const prefix = `receipts/${uid}/`;
  return path.startsWith(prefix) && path.length > prefix.length && !path.slice(prefix.length).includes("/") ? path : null;
}

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const RASTER_TYPE = /^image\/(png|jpeg|webp|gif|heic|heif|bmp|avif)$/i;

/** Firebase's browser blob download may omit its MIME type (notably range
 * responses). Use authenticated object metadata, never a bearer URL or an
 * unrestricted MIME type, and reject truncated or inconsistent objects. */
export function receiptImageBlob(blob: Blob, contentType: string | undefined, size: number): Blob {
  const type = (contentType || "").trim().toLowerCase();
  const actual = blob.type.trim().toLowerCase();
  if (!RASTER_TYPE.test(type) || size <= 0 || size > MAX_RECEIPT_BYTES || blob.size !== size ||
      (actual && actual !== "application/octet-stream" && actual !== type)) {
    throw new Error("The receipt is not a complete supported image.");
  }
  return actual === type ? blob : new Blob([blob], { type });
}

export async function openReceipt(value: ReceiptReference, storage: FirebaseStorage | null, uid?: string): Promise<string> {
  // Legacy inline images and deliberate local mode do not require networking.
  if (!value.receiptPath && /^data:image\/(png|jpeg|webp|gif|heic|heif|bmp|avif);base64,/i.test(value.receipt || "")) {
    return value.receipt!;
  }
  if (!storage || !uid) throw new Error("Sign in to access this receipt.");
  const path = ownedReceiptPath(value, uid, storage.app.options.storageBucket || "");
  if (!path) throw new Error("Receipt location is not available for this account.");
  const object = ref(storage, path);
  const metadata = await getMetadata(object);
  if (!RASTER_TYPE.test(metadata.contentType || "") || metadata.size <= 0 || metadata.size > MAX_RECEIPT_BYTES) {
    throw new Error("The receipt is not a supported image.");
  }
  const blob = await getBlob(object, MAX_RECEIPT_BYTES);
  return URL.createObjectURL(receiptImageBlob(blob, metadata.contentType, metadata.size));
}
