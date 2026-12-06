// The room shapes the server sends (rooms.ts).


export type Msg = { id: string; at: number; from: string; name: string; text: string; error?: boolean };
export type RoomFull = { id: string; name: string; workspace: string; members: string[]; messages: Msg[]; busy: string | null; sessions: Record<string, string>; createdAt?: number };
export type RoomItem = Omit<RoomFull, "messages"> & { count: number; last: Msg | null };
