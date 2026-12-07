// What a right-click offers on a session or a workspace bot (ContextMenu's actions).
import { type Dispatch, type SetStateAction } from "react";
import { Archive as ArchiveIcon, Copy as CopyIcon, Crown, EyeOff, GitFork, Pencil, Play, Settings as Gear, Sparkles, SquareTerminal, Star as StarIcon, FolderOpen } from "lucide-react";
import { type HerdrAgent, type Prefs, type SessionInfo, type WsBot, getHerdr, moveFromHerdr, fileSession, forkSessionApi, openInHerdr, summonToHerdr, setMainSession } from "../api";
import { type MenuItem, type useMenu } from "../ContextMenu";
import { copyText, resumeCommand } from "../util";
import { titleOf } from "../lib";
import { botOfSession, type useWorkspace } from "../workspace";

type Deps = {
  prefs: Prefs;
  herdr: HerdrAgent[];
  setHerdr: Dispatch<SetStateAction<HerdrAgent[]>>;
  refreshList: () => Promise<void>;
  setHerdrPick: Dispatch<SetStateAction<{ id: string; title: string } | null>>;
  ws: ReturnType<typeof useWorkspace>["ws"];
  reloadWs: () => void;
  togglePin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
  sessions: SessionInfo[] | null;
  savePrefs: (next: Prefs) => void;
  menu: ReturnType<typeof useMenu>;
};

