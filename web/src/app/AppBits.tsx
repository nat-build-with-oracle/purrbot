// Small pieces of the App frame: Purple's bar crumb, the empty chat, the loading skeleton.
import { BRAND, LOOK } from "../look";
import { type Route } from "../lib";
import heroCat from "../assets/cats/hero-wide.jpg";

// b · 06 / 07: the start of Purple's bar crumb, "Bots ›" (Bots in the soft colour, the arrow lighter still)
export function PurpleCrumb() {
  return (
    <>
      <a href="#/" className="font-medium text-soft hover:text-ink hover:underline">
        Bots
      </a>
      <span className="px-2.5 font-medium text-[#b9b8cc] dark:text-hint">›</span>
    </>
  );
}

export function Empty({ route }: { route: Route }) {
  if (LOOK === "claude" && route.page === "new") {
    const h = new Date().getHours();
    return (
      <div className="flex min-h-0 flex-1 flex-col justify-end px-6 pb-[34px]">
        <h2 className="page-title mx-auto flex items-center gap-4 text-center text-[40px] leading-12 text-balance">
          <img src={BRAND} alt="" width={38} height={38} className="shrink-0 rounded-[10.5px]" />
          Good {h < 12 ? "morning" : h < 18 ? "afternoon" : "evening"}. Which oracle today?
        </h2>
      </div>
    );
  }
  // Purple New chat (b · 02): the cat on its card, a big question, one line under it
  if (LOOK === "purple" && route.page === "new")
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-hidden px-6 text-center">
        <img src={heroCat} alt="" className="h-40 w-60 shrink-0 rounded-[22px] object-cover" />
        <h2 className="page-title text-[62px] leading-[66px]">Who do we ask?</h2>
        <p className="text-[17px] leading-[22px] font-medium text-soft">Pick a bot below, then say what you want.</p>
      </div>
    );
  return (
    <div className="grid min-h-0 flex-1 place-items-center px-6">
      <div className="max-w-[420px] text-center">
        <img src={BRAND} alt="" width={56} height={56} className="shrink-0 rounded-[24%]" />
        <h2 className="mt-4 text-[22px] font-semibold tracking-[-0.01em]">
          {route.page === "new" ? "Start a new session" : "Nothing in this session yet"}
        </h2>
        <p className="mt-2 text-soft">
          {route.page === "new"
            ? "Choose the project folder in the box below, then say what you want. Switch to Terminal to run the Claude Code TUI there instead."
            : "Send a message to continue it, or open the Terminal view."}
        </p>
      </div>
    </div>
  );
}

export function Skeleton() {
  return (
    <div className="mx-auto w-full max-w-[760px] flex-1 space-y-5 px-6 pt-8">
      {[70, 92, 60, 85].map((w, i) => (
        <div key={i} className={`h-4 animate-pulse rounded bg-side ${i % 2 ? "" : "ml-auto"}`} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
