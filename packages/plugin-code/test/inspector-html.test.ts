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

type PluginMsg = { setup?: string };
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

describe("property inspector without GitLab", () => {
  it("the inspector page has no GitLab section", () => {
    expect(HTML).not.toMatch(/gitlab|pipeline/i);
  });

  it("a gitlab part in the global settings is left alone", () => {
    const old = { enabled: true, origin: "https://gitlab.example.com", projects: [7] };
    const p = page("dev.h2k.vibetribe.slot");
    p.reply({ preferPinned: false, gitlab: old });
    p.el("preferPinned").checked = true;
    p.el("preferPinned").onchange?.();
    p.reply({ preferPinned: false, gitlab: old });
    expect(p.globalWrites()).toEqual([{ preferPinned: true, gitlab: old }]);
    expect(p.toPlugin()).toEqual([{ setup: "refresh" }]);
  });
});

describe("property inspector settings writes", () => {
  it("a change before the first settings arrive waits for them", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.el("preferPinned").checked = false;
    p.el("preferPinned").onchange?.();
    expect(p.globalWrites()).toEqual([]);
    p.reply({ preferPinned: true, opencodeWeb: "http://localhost:4096" });
    expect(p.globalWrites()).toEqual([
      { preferPinned: false, opencodeWeb: "http://localhost:4096" },
    ]);
  });

  it("keeps one pending write; the last value of a field wins", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.reply({ preferPinned: false });
    p.el("preferPinned").checked = true;
    p.el("preferPinned").onchange?.();
    p.el("preferPinned").checked = false;
    p.el("preferPinned").onchange?.();
    p.el("ocWeb").value = "http://localhost:5";
    p.el("ocWeb").onblur?.();
    expect(p.sent.at(-1)?.event).toBe("getGlobalSettings");
    p.reply({ preferPinned: true });
    p.reply({ preferPinned: true });
    expect(p.globalWrites()).toEqual([{ preferPinned: false, opencodeWeb: "http://localhost:5" }]);
  });
});

type Tools = { claude: string; opencode: string | null };
const view = (o: {
  host?: string;
  hostTools?: Tools;
  wsl?: string | null;
  wslState?: string | null;
  wslTools?: Tools | null;
}) => ({
  host: "installed",
  hostTools: { claude: "installed", opencode: null },
  wsl: null,
  wslState: null,
  wslTools: null,
  busy: false,
  message: null,
  ...o,
});

