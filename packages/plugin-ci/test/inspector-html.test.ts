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
  onmousedown: ((e: { preventDefault: () => void }) => void) | null = null;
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

type PluginMsg = {
  gitlab?: { type: string; token?: string; origin?: string; path?: string; id?: number };
};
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

const TOKEN = "glpat-fake-test-value";
const tokensSent = (p: ReturnType<typeof page>) =>
  p.toPlugin().filter((m) => m.gitlab?.type === "token");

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
    field.value = TOKEN;
    p.el("glSave").onclick?.();
    p.el("glSave").onclick?.();
    field.onkeydown?.({ key: "Enter" });
    expect(p.toPlugin().filter((m) => m.gitlab?.type === "token")).toEqual([
      { gitlab: { type: "token", token: TOKEN, origin: "https://gitlab.com" } },
    ]);
    p.receive("sendToPropertyInspector", { gitlab: view() });
    const shown = p
      .el("glBody")
      .all()
      .map((e) => `${e.textContent}${e.value}`);
    expect(shown.join("|")).not.toContain("glpat");
  });

  it("sends no token while the address is invalid and keeps token and error visible", () => {
    const p = page();
    p.reply({ gitlab: saved });
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none" }) });
    p.el("glToken").value = TOKEN;
    for (const text of ["gitlab.firma.example", "http://gitlab.firma.example", ""]) {
      p.el("glOrigin").value = text;
      p.el("glSave").onclick?.();
      p.receive("sendToPropertyInspector", { gitlab: view({ token: "none" }) });
      expect(p.el("glOriginError").hidden).toBe(false);
      expect(p.el("glOrigin").value).toBe(text);
      expect(p.el("glToken").value).toBe(TOKEN);
    }
    expect(tokensSent(p)).toEqual([]);
    expect(p.globalWrites()).toEqual([]);
  });

  it("one save with a new address sends the token once the plugin reports that address", () => {
    const next = "https://gitlab.example.com";
    const p = page();
    p.reply({ gitlab: saved });
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none" }) });
    p.el("glToken").value = TOKEN;
    p.el("glOrigin").value = next;
    p.el("glSave").onclick?.();
    p.reply({ gitlab: saved });
    expect(p.globalWrites()).toEqual([{ gitlab: { ...saved, origin: next } }]);
    // a late view of the old address neither takes the token nor resets the field
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none" }) });
    expect(tokensSent(p)).toEqual([]);
    expect(p.el("glOrigin").value).toBe(next);
    expect(p.el("glToken").value).toBe(TOKEN);

    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", origin: next }) });
    p.receive("sendToPropertyInspector", { gitlab: view({ origin: next }) });
    expect(tokensSent(p)).toEqual([{ gitlab: { type: "token", token: TOKEN, origin: next } }]);
    expect(p.el("glToken").value).toBe("");
  });

  describe("a token for an address that was left and typed again", () => {
    const A = "https://gitlab.com";
    const B = "https://gitlab.example.com";
    const type = (p: ReturnType<typeof page>, id: string, text: string) => {
      p.el(id).value = text;
      p.el(id).oninput?.();
    };
    const reports = (p: ReturnType<typeof page>, origin: string) =>
      p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", origin }) });
    const start = () => {
      const p = page();
      p.reply({ gitlab: saved });
      reports(p, A);
      type(p, "glToken", TOKEN);
      type(p, "glOrigin", B);
      p.el("glOrigin").onblur?.();
      return p;
    };
    const waits = (p: ReturnType<typeof page>) => {
      expect(tokensSent(p)).toEqual([]);
      expect(p.el("glToken").value).toBe(TOKEN);
      expect(p.el("glOrigin").value).toBe(A);
      expect(p.el("glMessage").textContent).toBe("Token not saved yet");
    };

    it("waits until the plugin has been through both changes", () => {
      const p = start();
      p.reply({ gitlab: saved });
      type(p, "glOrigin", A);
      p.el("glSave").onclick?.();
      p.reply({ gitlab: { ...saved, origin: B } });
      expect(p.globalWrites().map((w) => w.gitlab?.origin)).toEqual([B, A]);
      waits(p);
      reports(p, A); // sent before the plugin saw either change
      waits(p);
      reports(p, B);
      waits(p);
      reports(p, A);
      expect(tokensSent(p)).toEqual([{ gitlab: { type: "token", token: TOKEN, origin: A } }]);
      expect(p.el("glMessage").textContent).toBe("");
    });

    it("waits as well when the first change is reported before the second is written", () => {
      const p = start();
      p.reply({ gitlab: saved });
      type(p, "glOrigin", A);
      p.el("glSave").onclick?.();
      reports(p, B);
      waits(p);
      p.reply({ gitlab: { ...saved, origin: B } });
      waits(p);
      reports(p, A);
      expect(tokensSent(p)).toHaveLength(1);
    });

    it("writes the second change although a late reply still carries the first address", () => {
      const p = start();
      p.reply({ gitlab: saved });
      p.reply({ gitlab: saved });
      type(p, "glOrigin", A);
      p.el("glSave").onclick?.();
      p.reply({ gitlab: { ...saved, origin: B } });
      expect(p.globalWrites().map((w) => w.gitlab?.origin)).toEqual([B, A]);
      reports(p, B);
      reports(p, A);
      expect(tokensSent(p)).toHaveLength(1);
    });

    it("needs no report when the first change was never written", () => {
      const p = start();
      type(p, "glOrigin", A);
      p.el("glSave").onclick?.();
      expect(tokensSent(p)).toEqual([]);
      p.reply({ gitlab: saved });
      expect(p.globalWrites().map((w) => w.gitlab?.origin)).toEqual([A]);
      expect(tokensSent(p)).toEqual([{ gitlab: { type: "token", token: TOKEN, origin: A } }]);
    });
  });

  it("Remove token drops a save that still waits and clears the field", () => {
    const next = "https://gitlab.example.com";
    const p = page();
    p.reply({ gitlab: saved });
    p.receive("sendToPropertyInspector", { gitlab: view() });
    p.el("glToken").value = TOKEN;
    p.el("glOrigin").value = next;
    p.el("glSave").onclick?.();
    p.el("glRemoveToken").onclick?.();
    expect(p.el("glToken").value).toBe("");
    p.reply({ gitlab: saved });
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", origin: next }) });
    expect(tokensSent(p)).toEqual([]);
    expect(p.toPlugin().at(-1)).toEqual({ gitlab: { type: "remove-token" } });
  });

  it("editing the token or the address drops a save that still waits", () => {
    const next = "https://gitlab.example.com";
    for (const id of ["glToken", "glOrigin"]) {
      const p = page();
      p.reply({ gitlab: saved });
      p.receive("sendToPropertyInspector", { gitlab: view({ token: "none" }) });
      p.el("glToken").value = TOKEN;
      p.el("glOrigin").value = next;
      p.el("glSave").onclick?.();
      p.el(id).oninput?.();
      p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", origin: next }) });
      expect(tokensSent(p)).toEqual([]);
      expect(p.el("glToken").value).toBe(TOKEN);
    }
  });

  it("pressing Save does not blur the address, so the button stays under the pointer", () => {
    let prevented = false;
    page()
      .el("glSave")
      .onmousedown?.({
        preventDefault: () => {
          prevented = true;
        },
      });
    expect(prevented).toBe(true);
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
