import type { ReactNode } from "react";
import Link from "next/link";

export default function AuthPageFrame({
  kicker,
  title,
  subtitle,
  formSideClassName = "",
  children,
}: {
  kicker: string;
  title: string;
  subtitle: string;
  formSideClassName?: string;
  children: ReactNode;
}) {
  return <main className="auth-page">
    <section className="auth-visual">
      <Link href="/" className="brand brand-dark">
        <span className="brand-mark">N</span><span>NounStudyHub</span>
      </Link>
      <div className="auth-visual-copy">
        <div className="eyebrow">FOCUS ON THE NEXT STEP</div>
        <h1>Make every study hour count.</h1>
        <p>Summaries, past questions and progress — organised around the courses you care about.</p>
      </div>
      <div className="auth-quote">
        <span>“</span>
        <p>NounStudyHub makes revision feel less overwhelming. I finally know what to study next.</p>
        <small>— A focused NOUN student</small>
      </div>
    </section>
    <section className={`auth-form-side${formSideClassName ? ` ${formSideClassName}` : ""}`}>
      <Link href="/" className="back-button"><span className="icon" aria-hidden="true">→</span> Back to home</Link>
      <div className="auth-form-wrap">
        <Link href="/" className="auth-mobile-logo brand">
          <span className="brand-mark">N</span><span>NounStudyHub</span>
        </Link>
        <div className="auth-kicker">{kicker}</div>
        <h2>{title}</h2>
        <p className="auth-sub">{subtitle}</p>
        {children}
      </div>
      <div className="auth-help">By continuing, you agree to our <Link href="/terms">Terms of use</Link> and <Link href="/privacy">Privacy policy</Link>.</div>
    </section>
  </main>;
}
