import type { AvatarInfo } from "../avatarCache";
import { avatarDataUri } from "../core/avatar";
import { githubLoginFromEmail } from "../core/avatarUrl";

// A slow lookup can still warm the cache for the next hover.
export async function cardAvatar(
  lookup: Promise<AvatarInfo>,
  name: string,
  email: string,
  deadlineMs = 150,
): Promise<AvatarInfo> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const image = await Promise.race([
      lookup.catch(() => undefined),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), deadlineMs);
      }),
    ]);
    if (image) return image;
    const login = githubLoginFromEmail(email);
    return {
      dataUri: avatarDataUri(name, email),
      ...(login && { profileUrl: `https://github.com/${login}` }),
    };
  } finally {
    clearTimeout(timer);
  }
}
