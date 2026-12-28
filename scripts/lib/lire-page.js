// lire-page.js -- Lit la page publique d'un outil proposé, pour que sa description soit
// rédigée d'après son site et non devinée d'après son nom.
// L'adresse vient d'un inconnu : tout ce qui suit suppose qu'elle est hostile. Seul un nom de
// domaine public en https sur le port 443 est joint, l'adresse IP est contrôlée au moment de la
// connexion, chaque redirection repasse par les mêmes contrôles, taille et durée sont bornées.

const https = require("node:https");
const dns = require("node:dns");
const net = require("node:net");
const zlib = require("node:zlib");

const DELAI_MS = 10000;
const MAX_OCTETS = 1000000;
const MAX_TEXTE = 15000; // une API est souvent citée en bas de page
const MAX_REDIRECTIONS = 4;
const MIN_CONTENU = 40; // en dessous, la page ne dit rien d'exploitable

const NON_PUBLIQUES = new net.BlockList();
for (const [reseau, prefixe] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) NON_PUBLIQUES.addSubnet(reseau, prefixe, "ipv4");
for (const [reseau, prefixe] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]]) {
  NON_PUBLIQUES.addSubnet(reseau, prefixe, "ipv6");
}
// En IPv6, seul 2000::/3 est routé publiquement : le reste, dont ::ffff:0:0/96, est refusé.
const IPV6_PUBLIQUES = new net.BlockList();
IPV6_PUBLIQUES.addSubnet("2000::", 3, "ipv6");

function estIpPublique(ip) {
  const famille = net.isIP(ip);
  if (famille === 4) return !NON_PUBLIQUES.check(ip, "ipv4");
  if (famille === 6) return IPV6_PUBLIQUES.check(ip, "ipv6") && !NON_PUBLIQUES.check(ip, "ipv6");
  return false;
}

function verifierUrl(brut) {
  const url = new URL(String(brut));
  if (url.protocol === "http:" && !url.port) url.protocol = "https:";
  if (url.protocol !== "https:") throw new Error("adresse refusée : https seulement");
  if (url.port) throw new Error("adresse refusée : port 443 seulement");
  if (url.username || url.password) throw new Error("adresse refusée : identifiants dans l'adresse");
  const hote = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (net.isIP(hote)) throw new Error("adresse refusée : nom de domaine attendu");
  if (!hote.includes(".") || /\.(internal|local|localhost|lan|home|arpa)$/i.test(hote)) {
    throw new Error("adresse refusée : domaine interne");
  }
  return url;
}

// Le contrôle vit dans la résolution employée par la connexion elle-même : un domaine qui change
// de réponse entre un contrôle préalable et la connexion ne passe donc pas.
function creerLookup(resoudre = dns.lookup) {
  return (hote, options, rappel) => {
    resoudre(hote, { ...options, all: true }, (erreur, adresses) => {
      if (erreur) return rappel(erreur);
      if (!adresses.length || adresses.some((a) => !estIpPublique(a.address))) {
        return rappel(new Error("adresse refusée : le domaine pointe vers une adresse interne"));
      }
      if (options.all) return rappel(null, adresses);
      return rappel(null, adresses[0].address, adresses[0].family);
    });
  };
}

function telecharger(url, options = {}) {
  const { client = https, port = 443, lookup = creerLookup(), delaiMs = DELAI_MS, maxOctets = MAX_OCTETS } = options;
  return new Promise((resolve, reject) => {
    let requete;
    const finir = (action, valeur) => {
      clearTimeout(minuteur);
      action(valeur);
      requete.destroy();
    };
    const minuteur = setTimeout(() => finir(reject, new Error("délai de lecture dépassé")), delaiMs);
    requete = client.request({
      hostname: url.hostname, port, path: url.pathname + url.search, method: "GET", lookup, agent: false,
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; BaseIA/1.0; +https://ia.duale.fr)",
        accept: "text/html", "accept-language": "fr,en;q=0.8", "accept-encoding": "gzip, br",
      },
    }, (reponse) => {
      const { statusCode, headers } = reponse;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        return finir(resolve, { redirection: headers.location });
      }
      if (statusCode !== 200) return finir(reject, new Error(`le site a répondu ${statusCode}`));
      if (!/^(text\/html|application\/xhtml\+xml)/i.test(headers["content-type"] || "")) {
        return finir(reject, new Error("la page n'est pas du HTML"));
      }
      const encodage = (headers["content-encoding"] || "").toLowerCase();
      let flux = reponse;
      if (encodage === "gzip") flux = reponse.pipe(zlib.createGunzip());
      else if (encodage === "br") flux = reponse.pipe(zlib.createBrotliDecompress());
      const morceaux = [];
      let recus = 0;
      const rendre = () => finir(resolve, { html: Buffer.concat(morceaux).subarray(0, maxOctets).toString("utf8") });
      flux.on("data", (m) => {
        if (recus >= maxOctets) return;
        morceaux.push(m);
        recus += m.length;
        if (recus >= maxOctets) rendre();
      });
      flux.on("end", rendre);
      flux.on("error", (e) => finir(reject, e));
      return undefined;
    });
    requete.on("error", (e) => finir(reject, e));
    requete.end();
  });
}

