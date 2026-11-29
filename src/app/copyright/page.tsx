import Link from "next/link";
import type { Metadata } from "next";
import LegalShell from "../legal-shell";

export const metadata: Metadata = {
  title: "Copyright & Content Disclaimer — NounStudyHub",
  description: "Information about ownership and permitted use of content shared on NounStudyHub.",
};

export default function CopyrightPage() {
  return <LegalShell title="Copyright & Content Disclaimer" updated="28 November 2026" activePath="/copyright">
    <p>
      Materials on NounStudyHub belong to their respective rights holders and are shared to support student learning.
    </p>

    <h2>1. Ownership</h2>
    <p>
      Course materials, summaries, past questions, and related documents remain the property of their respective authors, publishers, lecturers, institutions, and other rights holders. NounStudyHub does not claim ownership of third-party content.
    </p>

    <h2>2. Educational purpose</h2>
    <p>
      Content is made available to support student learning and assessment preparation. It is not a replacement for official course materials or instructions from your institution.
    </p>

    <h2>3. Personal use</h2>
    <p>
      Use downloaded files for personal study. Do not sell, repackage, or republish third-party material, and respect the rights of its original owner.
    </p>

    <h2>4. Rights-holder requests</h2>
    <p>
      Rights holders who believe material on this site should be credited, corrected, or removed can contact us at{" "}
      <a href="mailto:nounstudyhub@gmail.com">nounstudyhub@gmail.com</a>. Include the relevant course and material details so we can review the request.
    </p>

    <h2>5. Accuracy</h2>
    <p>
      Materials are provided for study support and may be incomplete, outdated, or contain errors. Check important information against official course materials.
    </p>

    <p><Link href="/courses">Browse the public course catalogue.</Link></p>
  </LegalShell>;
}
