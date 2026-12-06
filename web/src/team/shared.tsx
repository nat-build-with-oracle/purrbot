// Types, texts and small marks the Team page's parts share.


export type Live = { git?: boolean; branch?: string | null; worktree?: string | null; ws?: string | null; bot: string; name: string; machine: string; local: boolean; awake: boolean; pane: string | null; status: string | null; session: string | null; herdr: string | null; peer?: string | null; liveSession?: string | null; did?: string };
export type Act = (what: string, path: string) => Promise<void>;
export type ChatTo = (cwd: string, session: string | null, peer?: string | null) => Promise<void>;

export type Prefill = { name: string; body: string; machine: string };

export const HOW = "Chat works whether a member is awake or asleep. Open keeps it running in herdr for long work; Close puts it back to sleep, so nothing sits in RAM. Worktrees are yours: this page works per session only.";
export const MANUAL = "Made by hand: no charter repo. A team charter in git (Workspaces → Import → Team charter) gives it one.";
export const NO_SESSION = (
  <>
    No herdr session in this team file: add <span className="font-mono">session: &lt;name&gt;</span> to it, then Open puts members there.
  </>
);


export const repoLabel = (url: string) => url.replace("https://github.com/", "").replace(/\/(tree|blob)\/[^/]+/, " /");

// GitHub's mark as the Purple design draws it (an outline); lucide no longer ships brand icons
export const GithubOutline = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
    <path d="M9 18c-4.51 2-5-2-7-2" />
  </svg>
);

// the Purple lead badge's crown, filled as in the design
export const CrownFill = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path d="M2 18 4 7l5 4 3-7 3 7 5-4 2 11Z" fill="currentColor" />
  </svg>
);
