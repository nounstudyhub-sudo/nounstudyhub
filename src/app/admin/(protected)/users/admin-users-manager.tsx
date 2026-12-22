"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  BadgeCheck,
  BookOpen,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Download,
  Globe2,
  IdCard,
  LoaderCircle,
  Mail,
  MailX,
  Phone,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { redirectOnAdminUnauthorized } from "@/lib/admin-client";
import styles from "./admin-users.module.css";

type UserActivity = { completedMocks: number; averageScore: number | null } | null;
type UserListItem = {
  username: string;
  email: string | null;
  matriculationNumber: string;
  phoneNumber: string | null;
  createdAt: string | null;
  isActive: boolean;
  isGoogle: boolean;
  activity: UserActivity;
};
type FilterCountKey = "all" | "active" | "suspended" | "noEmail" | "new" | "google";
type FilterCounts = {
  all: number;
  active: number;
  suspended: number;
  noEmail: number;
  new: number;
  google: number;
  suspendedAvailable: boolean;
  googleAvailable: boolean;
};
type UserCounts = {
  total: number;
  newThisWeek: number;
  emailLinked: number;
  active: number;
  filters: FilterCounts;
};
type StudentDetail = {
  username: string;
  email: string | null;
  matriculationNumber: string;
  phoneNumber: string | null;
  isActive: boolean;
  createdAt: string | null;
  signInMethods: string[];
  stats: { completedMocks: number; averageScore: number | null; savedCourses: number };
  recentActivity: { type: string; description: string; at: string | null }[];
};
type FilterValue = "all" | "active" | "suspended" | "no-email" | "new" | "google";
type SortValue = "newest" | "oldest" | "name";

const emptyCounts: UserCounts = {
  total: 0,
  newThisWeek: 0,
  emailLinked: 0,
  active: 0,
  filters: {
    all: 0,
    active: 0,
    suspended: 0,
    noEmail: 0,
    new: 0,
    google: 0,
    suspendedAvailable: false,
    googleAvailable: false,
  },
};

const filterOptions: { value: FilterValue; label: string; countKey: FilterCountKey }[] = [
  { value: "all", label: "All", countKey: "all" },
  { value: "active", label: "Active", countKey: "active" },
  { value: "suspended", label: "Suspended", countKey: "suspended" },
  { value: "no-email", label: "No email", countKey: "noEmail" },
  { value: "new", label: "New", countKey: "new" },
  { value: "google", label: "Google", countKey: "google" },
];

