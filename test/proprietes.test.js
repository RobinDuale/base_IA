const test = require("node:test");
const assert = require("node:assert/strict");
const { proprieteNotion } = require("../scripts/lib/utils");

test("un champ Notion est trouvé quelle que soit son apostrophe, droite ou courbe", () => {
  assert.equal(proprieteNotion({ "Cas d’usage": "courbe" }, "Cas d'usage"), "courbe");
  assert.equal(proprieteNotion({ "Rôle dans l'écosystème": "droite" }, "Rôle dans l'écosystème"), "droite");
  assert.equal(proprieteNotion({}, "Cas d'usage"), undefined);
});
