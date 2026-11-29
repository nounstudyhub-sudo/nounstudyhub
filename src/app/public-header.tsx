"use client";

import Link from "next/link";
import styles from "./public-header.module.css";

const navigationLinks = [
  { href: "/why-nounstudyhub", label: "Why NounStudyHub" },
  { href: "/copyright", label: "Copyright" },
  { href: "/contact", label: "Contact us" },
] as const;

export default function PublicHeader({ activePath }: { activePath?: string }) {
  return (
    <header className={styles.header}>
      <nav className={styles.nav} aria-label="Main navigation">
        <Link href="/" className="brand" aria-label="NounStudyHub home">
          <span className="brand-mark">N</span>
          <span>NounStudyHub</span>
        </Link>

        <div className={styles.links}>
          {navigationLinks.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={activePath === href ? "page" : undefined}
              className={activePath === href ? styles.activeLink : undefined}
            >
              {label}
            </Link>
          ))}
        </div>

        <div className={styles.actions}>
          <Link className="button button-ghost" href="/login">Log in</Link>
          <Link className="button" href="/signup">Create account <span aria-hidden="true">→</span></Link>
        </div>
      </nav>
      <div className={styles.subRow}>
        <Link href="/" className={styles.backLink}>
          <span aria-hidden="true">←</span> Back to home
        </Link>
      </div>
    </header>
  );
}
