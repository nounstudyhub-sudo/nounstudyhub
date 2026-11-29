import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, ChartNoAxesCombined, ClipboardCheck } from "lucide-react";
import PublicHeader from "../public-header";
import SiteFooter from "../site-footer";
import styles from "./why-nounstudyhub.module.css";

export const metadata: Metadata = {
  title: "Why NounStudyHub — Study with purpose",
  description: "Learn how NounStudyHub helps NOUN students turn distance learning into a calmer, more structured study workflow.",
};

const pillars = [
  {
    id: "read-with-clarity",
    number: "01",
    title: "Read with clarity",
    icon: BookOpen,
    text: "NOUN course materials can be extensive and difficult to navigate when you are studying independently. NounStudyHub helps turn heavy materials into clear summaries, structured tables, and focused modules, so you can understand the essential ideas and move through a course one manageable topic at a time.",
  },
  {
    id: "practice-with-purpose",
    number: "02",
    title: "Practice with purpose",
    icon: ClipboardCheck,
    text: "Reading is only part of exam preparation. Past-question-based CBT mocks give you a practical way to test your understanding, get used to answering under time pressure, and build speed and confidence through deliberate practice.",
  },
  {
    id: "see-your-progress",
    number: "03",
    title: "See your progress",
    icon: ChartNoAxesCombined,
    text: "A score means more when it helps you decide what to do next. Track your results over time, spot weaker topics, and use relevant peer comparisons to see where to focus your next study session.",
  },
];

const steps = [
  {
    id: "discover-a-course",
    number: "01",
    title: "Search Your Courses",
    href: "/courses",
    text: "Search for any NOUN course by its code or title and quickly find the study materials and practice mocks available for it.",
  },
  {
    id: "learn-the-essentials",
    number: "02",
    title: "Learn the essentials",
    href: "/signup",
    text: "Work through clear modules and concise summaries step by step, helping you keep your attention on the ideas that matter.",
  },
  {
    id: "put-it-to-the-test",
    number: "03",
    title: "Put it to the test",
    href: "/login",
    text: "Take timed CBT mock exams built from real past questions, then use instant feedback to understand your result and what to revisit.",
  },
];

export default function WhyNounStudyHubPage() {
  return (
    <div className={styles.page}>
      <PublicHeader activePath="/why-nounstudyhub" />

      <main>
        <section className={`container ${styles.hero}`}>
          <div className={styles.eyebrow}>MADE FOR NOUN STUDENTS</div>
          <h1>Distance learning deserves a clearer path.</h1>
          <p>
            NounStudyHub was built specifically to help National Open University of Nigeria (NOUN)
            students succeed in distance learning. We turn scattered PDFs, bulky course materials,
            and exam anxiety into a structured, calmer study workflow that helps you know what to
            learn, practise, and focus on next.
          </p>
          <Link className="button" href="/courses">Explore Courses <ArrowRight size={16} aria-hidden="true" /></Link>
          <div className={styles.heroNote}>Understand the material. Practise with purpose. Keep moving forward.</div>
        </section>

        <section className={styles.pillarsSection} aria-labelledby="pillars-title">
          <div className={`container ${styles.sectionInner}`}>
            <div className={styles.sectionIntro}>
              <div className={styles.eyebrow}>BUILT AROUND YOUR STUDY NEEDS</div>
              <h2 id="pillars-title">A better study rhythm, in three parts.</h2>
            </div>
            <div className={styles.pillars}>
              {pillars.map(({ id, number, title, icon: Icon, text }) => (
                <article className={styles.pillar} key={id}>
                  <div className={styles.pillarTop}>
                    <span className={styles.pillarNumber}>{number}</span>
                    <span className={styles.pillarIcon}><Icon size={20} aria-hidden="true" /></span>
                  </div>
                  <h2 id={id} className={`${styles.anchorHeading} scroll-mt-24`}>{title}</h2>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className={`container ${styles.stepsSection}`} aria-labelledby="steps-title">
          <div className={styles.sectionIntro}>
            <div className={styles.eyebrow}>YOUR STUDY FLOW</div>
            <h2 id="steps-title">From finding a course to exam-ready.</h2>
          </div>
          <div className={styles.steps}>
            {steps.map(({ id, number, title, text, href }) => (
              <Link className={`${styles.step} group`} href={href} key={id}>
                <span className={styles.stepNumber}>{number}</span>
                <div>
                  <h2 id={id} className={`${styles.anchorHeading} scroll-mt-24`}>{title}</h2>
                  <p>{text}</p>
                </div>
                <ArrowRight className={styles.stepArrow} size={19} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>

        <section className={`container ${styles.cta}`}>
          <div>
            <div className={styles.eyebrow}>YOUR NEXT STEP STARTS HERE</div>
            <h2>Make your next study session count.</h2>
            <p>Find your course and start practising at your own pace.</p>
          </div>
          <Link className="button" href="/courses">Start Practicing <ArrowRight size={16} aria-hidden="true" /></Link>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
