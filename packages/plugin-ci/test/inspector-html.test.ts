import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLUGIN_UUID } from "../src/ids";

const dir = join(__dirname, "..", `${PLUGIN_UUID}.sdPlugin`);
const HTML = readFileSync(join(dir, "ui", "vibetribe-ci.html"), "utf8");

class FakeEl {
  hidden = false;
  textContent = "";
  value = "";
  checked = false;
  className = "";
  type = "";
  children: FakeEl[] = [];
  onclick: (() => void) | null = null;
  onblur: (() => void) | null = null;
  oninput: (() => void) | null = null;
  onkeydown: ((e: { key: string }) => void) | null = null;
  constructor(
    readonly id: string,
    readonly tag: string,
    attrs: string,
  ) {
    this.hidden = /\bhidden\b/.test(attrs);
    this.type = /type="(\w+)"/.exec(attrs)?.[1] ?? "";
  }
  append(...c: FakeEl[]) {
    this.children.push(...c);
  }
  replaceChildren(...c: FakeEl[]) {
    this.children = c;
  }
  all(): FakeEl[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
  text(): string {
    return [this.textContent, ...this.children.map((c) => c.text())].join(" ");
  }
}

type PluginMsg = { gitlab?: { type: string; token?: string; path?: string; id?: number } };
type Settings = { gitlab?: Record<string, unknown>; other?: number };

function page() {
  const els = new Map<string, FakeEl>();
  for (const m of HTML.matchAll(/<(\w+)([^>]*?)\sid="(\w+)"([^>]*)>/g)) {
    els.set(m[3] as string, new FakeEl(m[3] as string, m[1] as string, `${m[2]} ${m[4]}`));
  }
  const sent: { event: string; payload?: unknown }[] = [];
  let socket!: { onopen: () => void; onmessage: (m: { data: string }) => void };
  class FakeSocket {
    constructor() {
      socket = this as never;
    }
    onopen = () => {};
    onmessage = (_m: { data: string }) => {};
    send(s: string) {
      sent.push(JSON.parse(s));
    }
  }
  const doc = {
    getElementById: (id: string) => els.get(id) ?? null,
    createElement: (tag: string) => new FakeEl("", tag, ""),
  };
  const win = {} as { connectElgatoStreamDeckSocket: (...a: unknown[]) => void };
  const code = /<script>([\s\S]*)<\/script>/.exec(HTML)?.[1] as string;
  new Function("window", "document", "WebSocket", code)(win, doc, FakeSocket);
  win.connectElgatoStreamDeckSocket(
    1234,
    "uuid",
    "register",
    "{}",
    JSON.stringify({ action: "a" }),
  );
  socket.onopen();
  const el = (id: string) => els.get(id) as FakeEl;
  const receive = (event: string, payload: unknown) =>
    socket.onmessage({ data: JSON.stringify({ event, payload }) });
  const toPlugin = () =>
    sent.filter((s) => s.event === "sendToPlugin").map((s) => s.payload as PluginMsg);
  const globalWrites = () =>
    sent.filter((s) => s.event === "setGlobalSettings").map((s) => s.payload as Settings);
  const reply = (s: Settings) => receive("didReceiveGlobalSettings", { settings: s });
  return { el, receive, reply, sent, toPlugin, globalWrites, els };
}

const view = (over: object = {}) => ({
  origin: "https://gitlab.com",
  token: "ok",
  user: "h2k",
  tokenExpiresAt: Date.UTC(2027, 0, 15),
  projects: [{ id: 7, name: "h2k/demo", defaultBranch: "main", error: null }],
  message: null,
  error: null,
  ...over,
});

const saved = { enabled: true, origin: "https://gitlab.com", projects: [7] };

describe("CI property inspector", () => {
  it("the page has no GitLab switch", () => {
    const p = page();
    expect(p.els.has("glEnabled")).toBe(false);
    expect(HTML).not.toContain('type="checkbox"');
    expect(p.el("glBody").hidden).toBe(false);
    expect(p.el("glRemoveToken").hidden).toBe(false);
  });

  it("the page writes gitlab.enabled true", () => {
    const p = page();
    p.reply({
      other: 1,
      gitlab: { enabled: false, origin: "https://gitlab.com", projects: [7, 9] },
    });
    p.el("glOrigin").value = "https://gitlab.example.com/some/path?x=1";
    p.el("glOrigin").onblur?.();
    p.reply({
      other: 1,
      gitlab: { enabled: false, origin: "https://gitlab.com", projects: [7, 9] },
    });
    expect(p.globalWrites()).toEqual([
      {
        other: 1,
        gitlab: { enabled: true, origin: "https://gitlab.example.com", projects: [7, 9] },
      },
    ]);
  });

  it("an address change before the first settings arrive waits for them", () => {
    const p = page();
    p.el("glOrigin").value = "https://gitlab.example.com";
    p.el("glOrigin").onkeydown?.({ key: "Enter" });
    expect(p.globalWrites()).toEqual([]);
    p.reply({});
    expect(p.globalWrites()).toEqual([
      { gitlab: { enabled: true, origin: "https://gitlab.example.com" } },
    ]);
  });

  it("refuses http and unchanged addresses", () => {
    const p = page();
    p.reply({ gitlab: saved });
    p.receive("sendToPropertyInspector", { gitlab: view() });
    p.el("glOrigin").value = "http://gitlab.example.com";
    p.el("glOrigin").onblur?.();
    expect(p.el("glOriginError").hidden).toBe(false);
    p.el("glOrigin").value = "https://gitlab.com/";
    p.el("glOrigin").onblur?.();
    p.reply({ gitlab: saved });
    expect(p.globalWrites()).toEqual([]);
  });

  it("warns about the token before the address is written", () => {
    const p = page();
    p.reply({ gitlab: saved });
    p.receive("sendToPropertyInspector", { gitlab: view() });
    expect(p.el("glOriginNote").hidden).toBe(true);
    expect(HTML).toContain(">Changing the address removes the saved token</p>");
    p.el("glOrigin").value = "https://gitlab.example.com";
    p.el("glOrigin").oninput?.();
    expect(p.el("glOriginNote").hidden).toBe(false);
    expect(p.globalWrites()).toEqual([]);
  });

  it("asks the plugin once for the GitLab state on load", () => {
    expect(page().toPlugin()).toEqual([{ gitlab: { type: "refresh" } }]);
  });

  it("shows the connection line, the expiry date, the projects and the error", () => {
    const p = page();
    p.receive("sendToPropertyInspector", { gitlab: view() });
    expect(p.el("glState").textContent).toBe("Signed in as h2k. Token expires on 2027-01-15.");
    expect(p.el("glProjects").text()).toContain("h2k/demo (main)");
    expect(p.el("glError").hidden).toBe(true);
    p.receive("sendToPropertyInspector", { gitlab: view({ error: "TLS error" }) });
    expect(p.el("glError").textContent).toBe("Connection: TLS error");
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "rejected" }) });
    expect(p.el("glState").textContent).toBe("GitLab rejected the token.");
    expect(p.el("glError").hidden).toBe(true);
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "not_saved" }) });
    expect(p.el("glState").textContent).toBe("Token not saved.");
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", user: null }) });
    expect(p.el("glState").textContent).toBe("No token saved.");
  });

  it("saving sends the token once and clears the field; the token is never shown", () => {
    const p = page();
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", user: null }) });
    const field = p.el("glToken");
    expect(field.type).toBe("password");
    field.value = "glpat-fake-test-value";
    p.el("glSave").onclick?.();
    p.el("glSave").onclick?.();
    field.onkeydown?.({ key: "Enter" });
    expect(p.toPlugin().filter((m) => m.gitlab?.type === "token")).toEqual([
      { gitlab: { type: "token", token: "glpat-fake-test-value" } },
    ]);
    p.receive("sendToPropertyInspector", { gitlab: view() });
    const shown = p
      .el("glBody")
      .all()
      .map((e) => `${e.textContent}${e.value}`);
    expect(shown.join("|")).not.toContain("glpat");
  });

  it("removes the token and adds and removes projects with messages, not settings", () => {
    const p = page();
    p.reply({ gitlab: saved });
    p.receive("sendToPropertyInspector", { gitlab: view() });
    p.el("glRemoveToken").onclick?.();
    expect(p.toPlugin().at(-1)).toEqual({ gitlab: { type: "remove-token" } });
    p.el("glProject").value = " h2k/other ";
    p.el("glAdd").onclick?.();
    expect(p.toPlugin().at(-1)).toEqual({ gitlab: { type: "add-project", path: "h2k/other" } });
    expect(p.el("glProject").value).toBe("");
    p.el("glProject").value = "   ";
    p.el("glAdd").onclick?.();
    expect(p.toPlugin().filter((m) => m.gitlab?.type === "add-project")).toHaveLength(1);
    p.el("glProjects")
      .all()
      .find((e) => e.tag === "button")
      ?.onclick?.();
    expect(p.toPlugin().at(-1)).toEqual({ gitlab: { type: "remove-project", id: 7 } });
    expect(p.globalWrites()).toEqual([]);
  });

  it("loads no external resources", () => {
    expect(HTML).not.toMatch(/<(script|link|img|iframe)[^>]*\s(src|href)=/i);
    expect(HTML).not.toMatch(/url\(\s*["']?https?:/i);
  });
});
