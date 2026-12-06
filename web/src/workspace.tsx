// The signed-in workspace, like an account: "This computer" (every session here) or an imported team.
// Switching reloads the app into that workspace; nothing from the other one shows.
// The code lives in web/src/workspace/; this file keeps every name the app imports from "./workspace".
export { botOfSession, sessionsOf, tagPrefix, useWorkspace, WorkspaceProvider } from "./workspace/context";
export { WorkspaceSwitcher } from "./workspace/WorkspaceSwitcher";
export { WorkspaceTree } from "./workspace/WorkspaceTree";
export { WorkspaceHome } from "./workspace/WorkspaceHome";
export { WsBotPage } from "./workspace/WsBotPage";
export { LiveNow } from "./workspace/LiveNow";
export { BotBlock, BotPageHead, BotSessions, NewChatLink, SITE_MAIN, siteBtn } from "./workspace/siteParts";
export { AwakenBlock } from "./workspace/BotBlocks";
export { NewWorkspaceButton } from "./workspace/WorkspaceControls";
export { WorkspacesPage } from "./workspace/WorkspacesPage";
export { titleOf } from "./lib";
