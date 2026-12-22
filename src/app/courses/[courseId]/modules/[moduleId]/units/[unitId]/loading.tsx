export default function UnitLoading() {
  return <main style={{ width: "min(100%,760px)", margin: "0 auto", padding: "0 16px 32px", display: "grid", gap: 14 }} aria-busy="true" role="status">
    <div style={{ height: 34, width: 140, borderRadius: 999, background: "#eff4f0" }} />
    <div style={{ height: 150, borderRadius: 22, background: "#eff4f0" }} />
    <div style={{ height: 230, borderRadius: 20, background: "#eff4f0" }} />
  </main>;
}
