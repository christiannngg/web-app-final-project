import { useEffect, useState } from "react";

import { profileApi, type User } from "../../api";
import styles from "./Avatar.module.css";

/** The picture needs the access token, so it is fetched and shown from a temporary local URL. */
function usePictureUrl(avatarUrl: string | null): string | null {
  const [loaded, setLoaded] = useState<{ source: string; src: string } | null>(null);

  useEffect(() => {
    if (!avatarUrl) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    profileApi
      .picture(avatarUrl, controller.signal)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setLoaded({ source: avatarUrl, src: objectUrl });
      })
      .catch(() => undefined); // the initial stands in
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [avatarUrl]);

  // A picture that belongs to an older upload must never be shown for a newer one.
  return avatarUrl && loaded?.source === avatarUrl ? loaded.src : null;
}

interface AvatarProps {
  user: Pick<User, "email" | "display_name" | "avatar_url" | "avatar_alt">;
  /** Pixels */
  size?: number;
}

export function Avatar({ user, size = 96 }: AvatarProps) {
  const src = usePictureUrl(user.avatar_url);
  const initial = (user.display_name || user.email).trim().charAt(0).toUpperCase();
  const box = { width: size, height: size };

  if (src) {
    return <img className={styles.avatar} src={src} alt={user.avatar_alt} {...box} />;
  }
  return (
    // The name is shown next to it, so the letter is decoration.
    <span className={`${styles.avatar} ${styles.placeholder}`} style={box} aria-hidden="true">
      {initial}
    </span>
  );
}
