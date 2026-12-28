const test = require("node:test");
const assert = require("node:assert/strict");
const { genererPageDetail } = require("../scripts/lib/detail");

test("une fiche affiche le texte de gratuité sans l'étiqueter Freemium", () => {
  const champs = { nom: "Exemple", type: "Outil", categorie: "Productivité", niveau: "Débutant", description: "Un outil.", gratuite: "Logiciel entièrement gratuit." };
  const item = { id: "1", slug: "exemple", dateCreation: "2026-01-01T00:00:00Z", dateModification: "2026-01-01T00:00:00Z", ...champs, brut: champs };
  const html = genererPageDetail(item, [item], "outils");
  assert.match(html, /Logiciel entièrement gratuit/);
  assert.doesNotMatch(html, /Freemium/);
});
