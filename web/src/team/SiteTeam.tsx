// The Team page in the newer looks (Purple, the Claude look): the page itself and where its charter lives.
import { useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronRight, Columns3, Copy, Moon, Plus, Power, RotateCw, Sun, UserPlus } from "lucide-react";
import { useGithub } from "../github";
import { type Workspace } from "../api";
import { shortPath } from "../util";
import { LOOK } from "../look";
import { type Act, type ChatTo, hasSleep, GithubOutline, HOW, type Live, MANUAL, NO_SESSION, type Prefill, repoLabel } from "./shared";
import { SiteMemberCard } from "./SiteMemberCard";
import { AuditView } from "./Audit";
import { AlsoHere, MemberForm } from "./Members";
import { CharterView } from "./Charter";
import { useHerdrCommands } from "./Herdr";

export type SiteTeamProps = {
  ws: Workspace;
  wsId: string;
  live: Record<string, Live>;
  busy: string | null;
  note: string | null;
  act: Act;
  chat: ChatTo;
  load: () => Promise<void>;
  prefill: Prefill | null;
  setPrefill: (p: Prefill | null) => void;
  onAdded: (note: string) => void;
};


// The Team page in the newer looks. Every control of the Classic page is here: the ones the designs leave out sit in
// quiet places (refresh and "Back to own spaces" by the herdr command, the charter files and the audit log in the
// Claude look behind the "Team file" and "Recent actions" links).
export function SiteTeam({ ws, wsId, live, busy, note, act, chat, load, prefill, setPrefill, onAdded }: SiteTeamProps) {
  const P = LOOK === "purple";
  const rows = ws.bots;
  const awake = rows.filter((b) => live[b.id]?.awake).length;
  const charter = ws.source.type === "charter";
  const manual = ws.source.type === "manual";
  const [adding, setAdding] = useState(false);
  const [showFile, setShowFile] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const herdr = useHerdrCommands(rows, live);
  const addBox = useRef<HTMLDivElement>(null);
  const fileBox = useRef<HTMLDivElement>(null);
  const auditBox = useRef<HTMLDivElement>(null);
  // a box opened from a link elsewhere on the page comes into view
  const reveal = (el: React.RefObject<HTMLDivElement | null>) => setTimeout(() => el.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
  const startAdd = (p: Prefill | null) => {
    setPrefill(p);
    setAdding(true);
    reveal(addBox);
  };
  const stopAdd = () => {
    setAdding(false);
    setPrefill(null);
  };
  const form = adding && charter && <MemberForm key={prefill?.body ?? "new"} wsId={wsId} prefill={prefill} onDone={(n) => (stopAdd(), onAdded(n))} onCancel={stopAdd} />;
  const also = <AlsoHere session={rows.map((b) => b.session).find(Boolean) ?? null} memberDirs={rows.map((b) => b.cwd)} onAdd={startAdd} />;
  const cards = rows.map((b) => <SiteMemberCard key={b.id} b={b} l={live[b.id]} busy={busy} act={act} chat={chat} />);
  const said = Object.values(herdr.note)[0];

  if (P)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full flex-col gap-[18px] px-14 pt-3 pb-3.5">
          <div className="flex items-end justify-between gap-6 max-[900px]:flex-wrap">
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <p className="text-[11.5px] leading-[14px] font-bold tracking-[0.08em] text-faint uppercase">Team charter</p>
              <h2 className="page-title text-[58px] leading-[58px]">
                {ws.name}
                <br />
                <span className="text-ginger tabular">
                  {awake} of {rows.length} awake.
                </span>
              </h2>
              <CharterSource ws={ws} />
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2.5">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button type="button" disabled={!!busy} onClick={() => void act("sleep-all", "sleep-all")} className="flex items-center gap-[7px] rounded-[28px] border border-[#dcddeb] bg-card px-4 py-[13px] text-[14px] leading-[18px] font-semibold hover:bg-select disabled:opacity-50 dark:border-line">
                  <Moon size={15} /> {busy === "sleep-all" ? "Closing…" : "Sleep all"}
                </button>
                <button type="button" disabled={!!busy} onClick={() => void act("room-in", "room-in")} title="Show the awake members side by side in one herdr space (herdr-room); nothing restarts" className="flex items-center gap-[7px] rounded-[28px] border border-[#dcddeb] bg-card px-4 py-[13px] text-[14px] leading-[18px] font-semibold hover:bg-select disabled:opacity-50 dark:border-line">
                  <Columns3 size={15} /> {busy === "room-in" ? "Opening…" : "Open as room"}
                </button>
                {hasSleep(ws.bots) && (
                  <button type="button" disabled={!!busy} onClick={() => void act("start", "start")} title="Wake the long-run members (the team file's sleep: longrun); ad hoc and short ones wake per message" className="flex items-center gap-[7px] rounded-[28px] border border-[#dcddeb] bg-card px-4 py-[13px] text-[14px] leading-[18px] font-semibold hover:bg-select disabled:opacity-50 dark:border-line">
                    <Power size={15} /> {busy === "start" ? "Starting…" : "Start team"}
                  </button>
                )}
                <button type="button" disabled={!!busy} onClick={() => void act("wake-all", "wake-all")} className="flex items-center gap-2 rounded-[28px] bg-[#d7f36a] px-[21px] py-[15px] text-[15px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-50">
                  <Power size={16} strokeWidth={2.4} /> {busy === "wake-all" ? "Waking…" : "Wake all"}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <button type="button" onClick={() => void load()} title="Refresh" aria-label="Refresh" className="grid size-[30px] place-items-center rounded-[10px] text-soft hover:bg-select hover:text-ink">
                  <RotateCw size={14} />
                </button>
                <button type="button" disabled={!!busy} onClick={() => void act("room-out", "room-out")} title="Each back to a space of its own" className="rounded-[10px] px-2 py-[7px] text-[12.5px] leading-4 font-medium text-soft hover:bg-select hover:text-ink disabled:opacity-50">
                  {busy === "room-out" ? "…" : "Back to own spaces"}
                </button>
                {herdr.cmds.length ? (
                  herdr.cmds.map((c) => (
                    <span key={c} className="flex items-center gap-2.5 rounded-[10px] border border-line bg-card px-3 py-[7px] text-soft">
                      {herdr.local(c) ? (
                        <button type="button" onClick={() => herdr.open(c)} title="Open this team's herdr session in a WezTerm window on this computer" className="font-mono text-[12px] leading-4 hover:text-ink">
                          {herdr.note[c] ?? `↗ ${c}`}
                        </button>
                      ) : (
                        <span className="font-mono text-[12px] leading-4">$ {c}</span>
                      )}
                      <button type="button" onClick={() => herdr.copy(c)} title="Copy the command to paste in a terminal yourself" aria-label="Copy the command" className="hover:text-ink">
                        {herdr.copied === c ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </span>
                  ))
                ) : (
                  <p className="max-w-[360px] text-right text-[12px] leading-4 text-faint">{NO_SESSION}</p>
                )}
              </div>
            </div>
          </div>
          {note && <p className="rounded-2xl border border-line bg-card px-4 py-3 text-[13.5px] leading-5 text-soft">{note}</p>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3.5">{cards}</div>
          {/* the design fits the page in one window: the panels take what is left, and never less than this */}
          <div ref={addBox} className={`flex gap-3.5 ${form ? "" : "min-h-[260px] flex-1"}`}>
            <CharterView
              ws={ws}
              wsId={wsId}
              form={form || undefined}
              footer={
                charter && (
                  <button type="button" onClick={() => startAdd(null)} className="flex w-full min-w-0 items-center gap-[7px] border-t border-raise px-4 py-2.5 text-left hover:bg-select/40">
                    <UserPlus size={14} className="shrink-0 text-[#5132bb] dark:text-ginger" />
                    <span className="shrink-0 text-[13px] leading-4 font-semibold text-[#5132bb] dark:text-ginger">Add a member to the charter</span>
                    <span className="min-w-0 truncate text-[12px] leading-4 text-faint">· a commit on a new branch, nothing pushed</span>
                  </button>
                )
              }
            />
            <AuditView bots={rows} />
          </div>
          {also}
          <p className="text-[12.5px] leading-[18px] text-faint">{HOW}</p>
        </div>
      </div>
    );

  const anyLocal = herdr.cmds.some(herdr.local);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[924px] flex-col gap-[22px] px-8 pt-9 pb-16">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p className="text-[12px] leading-4 font-medium tracking-[0.06em] text-faint uppercase">Team charter</p>
            <h2 className="page-title truncate text-[34px] leading-10">{ws.name}</h2>
            <div className="flex min-w-0 items-center gap-2 text-[14px] leading-[18px] text-soft tabular">
              <span className="shrink-0">
                {rows.length} {rows.length === 1 ? "member" : "members"} ·
              </span>
              <span className="size-[7px] shrink-0 rounded-full bg-[#2f8a4c] dark:bg-[#5fc48a]" />
              <span className="shrink-0">
                {awake} awake · {rows.length - awake} asleep
              </span>
              <CharterSource ws={ws} />
            </div>
          </div>
          <button type="button" onClick={() => void load()} title="Refresh" aria-label="Refresh" className="grid size-9 shrink-0 place-items-center rounded-[9px] border border-select text-ink/90 hover:bg-raise">
            <RotateCw size={15} />
          </button>
          <button type="button" disabled={!!busy} onClick={() => void act("sleep-all", "sleep-all")} className="flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] border border-select px-[13px] text-[14px] leading-[18px] hover:bg-raise disabled:opacity-50">
            <Moon size={14} className="text-ink/90" /> {busy === "sleep-all" ? "Closing…" : "Sleep all"}
          </button>
          <button type="button" disabled={!!busy} onClick={() => void act("room-in", "room-in")} title="Show the awake members side by side in one herdr space (herdr-room); nothing restarts" className="flex h-9 shrink-0 items-center rounded-[9px] border border-select px-[13px] text-[14px] leading-[18px] hover:bg-raise disabled:opacity-50">
            {busy === "room-in" ? "Opening…" : "Open as room"}
          </button>
          {hasSleep(ws.bots) && (
            <button type="button" disabled={!!busy} onClick={() => void act("start", "start")} title="Wake the long-run members (the team file's sleep: longrun); ad hoc and short ones wake per message" className="flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] border border-select px-[13px] text-[14px] leading-[18px] hover:bg-raise disabled:opacity-50">
              <Power size={14} className="text-ink/90" /> {busy === "start" ? "Starting…" : "Start team"}
            </button>
          )}
          <button type="button" disabled={!!busy} onClick={() => void act("wake-all", "wake-all")} className="flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-50">
            <Sun size={14} /> {busy === "wake-all" ? "Waking…" : "Wake all"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {herdr.cmds.length ? (
            <>
              {herdr.cmds.map((c) => (
                <span key={c} className="flex h-8 items-center gap-2.5 rounded-lg bg-raise pr-1.5 pl-3 text-ink/90">
                  {herdr.local(c) ? (
                    <button type="button" onClick={() => herdr.open(c)} title="Open this team's herdr session in a WezTerm window on this computer" className="flex items-center gap-2.5 font-mono text-[12px] leading-4 hover:text-ink">
                      <ArrowUpRight size={12} className="shrink-0 text-soft" /> {c}
                    </button>
                  ) : (
                    <span className="font-mono text-[12px] leading-4">$ {c}</span>
                  )}
                  <button type="button" onClick={() => herdr.copy(c)} title="Copy the command to paste in a terminal yourself" className="flex h-[22px] items-center border-l border-select px-2 text-[12px] leading-4 text-mute hover:text-ink">
                    {herdr.copied === c ? "copied ✓" : "copy"}
                  </button>
                </span>
              ))}
              <span className="text-[13px] leading-4 text-faint">{said ?? (anyLocal ? "opens the team's herdr session in a terminal window" : "paste it in a terminal to open the team's herdr session")}</span>
            </>
          ) : (
            <span className="text-[13px] leading-4 text-faint">{NO_SESSION}</span>
          )}
          <button type="button" disabled={!!busy} onClick={() => void act("room-out", "room-out")} title="Each back to a space of its own" className="ml-auto text-[13px] leading-4 text-mute hover:text-ink disabled:opacity-50">
            {busy === "room-out" ? "…" : "Back to own spaces"}
          </button>
        </div>
        {note && <p className="rounded-xl border border-line bg-card px-4 py-3 text-[13.5px] leading-5 text-soft">{note}</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
          {cards}
          {charter && (
            <button type="button" onClick={() => startAdd(null)} className="flex min-h-[150px] flex-col items-center justify-center gap-2.5 rounded-[14px] border border-dashed border-select px-[22px] py-5 text-center hover:bg-raise/40">
              <span className="grid size-9 place-items-center rounded-full bg-code text-ink/90">
                <Plus size={16} />
              </span>
              <span className="text-[14px] leading-[18px] font-medium">Add a member</span>
              <span className="text-[12.5px] leading-[18px] text-faint">Written as a commit on a new branch of the charter. Nothing is pushed.</span>
            </button>
          )}
        </div>
        {form && (
          <div ref={addBox} className="scroll-mt-6">
            {form}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5">
          <p className="min-w-[240px] flex-1 text-[13px] leading-[19px] text-faint" title={HOW}>
            Chat works awake or asleep. Open keeps a member running in herdr for long work; Close puts it back to sleep.
          </p>
          {!manual && (
            <button type="button" aria-expanded={showFile} onClick={() => (setShowFile(!showFile), !showFile && reveal(fileBox))} title="The team file (YAML) this page reads" className="flex shrink-0 items-center gap-1.5 text-[13px] leading-4 text-soft hover:text-ink">
              Team file <ChevronRight size={12} className={`text-mute transition-transform ${showFile ? "rotate-90" : ""}`} />
            </button>
          )}
          <button type="button" aria-expanded={showAudit} onClick={() => (setShowAudit(!showAudit), !showAudit && reveal(auditBox))} title="Who did what, newest first (audit log)" className="flex shrink-0 items-center gap-1.5 text-[13px] leading-4 text-soft hover:text-ink">
            Recent actions <ChevronRight size={12} className={`text-mute transition-transform ${showAudit ? "rotate-90" : ""}`} />
          </button>
        </div>
        {showFile && (
          <div ref={fileBox} className="scroll-mt-6">
            <CharterView ws={ws} wsId={wsId} />
          </div>
        )}
        {showAudit && (
          <div ref={auditBox} className="scroll-mt-6">
            <AuditView bots={rows} />
          </div>
        )}
        {also}
      </div>
    </div>
  );
}

// where the charter lives and whether it is on GitHub: Purple a line under the heading (path, then the repo with
// GitHub's mark), the Claude look one quiet mono line beside the counts
export function CharterSource({ ws }: { ws: Workspace }) {
  const P = LOOK === "purple";
  const charter = ws.source.type === "charter";
  const url = useGithub(charter ? ws.source.path : undefined);
  if (ws.source.type === "manual")
    return P ? (
      <p className="pt-0.5 text-[12.5px] leading-4 text-soft">{MANUAL}</p>
    ) : (
      <span className="min-w-0 truncate pl-2 font-mono text-[12px] leading-4 text-faint" title={MANUAL}>
        made by hand · no charter repo
      </span>
    );
  const missing = "This folder is not a git repository with a GitHub remote, so it exists only on this computer";
  if (P)
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 pt-0.5">
        <span className="min-w-0 truncate font-mono text-[12px] leading-4 text-soft" title={ws.source.path}>
          {shortPath(ws.source.path)}
        </span>
        {charter &&
          url !== undefined &&
          (url ? (
            <a href={url} target="_blank" rel="noopener" title={url} className="flex min-w-0 items-center gap-1.5 font-mono text-[12px] leading-4 text-[#5132bb] hover:underline dark:text-ginger">
              <GithubOutline />
              <span className="truncate">{repoLabel(url)}</span>
            </a>
          ) : (
            <span title={missing} className="flex items-center gap-1.5 font-mono text-[12px] leading-4 text-faint">
              <GithubOutline /> local only · not on GitHub
            </span>
          ))}
      </div>
    );
  return (
    <span className="flex min-w-0 items-center pl-2 font-mono text-[12px] leading-4 text-faint">
      <span className="min-w-0 truncate" title={ws.source.path}>
        {shortPath(ws.source.path)}
      </span>
      {charter &&
        url !== undefined &&
        (url ? (
          <a href={url} target="_blank" rel="noopener" title={url} className="shrink-0 whitespace-pre hover:text-ink hover:underline">
            {" · on GitHub"}
          </a>
        ) : (
          <span title={missing} className="shrink-0 whitespace-pre">
            {" · local only"}
          </span>
        ))}
    </span>
  );
}
