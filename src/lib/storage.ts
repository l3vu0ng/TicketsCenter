import { randomUUID } from "node:crypto";
import { getEnv } from "./env";
import { inspectCoverImage } from "./image-inspect";

export async function uploadEventCover(
  eventId: string,
  buf: Buffer,
  previousPath?: string | null,
): Promise<{ url: string; storagePath: string }> {
  const inspected = inspectCoverImage(buf);
  if (!inspected.ok) {
    throw new Error(inspected.error);
  }

  const env = getEnv();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = env.SUPABASE_STORAGE_BUCKET;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase Storage chưa được cấu hình (thiếu NEXT_PUBLIC_SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY).");
  }

  const storagePath = `events/${eventId}/${randomUUID()}.${inspected.ext}`;
  const uploadUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${storagePath}`;

  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "Content-Type": inspected.mime,
      "x-upsert": "true",
    },
    body: new Uint8Array(buf),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new Error(`Tải ảnh bìa lên Supabase Storage thất bại (${res.status}): ${bodyText}`);
  }

  // Best-effort cleanup of previous cover image
  if (previousPath && previousPath !== storagePath) {
    const deleteUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${previousPath.replace(/^\/+/, "")}`;
    await fetch(deleteUrl, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
      },
    }).catch(() => undefined);
  }

  const url = `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${storagePath}`;
  return { url, storagePath };
}
