import type { TextFilePorts } from "@vibetribe/infra";
import type { GitlabClient, PipelinesBoard, RunningPipelines } from "@vibetribe/pipelines";
import type { GitlabPanelView } from "./panel";
import type { GitlabSettings } from "./settings";
import type { Later } from "./token-reader";
import type { GitlabTokens } from "./tokens";

export interface GitlabControllerDeps {
  pipelines: RunningPipelines;
  board: Pick<PipelinesBoard, "state" | "onChange">;
  tokens: GitlabTokens;
  storage: TextFilePorts;
  /** to the open property inspector; must not throw */
  publish(view: GitlabPanelView): void;
  writeSettings(s: GitlabSettings): Promise<void>;
  /** a client for checking a project when it is added */
  client(origin: string, token: string): GitlabClient;
  now?: () => number;
  later: Later;
  log: (l: string) => void;
}
