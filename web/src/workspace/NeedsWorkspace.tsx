// Team, Rooms and Tasks belong to a workspace with bots. The menu lists them in every look (nav.ts), so on This computer
// the page says what they are and puts the way to a workspace one tap away, instead of a grey line.
export function NeedsWorkspace({ title, what }: { title: string; what: string }) {
  return (
    <div className="grid flex-1 place-items-center p-8">
      <div className="flex max-w-[440px] flex-col items-center gap-3 text-center">
        <h2 className="text-[20px] leading-7 font-semibold text-ink">{title}</h2>
        <p className="text-[14px] leading-5 text-soft">{what} This computer has none: pick a workspace you have, or import a team file or charter.</p>
        <a href="#/workspaces" className="mt-1 rounded-full bg-ink px-4 py-2 text-[14px] leading-5 font-semibold text-bg hover:opacity-90">Open Workspaces</a>
      </div>
    </div>
  );
}
