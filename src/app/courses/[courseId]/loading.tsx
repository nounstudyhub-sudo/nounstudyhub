import styles from "../../student-course-content.module.css";

export default function CoursePageLoading() {
  return <main className={`${styles.page} ${styles.loadingPage} course-content-page student-course-page`} aria-busy="true">
    <div className={styles.overviewGrid}>
      <section className={styles.hero} role="status" aria-label="Loading course">
        <div className={styles.heroTop}>
          <span className={styles.loadingTile} />
          <span className={styles.courseHeading}>
            <span className={styles.loadingCode} />
            <span className={styles.loadingTitle} />
          </span>
          <span className={styles.loadingSave} />
        </div>
        <div className={styles.stats}>
          <span className={styles.statSkeleton} />
          <span className={styles.statSkeleton} />
        </div>
        <div className={styles.heroLoading}><span /><span /></div>
      </section>

      <aside className={styles.materialsCard} aria-hidden="true">
        <h2>Study materials</h2>
        <div className={styles.materialSkeleton}><span /><span /></div>
      </aside>

      <section className={styles.modulesSection} aria-hidden="true">
        <div className={styles.sectionHeading}><div><h2>Course modules</h2><p>Build understanding one module at a time.</p></div></div>
        <div className={styles.listCard}>
          {[0, 1].map((item) => <div className={styles.listSkeleton} key={item}><span /><span /><span /></div>)}
        </div>
      </section>

      <section className={styles.banksSection} aria-hidden="true">
        <div className={styles.sectionHeading}><div><h2>Question banks</h2></div></div>
        <div className={styles.listCard}>
          {[0, 1].map((item) => <div className={styles.listSkeleton} key={item}><span /><span /><span /></div>)}
        </div>
      </section>
    </div>
  </main>;
}
