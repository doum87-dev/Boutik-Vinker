export function Icon({ name }: { name: "home" | "sale" | "box" | "stock" | "more" | "lock" }) {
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
  if (name === "lock") {
    return <svg {...common}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
  }
  return <svg {...common}><circle cx="6" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="18" cy="12" r="1.2" fill="currentColor" /></svg>;
}

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#0d2a21" />
      <rect x="10" y="14" width="44" height="6" fill="#E07A2F" />
      <rect x="10" y="20" width="44" height="6" fill="#FFFBF5" />
      <rect x="10" y="26" width="44" height="6" fill="#2F7D57" />
      <rect x="16" y="34" width="32" height="18" rx="3" fill="#FFFBF5" />
      <rect x="28" y="40" width="8" height="12" rx="1.5" fill="#E07A2F" />
    </svg>
  );
}