const ENTITES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”",
  ndash: "–", mdash: "—", hellip: "…", euro: "€", copy: "©", laquo: "«", raquo: "»",
  eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â", ccedil: "ç", ocirc: "ô", ugrave: "ù", icirc: "î", Eacute: "É",
};
function decoder(texte) {
  return texte.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (tout, e) => {
    if (e[0] !== "#") return ENTITES[e] ?? tout;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : tout;
  });
}
const nettoyer = (texte) => decoder(texte).replace(/\s+/g, " ").trim();

const MUETTES = new Set(["script", "style", "noscript", "svg", "template", "iframe"]);

// Fin d'une balise meta, en respectant les guillemets : son contenu peut porter un « > ».
function finDeMeta(html, debut) {
  let guillemet = "";
  for (let i = debut; i < Math.min(html.length, debut + 3000); i += 1) {
    const c = html[i];
    if (guillemet) { if (c === guillemet) guillemet = ""; }
    else if (c === '"' || c === "'") guillemet = c;
    else if (c === ">") return i;
  }
  return html.indexOf(">", debut);
}

// Parcours linéaire, sans expression régulière sur la page entière : une page piégée ne peut
// pas bloquer le serveur, qui n'a qu'un fil d'exécution.
function extrairePage(html) {
  const bas = html.toLowerCase();
  const morceaux = [];
  const metas = {};
  let titre = "";
  let nbMetas = 0;
  let taille = 0;
  let i = 0;
  while (i < html.length && taille < MAX_TEXTE * 4) {
    const chevron = html.indexOf("<", i);
    const texte = html.slice(i, chevron === -1 ? html.length : chevron);
    if (texte.trim()) { morceaux.push(texte); taille += texte.length; }
    if (chevron === -1) break;
    if (html.startsWith("<!--", chevron)) {
      const fin = html.indexOf("-->", chevron + 4);
      if (fin === -1) break;
      i = fin + 3;
      continue;
    }
    const nom = (/^<([a-z][a-z0-9]*)/.exec(bas.slice(chevron, chevron + 20)) || [])[1] || "";
    const fin = nom === "meta" && nbMetas < 200 ? finDeMeta(html, chevron) : html.indexOf(">", chevron);
    if (fin === -1) break;
    i = fin + 1;
    if (nom === "meta" && nbMetas < 200) {
      nbMetas += 1;
      const attributs = {};
      for (const a of html.slice(chevron, fin).matchAll(/([a-z:-]{1,40})\s{0,5}=\s{0,5}("[^"]*"|'[^']*')/gi)) {
        attributs[a[1].toLowerCase()] = a[2].slice(1, -1);
      }
      const cle = (attributs.name || attributs.property || "").toLowerCase();
      if (cle && attributs.content && !metas[cle]) metas[cle] = nettoyer(attributs.content);
    } else if (nom === "title" || MUETTES.has(nom)) {
      const fermeture = bas.indexOf(`</${nom}`, i);
      if (fermeture === -1) break;
      if (nom === "title" && !titre) titre = nettoyer(html.slice(i, Math.min(fermeture, i + 1000)));
      const finFermeture = html.indexOf(">", fermeture);
      if (finFermeture === -1) break;
      i = finFermeture + 1;
    }
  }
  return {
    titre: titre.slice(0, 300),
    description: (metas.description || metas["og:description"] || "").slice(0, 600),
    texte: nettoyer(morceaux.join(" ")).slice(0, MAX_TEXTE),
  };
}

// Ne lève jamais : l'appelant décide quoi faire d'une page illisible.
async function lirePage(brut, options = {}) {
  const lire = options.telecharger || telecharger;
  const echeance = Date.now() + (options.delaiMs || DELAI_MS);
  try {
    let url = verifierUrl(brut);
    for (let n = 0; n <= MAX_REDIRECTIONS; n += 1) {
      const reste = echeance - Date.now();
      if (reste <= 0) throw new Error("délai de lecture dépassé");
      const reponse = await lire(url, { delaiMs: reste });
      if (!reponse.redirection) {
        const page = extrairePage(reponse.html);
        if ((page.titre + page.description + page.texte).length < MIN_CONTENU) {
          throw new Error("la page ne contient pas assez de texte lisible");
        }
        return { ok: true, urlFinale: url.href, ...page };
      }
      url = verifierUrl(new URL(reponse.redirection, url).href);
    }
    throw new Error("trop de redirections");
  } catch (erreur) {
    return { ok: false, raison: erreur.message };
  }
}

module.exports = { estIpPublique, verifierUrl, creerLookup, extrairePage, telecharger, lirePage };
