export function Icon({ name }: { name: "home" | "sale" | "box" | "stock" | "more" | "lock" | "sun" | "moon" | "auto" }) {
  const common = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, "aria-hidden": true } as const;
  if (name === "home") {
    return <svg {...common}><path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" /></svg>;
  }
  if (name === "sale") {
    return <svg {...common}><path d="M5 7h14l-1 12H6L5 7z" /><path d="M9 7V5a3 3 0 0 1 6 0v2" /></svg>;
  }
  if (name === "box") {
    return <svg {...common}><path d="M3 8l9-4 9 4-9 4-9-4z" /><path d="M3 8v8l9 4 9-4V8" /><path d="M12 12v8" /></svg>;
  }
  if (name === "stock") {
    return <svg {...common}><path d="M4 19V9M10 19V5M16 19v-7M22 19H2" /></svg>;
  }
  if (name === "sun") {
    return <svg {...common}><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></svg>;
  }
  if (name === "moon") {
    return <svg {...common}><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></svg>;
  }
  if (name === "auto") {
    return <svg {...common}><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" /></svg>;
  }
  if (name === "lock") {
    return <svg {...common}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
  }
  return <svg {...common}><circle cx="6" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="18" cy="12" r="1.2" fill="currentColor" /></svg>;
}

export function Mark({ logo, large }: { logo?: string; large?: boolean }) {
  if (logo) return <img className={large ? "mark mark-splash" : "mark"} src={logo} alt="" style={{ objectFit: "cover" }} />;
  return (
    <svg className="mark" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="10" fill="#0AA5CA" />
      <rect x="10" y="14" width="44" height="12" rx="3" fill="#FFFFFF" />
      <rect x="16" y="32" width="32" height="20" rx="3" fill="#FFFFFF" />
      <rect x="28" y="38" width="8" height="14" rx="1.5" fill="#0AA5CA" />
    </svg>
  );
}
