const MAX_AVATAR_BYTES = 200 * 1024;
const IMAGE_TYPE = /^image\/(?:png|jpeg|webp|gif|avif)$/;

export function isAvatarUri(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= Math.ceil(MAX_AVATAR_BYTES / 3) * 4 + 32 &&
    /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

export async function readLimited(response: Response, limit: number): Promise<Buffer | undefined> {
  if (!response.body) return undefined;
  if (!response.ok || Number(response.headers.get("content-length")) > limit) {
    await response.body.cancel();
    return undefined;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return size ? Buffer.concat(chunks, size) : undefined;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
}

export async function readAvatar(response: Response): Promise<string | undefined> {
  const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (!type || !IMAGE_TYPE.test(type)) {
    await response.body?.cancel();
    return undefined;
  }
  const bytes = await readLimited(response, MAX_AVATAR_BYTES);
  return bytes && `data:${type};base64,${bytes.toString("base64")}`;
}
