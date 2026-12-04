import { useState } from "react";

import { authApi, type User } from "../api";
import { PasswordForm } from "../components/account/PasswordForm";
import { PictureEditor } from "../components/account/PictureEditor";
import { ProfileForm } from "../components/account/ProfileForm";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import { useAuthStore } from "../stores/authStore";
import styles from "./Account.module.css";

export function Account() {
  useDocumentTitle("Account");
  const { state, retry } = useLoad(authApi.me);

  return (
    <>
      <h1>Your account</h1>
      {state === null && <Skeleton lines={3} label="Loading your account" />}
      {state && "error" in state && (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {state && "data" in state && <Settings initial={state.data} />}
    </>
  );
}

function Settings({ initial }: { initial: User }) {
  const [user, setUser] = useState(initial);
  const setSignedInUser = useAuthStore((s) => s.setUser);

  // Every save returns the user as the server now has it. Keep this page and the app in step.
  const saved = (next: User) => {
    setUser(next);
    setSignedInUser(next);
  };

  return (
    <>
      <section className={styles.section} aria-labelledby="profile-heading">
        <h2 id="profile-heading">Profile</h2>
        <h3>Picture</h3>
        <PictureEditor user={user} onChange={saved} />
        <h3>Settings</h3>
        <ProfileForm user={user} onSaved={saved} />
      </section>

      <section className={styles.section} aria-labelledby="sign-in-heading">
        <h2 id="sign-in-heading">Sign-in</h2>
        <dl className={styles.details}>
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Account type</dt>
          <dd>{user.is_staff ? "Administrator" : "Standard"}</dd>
        </dl>
        <p className={styles.note}>Your email is how you log in, so it can't be changed here.</p>
        <h3>Change password</h3>
        <PasswordForm />
      </section>
    </>
  );
}
