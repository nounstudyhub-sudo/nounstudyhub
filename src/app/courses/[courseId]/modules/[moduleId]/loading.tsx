import styles from "./module-page.module.css";

export default function ModulePageLoading() {
  return <main className={styles.page} aria-busy="true">
    <span className={styles.backLink} aria-hidden="true">
      <span className={styles.backPill}>Back to course</span>
    </span>
    <section className={styles.skeletonCard} role="status" aria-label="Loading module">
      <span className={styles.skeletonLine} />
      <span className={styles.skeletonLine} />
      <span className={styles.skeletonLine} />
    </section>
    <section>
      <header className={styles.sectionHeading}>
        <h2>Units</h2>
        <p>Work through them in order.</p>
      </header>
      <div className={styles.skeletonList} role="presentation">
        {[0, 1, 2, 3].map((row) => <div className={styles.skeletonRow} key={row}><span /><span /></div>)}
      </div>
    </section>
  </main>;
}
