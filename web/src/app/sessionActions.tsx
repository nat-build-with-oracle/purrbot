// What a right-click offers on a session or a workspace bot (ContextMenu's actions).
import { type Dispatch, type SetStateAction } from "react";
import { Archive as ArchiveIcon, Copy as CopyIcon, Crown, EyeOff, GitFork, Pencil, Play, Settings as Gear, Sparkles, SquareTerminal, Star as StarIcon, FolderOpen } from "lucide-react";
import { type HerdrAgent, type Prefs, type SessionInfo, type WsBot, getHerdr, moveFromHerdr, fileSession, forkSessionApi, openInHerdr, summonToHerdr, setMainSession } from "../lib/api";
import { type MenuItem, type useMenu } from "../components/ContextMenu";
import { t } from "../lib/i18n";
import { copyText, resumeCommand } from "../lib/util";
import { titleOf } from "../lib/lib";
import { botOfSession, type useWorkspace } from "../components/workspace";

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
                label: inHerdr.status === "working" ? t("In herdr, still working") : t("Move here from herdr"),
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
        { label: t("Open"), icon: <Play size={14} />, onSelect: () => (location.hash = `#/s/${s.sessionId}`) },
        { label: t("Open in Terminal"), icon: <SquareTerminal size={14} />, onSelect: () => (location.hash = `#/s/${s.sessionId}?view=terminal`) },
        ...(inHerdr
          ? [
              {
                label: t("Open in herdr"),
                icon: <SquareTerminal size={14} />,
                hint: t("WezTerm · @where", { "@where": `${inHerdr.hsession ?? ""} ${inHerdr.pane}`.trim() }),
                onSelect: () => openInHerdr(s.sessionId).catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        ...(!inHerdr
          ? [
              {
                label: t("Wake · long run"),
                icon: <Sparkles size={14} />,
                hint: t("same session in herdr · woken again after a restart"),
                onSelect: () => summonToHerdr(s.sessionId).catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        {
          label: t("Fork → run in herdr"),
          icon: <GitFork size={14} />,
          hint: t("new id · long run · WezTerm"),
          onSelect: () => setHerdrPick({ id: s.sessionId, title: titleOf(s) }),
        } as MenuItem,
        {
          label: t("Fork session"),
          icon: <GitFork size={14} />,
          hint: t("copy, new id"),
          onSelect: () =>
            confirm(t('Fork "@title" into a new session? This one stays as it is.', { "@title": titleOf(s) })) &&
            forkSessionApi(s.sessionId)
              .then((r) => (refreshList(), (location.hash = `#/s/${r.sessionId}`)))
              .catch((e) => alert((e as Error).message)),
        },
        "sep",
        { label: t("Copy resume command"), icon: <CopyIcon size={14} />, onSelect: () => copyText(resumeCommand(s.cwd, s.sessionId)) },
        { label: t("Copy session ID"), icon: <CopyIcon size={14} />, hint: s.sessionId.slice(0, 8), onSelect: () => copyText(s.sessionId) },
        "sep",
        ...(!s.tag && /-oracle(\/|$)/.test(s.cwd ?? "")
          ? [
              {
                label: t("Add to team"),
                icon: <StarIcon size={14} />,
                onSelect: () =>
                  fileSession(s.sessionId)
                    .then((r) => (alert(t("Filed under @name in @workspace. Same session: it continues there.", { "@name": r.name, "@workspace": r.workspace })), refreshList()))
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
              label: isMain ? t("Main of @bot (unset)", { "@bot": b.name }) : t("Make main of @bot", { "@bot": b.name }),
              icon: <Crown size={14} />,
              hint: isMain ? t("back to automatic") : t("⌘J and sync talk to it"),
              onSelect: () => setMainSession(ws.id, b.id, isMain ? null : s.sessionId).then(() => reloadWs()).catch((e) => alert((e as Error).message)),
            } as MenuItem,
          ];
        })(),
        { label: pinned ? t("Unpin") : t("Pin"), icon: <StarIcon size={14} />, onSelect: () => togglePin("pinnedSessions", s.sessionId) },
        ...(() => {
          const arch = new Set(prefs.archivedSessions ?? []);
          const isArch = arch.has(s.sessionId);
          // the other sessions of the same checkout and bot: one worktree, one session, unless it really needs more
          const others = (sessions ?? []).filter((x) => x.sessionId !== s.sessionId && x.cwd === s.cwd && x.tag === s.tag && !arch.has(x.sessionId));
          return [
            {
              label: isArch ? t("Unarchive") : t("Archive"),
              icon: <ArchiveIcon size={14} />,
              hint: isArch ? undefined : t("hidden until the eye shows it"),
              onSelect: () =>
                savePrefs({ ...prefs, archivedSessions: isArch ? [...arch].filter((x) => x !== s.sessionId) : [...arch, s.sessionId] }),
            } as MenuItem,
            ...(others.length
              ? [
                  {
                    label: t("Archive the other @n here", { "@n": others.length }),
                    icon: <ArchiveIcon size={14} />,
                    hint: t("keep only this one in the checkout"),
                    onSelect: () => savePrefs({ ...prefs, archivedSessions: [...arch, ...others.map((x) => x.sessionId)] }),
                  } as MenuItem,
                ]
              : []),
          ];
        })(),
        {
          label: t("Rename…"),
          icon: <Pencil size={14} />,
          onSelect: async () => {
            const title = await menu.ask(t("Rename session"), titleOf(s));
            if (!title) return;
            const r = await fetch(`/api/sessions/${s.sessionId}/rename`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
            if (!r.ok) alert((await r.json()).error ?? t("rename failed"));
            refreshList();
          },
        },
        {
          label: t("Hide from purrbot"),
          icon: <EyeOff size={14} />,
          danger: true,
          onSelect: () => savePrefs({ ...prefs, hiddenSessions: [...(prefs.hiddenSessions ?? []), s.sessionId] }),
        },
      ];
    },
    forBot: (b: WsBot): MenuItem[] => [
      { label: t("Open"), icon: <Play size={14} />, onSelect: () => (location.hash = `#/wbot/${b.id}`) },
      {
        label: t("New chat"),
        icon: <SquareTerminal size={14} />,
        onSelect: () => (location.hash = `#/new?cwd=${encodeURIComponent(b.cwd)}&bot=${b.id}${b.token ? `&auth=${encodeURIComponent(`token:${b.token}`)}` : ""}`),
      },
      { label: t("Bot settings"), icon: <Gear size={14} />, onSelect: () => (location.hash = `#/wbot/${b.id}?settings=1`) },
      { label: t("Watch its awakening"), icon: <Sparkles size={14} />, onSelect: () => (location.hash = `#/awaken?name=${encodeURIComponent(b.name)}&f=${encodeURIComponent(b.cwd)}`) },
      "sep",
      { label: t("Copy folder path"), icon: <FolderOpen size={14} />, onSelect: () => copyText(b.cwd) },
    ],
  };
}
