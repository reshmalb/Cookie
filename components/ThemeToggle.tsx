"use client";

export const THEME_KEY = "cb-admin-theme";

/**
 * Dark/light switch.
 *
 * Holds no React state on purpose. Both labels are rendered every time and CSS
 * decides which is visible, so the server and client emit identical markup —
 * deriving the label from localStorage would make them differ and trip a
 * hydration warning. The click handler mutates the DOM attribute directly and
 * the whole page restyles from the CSS variables.
 */
export default function ThemeToggle() {
  function toggle() {
    const el = document.documentElement;
    // No attribute yet means we're following the OS, so read what that resolves
    // to rather than assuming dark — otherwise the first click on a light-mode
    // machine would appear to do nothing.
    const current =
      el.getAttribute("data-theme") ||
      (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    const next = current === "light" ? "dark" : "light";

    el.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage disabled — the choice just won't survive a reload */
    }
  }

  return (
    <button className="theme-toggle" onClick={toggle} type="button" aria-label="Switch colour theme">
      <span className="theme-when-dark" aria-hidden="true">☾</span>
      <span className="theme-when-light" aria-hidden="true">☀</span>
      <span className="theme-when-dark">Dark theme</span>
      <span className="theme-when-light">Light theme</span>
    </button>
  );
}
