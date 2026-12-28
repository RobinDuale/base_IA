const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");

test("/internal/lire-page exige le jeton et rend la raison d'un refus", async () => {
  const port = 3900 + Math.floor(Math.random() * 90);
  const p = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."), stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, PORT: port, INVALIDATE_TOKEN: "jeton-de-test", NOTION_API_KEY: "cle-de-test" },
  });
  try {
    await new Promise((r, x) => { p.stdout.once("data", r); p.once("exit", () => x(new Error("serveur arrêté"))); });
    const appel = (entetes) => fetch(`http://127.0.0.1:${port}/internal/lire-page`, {
      method: "POST", headers: { "content-type": "application/json", ...entetes }, body: JSON.stringify({ url: "https://127.0.0.1/" }),
    });
    assert.equal((await appel({})).status, 401);
    assert.equal((await appel({ "x-invalidate-token": "faux" })).status, 401);
    const r = await appel({ "x-invalidate-token": "jeton-de-test" });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, false);
  } finally { p.kill(); }
});
