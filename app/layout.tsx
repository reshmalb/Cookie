import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ConsentBit Admin",
  description: "Admin dashboard for consent-webapp database operations",
};

/**
 * Applies the saved theme before first paint.
 *
 * This has to be a blocking inline script rather than a React effect: an effect
 * runs after the first paint, so the wrong palette would flash on every load.
 * It also means `data-theme` is set outside React's tree, which is what keeps
 * the toggle from causing a hydration mismatch — React neither renders nor
 * reconciles that attribute.
 *
 * No stored value means no attribute, and the CSS falls back to the OS setting
 * via prefers-color-scheme.
 */
const THEME_BOOTSTRAP = `(function(){try{var t=localStorage.getItem('cb-admin-theme');if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
