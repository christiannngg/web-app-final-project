import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";

import { ErrorBoundary } from "../ui/ErrorBoundary";
import styles from "./AppShell.module.css";

const NAV_ITEMS = [
  { to: "/", label: "Home", end: true },
  { to: "/feedback-demo", label: "Feedback demo", end: false },
];

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);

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
              {NAV_ITEMS.map((item) => (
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
            </ul>
          </nav>
        </div>
      </header>

      <main id="main-content" ref={mainRef} tabIndex={-1} className={styles.main}>
        {/* key resets the boundary when the user navigates away from a crashed page */}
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
