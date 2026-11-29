import Link from "next/link";
import type { ReactNode } from "react";
import PublicHeader from "./public-header";

export default function LegalShell({ title, updated, activePath, children }: { title: string; updated: string; activePath?: string; children: ReactNode }) {
  return (
    <div className="legal-page">
      <PublicHeader activePath={activePath} />
      <main className="legal-inner legal-main">
        <div className="legal-kicker">LEGAL</div>
        <h1>{title}</h1>
        <p className="legal-updated">Last updated: {updated}</p>
        <div className="legal-body">{children}</div>
      </main>
      <footer className="legal-footer">
        <div className="legal-inner">
          <span>© {new Date().getFullYear()} NounStudyHub · nounstudyhub@gmail.com</span>
          <nav aria-label="Legal links">
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/copyright">Copyright</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
