import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { getErrorMessage } from "../../api";
import { useAuthStore } from "../../stores/authStore";
import { toast } from "../../stores/toastStore";
import { Notices } from "./Notices";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { Spinner } from "../ui/Spinner";
import styles from "./AppShell.module.css";

const NAV_ITEMS = [
  { to: "/", label: "Home", end: true },
  { to: "/feedback-demo", label: "Feedback demo", end: false },
];
const GUEST_ITEMS = [
  { to: "/login", label: "Log in", end: false },
  { to: "/register", label: "Sign up", end: false },
];
const USER_ITEMS = [
  { to: "/study", label: "Study", end: false },
  { to: "/decks", label: "Decks", end: false },
  { to: "/generate", label: "Generate", end: false },
  { to: "/progress", label: "Progress", end: false },
  { to: "/account", label: "Account", end: false },
];
const ADMIN_ITEMS = [{ to: "/moderation", label: "Moderation", end: false }];

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const status = useAuthStore((s) => s.status);
  const isAdmin = useAuthStore((s) => s.user?.is_staff === true);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const items = [
    ...NAV_ITEMS,
    ...(status === "authenticated" && isAdmin ? ADMIN_ITEMS : []),
    ...(status === "authenticated" ? USER_ITEMS : []),
    ...(status === "anonymous" || status === "unavailable" ? GUEST_ITEMS : []),
  ];

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      setMenuOpen(false);
      navigate("/login");
      toast.success("You've logged out.");
    } catch (err) {
      toast.error(`You're still logged in. ${getErrorMessage(err)}`);
    } finally {
      setLoggingOut(false);
    }
  }

  // Move focus to the new page content after navigation (helps keyboard and screen-reader users).
  useEffect(() => {
    if (firstRender.current) {
      // Don't steal focus on initial load: the skip link must stay the first tab stop.
      firstRender.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className={styles.shell}>
      <a href="#main-content" className={styles.skipLink}>
        Skip to main content
      </a>

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link to="/" className={styles.brand}>
            Flashcards
          </Link>
          <button
            type="button"
            className={styles.menuButton}
            aria-expanded={menuOpen}
            aria-controls="primary-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? "Close menu" : "Menu"}
          </button>
          <nav
            id="primary-nav"
            aria-label="Primary"
            className={`${styles.nav} ${menuOpen ? styles.navOpen : ""}`}
          >
            <ul className={styles.navList}>
              {items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={() => setMenuOpen(false)}
                    className={({ isActive }) =>
                      `${styles.navLink} ${isActive ? styles.active : ""}`
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
              {status === "authenticated" && (
                <li>
                  <button
                    type="button"
                    className={`${styles.navLink} ${styles.navButton}`}
                    onClick={handleLogout}
                    disabled={loggingOut}
                    aria-busy={loggingOut || undefined}
                  >
                    {loggingOut && <Spinner size="sm" label="Logging out" />}
                    <span>Log out</span>
                  </button>
                </li>
              )}
            </ul>
          </nav>
        </div>
      </header>

      <main id="main-content" ref={mainRef} tabIndex={-1} className={styles.main}>
        {/* key resets the boundary when the user navigates away from a crashed page */}
        {status === "authenticated" && <Notices />}
        <ErrorBoundary key={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <footer className={styles.footer}>
        <p>Flashcards — built for learning.</p>
      </footer>
    </div>
  );
}
