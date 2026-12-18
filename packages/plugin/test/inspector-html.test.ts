import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const HTML = readFileSync(
  join(__dirname, "..", "dev.h2k.vibetribe.sdPlugin", "ui", "vibetribe.html"),
  "utf8",
);

class FakeEl {
  hidden = false;
  textContent = "";
  value = "";
  checked = false;
  disabled = false;
  className = "";
  type = "";
  children: FakeEl[] = [];
  onclick: (() => void) | null = null;
  onchange: (() => void) | null = null;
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
    this.checked = /\bchecked\b/.test(attrs);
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
  /** all text under this element */
  text(): string {
    return [this.textContent, ...this.children.map((c) => c.text())].join(" ");
  }
}

type PluginMsg = {
  setup?: string;
  gitlab?: { type: string; token?: string; path?: string; id?: number };
};
type Settings = { preferPinned?: boolean; gitlab?: Record<string, unknown>; opencodeWeb?: string };

function page(action: string, actionInfoPayload: object = {}) {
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
    JSON.stringify({ action, payload: { settings: actionInfoPayload } }),
  );
  socket.onopen();
  const el = (id: string) => els.get(id) as FakeEl;
  const receive = (event: string, payload: unknown) =>
    socket.onmessage({ data: JSON.stringify({ event, payload }) });
  const toPlugin = () =>
    sent.filter((s) => s.event === "sendToPlugin").map((s) => s.payload as PluginMsg);
  const globalWrites = () =>
    sent.filter((s) => s.event === "setGlobalSettings").map((s) => s.payload as Settings);
  /** Stream Deck answering getGlobalSettings (or the plugin changing the settings) */
  const reply = (s: Settings) => receive("didReceiveGlobalSettings", { settings: s });
  return { el, receive, reply, sent, toPlugin, globalWrites };
}

const view = (over: object = {}) => ({
  enabled: true,
  origin: "https://gitlab.com",
  token: "ok",
  user: "h2k",
  tokenExpiresAt: Date.UTC(2027, 0, 15),
  projects: [{ id: 7, name: "h2k/demo", defaultBranch: "main", error: null }],
  message: null,
  error: null,
  ...over,
});

const settings = (gitlab: Record<string, unknown> | undefined): Settings => ({
  preferPinned: false,
  ...(gitlab ? { gitlab } : {}),
});