function getAvatarColor(username: string) {
  const colors = [styles.avatarGreen, styles.avatarBlue, styles.avatarPurple, styles.avatarAmber];
  let hash = 0;
  for (const character of username.toLowerCase()) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return colors[(hash >>> 0) % colors.length];
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function formatFullDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

function makeSearchParams(query: string, filter: FilterValue, sort: SortValue) {
  const params = new URLSearchParams();
  if (query.trim()) params.set("query", query.trim());
  if (filter !== "all") params.set("filter", filter);
  if (sort !== "newest") params.set("sort", sort);
  return params;
}

function filterFromUrl(value: string | null): FilterValue {
  return ["all", "active", "suspended", "no-email", "new", "google"].includes(value ?? "")
    ? value as FilterValue
    : "all";
}

function sortFromUrl(value: string | null): SortValue {
  return ["newest", "oldest", "name"].includes(value ?? "")
    ? value as SortValue
    : "newest";
}

function responseError(data: unknown, fallback: string) {
  return typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
    ? data.error
    : fallback;
}

export default function AdminUsersManager() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("query") ?? "";
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<FilterValue>(filterFromUrl(searchParams.get("filter")));
  const [sort, setSort] = useState<SortValue>(sortFromUrl(searchParams.get("sort")));
  const [items, setItems] = useState<UserListItem[]>([]);
  const [counts, setCounts] = useState<UserCounts>(emptyCounts);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [sortOpen, setSortOpen] = useState(false);
  const [selectedUsername, setSelectedUsername] = useState<string | null>(null);
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [detailRetry, setDetailRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const listRequest = useRef<AbortController | null>(null);
  const moreRequest = useRef<AbortController | null>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const focusReturnRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const syncFromHistory = () => {
      const urlParams = new URLSearchParams(window.location.search);
      setQuery(urlParams.get("query") ?? "");
      setFilter(filterFromUrl(urlParams.get("filter")));
      setSort(sortFromUrl(urlParams.get("sort")));
    };
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, []);

  useEffect(() => {
    const params = makeSearchParams(query, filter, sort);
    const suffix = params.toString();
    router.replace(`${pathname}${suffix ? `?${suffix}` : ""}`, { scroll: false });
  }, [filter, pathname, query, router, sort]);

  useEffect(() => {
    listRequest.current?.abort();
    moreRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const params = makeSearchParams(query, filter, sort);
        params.set("limit", "20");
        const countParams = new URLSearchParams();
        if (query.trim()) countParams.set("query", query.trim());
        const [listResponse, countResponse] = await Promise.all([
          fetch(`/api/admin/users?${params.toString()}`, { credentials: "include", cache: "no-store", signal: controller.signal }),
          fetch(`/api/admin/users/counts${countParams.size ? `?${countParams.toString()}` : ""}`, { credentials: "include", cache: "no-store", signal: controller.signal }),
        ]);
        redirectOnAdminUnauthorized(listResponse);
        redirectOnAdminUnauthorized(countResponse);
        const [listData, countData] = await Promise.all([listResponse.json(), countResponse.json()]);
        if (!listResponse.ok) throw new Error(responseError(listData, "Could not load student accounts."));
        if (!countResponse.ok) throw new Error(responseError(countData, "Could not load student counts."));
        setItems(Array.isArray(listData.items) ? listData.items : []);
        setNextCursor(typeof listData.nextCursor === "string" ? listData.nextCursor : null);
        setTotal(typeof listData.total === "number" ? listData.total : 0);
        setCounts(countData as UserCounts);
        setHasLoaded(true);
      } catch (requestError) {
        if (requestError instanceof DOMException && requestError.name === "AbortError") return;
        if (controller.signal.aborted) return;
        setError(requestError instanceof Error ? requestError.message : "Could not load student accounts.");
        setHasLoaded(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query.trim() ? 300 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [filter, query, retry, sort]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    const controller = new AbortController();
    moreRequest.current?.abort();
    moreRequest.current = controller;
    setLoadingMore(true);
    setError("");
    try {
      const params = makeSearchParams(query, filter, sort);
      params.set("limit", "20");
      params.set("cursor", nextCursor);
      const response = await fetch(`/api/admin/users?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      });
      redirectOnAdminUnauthorized(response);
      const data = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Could not load more student accounts."));
      setItems((current) => [...current, ...(Array.isArray(data.items) ? data.items : [])]);
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === "AbortError") return;
      if (controller.signal.aborted) return;
      setError(requestError instanceof Error ? requestError.message : "Could not load more student accounts.");
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }, [filter, loadingMore, nextCursor, query, sort]);

  useEffect(() => {
    if (!selectedUsername) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ username: selectedUsername });
    fetch(`/api/admin/users/detail?${params.toString()}`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        redirectOnAdminUnauthorized(response);
        const data = await response.json();
        if (!response.ok) throw new Error(responseError(data, "Could not load student details."));
        setDetail(data.student as StudentDetail);
      })
      .catch((requestError: unknown) => {
        if (requestError instanceof DOMException && requestError.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setDetailError(requestError instanceof Error ? requestError.message : "Could not load student details.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [detailRetry, selectedUsername]);

  useEffect(() => {
    if (!selectedUsername) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSelectedUsername(null);
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = Array.from(drawerRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      focusReturnRef.current?.focus();
    };
  }, [selectedUsername]);

  useEffect(() => {
    if (!sortOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !sortMenuRef.current?.contains(event.target)) setSortOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [sortOpen]);

  const filterOptionsVisible = useMemo(
    () => filterOptions.filter(({ value }) => (
      (value !== "suspended" || counts.filters.suspendedAvailable)
      && (value !== "google" || counts.filters.googleAvailable)
    )),
    [counts.filters.googleAvailable, counts.filters.suspendedAvailable],
  );
  const resultLabel = `${formatNumber(total)} student${total === 1 ? "" : "s"}${query.trim() || filter !== "all" ? " match" : ""}`;

  function openStudent(username: string, target: HTMLElement) {
    focusReturnRef.current = target;
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    setDetailRetry(0);
    setSelectedUsername(username);
  }

  function retryStudentDetails() {
    setDetailError("");
    setDetailLoading(true);
    setDetailRetry((value) => value + 1);
  }

  async function copyValue(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copied.`);
    } catch {
      setNotice(`Could not copy ${label.toLowerCase()}.`);
    }
  }

  async function exportCsv() {
    setExporting(true);
    setNotice("");
    try {
      const params = makeSearchParams(query, filter, sort);
      const response = await fetch(`/api/admin/users/export?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      redirectOnAdminUnauthorized(response);
      if (!response.ok) {
        const data = await response.json();
        throw new Error(responseError(data, "Could not export student accounts."));
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "users.csv";
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice("Student list exported.");
    } catch (requestError) {
      setNotice(requestError instanceof Error ? requestError.message : "Could not export student accounts.");
    } finally {
      setExporting(false);
    }
  }

  function clearFilters() {
    setQuery("");
    setFilter("all");
    setSort("newest");
  }

  const hasNoMatchingStudents = hasLoaded && !loading && items.length === 0 && !error;
  const genuinelyEmpty = hasNoMatchingStudents && counts.total === 0 && !query.trim() && filter === "all";

  return (
    <section className={styles.manager} aria-labelledby="users-page-title">
      <div className={styles.intro}>
        <div>
          <h2 id="users-page-title">Students</h2>
          <p>Everyone who has joined NounStudyHub.</p>
        </div>
        <button className={styles.exportButton} type="button" onClick={exportCsv} disabled={exporting} aria-label="Export current filtered student list as CSV">
          {exporting ? <LoaderCircle className={styles.spinner} size={17} aria-hidden="true"/> : <Download size={17} aria-hidden="true"/>}
          <span>{exporting ? "Exporting…" : "Export CSV"}</span>
        </button>
      </div>

      <div className={styles.statsGrid} aria-label="Student summary">
        <SummaryTile label="Total students" value={counts.total}/>
        <SummaryTile label="New this week" value={counts.newThisWeek}/>
        <SummaryTile label="Email linked" value={counts.emailLinked}/>
        <SummaryTile label="Active" value={counts.active}/>
      </div>

      <div className={styles.controls}>
        <label className={styles.searchBox}>
          <Search size={19} aria-hidden="true"/>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search username, matric number or email"
            aria-label="Search username, matric number or email"
            autoComplete="off"
          />
          {query && <button className={styles.clearSearch} type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={16}/></button>}
        </label>
        <div className={styles.sortWrap} ref={sortMenuRef}>
          <button
            className={styles.sortButton}
            type="button"
            aria-haspopup="menu"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen((open) => !open)}
          >
            <ArrowDownWideNarrow size={18} aria-hidden="true"/>
            <span className={styles.sortButtonText}>{sort === "newest" ? "Newest first" : sort === "oldest" ? "Oldest first" : "A to Z"}</span>
          </button>
          {sortOpen && <div className={styles.sortMenu} role="menu" aria-label="Sort students">
            {([
              ["newest", "Newest first", CalendarDays],
              ["oldest", "Oldest first", Clock3],
              ["name", "A to Z", ArrowDownAZ],
            ] as const).map(([value, label, Icon]) => (
              <button
                type="button"
                key={value}
                role="menuitemradio"
                aria-checked={sort === value}
                className={sort === value ? styles.sortOptionActive : styles.sortOption}
                onClick={() => { setSort(value); setSortOpen(false); }}
              >
                <Icon size={16} aria-hidden="true"/>
                <span>{label}</span>
                {sort === value && <Check size={16} aria-hidden="true"/>}
              </button>
            ))}
          </div>}
        </div>
      </div>

      <div className={styles.filters} aria-label="Filter students">
        {filterOptionsVisible.map(({ value, label, countKey }) => (
          <button
            key={value}
            className={filter === value ? styles.filterActive : styles.filter}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            <span>{label}</span>
            <span className={filter === value ? styles.filterCountActive : styles.filterCount}>{formatNumber(counts.filters[countKey])}</span>
          </button>
        ))}
      </div>

      <div className={styles.resultsLine} aria-live="polite">
        <span>{resultLabel}</span>
        {loading && hasLoaded && <span className={styles.refreshing}><LoaderCircle className={styles.spinner} size={14} aria-hidden="true"/> Updating results</span>}
      </div>

      {error && <div className={styles.errorBanner} role="alert">
        <span>{error}</span>
        <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button>
      </div>}

      {!hasLoaded && loading ? <>
        <div className={styles.mobileCards} aria-label="Loading student accounts" role="status">
          {Array.from({ length: 5 }, (_, index) => <div className={styles.skeletonCard} key={index}><span/><i/><i/></div>)}
        </div>
        <div className={styles.skeletonTable} aria-label="Loading student accounts" role="status">
          {Array.from({ length: 7 }, (_, index) => <div className={styles.skeletonRow} key={index}><i/><i/><i/><i/></div>)}
        </div>
      </> : null}

      {hasNoMatchingStudents ? <div className={styles.emptyState}>
        <span className={styles.emptyIcon}><Users size={23} aria-hidden="true"/></span>
        <h3>{genuinelyEmpty ? "No students yet" : "No students match your search"}</h3>
        {!genuinelyEmpty && <button type="button" onClick={clearFilters}>Clear filters</button>}
      </div> : null}

      {items.length > 0 && <>
        <div className={styles.mobileCards} aria-label="Student accounts">
          {items.map((user) => <StudentCard key={user.username} user={user} onOpen={(target) => openStudent(user.username, target)}/>)}
        </div>

        <div className={styles.desktopTable} role="table" aria-label="Student accounts">
          <div className={styles.tableHeader} role="row">
            <span role="columnheader">Student</span>
            <span role="columnheader">Email</span>
            <span role="columnheader">Matric number</span>
            <span role="columnheader">Joined</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">Activity</span>
          </div>
          {items.map((user) => <DesktopRow key={user.username} user={user} onOpen={(target) => openStudent(user.username, target)}/>)}
        </div>
      </>}

      {nextCursor && <div className={styles.loadMoreWrap}>
        <button className={styles.loadMoreButton} type="button" onClick={() => void loadMore()} disabled={loadingMore}>
          {loadingMore ? <><LoaderCircle className={styles.spinner} size={17} aria-hidden="true"/> Loading students…</> : `Load more students (${formatNumber(Math.max(0, total - items.length))} remaining)`}
        </button>
      </div>}

      {notice && <div className={styles.notice} role="status" aria-live="polite">
        <span>{notice}</span>
        <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message"><X size={16} aria-hidden="true"/></button>
      </div>}

      {selectedUsername && <div className={styles.drawerLayer}>
        <button className={styles.backdrop} type="button" onClick={() => setSelectedUsername(null)} aria-label="Close student details"/>
        <aside
          ref={drawerRef}
          className={styles.drawer}
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-detail-title"
        >
          <div className={styles.drawerHeader}>
            {detail ? <div className={styles.detailIdentity}>
              <span className={`${styles.avatar} ${getAvatarColor(detail.username)} ${styles.largeAvatar}`} aria-hidden="true">{detail.username[0]?.toUpperCase()}</span>
              <div className={styles.detailIdentityText}>
                <h2 id="student-detail-title">{detail.username}</h2>
                <div className={styles.identityBadges}><span className={styles.studentBadge}>Student</span><StatusChip active={detail.isActive}/></div>
              </div>
            </div> : <h2 id="student-detail-title">Student details</h2>}
            <button ref={closeButtonRef} className={styles.closeDrawer} type="button" onClick={() => setSelectedUsername(null)} aria-label="Close student details"><X size={20}/></button>
          </div>

          <div className={styles.drawerContent}>
            {detailLoading && <div className={styles.detailLoading} role="status"><LoaderCircle className={styles.spinner} size={20} aria-hidden="true"/> Loading student details…</div>}
            {detailError && <div className={styles.detailError} role="alert"><p>{detailError}</p><button type="button" onClick={retryStudentDetails}>Retry</button></div>}
            {detail && <>
              <section className={styles.detailSection} aria-labelledby="student-info-heading">
                <h3 id="student-info-heading">Student information</h3>
                <DetailRow icon={detail.email ? Mail : MailX} label="Email" value={detail.email || "No email linked"} copyValue={detail.email ?? undefined} onCopy={() => detail.email && void copyValue("Email", detail.email)}/>
                <DetailRow icon={IdCard} label="Matric number" value={detail.matriculationNumber} copyValue={detail.matriculationNumber} onCopy={() => void copyValue("Matric number", detail.matriculationNumber)}/>
                {detail.phoneNumber && <DetailRow icon={Phone} label="Phone" value={detail.phoneNumber} copyValue={detail.phoneNumber} onCopy={() => detail.phoneNumber && void copyValue("Phone number", detail.phoneNumber)}/>}
                <DetailRow icon={CalendarDays} label="Joined" value={formatFullDate(detail.createdAt)}/>
                {detail.signInMethods.length > 0 && <DetailRow icon={ShieldCheck} label="Sign-in methods" value={detail.signInMethods.join(", ")}/>}
              </section>

              {detail.stats && <section className={styles.detailSection} aria-labelledby="student-stats-heading">
                <h3 id="student-stats-heading">Activity summary</h3>
                <div className={styles.detailStats}>
                  <DetailStat label="Mocks completed" value={formatNumber(detail.stats.completedMocks)} icon={BadgeCheck}/>
                  {detail.stats.averageScore !== null && <DetailStat label="Average score" value={`${detail.stats.averageScore}%`} icon={Check}/>}
                  <DetailStat label="Saved courses" value={formatNumber(detail.stats.savedCourses)} icon={BookOpen}/>
                </div>
              </section>}

              {detail.recentActivity.length > 0 && <section className={styles.detailSection} aria-labelledby="student-activity-heading">
                <h3 id="student-activity-heading">Recent activity</h3>
                <ul className={styles.activityList}>
                  {detail.recentActivity.slice(0, 5).map((activity, index) => <li key={`${activity.at}-${activity.type}-${index}`}>
                    <span className={styles.activityDot} aria-hidden="true"/>
                    <div><strong>{activity.type}</strong><span>{activity.description}</span></div>
                    <time dateTime={activity.at ?? undefined}>{formatFullDate(activity.at)}</time>
                  </li>)}
                </ul>
              </section>}
            </>}
          </div>
        </aside>
      </div>}
    </section>
  );
}

function SummaryTile({ label, value }: { label: string; value: number }) {
  return <div className={styles.summaryTile}>
    <strong>{formatNumber(value)}</strong>
    <span>{label}</span>
  </div>;
}

function StatusChip({ active }: { active: boolean }) {
  return <span className={active ? styles.statusActive : styles.statusSuspended}>
    <span className={styles.statusDot} aria-hidden="true"/>
    {active ? "Active" : "Suspended"}
  </span>;
}

function StudentCard({ user, onOpen }: { user: UserListItem; onOpen: (target: HTMLElement) => void }) {
  return <button className={styles.mobileCard} type="button" onClick={(event) => onOpen(event.currentTarget)} aria-label={`View details for ${user.username}`}>
    <span className={styles.cardTop}>
      <span className={`${styles.avatar} ${getAvatarColor(user.username)}`} aria-hidden="true">{user.username[0]?.toUpperCase()}</span>
      <span className={styles.cardName}>
        <strong>{user.username}</strong>
        <span className={styles.studentBadge}>Student</span>
      </span>
      <StatusChip active={user.isActive}/>
    </span>
    <span className={styles.cardEmail}>
      {user.email ? <Mail size={15} aria-hidden="true"/> : <MailX size={15} aria-hidden="true"/>}
      <span className={user.email ? undefined : styles.mutedText}>{user.email || "No email linked"}</span>
    </span>
    <span className={styles.cardMeta}>
      <span><IdCard size={15} aria-hidden="true"/><strong>{user.matriculationNumber}</strong></span>
      <span><CalendarDays size={15} aria-hidden="true"/>{formatDate(user.createdAt)}</span>
    </span>
    {(user.activity || user.isGoogle) && <span className={styles.extraChips}>
      {user.activity && <span>{formatNumber(user.activity.completedMocks)} mocks</span>}
      {user.activity?.averageScore !== null && user.activity && <span>{user.activity.averageScore}% average</span>}
      {user.isGoogle && <span><Globe2 size={13} aria-hidden="true"/> Google</span>}
    </span>}
  </button>;
}

function DesktopRow({ user, onOpen }: { user: UserListItem; onOpen: (target: HTMLElement) => void }) {
  return <div
    className={styles.tableRow}
    role="row"
    tabIndex={0}
    aria-label={`View details for ${user.username}`}
    onClick={(event) => onOpen(event.currentTarget)}
    onKeyDown={(event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onOpen(event.currentTarget);
      }
    }}
  >
    <span className={styles.tableStudent} role="cell">
      <span className={`${styles.avatar} ${getAvatarColor(user.username)}`} aria-hidden="true">{user.username[0]?.toUpperCase()}</span>
      <span className={styles.tableStudentText}><strong>{user.username}</strong><span className={styles.studentBadge}>Student</span></span>
    </span>
    <span className={styles.tableEmail} role="cell">{user.email || <span className={styles.mutedText}>No email linked</span>}</span>
    <span className={styles.tableMatric} role="cell">{user.matriculationNumber}</span>
    <span role="cell">{formatDate(user.createdAt)}</span>
    <span role="cell"><StatusChip active={user.isActive}/></span>
    <span className={styles.tableActivity} role="cell">
      {user.activity ? <><span>{formatNumber(user.activity.completedMocks)} mocks</span>{user.activity.averageScore !== null && <span>{user.activity.averageScore}% average</span>}</> : <span className={styles.mutedText}>—</span>}
      {user.isGoogle && <span className={styles.googleLabel}><Globe2 size={13} aria-hidden="true"/> Google</span>}
    </span>
  </div>;
}

function DetailRow({ icon: Icon, label, value, copyValue, onCopy }: {
  icon: typeof Mail;
  label: string;
  value: string;
  copyValue?: string;
  onCopy?: () => void;
}) {
  return <div className={styles.detailRow}>
    <Icon size={17} aria-hidden="true"/>
    <span className={styles.detailLabel}>{label}</span>
    <span className={styles.detailValue}>{value}</span>
    {copyValue && <button className={styles.copyButton} type="button" onClick={onCopy} aria-label={`Copy ${label.toLowerCase()}`}><Copy size={15} aria-hidden="true"/>Copy</button>}
  </div>;
}

function DetailStat({ label, value, icon: Icon }: { label: string; value: string; icon: typeof Check }) {
  return <div className={styles.detailStat}>
    <Icon size={17} aria-hidden="true"/>
    <strong>{value}</strong>
    <span>{label}</span>
  </div>;
}
