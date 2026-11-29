"use client";

import { useState } from "react";
import { ArrowRight, Check, Copy, Mail, MessageCircle, Phone } from "lucide-react";
import PublicHeader from "../public-header";
import SiteFooter from "../site-footer";

const supportEmail = "nounstudyhub@gmail.com";
const supportPhone = "+234-9014008284";

export default function ContactPage() {
  const [copyFeedback, setCopyFeedback] = useState<"idle" | "copied" | "error">("idle");

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(supportEmail);
      setCopyFeedback("copied");
    } catch {
      setCopyFeedback("error");
    }
  }

  return (
    <div className="contact-us-page">
      <PublicHeader activePath="/contact" />

      <main className="contact-us-main container">
        <header className="contact-us-heading">
          <div className="eyebrow">SUPPORT &amp; INQUIRIES</div>
          <h1>Contact us</h1>
          <p>Have a question about a course, past questions, or your account? Reach out directly through any of the channels below.</p>
        </header>

        <section className="contact-us-grid" aria-label="Contact options">
          <article className="contact-us-card">
            <div className="contact-us-icon"><Mail size={20} aria-hidden="true" /></div>
            <h2>Email Support</h2>
            <p className="contact-us-detail">{supportEmail}</p>
            <div className="contact-us-actions">
              <a className="button" href={`mailto:${supportEmail}`}>Send an email <ArrowRight size={15} aria-hidden="true" /></a>
              <button className="contact-copy-button" type="button" onClick={copyEmail}>
                {copyFeedback === "copied" ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                {copyFeedback === "copied" ? "Copied!" : "Copy"}
              </button>
            </div>
            <span className="contact-copy-status" aria-live="polite">
              {copyFeedback === "error" ? "Could not copy. Please copy the email address above." : ""}
            </span>
          </article>

          <article className="contact-us-card">
            <div className="contact-us-icon"><MessageCircle size={20} aria-hidden="true" /></div>
            <h2>WhatsApp Chat</h2>
            <p className="contact-us-detail">{supportPhone}</p>
            <div className="contact-us-actions">
              <a className="button" href="https://wa.me/2349014008284" target="_blank" rel="noreferrer">
                Chat on WhatsApp <ArrowRight size={15} aria-hidden="true" />
              </a>
            </div>
          </article>

          <article className="contact-us-card">
            <div className="contact-us-icon"><Phone size={20} aria-hidden="true" /></div>
            <h2>Phone Call</h2>
            <p className="contact-us-detail">{supportPhone}</p>
            <div className="contact-us-actions">
              <a className="button" href="tel:+2349014008284">Call now <ArrowRight size={15} aria-hidden="true" /></a>
            </div>
          </article>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
