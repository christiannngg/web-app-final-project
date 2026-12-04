import type { Session, User } from "./auth";
import { api, request } from "./client";

export interface ProfileChanges {
  display_name?: string;
  timezone?: string;
  daily_goal?: number;
}

export interface PasswordChange {
  current_password: string;
  new_password: string;
}

export const profileApi = {
  update: (changes: ProfileChanges) => api.patch<User>("/me/", changes),
  /** The server re-encodes it as a 256 px WebP, whatever was sent. */
  uploadPicture: (file: File) => {
    const form = new FormData();
    form.append("avatar", file);
    return api.put<User>("/me/avatar/", form);
  },
  removePicture: () => api.delete<User>("/me/avatar/"),
  /** `avatarUrl` is the user's avatar_url. Its ?v= changes with each upload, so a cached copy of
   *  an older picture is never shown. */
  picture: (avatarUrl: string, signal?: AbortSignal) =>
    request<Blob>(avatarUrl.replace(/^\/api/, ""), { responseType: "blob", signal }),
  /** Returns a new session: the change signs out every other device, but not this one. */
  changePassword: (change: PasswordChange) => api.post<Session>("/me/password/", change),
};
