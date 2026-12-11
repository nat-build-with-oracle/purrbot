// The purrbot HTTP API's requests and answers, under the names the SDK has always exported. Nothing here is written by
// hand (issue #110): each name is a server model (server/models/*.ts, the routes' TypeBox schemas), or read off the
// Purr client, whose calls are typed by the Eden treaty over the server's `App`. Only `import type` from ../server:
// no server code reaches the SDK.
//
// Every error answer is { error } with its status (ErrorBody); a 422 adds { on, property } (ValidationBody).
import type { Purr } from "./client";

// ── shared ──
export type { ErrorBody as ApiError, ValidationBody } from "../server/models/common";
export type { Sleep } from "../server/sessions/keep";

/** a Purr method's answer */
type Out<F extends (...a: never[]) => unknown> = Awaited<ReturnType<F>>;
/** a Purr method's argument (0: the first) */
type In<F extends (...a: never[]) => unknown, I extends number = 0> = NonNullable<Parameters<F>[I]>;

// ── the server ──
export type { Info as ServerInfo, PeerLookup, SessionState } from "../server/models/system";
export type WorkingSessions = Out<Purr["working"]>;
export type PeersResponse = Out<Purr["peers"]>;
export type MachinesResponse = Out<Purr["machines"]>;
export type PairTokenRequest = In<Purr["pair"]>;
export type PairTokenResult = Out<Purr["pair"]>;
export type PairLinkResult = Out<Purr["pairLink"]>;
export type DataMapEntry = Out<Purr["data"]>[number];
export type DataExport = Out<Purr["exportData"]>;

// ── herdr, agents, spaces ──
export type { HerdrAgent as LiveAgent, AgentsResponse, Space, SpacesResponse } from "../server/models/herdr";
import type { AgentsResponse, Space } from "../server/models/herdr";
export type HerdrAgentsResponse = Out<Purr["herdr"]["agents"]>;
export type HerdrMoveRequest = In<Purr["herdr"]["move"]>;
export type HerdrMoveResult = Out<Purr["herdr"]["move"]>;
export type AgentsQuery = In<Purr["agents"]["list"]>;
export type AgentRow = AgentsResponse["rows"][number];
export type AgentKind = AgentRow["kind"];
export type AgentFlag = AgentRow["flag"];
export type SpacePane = Space["panes"][number];
export type ClosedWorktree = Out<Purr["spaces"]["list"]>["closed"][number];

// ── sessions ──
export type { Session as SessionInfo, HistoryMessage, Writer as SessionWriter, KeepView, SessionKeep as Keep } from "../server/models/sessions";
export type SessionsQuery = In<Purr["sessions"]["list"]>;
export type SessionWriterResult = Out<Purr["sessions"]["writer"]>;
export type SendToLiveResult = Out<Purr["sessions"]["send"]>;
export type SetKeepRequest = In<Purr["sessions"]["keep"], 1>;
export type KeepMap = Out<Purr["sessions"]["keeps"]>;
export type ForkRequest = In<Purr["sessions"]["fork"], 1>;
export type ForkResult = Out<Purr["sessions"]["fork"]>;
export type FileSessionRequest = In<Purr["sessions"]["file"], 1>;
export type FileSessionResult = Out<Purr["sessions"]["file"]>;
export type SummonRequest = In<Purr["sessions"]["summon"], 1>;
export type SummonResult = Out<Purr["sessions"]["summon"]>;
export type ReleaseResult = Out<Purr["sessions"]["release"]>;

// ── turns, approvals, uploads, proof, debug ──
export type { Attachment as TurnAttachment, TurnRequest, TurnEvent, TurnBlock, TurnRejected, TurnStopped as StopTurnResult, ApprovalPending as PendingApproval, ApprovalAskAnswer as ApprovalAskResult, UploadedFile } from "../server/models/chat";
export type StopTurnRequest = Exclude<In<Purr["stop"]>, string>;
export type ApprovalsQuery = In<Purr["approvals"]["list"]>;
export type ApprovalAnswerRequest = In<Purr["approvals"]["answer"], 1>;
export type ApprovalAnswerResult = Out<Purr["approvals"]["answer"]>;
export type UploadQuery = In<Purr["upload"], 1>;
export type ProofQuery = In<Purr["proof"]>;
// GET /api/proof answers rows its schema calls unknown (the log's shape grew over time): a row is what the server
// writes, logProof()'s argument plus its time (server/sessions/proof.ts)
import type { logProof } from "../server/sessions/proof";
export type ProofRow = { at: number } & Parameters<typeof logProof>[0];
export type ProofStartedResult = Out<Purr["startedFor"]>;
// GET /api/debug is Server-Sent Events, outside the route's schema: each frame is the server's DebugEvent
export type { DebugEvent } from "../server/core/debug";

// ── workspaces, rooms, tasks ──
export type { WorkspaceSource, WorkspaceItem as WorkspaceListItem, WsBot as WorkspaceBot, Workspace } from "../server/models/team";
export type WorkspaceList = Out<Purr["workspaces"]["list"]>;
export type AddBotRequest = In<Purr["workspaces"]["add"], 1>;
export type { RoomMessage, Room, RoomSummary, Task } from "../server/models/rooms";
export type NewRoomRequest = In<Purr["rooms"]["create"]>;
export type PostRoomMessageRequest = In<Purr["rooms"]["say"], 1>;
export type NewTaskRequest = In<Purr["tasks"]["create"]>;

// ── plugins ──
export type { PluginView } from "../server/models/plugins";
export type PluginLibrary = Out<Purr["plugins"]["list"]>;
export type SetPluginRequest = In<Purr["plugins"]["update"], 1>;
export type PluginActionResult = Out<Purr["plugins"]["run"]>;

// ── brain ──
export type { BrainStatus, BrainInfo, BrainBuilt as BrainBuildResult, BrainSearch as BrainSearchResult, Recall as BrainHit } from "../server/models/brain";
export type BrainBuildRequest = In<Purr["brain"]["build"]>;
export type BrainSearchRequest = In<Purr["brain"]["search"]>;

// ── orchestra ──
export type { OrchestraTree, OrchestraNode, OrchestraSync as SyncState, OrchestraSyncReport as SyncReport, OrchestraSyncAck as SyncReportAck, OrchestraSent as OrchestraSendResponse, OrchestraQueued as OrchestraReplyResult } from "../server/models/orchestra";
export type SyncRequest = In<Purr["orchestra"]["sync"]>;
export type SyncReportRequest = In<Purr["orchestra"]["report"], 1>;
export type OrchestraSendRequest = In<Purr["orchestra"]["send"]>;
export type OrchestraReplyRequest = In<Purr["orchestra"]["reply"]>;
