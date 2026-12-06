// Each project folder gets one cat colour, so sessions of the same project read as one litter.
import { SITE } from "./host";
import seal from "./assets/cats/seal.jpg";
import chocolate from "./assets/cats/chocolate.jpg";
import blue from "./assets/cats/blue.jpg";
import lilac from "./assets/cats/lilac.jpg";
import flame from "./assets/cats/flame.jpg";
import cream from "./assets/cats/cream.jpg";

const COATS = ["#e8892b", "#d9577a", "#8b6cf0", "#3fa7d6", "#4cbf8a", "#c9a227", "#e0664a", "#7f8c9a"];
// the hosted b and c sites (Nat 2026-12-06: "can siamese cat?"): Siamese cats drawn by Codex, the bot's colour in
// its points (ears, mask, paws); the coat colour is the point colour, for tints and the awaken scene
const SIAMESE = SITE === "b" || SITE === "c";
const POINTS = [
  { src: seal, coat: "#3b2a21" },
  { src: chocolate, coat: "#6b4a36" },
  { src: blue, coat: "#586678" },
  { src: lilac, coat: "#978b9c" },
  { src: flame, coat: "#cc6f3e" },
  { src: cream, coat: "#c9a273" },
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const coatFor = (folder: string) => (SIAMESE ? POINTS[hash(folder || "~") % POINTS.length].coat : COATS[hash(folder || "~") % COATS.length]);

export function Cat({ folder, size = 40, live = false, className = "" }: { folder: string; size?: number; live?: boolean; className?: string }) {
  if (SIAMESE)
    return (
      <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden="true">
        <img src={POINTS[hash(folder || "~") % POINTS.length].src} alt="" width={size} height={size} className="size-full rounded-[28%] object-cover" />
        {live && <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-bg bg-[#4cae6a]" />}
      </span>
    );
  const coat = coatFor(folder);
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 40 40" width={size} height={size}>
        <path
          d="M6 35V13.5L4.5 4.5l9 6h13l9-6L34 13.5V35a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3Z"
          fill={coat}
        />
        <path d="M6 35V13.5L4.5 4.5l9 6h13l9-6L34 13.5V35a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3Z" fill="url(#fur)" opacity=".18" />
        <ellipse cx="14.5" cy="23" rx="2.4" ry="3" fill="#161210" />
        <ellipse cx="25.5" cy="23" rx="2.4" ry="3" fill="#161210" />
        <circle cx="15.3" cy="22" r=".9" fill="#fff" opacity=".85" />
        <circle cx="26.3" cy="22" r=".9" fill="#fff" opacity=".85" />
        <path d="M18.6 28.2h2.8L20 29.8Z" fill="#161210" opacity=".75" />
        <defs>
          <linearGradient id="fur" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#000" />
          </linearGradient>
        </defs>
      </svg>
      {live && (
        <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-bg bg-[#4cae6a]" />
      )}
    </span>
  );
}