describe("property inspector setup section", () => {
  it("shows one line per tool with the shared buttons", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive(
      "sendToPropertyInspector",
      view({ hostTools: { claude: "installed", opencode: "installed" } }),
    );
    expect(p.el("hostName").textContent).toBe("Windows");
    expect(p.el("hostClaude").textContent).toBe("Set up");
    expect(p.el("hostOpencode").textContent).toBe("Set up");
    expect(p.el("hostHint").hidden).toBe(true);
    expect(p.el("install").hidden).toBe(true);
    expect(p.el("remove").hidden).toBe(false);
  });

  it("names opencode not found, and a lagging opencode plugin as an update", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", view({}));
    expect(p.el("hostOpencode").textContent).toBe("Not found");
    p.receive(
      "sendToPropertyInspector",
      view({ host: "outdated", hostTools: { claude: "installed", opencode: "missing" } }),
    );
    expect(p.el("hostClaude").textContent).toBe("Set up");
    expect(p.el("hostOpencode").textContent).toBe("Not set up");
    expect(p.el("install").hidden).toBe(false);
    expect(p.el("install").textContent).toBe("Update");
    expect(p.el("hostHint").hidden).toBe(false);
    expect(p.el("hostHint").textContent).toBe(
      "Setup may copy Stream Deck's Node.js again (about 90 MB).",
    );
  });

  it("explains what setup does while nothing is set up", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive(
      "sendToPropertyInspector",
      view({ host: "missing", hostTools: { claude: "missing", opencode: "missing" } }),
    );
    expect(p.el("hostClaude").textContent).toBe("Not set up");
    expect(p.el("install").textContent).toBe("Set up");
    expect(p.el("remove").hidden).toBe(true);
    expect(p.el("hostHint").textContent).toContain(
      "If opencode is installed, it gets a VibeTribe plugin too.",
    );
  });

  it("shows WSL per tool, and says when its state is not known", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", view({ wsl: "Ubuntu" }));
    expect(p.el("wsl").hidden).toBe(false);
    expect(p.el("wslName").textContent).toBe("WSL (Ubuntu)");
    expect(p.el("wslClaude").textContent).toBe("Not known");
    expect(p.el("wslOpencode").textContent).toBe("Not known");
    expect(p.el("wslUnknown").hidden).toBe(false);
    p.receive(
      "sendToPropertyInspector",
      view({
        wsl: "Ubuntu",
        wslState: "outdated",
        wslTools: { claude: "installed", opencode: "outdated" },
      }),
    );
    expect(p.el("wslClaude").textContent).toBe("Set up");
    expect(p.el("wslOpencode").textContent).toBe("Needs an update");
    expect(p.el("wslUnknown").hidden).toBe(true);
    expect(p.el("installWsl").textContent).toBe("Update in WSL");
  });

  it("names opencode not found in WSL", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive(
      "sendToPropertyInspector",
      view({
        wsl: "Ubuntu",
        wslState: "installed",
        wslTools: { claude: "installed", opencode: null },
      }),
    );
    expect(p.el("wslOpencode").textContent).toBe("Not found");
    expect(p.el("installWsl").hidden).toBe(true);
  });

  it("a view without tool states keeps the page working", () => {
    const p = page("dev.h2k.vibetribe.slot");
    const { hostTools: _gone, ...old } = view({ host: "outdated" });
    p.receive("sendToPropertyInspector", old);
    expect(p.el("install").textContent).toBe("Update");
    expect(p.el("hostClaude").textContent).toBe("Not known");
  });

  it("shows the opencode address only with WSL", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", view({}));
    expect(p.el("ocWebSection").hidden).toBe(true);
    p.receive("sendToPropertyInspector", view({ wsl: "Ubuntu" }));
    expect(p.el("ocWebSection").hidden).toBe(false);
  });

  it("hides the setup section when the platform has none", () => {
    const p = page("dev.h2k.vibetribe.slot");
    expect(p.el("hooks").hidden).toBe(false);
    p.receive("sendToPropertyInspector", { platform: { platform: "mac", hooks: false } });
    expect(p.el("hooks").hidden).toBe(true);
    // the platform message is not a setup view
    expect(p.el("hostClaude").textContent).toBe("");
  });

  it("keeps the setup section when the platform has it", () => {
    const p = page("dev.h2k.vibetribe.slot");
    p.receive("sendToPropertyInspector", { platform: { platform: "windows", hooks: true } });
    expect(p.el("hooks").hidden).toBe(false);
    expect(p.el("hostClaude").textContent).toBe("");
  });

  describe("the host is named after the platform", () => {
    const mac = { platform: { platform: "mac", hooks: true } };

    it("on a Mac, when the view comes first", () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("sendToPropertyInspector", view({}));
      p.receive("sendToPropertyInspector", mac);
      expect(p.el("hostName").textContent).toBe("This Mac");
    });

    it("on a Mac, when the platform comes first", () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("sendToPropertyInspector", mac);
      p.receive("sendToPropertyInspector", view({}));
      expect(p.el("hostName").textContent).toBe("This Mac");
    });

    it("Windows on Windows", () => {
      const p = page("dev.h2k.vibetribe.slot");
      p.receive("sendToPropertyInspector", {
        platform: { platform: "windows", hooks: true },
      });
      p.receive("sendToPropertyInspector", view({}));
      expect(p.el("hostName").textContent).toBe("Windows");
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

  it("has its own section, named as a setting and not a setup step", () => {
    expect(HTML).toMatch(
      /<section id="ocWebSection" hidden>\s*<strong>opencode web address \(WSL\)<\/strong>\s*<p>[^<]+<\/p>\s*<label>Address <input type="text" id="ocWeb"/,
    );
    expect(HTML).toContain("Leave it empty and a press only marks the session seen.");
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
