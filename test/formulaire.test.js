const test = require("node:test");
const assert = require("node:assert/strict");
const { genererPageAccueil } = require("../scripts/lib/accueil");

test("le formulaire annonce le critère du site avant la saisie du nom", () => {
  const html = genererPageAccueil([], []);
  const etape1 = html.slice(html.indexOf('id="prop-step1"'), html.indexOf('id="prop-nom"'));
  assert.match(etape1, /construire, automatiser ou déployer une activité no-code ou IA/);
  assert.match(etape1, /jeux, les gadgets et les services commerciaux/);
});