export function sessionActions({ prefs, herdr, setHerdr, refreshList, setHerdrPick, ws, reloadWs, togglePin, sessions, savePrefs, menu }: Deps) {
  // what a right-click offers on a session or a workspace bot
  return {
    forSession: (s: SessionInfo): MenuItem[] => {
      const pinned = prefs.pinnedSessions.includes(s.sessionId);
      const inHerdr = herdr.find((a) => a.sessionId === s.sessionId);
      return [
        ...(inHerdr
          ? [
              {
                label: inHerdr.status === "working" ? "In herdr, still working" : "Move here from herdr",
                icon: <SquareTerminal size={14} />,
                hint: `${inHerdr.hsession ?? ""} ${inHerdr.pane}`.trim(),
                onSelect: () =>
                  inHerdr.status !== "working" &&
                  moveFromHerdr([s.sessionId]).then((r) => {
                    getHerdr().then(setHerdr).catch(() => {});
                    if (r.moved.length) {
                      refreshList();
                      location.hash = `#/s/${s.sessionId}`;
                    }
                    else alert(r.skipped.map((x) => x.reason).join("\n"));
                  }),
              } as MenuItem,
              "sep" as const,
            ]
          : []),
        { label: "Open", icon: <Play size={14} />, onSelect: () => (location.hash = `#/s/${s.sessionId}`) },
        { label: "Open in Terminal", icon: <SquareTerminal size={14} />, onSelect: () => (location.hash = `#/s/${s.sessionId}?view=terminal`) },
        ...(inHerdr
          ? [
              {
                label: "Open in herdr",
                icon: <SquareTerminal size={14} />,
                hint: `WezTerm · ${inHerdr.hsession ?? ""} ${inHerdr.pane}`.trim(),
                onSelect: () => openInHerdr(s.sessionId).catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        ...(!inHerdr
          ? [
              {
                label: "Wake · long run",
                icon: <Sparkles size={14} />,
                hint: "same session in herdr · woken again after a restart",
                onSelect: () => summonToHerdr(s.sessionId).catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        {
          label: "Fork → run in herdr",
          icon: <GitFork size={14} />,
          hint: "new id · long run · WezTerm",
          onSelect: () => setHerdrPick({ id: s.sessionId, title: titleOf(s) }),
        } as MenuItem,
        {
          label: "Fork session",
          icon: <GitFork size={14} />,
          hint: "copy, new id",
          onSelect: () =>
            confirm(`Fork "${titleOf(s)}" into a new session? This one stays as it is.`) &&
            forkSessionApi(s.sessionId)
              .then((r) => (refreshList(), (location.hash = `#/s/${r.sessionId}`)))
              .catch((e) => alert((e as Error).message)),
        },
        "sep",
        { label: "Copy resume command", icon: <CopyIcon size={14} />, onSelect: () => copyText(resumeCommand(s.cwd, s.sessionId)) },
        { label: "Copy session ID", icon: <CopyIcon size={14} />, hint: s.sessionId.slice(0, 8), onSelect: () => copyText(s.sessionId) },
        "sep",
        ...(!s.tag && /-oracle(\/|$)/.test(s.cwd ?? "")
          ? [
              {
                label: "Add to team",
                icon: <StarIcon size={14} />,
                onSelect: () =>
                  fileSession(s.sessionId)
                    .then((r) => (alert(`Filed under ${r.name} in ${r.workspace}. Same session: it continues there.`), refreshList()))
                    .catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        ...(() => {
          const b = ws ? botOfSession(s, ws) : undefined;
          if (!b || !ws) return [];
          const isMain = b.mainSession === s.sessionId;
          return [
            {
              label: isMain ? `Main of ${b.name} (unset)` : `Make main of ${b.name}`,
              icon: <Crown size={14} />,
              hint: isMain ? "back to automatic" : "⌘J and sync talk to it",
              onSelect: () => setMainSession(ws.id, b.id, isMain ? null : s.sessionId).then(() => reloadWs()).catch((e) => alert((e as Error).message)),
            } as MenuItem,
          ];
        })(),
        { label: pinned ? "Unpin" : "Pin", icon: <StarIcon size={14} />, onSelect: () => togglePin("pinnedSessions", s.sessionId) },
        ...(() => {
          const arch = new Set(prefs.archivedSessions ?? []);
          const isArch = arch.has(s.sessionId);
          // the other sessions of the same checkout and bot: one worktree, one session, unless it really needs more
          const others = (sessions ?? []).filter((x) => x.sessionId !== s.sessionId && x.cwd === s.cwd && x.tag === s.tag && !arch.has(x.sessionId));
          return [
            {
              label: isArch ? "Unarchive" : "Archive",
              icon: <ArchiveIcon size={14} />,
              hint: isArch ? undefined : "hidden until the eye shows it",
              onSelect: () =>
                savePrefs({ ...prefs, archivedSessions: isArch ? [...arch].filter((x) => x !== s.sessionId) : [...arch, s.sessionId] }),
            } as MenuItem,
            ...(others.length
              ? [
                  {
                    label: `Archive the other ${others.length} here`,
                    icon: <ArchiveIcon size={14} />,
                    hint: "keep only this one in the checkout",
                    onSelect: () => savePrefs({ ...prefs, archivedSessions: [...arch, ...others.map((x) => x.sessionId)] }),
                  } as MenuItem,
                ]
              : []),
          ];
        })(),
        {
          label: "Rename…",
          icon: <Pencil size={14} />,
          onSelect: async () => {
            const t = await menu.ask("Rename session", titleOf(s));
            if (!t) return;
            const r = await fetch(`/api/sessions/${s.sessionId}/rename`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: t }) });
            if (!r.ok) alert((await r.json()).error ?? "rename failed");
            refreshList();
          },
        },
        {
          label: "Hide from purrbot",
          icon: <EyeOff size={14} />,
          danger: true,
          onSelect: () => savePrefs({ ...prefs, hiddenSessions: [...(prefs.hiddenSessions ?? []), s.sessionId] }),
        },
      ];
    },
    forBot: (b: WsBot): MenuItem[] => [
      { label: "Open", icon: <Play size={14} />, onSelect: () => (location.hash = `#/wbot/${b.id}`) },
      {
        label: "New session",
        icon: <SquareTerminal size={14} />,
        onSelect: () => (location.hash = `#/new?cwd=${encodeURIComponent(b.cwd)}&bot=${b.id}${b.token ? `&auth=${encodeURIComponent(`token:${b.token}`)}` : ""}`),
      },
      { label: "Bot settings", icon: <Gear size={14} />, onSelect: () => (location.hash = `#/wbot/${b.id}?settings=1`) },
      { label: "Watch its awakening", icon: <Sparkles size={14} />, onSelect: () => (location.hash = `#/awaken?name=${encodeURIComponent(b.name)}&f=${encodeURIComponent(b.cwd)}`) },
      "sep",
      { label: "Copy folder path", icon: <FolderOpen size={14} />, onSelect: () => copyText(b.cwd) },
    ],
  };
}
