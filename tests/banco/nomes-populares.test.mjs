// Nome popular para exibição (lib/conteudo/nomes-populares.ts): parte da lista do CTFB que casou com a pesquisa,
// variante acentuada só quando a própria fonte a traz, inicial maiúscula. Nada é inventado: sem variante na fonte, a
// grafia fica como está (só a inicial muda).
import assert from "node:assert/strict";
import { test } from "node:test";
import { algumaParteComeca, capitalizar, comecaCom, nomeParaExibir, partesDoNome } from "../../lib/conteudo/nomes-populares.ts";

test("lista do CTFB num só campo: separa as partes", () => {
  assert.deepEqual(partesDoNome("Caxinguelê, serelepe, esquilo"), ["Caxinguelê", "serelepe", "esquilo"]);
  assert.deepEqual(partesDoNome("Dorme-dorme, Lobó, Traíra, Trairitinga"), ["Dorme-dorme", "Lobó", "Traíra", "Trairitinga"]);
  assert.deepEqual(partesDoNome("jatobá"), ["jatobá"]);
});

test("mostra a parte que casou com a pesquisa (sem acento, maiúscula ou hífen) ou, sem pesquisa, a primeira", () => {
  assert.equal(nomeParaExibir("Caxinguelê, serelepe, esquilo", { termo: "esquilo" }), "Esquilo");
  assert.equal(nomeParaExibir("Caxinguelê, serelepe, esquilo", { termo: "caxinguele" }), "Caxinguelê");
  assert.equal(nomeParaExibir("Caranha, Pacu, Pacu caranha", { termo: "pacu" }), "Pacu");
  assert.equal(nomeParaExibir("Caxinguelê, serelepe, esquilo"), "Caxinguelê");
  assert.equal(nomeParaExibir("Dorme-dorme, Lobó, Traíra, Trairitinga", { termo: "traira" }), "Traíra");
});

test("inicial maiúscula só na exibição; sem variante na fonte, nenhum acento é inventado", () => {
  assert.equal(nomeParaExibir("jatobá"), "Jatobá");
  assert.equal(nomeParaExibir("ipe-preto"), "Ipe-preto");
  assert.equal(capitalizar("onça-pintada"), "Onça-pintada");
  assert.equal(capitalizar(""), "");
});

test("variante acentuada só quando a MESMA espécie traz as duas grafias", () => {
  assert.equal(nomeParaExibir("ipe-roxo", { alternativas: ["ipe-roxo", "ipê-roxo", "pau-d'arco"] }), "Ipê-roxo");
  assert.equal(nomeParaExibir("ipe-roxo", { alternativas: ["ipe-roxo", "ipê-amarelo"] }), "Ipe-roxo");
});

test("a pesquisa achou o início de uma parte da lista (para não dizer que nenhum nome começa com o termo)", () => {
  assert.equal(algumaParteComeca("Caxinguelê, serelepe, esquilo", "esquilo"), true);
  assert.equal(algumaParteComeca("araracanga", "arara"), true);
  assert.equal(algumaParteComeca("fruta-de-tucano", "tucano"), false);
  assert.equal(comecaCom("fruta-de-tucano", "tucano"), true);
});
