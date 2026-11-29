import Link from "next/link";

export default function SiteFooter() {
  return <footer className="public-footer container">
    <Link href="/" className="brand">
      <span className="brand-mark">N</span><span>NounStudyHub</span>
    </Link>
    <nav className="footer-links" aria-label="Site information">
      <Link href="/terms">Terms of use</Link>
      <Link href="/privacy">Privacy policy</Link>
      <Link href="/copyright">Copyright</Link>
      <Link href="/contact">Contact us</Link>
    </nav>
    <span>© {new Date().getFullYear()} NounStudyHub · Made for NOUN students</span>
  </footer>;
}
