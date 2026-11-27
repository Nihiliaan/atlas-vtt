import type { Disposer, ViewId } from './common';
import type { DiceRollResult } from '../../app/types/diceTypes';
import type {
  ChatRefusal, FoundEntry, GmMessage, ImageEntry, LogEntry, LogReactionEmoji, LogSpeaker, PlayerInfo, RollEntry, RollRequestAnswer, SharedRoll, TablePerson,
} from '../../app/online/protocol/index.ts';
import type { ChatDraft, LoggedRoll, RollRequest, SpokenAs } from '../../app/online/gm/log/logTypes.ts';
import type { GmLogEntry, SavedLog } from '../../app/online/gm/log/logEntries.ts';
import type { LogState } from '../../app/online/tableLog/LogState.ts';
import type { LogActions, Portrait, RollFace, SpeakerOption } from '../../app/online/tableLog/panelTypes.ts';

/** Ports injected into Atlas's native `TableLog` engine by an external transport (e.g. P2P). */
export interface TableLogHostPorts {
  send(body: GmMessage, to?: string): void;
  nameOf(player: string): string | null;
  changed(): void;
  speaker?(who: string, key: string): Promise<SpokenAs | null>;
  rollInline?(formula: string): SharedRoll | null;
}

/** Handle wrapping Atlas's native GM-side `TableLog` arbitration & filtering engine. */
export interface TableLogHostHandle {
  welcome(players: readonly PlayerInfo[]): void;
  joined(player: PlayerInfo): void;
  left(id: string): void;
  rolled(roll: LoggedRoll): boolean;
  requestOf(viewer: string, answer: RollRequestAnswer): RollRequest | null;
  say(draft: ChatDraft): Promise<ChatRefusal | null>;
  edit(id: string, text: string): ChatRefusal | null;
  remove(id: string): void;
  react(id: string, emoji: LogReactionEmoji, on: boolean): void;
  clear(): void;
  resend(to?: string): void;
  receive(from: string, body: unknown): boolean;
  entries(): readonly GmLogEntry[];
  people(): readonly TablePerson[];
  saved(): SavedLog;
  listen(listener: (entry: LogEntry) => void): Disposer;
  dispose(): void;
}

/** Options to mount Atlas's native `TableLogPanel` onto an open map view (GM or remote view). */
export interface TableLogViewMountOptions {
  readonly state: LogState;
  readonly actions: LogActions;
  self?(): string | null;
  readonly moderator?: boolean;
  canSend(): boolean;
  speakers(): readonly SpeakerOption[];
  speakerPortrait?(speaker: LogSpeaker): Portrait | null;
  rollFace?(entry: RollEntry): RollFace | null;
  imageSrc?(entry: ImageEntry): string | null;
  openFound?(entry: FoundEntry): void;
  opened?(): void;
}

export interface TableLogMountHandle {
  update(): void;
  close(): void;
  dispose(): void;
}

/** Native `TableLog` UI, client state, and GM-side arbitration exposed for external online transports. */
export interface TableLogApi {
  createHost(ports: TableLogHostPorts, saved?: unknown): TableLogHostHandle;
  createClientState(self: () => string | null): LogState;
  mountView(viewId: ViewId, options: TableLogViewMountOptions): TableLogMountHandle | null;
  toSharedRoll(result: DiceRollResult): SharedRoll;
  quietRoll(viewId: ViewId, formula: string): SharedRoll | null;
}
