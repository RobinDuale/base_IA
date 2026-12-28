const test = require("node:test");
const assert = require("node:assert/strict");
const { genererPageAccueil } = require("../scripts/lib/accueil");

test("le formulaire invite à proposer un outil no-code ou IA avant la saisie du nom", () => {
  const html = genererPageAccueil([], []);
  const etape1 = html.slice(html.indexOf('id="prop-step1"'), html.indexOf('id="prop-nom"'));
  assert.match(etape1, /créer, automatiser ou déployer des projets no-code ou IA/);
  assert.match(etape1, /privilégie les outils à usage professionnel/);
});