describe("property inspector GitLab section", () => {
  it("the GitLab section shows on every action", () => {
    for (const action of [
      "dev.h2k.vibetribe.slot",
      "dev.h2k.vibetribe.home",
      "dev.h2k.vibetribe.pipelines",
      "dev.h2k.vibetribe.other",
    ]) {
      const p = page(action);
      expect(p.el("gitlab").hidden).toBe(false);
      expect(p.el("glEnabled").hidden).toBe(false);
    }
  });

  it("asks the plugin once for the GitLab state on load", () => {
    const p = page("dev.h2k.vibetribe.slot");
    expect(p.toPlugin().filter((m) => m.gitlab)).toEqual([{ gitlab: { type: "refresh" } }]);
    expect(p.toPlugin()[0]).toEqual({ setup: "refresh" });
  });

  it("fields stay hidden while the switch is off", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("didReceiveGlobalSettings", { settings: settings({ enabled: false }) });
    p.receive("sendToPropertyInspector", { gitlab: view({ enabled: false }) });
    expect(p.el("glEnabled").checked).toBe(false);
    expect(p.el("glBody").hidden).toBe(true);
    p.receive("didReceiveGlobalSettings", { settings: settings({ enabled: true }) });
    p.receive("sendToPropertyInspector", { gitlab: view() });
    expect(p.el("glEnabled").checked).toBe(true);
    expect(p.el("glBody").hidden).toBe(false);
  });

  it("the switch writes only gitlab.enabled and keeps the other settings", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("didReceiveGlobalSettings", {
      settings: settings({ enabled: false, origin: "https://gitlab.com", projects: [7, 9] }),
    });
    p.el("glEnabled").checked = true;
    p.el("glEnabled").onchange?.();
    expect(p.el("glBody").hidden).toBe(false);
    expect(p.sent.at(-1)?.event).toBe("getGlobalSettings");
    expect(p.globalWrites()).toEqual([]);
    p.reply(settings({ enabled: false, origin: "https://gitlab.com", projects: [7, 9] }));
    expect(p.globalWrites()).toEqual([
      {
        preferPinned: false,
        gitlab: { enabled: true, origin: "https://gitlab.com", projects: [7, 9] },
      },
    ]);
  });

  it("a plugin-side change to the projects survives a later switch toggle", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.reply(settings({ enabled: false, origin: "https://gitlab.com", projects: [7] }));
    // the plugin added project 9; the page never saw it
    p.el("glEnabled").checked = true;
    p.el("glEnabled").onchange?.();
    p.reply(settings({ enabled: false, origin: "https://gitlab.com", projects: [7, 9] }));
    expect(p.globalWrites()).toEqual([
      {
        preferPinned: false,
        gitlab: { enabled: true, origin: "https://gitlab.com", projects: [7, 9] },
      },
    ]);
  });

  it("a switch change before the first settings arrive waits and keeps preferPinned", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.el("glEnabled").checked = true;
    p.el("glEnabled").onchange?.();
    expect(p.globalWrites()).toEqual([]);
    expect(p.el("glBody").hidden).toBe(false);
    p.reply({ preferPinned: false });
    expect(p.globalWrites()).toEqual([{ preferPinned: false, gitlab: { enabled: true } }]);
    expect(p.el("glEnabled").checked).toBe(true);
  });

  it("keeps one pending write; the last value of a field wins", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.reply(settings({ enabled: false, projects: [7] }));
    p.el("glEnabled").checked = true;
    p.el("glEnabled").onchange?.();
    p.el("glEnabled").checked = false;
    p.el("glEnabled").onchange?.();
    p.el("preferPinned").checked = true;
    p.el("preferPinned").onchange?.();
    p.reply(settings({ enabled: false, projects: [7] }));
    p.reply(settings({ enabled: false, projects: [7] }));
    p.reply(settings({ enabled: false, projects: [7] }));
    expect(p.globalWrites()).toEqual([
      { preferPinned: true, gitlab: { enabled: false, projects: [7] } },
    ]);
  });

  it("the preferPinned box keeps the GitLab settings", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("didReceiveGlobalSettings", {
      settings: settings({ enabled: true, origin: "https://gitlab.com", projects: [7] }),
    });
    p.el("preferPinned").checked = true;
    p.el("preferPinned").onchange?.();
    p.reply(settings({ enabled: true, origin: "https://gitlab.com", projects: [7] }));
    expect(p.globalWrites()).toEqual([
      {
        preferPinned: true,
        gitlab: { enabled: true, origin: "https://gitlab.com", projects: [7] },
      },
    ]);
  });

  it("shows the connection line, the expiry date and the projects", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", { gitlab: view() });
    expect(p.el("glState").textContent).toBe("Signed in as h2k. Token expires on 2027-01-15.");
    expect(p.el("glProjects").text()).toContain("h2k/demo");
    expect(p.el("glProjects").text()).toContain("main");
    expect(p.el("glOrigin").value).toBe("https://gitlab.com");
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "rejected" }) });
    expect(p.el("glState").textContent).toBe("GitLab rejected the token.");
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "not_saved" }) });
    expect(p.el("glState").textContent).toBe("Token not saved.");
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", user: null }) });
    expect(p.el("glState").textContent).toBe("No token saved.");
  });

  it("leaves out the brackets while the default branch is unknown", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", {
      gitlab: view({ projects: [{ id: 7, name: "h2k/demo", defaultBranch: "", error: null }] }),
    });
    expect(p.el("glProjects").text()).toContain("h2k/demo");
    expect(p.el("glProjects").text()).not.toContain("()");
  });

  it("shows the connection error, and nothing while there is none", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", { gitlab: view() });
    expect(p.el("glError").hidden).toBe(true);
    p.receive("sendToPropertyInspector", { gitlab: view({ error: "TLS error" }) });
    expect(p.el("glError").hidden).toBe(false);
    expect(p.el("glError").textContent).toBe("Connection: TLS error");
    p.receive("sendToPropertyInspector", { gitlab: view() });
    expect(p.el("glError").hidden).toBe(true);
  });

  it("a GitLab view does not touch the setup section", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", { gitlab: view() });
    expect(p.el("host").textContent).toBe("");
  });

  it("a setup view without the gitlab wrapper still updates the setup section", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", {
      host: "installed",
      wsl: null,
      wslState: null,
      busy: false,
      message: null,
    });
    expect(p.el("host").textContent).toBe("Set up on Windows.");
    expect(p.el("install").hidden).toBe(true);
    expect(p.el("remove").hidden).toBe(false);
    expect(p.el("glBody").hidden).toBe(true);
  });

  it('saving sends {gitlab:{type:"token"}} once and clears the field', () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", user: null }) });
    const field = p.el("glToken");
    expect(field.type).toBe("password");
    field.value = "glpat-fake-test-value";
    p.el("glSave").onclick?.();
    p.el("glSave").onclick?.();
    field.onkeydown?.({ key: "Enter" });
    const tokens = p.toPlugin().filter((m) => m.gitlab?.type === "token");
    expect(tokens).toEqual([{ gitlab: { type: "token", token: "glpat-fake-test-value" } }]);
    expect(field.value).toBe("");
  });

  it("never shows the token anywhere", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", { gitlab: view({ token: "none", user: null }) });
    p.el("glToken").value = "glpat-fake-test-value";
    p.el("glSave").onclick?.();
    p.receive("sendToPropertyInspector", { gitlab: view() });
    const shown = [...p.el("gitlab").all(), p.el("glBody")].map(
      (e) => `${e.textContent}${e.value}`,
    );
    expect(shown.join("|")).not.toContain("glpat");
  });

  it("removes the token", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", { gitlab: view() });
    p.el("glRemoveToken").onclick?.();
    expect(p.toPlugin().at(-1)).toEqual({ gitlab: { type: "remove-token" } });
  });

  it("Remove token stays visible and works while the switch is off", () => {
    const p = page("dev.h2k.vibetribe.home");
    p.reply(settings({ enabled: false }));
    p.receive("sendToPropertyInspector", { gitlab: view({ enabled: false }) });
    expect(p.el("glBody").hidden).toBe(true);
    expect(p.el("glRemoveToken").hidden).toBe(false);
    expect(p.el("glBody").all()).not.toContain(p.el("glRemoveToken"));
    p.el("glRemoveToken").onclick?.();
    expect(p.toPlugin().filter((m) => m.gitlab?.type === "remove-token")).toEqual([
      { gitlab: { type: "remove-token" } },
    ]);
  });

  it("adds and removes projects with messages, not settings", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("didReceiveGlobalSettings", {
      settings: settings({ enabled: true, origin: "https://gitlab.com", projects: [7] }),
    });
    p.receive("sendToPropertyInspector", { gitlab: view() });
    p.el("glProject").value = " h2k/other ";
    p.el("glAdd").onclick?.();
    expect(p.toPlugin().at(-1)).toEqual({ gitlab: { type: "add-project", path: "h2k/other" } });
    expect(p.el("glProject").value).toBe("");
    p.el("glProject").value = "   ";
    p.el("glAdd").onclick?.();
    expect(p.toPlugin().filter((m) => m.gitlab?.type === "add-project")).toHaveLength(1);
    const remove = p
      .el("glProjects")
      .all()
      .find((e) => e.tag === "button");
    remove?.onclick?.();
    expect(p.toPlugin().at(-1)).toEqual({ gitlab: { type: "remove-project", id: 7 } });
    expect(p.globalWrites()).toEqual([]);
  });

  describe("address", () => {
    const ready = () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("didReceiveGlobalSettings", {
        settings: settings({ enabled: true, origin: "https://gitlab.com", projects: [7] }),
      });
      p.receive("sendToPropertyInspector", { gitlab: view() });
      return p;
    };

    it("the address field refuses http", () => {
      const p = ready();
      p.el("glOrigin").value = "http://gitlab.example.com";
      p.el("glOrigin").onblur?.();
      expect(p.globalWrites()).toEqual([]);
      expect(p.el("glOriginError").hidden).toBe(false);
      p.el("glOrigin").value = "not a url";
      p.el("glOrigin").onkeydown?.({ key: "Enter" });
      expect(p.globalWrites()).toEqual([]);
    });

    it("writes only the origin, merged into the settings, on blur or Enter", () => {
      const p = ready();
      p.el("glOrigin").value = "https://gitlab.example.com/some/path?x=1";
      p.el("glOrigin").onblur?.();
      p.reply(settings({ enabled: true, origin: "https://gitlab.com", projects: [7] }));
      expect(p.globalWrites()).toEqual([
        {
          preferPinned: false,
          gitlab: { enabled: true, origin: "https://gitlab.example.com", projects: [7] },
        },
      ]);
      expect(p.el("glOriginError").hidden).toBe(true);
    });

    it("Enter writes too, and an unchanged address writes nothing", () => {
      const p = ready();
      p.el("glOrigin").value = "https://gitlab.example.com";
      p.el("glOrigin").onkeydown?.({ key: "Enter" });
      p.reply(settings({ enabled: true, origin: "https://gitlab.com", projects: [7] }));
      expect(p.globalWrites()).toHaveLength(1);
      p.el("glOrigin").onkeydown?.({ key: "a" });
      expect(p.globalWrites()).toHaveLength(1);
      p.receive("didReceiveGlobalSettings", {
        settings: settings({ enabled: true, origin: "https://gitlab.example.com", projects: [7] }),
      });
      p.el("glOrigin").value = "https://gitlab.example.com/";
      p.el("glOrigin").onblur?.();
      expect(p.globalWrites()).toHaveLength(1);
    });

    it("warns about the token before the address is written", () => {
      const p = ready();
      expect(p.el("glOriginNote").hidden).toBe(true);
      expect(HTML).toContain(">Changing the address removes the saved token</p>");
      p.el("glOrigin").value = "https://gitlab.example.com";
      p.el("glOrigin").oninput?.();
      expect(p.el("glOriginNote").hidden).toBe(false);
      expect(p.globalWrites()).toEqual([]);
      p.el("glOrigin").value = "https://gitlab.com";
      p.el("glOrigin").oninput?.();
      expect(p.el("glOriginNote").hidden).toBe(true);
    });
  });

  it("hides the hooks and GitLab sections when the platform has neither", () => {
    const p = page("dev.h2k.vibetribe.slot");
    expect(p.el("hooks").hidden).toBe(false);
    expect(p.el("gitlab").hidden).toBe(false);
    p.receive("sendToPropertyInspector", {
      platform: { platform: "mac", hooks: false, gitlab: false },
    });
    expect(p.el("hooks").hidden).toBe(true);
    expect(p.el("gitlab").hidden).toBe(true);
    // the platform message is not a setup view
    expect(p.el("host").textContent).toBe("");
  });

  it("keeps both sections when the platform has them", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", {
      platform: { platform: "windows", hooks: true, gitlab: true },
    });
    expect(p.el("hooks").hidden).toBe(false);
    expect(p.el("gitlab").hidden).toBe(false);
    expect(p.el("host").textContent).toBe("");
  });

  describe("the installed text names the platform", () => {
    const installed = {
      host: "installed",
      wsl: null,
      wslState: null,
      busy: false,
      message: null,
    };
    const mac = { platform: { platform: "mac", hooks: true, gitlab: false } };

    it("on a Mac, when the view comes first", () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("sendToPropertyInspector", installed);
      p.receive("sendToPropertyInspector", mac);
      expect(p.el("host").textContent).toBe("Set up on this Mac.");
    });

    it("on a Mac, when the platform comes first", () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("sendToPropertyInspector", mac);
      p.receive("sendToPropertyInspector", installed);
      expect(p.el("host").textContent).toBe("Set up on this Mac.");
    });

    it("Windows while no platform message has come", () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("sendToPropertyInspector", installed);
      expect(p.el("host").textContent).toBe("Set up on Windows.");
    });

    it("Windows on Windows", () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("sendToPropertyInspector", {
        platform: { platform: "windows", hooks: true, gitlab: true },
      });
      p.receive("sendToPropertyInspector", installed);
      expect(p.el("host").textContent).toBe("Set up on Windows.");
    });
  });

  it("loads no external resources", () => {
    expect(HTML).not.toMatch(/<(script|link|img|iframe)[^>]*\s(src|href)=/i);
    expect(HTML).not.toMatch(/url\(\s*["']?https?:/i);
  });
});

describe("property inspector opencode web address", () => {
  const loaded: Settings = {
    preferPinned: false,
    gitlab: { enabled: true, origin: "https://gitlab.com" },
    opencodeWeb: "http://localhost:4096",
  };
  const ready = (s: Settings = loaded) => {
    const p = page("dev.h2k.vibetribe.slot");
    p.reply(s);
    return p;
  };

  it("sits in the WSL section", () => {
    expect(HTML).toMatch(
      /<section id="wsl"[\s\S]*id="ocWeb"[\s\S]*<\/section>\s*<section id="gitlab"/,
    );
    expect(HTML).toMatch(
      /<strong class="sub">opencode in WSL<\/strong>\s*<p>[^<]+<\/p>\s*<label>Address <input type="text" id="ocWeb"/,
    );
    expect(HTML).toContain("Leave it empty and a press only marks the session seen.");
    expect(HTML).toMatch(/\.sub \{\s*display: block;\s*margin-top: 14px;/);
  });

  it("the opencode web address is saved as an origin", () => {
    const p = ready({ preferPinned: false, gitlab: loaded.gitlab });
    p.el("ocWeb").value = "http://localhost:4096/";
    p.el("ocWeb").onblur?.();
    p.reply({ preferPinned: false, gitlab: loaded.gitlab });
    expect(p.globalWrites().at(-1)).toEqual({
      preferPinned: false,
      gitlab: loaded.gitlab,
      opencodeWeb: "http://localhost:4096",
    });
    expect(p.el("ocWebError").hidden).toBe(true);
  });

  it("Enter saves too", () => {
    const p = ready({ preferPinned: false });
    p.el("ocWeb").value = "https://oc.example.com";
    p.el("ocWeb").onkeydown?.({ key: "Enter" });
    p.reply({ preferPinned: false });
    expect(p.globalWrites().at(-1)?.opencodeWeb).toBe("https://oc.example.com");
  });

  it("an empty field switches the web jump off", () => {
    const p = ready();
    p.el("ocWeb").value = "";
    p.el("ocWeb").onblur?.();
    p.reply(loaded);
    expect(p.globalWrites().at(-1)?.opencodeWeb).toBe("");
  });

  it("a path is refused and nothing is written", () => {
    const p = ready();
    p.el("ocWeb").value = "http://localhost:4096/x";
    p.el("ocWeb").onblur?.();
    expect(p.el("ocWebError").hidden).toBe(false);
    expect(p.globalWrites()).toEqual([]);
    p.el("ocWeb").value = "ftp://localhost";
    p.el("ocWeb").onblur?.();
    expect(p.globalWrites()).toEqual([]);
  });

  it("the saved address is shown", () => {
    const p = ready();
    expect(p.el("ocWeb").value).toBe("http://localhost:4096");
  });

  it("a settings reply does not overwrite typing", () => {
    const p = ready();
    p.el("ocWeb").value = "http://localhost:5";
    p.reply(loaded);
    expect(p.el("ocWeb").value).toBe("http://localhost:5");
  });

  it("an unchanged address writes nothing", () => {
    const p = ready();
    p.el("ocWeb").onblur?.();
    p.el("ocWeb").value = "http://localhost:4096/";
    p.el("ocWeb").onblur?.();
    expect(p.globalWrites()).toEqual([]);
  });

  it("a later reply without the setting clears the field it showed", () => {
    const p = ready();
    p.reply({ preferPinned: false });
    expect(p.el("ocWeb").value).toBe("");
  });
});
