import { useRef, useState, type ChangeEvent } from "react";

import { getErrorMessage, isApiError, profileApi, type User } from "../../api";
import { PICTURE_TYPES, pictureProblem } from "../../lib/accountRules";
import { toast } from "../../stores/toastStore";
import { Button } from "../ui/Button";
import { Avatar } from "./Avatar";
import styles from "./PictureEditor.module.css";

interface Props {
  user: User;
  onChange: (user: User) => void;
}

export function PictureEditor({ user, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(kind: "upload" | "remove", action: () => Promise<User>, done: string) {
    setBusy(kind);
    setProblem(null);
    try {
      onChange(await action());
      toast.success(done);
    } catch (err) {
      // The server's own words for a bad picture are more useful than a generic message.
      const specific = isApiError(err) ? err.fields?.avatar?.[0] : undefined;
      setProblem(specific ?? getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // choosing the same file again must still count as a choice
    if (!file) return;
    const found = pictureProblem(file);
    if (found) return setProblem(found);
    void run("upload", () => profileApi.uploadPicture(file), "Picture updated.");
  }

  return (
    <div className={styles.row}>
      <Avatar user={user} size={96} />
      <div className={styles.actions}>
        <p className={styles.hint} id="picture-hint">
          JPEG, PNG or WebP, up to 2 MB. We crop it to a square.
        </p>
        <div className={styles.buttons}>
          <Button
            variant="secondary"
            onClick={() => input.current?.click()}
            loading={busy === "upload"}
            disabled={busy === "remove"}
            aria-describedby="picture-hint"
          >
            {user.avatar_url ? "Change picture" : "Add a picture"}
          </Button>
          {user.avatar_url && (
            <Button
              variant="secondary"
              onClick={() => void run("remove", profileApi.removePicture, "Picture removed.")}
              loading={busy === "remove"}
              disabled={busy === "upload"}
            >
              Remove picture
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept={PICTURE_TYPES.join(",")}
          onChange={onPick}
          hidden
          aria-label="Profile picture file"
        />
        {problem && (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}
