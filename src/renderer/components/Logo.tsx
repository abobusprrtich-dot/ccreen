/** Two C's on a screen, with a cursor that waits for you. The same drawing as build/icon.svg. */
export const Logo = ({ size = 40 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="64 112 896 800" role="img" aria-label="CCreen Code">
    <rect x="64" y="112" width="896" height="800" rx="190" fill="var(--accent)" /><rect x="124" y="232" width="776" height="620" rx="118" fill="#101a2b" />
    <g fill="#fff"><circle cx="232" cy="174" r="21" /><circle cx="300" cy="174" r="21" opacity=".7" /><circle cx="368" cy="174" r="21" opacity=".45" /></g>
    <g fill="none" strokeLinecap="round" strokeWidth="66"><path d="M468 436a134 134 0 1 0 0 190" stroke="#fff" /><path d="M728 436a134 134 0 1 0 0 190" stroke="color-mix(in srgb, var(--accent) 70%, #fff)" /></g>
    <rect x="664" y="716" width="142" height="48" rx="24" fill="#fff" />
  </svg>
)
