import { SETUP_SOURCE } from "@vibetribe/hub";
import { isObj } from "@vibetribe/protocol";
import { overallState, type SetupState, type ToolStates } from "@vibetribe/reporter/setup";
import type { HostSetup, SetupResult } from "./host";
import type { WslMode } from "./wsl";

/** What the property inspector shows (ui/vibetribe.html reads exactly these fields); sent as JSON. */
export type SetupView = {
  /** this host as a whole, for its buttons */
  host: SetupState;
  hostTools: ToolStates;
  /** WSL's distribution; null hides the WSL part (no WSL, or not found yet) */
  wsl: string | null;
  /** WSL as a whole; null: not known, for example while the distribution is stopped */
  wslState: SetupState | null;
  wslTools: ToolStates | null;
  busy: boolean;
  message: SetupResult | null;
};

/** What the property inspector asks for: `{ "setup": <request> }`. */
export const SETUP_REQUESTS = [
  "refresh",
  "install",
  "remove",
  "install-wsl",
  "remove-wsl",
] as const;
export type SetupRequest = (typeof SETUP_REQUESTS)[number];

export function requestOf(payload: unknown): SetupRequest | null {
  const r = isObj(payload) ? payload.setup : undefined;
  return SETUP_REQUESTS.find((s) => s === r) ?? null;
}

/**
 * The status key's alert text comes from this error (deck `statusAlert`). Hooks in WSL are optional,
 * so only outdated ones count there.
 */
function setupError(host: SetupState, wsl: SetupState | null): string | null {
  if (host === "missing") return "Claude Code hooks not set up";
  if (host === "outdated") return "Setup needs an update";
  return wsl === "outdated" ? "Setup in WSL needs an update" : null;
}

const NOT_READ: ToolStates = { claude: "missing", opencode: null };

const wslOverall = (t: ToolStates | null): SetupState | null =>
  t === null ? null : overallState(t);

const sameTools = (a: ToolStates | null, b: ToolStates | null): boolean =>
  a === b || (a !== null && b !== null && a.claude === b.claude && a.opencode === b.opencode);

export interface SetupControllerDeps {
  host: HostSetup;
  /** WSL's distribution (`wslDistro`); null: none, or none yet */
  findDistro: () => Promise<string | null>;
  /** called once, when WSL's distribution is found: the hub starts reading it */
  wslFound: (distro: string) => void;
  /** must not boot a stopped distribution */
  wslState: (distro: string) => Promise<ToolStates | null>;
  wsl: (distro: string, mode: WslMode) => Promise<SetupResult>;
  /** to the open property inspector; must not throw */
  publish: (view: SetupView) => void;
  hub: {
    markOk(source: string, at: number): void;
    markError(source: string, message: string): void;
  };
  now: () => number;
  log: (line: string) => void;
}

/**
 * Setup on the user's click only: reads the host state for the status key and the property
 * inspector, runs one step at a time and ignores clicks while a step runs. Looks for WSL in the
 * background on every refresh until it is found (wsl.exe can be slow right after login).
 */
export class SetupController {
  readonly #d: SetupControllerDeps;
  #state: ToolStates = NOT_READ;
  #distro: string | null = null;
  #wslState: ToolStates | null = null;
  #wslReads = 0;
  #finding = false;
  #busy = false;
  #message: SetupResult | null = null;

  constructor(deps: SetupControllerDeps) {
    this.#d = deps;
  }

  /** Re-reads the host state, marks the hub and shows the result. Never throws. */
  refresh(): void {
    try {
      this.#state = this.#d.host.state();
    } catch (err) {
      this.#d.log(`setup state not read: ${String(err)}`);
      this.#state = NOT_READ;
    }
    this.#mark();
    this.#publish();
    if (this.#distro === null) void this.#findWsl();
    else void this.#readWslState(this.#distro);
  }

  /**
   * Reads the WSL state again while it is not known: the distribution is often still stopped when
   * the plugin starts. Meant to be called regularly.
   */
  retryWslState(): void {
    if (this.#distro !== null && this.#wslState === null) void this.#readWslState(this.#distro);
  }

  async handle(payload: unknown): Promise<void> {
    const request = requestOf(payload);
    if (request === null || this.#busy) return;
    if (request === "refresh") {
      this.#message = null;
      this.refresh();
      return;
    }
    this.#busy = true;
    this.#publish();
    // the host steps run synchronously: let the inspector show "Working…" first
    await new Promise((resolve) => setImmediate(resolve));
    try {
      this.#message = await this.#run(request);
    } catch (err) {
      this.#message = { ok: false, text: `Setup failed: ${String(err)}` };
    }
    this.#busy = false;
    this.#d.log(`setup ${request}: ${this.#message.ok ? "ok" : "failed"}`);
    this.refresh();
  }

  async #findWsl(): Promise<void> {
    if (this.#finding) return;
    this.#finding = true;
    try {
      const distro = await this.#d.findDistro();
      if (distro !== null && this.#distro === null) {
        this.#distro = distro;
        this.#d.wslFound(distro);
        this.#publish();
        void this.#readWslState(distro);
      }
    } catch (err) {
      this.#d.log(`wsl lookup failed: ${String(err)}`);
    } finally {
      this.#finding = false;
    }
  }

  /** Only the newest read counts: an older answer can arrive after it. */
  async #readWslState(distro: string): Promise<void> {
    const read = ++this.#wslReads;
    let state: ToolStates | null = null;
    try {
      state = await this.#d.wslState(distro);
    } catch (err) {
      this.#d.log(`wsl setup state not read: ${String(err)}`);
    }
    if (read !== this.#wslReads || sameTools(state, this.#wslState)) return;
    this.#wslState = state;
    this.#mark();
    this.#publish();
  }

  #mark(): void {
    const error = setupError(overallState(this.#state), wslOverall(this.#wslState));
    if (error === null) this.#d.hub.markOk(SETUP_SOURCE, this.#d.now());
    else this.#d.hub.markError(SETUP_SOURCE, error);
  }

  async #run(request: Exclude<SetupRequest, "refresh">): Promise<SetupResult> {
    switch (request) {
      case "install":
        return this.#d.host.install();
      case "remove":
        return this.#d.host.uninstall();
      case "install-wsl":
      case "remove-wsl": {
        if (this.#distro === null) return { ok: false, text: "WSL was not found." };
        if (request === "install-wsl" && overallState(this.#state) !== "installed")
          return { ok: false, text: "Set up Windows first." };
        return this.#d.wsl(this.#distro, request === "install-wsl" ? "install" : "remove");
      }
    }
  }

  #publish(): void {
    this.#d.publish({
      host: overallState(this.#state),
      hostTools: this.#state,
      wsl: this.#distro,
      wslState: wslOverall(this.#wslState),
      wslTools: this.#wslState,
      busy: this.#busy,
      message: this.#message,
    });
  }
}
