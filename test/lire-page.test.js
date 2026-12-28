const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const zlib = require("node:zlib");
const {
  estIpPublique, verifierUrl, creerLookup, extrairePage, telecharger, lirePage,
} = require("../scripts/lib/lire-page");

test("les adresses internes, locales et réservées sont refusées", () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "172.18.0.2", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fd00::1",
    "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "pas-une-ip"]) {
    assert.equal(estIpPublique(ip), false, ip);
  }
});

test("les adresses publiques sont acceptées", () => {
  for (const ip of ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"]) assert.equal(estIpPublique(ip), true, ip);
});

test("seule une adresse https sur le port 443 avec un nom de domaine passe", () => {
  assert.equal(verifierUrl("https://exemple.com/fr").href, "https://exemple.com/fr");
  assert.equal(verifierUrl("http://exemple.com/").href, "https://exemple.com/");
  for (const u of ["", "pas une url", "ftp://exemple.com", "file:///etc/passwd", "javascript:alert(1)",
    "https://exemple.com:8443/", "http://exemple.com:8080/", "https://127.0.0.1/", "https://2130706433/",
    "https://[::1]/", "https://localhost/", "https://base-ia/", "https://postgres.internal/",
    "https://user:mdp@exemple.com/"]) {
    assert.throws(() => verifierUrl(u), undefined, u);
  }
});

const resoudreVers = (...ips) => (h, o, cb) => cb(null, ips.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));

test("un domaine public qui pointe vers une adresse interne est refusé à la connexion", async () => {
  const lookup = creerLookup(resoudreVers("93.184.216.34", "10.0.0.5"));
  const erreur = await new Promise((r) => lookup("piege.exemple", {}, (e) => r(e)));
  assert.match(erreur.message, /interne/);
});

test("la connexion emploie l'adresse contrôlée, dans les deux formes attendues par Node", async () => {
  const lookup = creerLookup(resoudreVers("93.184.216.34"));
  assert.deepEqual(await new Promise((r) => lookup("a.fr", {}, (e, a, f) => r([e, a, f]))), [null, "93.184.216.34", 4]);
  assert.deepEqual(await new Promise((r) => lookup("a.fr", { all: true }, (e, l) => r(l))), [{ address: "93.184.216.34", family: 4 }]);
});

test("titre, description et texte sont extraits sans scripts ni styles", () => {
  const p = extrairePage(`<html><head><title>Zipline &amp; CI</title>
    <meta content='SFO > JFK, l&#39;outil' name="description"><style>.a{color:red}</style>
    <SCRIPT>if (a < b) { var secret = "non"; }</SCRIPT></head>
    <body><h1>Un&nbsp;titre</h1><p>caf&eacute; &#x2014; ok</p><!-- caché --><svg><text>dessin</text></svg></body></html>`);
  assert.equal(p.titre, "Zipline & CI");
  assert.equal(p.description, "SFO > JFK, l'outil");
  assert.match(p.texte, /Un titre café — ok/);
  assert.doesNotMatch(p.texte, /secret|color|caché|dessin/);
});

test("og:description sert de secours quand la description manque", () => {
  assert.equal(extrairePage('<meta property="og:description" content="Secours">').description, "Secours");
});

test("le texte est coupé à 15000 caractères", () => {
  assert.equal(extrairePage("<p>" + "a".repeat(20000)).texte.length, 15000);
});

test("une page piégée d'un méga se traite en moins d'une seconde", () => {
  for (const motif of ["<script", '<meta "', "<!--", "<a", "&#", "<title>"]) {
    const debut = process.hrtime.bigint();
    extrairePage(motif.repeat(Math.ceil(1e6 / motif.length)));
    const ms = Number(process.hrtime.bigint() - debut) / 1e6;
    assert.ok(ms < 1000, `${motif} : ${ms} ms`);
  }
});

async function avecServeur(gestion, corps) {
  const s = http.createServer(gestion);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const options = { client: http, port: s.address().port, lookup: (h, o, cb) => (o.all ? cb(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4)) };
  try { return await corps(options); } finally { s.closeAllConnections(); s.close(); }
}
const URL_TEST = new URL("https://exemple.com/");

test("une réponse compressée est lue", () => avecServeur((q, r) => {
  r.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-encoding": "gzip" });
  r.end(zlib.gzipSync("<title>Été</title>"));
}, async (o) => assert.equal((await telecharger(URL_TEST, o)).html, "<title>Été</title>")));

test("une réponse trop longue est coupée au plafond, même compressée", () => avecServeur((q, r) => {
  r.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
  r.end(zlib.gzipSync("a".repeat(5e6)));
}, async (o) => assert.equal((await telecharger(URL_TEST, { ...o, maxOctets: 1000 })).html.length, 1000)));

test("un contenu autre que HTML est refusé", () => avecServeur((q, r) => {
  r.writeHead(200, { "content-type": "application/pdf" }); r.end("x");
}, (o) => assert.rejects(telecharger(URL_TEST, o), /HTML/)));

test("une réponse en erreur est refusée", () => avecServeur((q, r) => {
  r.writeHead(503, { "content-type": "text/html" }); r.end("<title>Panne</title>");
}, (o) => assert.rejects(telecharger(URL_TEST, o), /503/)));

test("un site qui ne finit jamais de répondre est abandonné au délai", () => avecServeur((q, r) => {
  r.writeHead(200, { "content-type": "text/html" });
  const t = setInterval(() => r.write("a"), 20); r.on("close", () => clearInterval(t));
}, (o) => assert.rejects(telecharger(URL_TEST, { ...o, delaiMs: 200 }), /délai/)));

const PAGE = "<title>Outil Exemple, le titre</title><p>Une page assez longue pour décrire un outil réel.</p>";

test("une redirection est suivie, et sa cible est contrôlée comme l'adresse de départ", async () => {
  const vus = [];
  const ok = await lirePage("https://a.fr/", { telecharger: async (u) => { vus.push(u.href); return vus.length === 1 ? { redirection: "/fr" } : { html: PAGE }; } });
  assert.equal(ok.ok, true);
  assert.equal(ok.urlFinale, "https://a.fr/fr");
  const interne = await lirePage("https://a.fr/", { telecharger: async () => ({ redirection: "https://127.0.0.1/" }) });
  assert.equal(interne.ok, false);
});

test("une boucle de redirections s'arrête", async () => {
  let n = 0;
  const r = await lirePage("https://a.fr/", { telecharger: async () => { n += 1; return { redirection: "/x" }; } });
  assert.equal(r.ok, false);
  assert.ok(n <= 6);
});

test("une page presque vide ou illisible rend ok à false avec sa raison, sans lever d'erreur", async () => {
  assert.equal((await lirePage("https://a.fr/", { telecharger: async () => ({ html: "<title>App</title>" }) })).ok, false);
  const r = await lirePage("https://a.fr/", { telecharger: async () => { throw new Error("coupure"); } });
  assert.deepEqual([r.ok, r.raison], [false, "coupure"]);
});

test("le délai borne la lecture entière, redirections comprises", async () => {
  let n = 0;
  const r = await lirePage("https://a.fr/", {
    delaiMs: 100,
    telecharger: async () => { n += 1; await new Promise((f) => setTimeout(f, 60)); return { redirection: "/x" }; },
  });
  assert.match(r.raison, /délai/);
  assert.equal(n, 2);
});
