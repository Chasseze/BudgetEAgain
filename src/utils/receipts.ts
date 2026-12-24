import { getBlob, ref, type FirebaseStorage } from "firebase/storage";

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

export async function openReceipt(value: ReceiptReference, storage: FirebaseStorage | null, uid?: string): Promise<string> {
  // Legacy inline images and deliberate local mode do not require networking.
  if (!value.receiptPath && /^data:image\/(png|jpeg|webp|gif|heic|heif|bmp|avif);base64,/i.test(value.receipt || "")) {
    return value.receipt!;
  }
  if (!storage || !uid) throw new Error("Sign in to access this receipt.");
  const path = ownedReceiptPath(value, uid, storage.app.options.storageBucket || "");
  if (!path) throw new Error("Receipt location is not available for this account.");
  const blob = await getBlob(ref(storage, path), 5 * 1024 * 1024);
  if (!blob.type.startsWith("image/")) throw new Error("The receipt is not an image.");
  return URL.createObjectURL(blob);
}
