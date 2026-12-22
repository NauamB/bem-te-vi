// Nome científico com autoria sem duplicação (lib/conteudo/autoria.ts). Exemplos REAIS da base (14/12/2026):
// CTFB e Flora e Funga do Brasil gravam a autoria dentro do nome; o GBIF grava só o nome canônico.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { autoriaQueFalta, nomeComAutoria } from "../../lib/conteudo/autoria.ts";

describe("nome científico com autoria", () => {
  test("CTFB: a autoria já está no nome e não se repete (Panthera onca)", () => {
    assert.equal(nomeComAutoria("Panthera onca (Linnaeus, 1758)", "(Linnaeus, 1758)"), "Panthera onca (Linnaeus, 1758)");
    assert.equal(autoriaQueFalta("Panthera onca (Linnaeus, 1758)", "(Linnaeus, 1758)"), "");
  });
  test("Flora e Funga do Brasil: idem, inclusive autoria com parênteses e espaços extras", () => {
    assert.equal(nomeComAutoria("Eriocaulon ibeji E.C.O.Chagas", "E.C.O.Chagas"), "Eriocaulon ibeji E.C.O.Chagas");
    assert.equal(nomeComAutoria("Parapolystichum  (Keyserl.) Ching", " (Keyserl.) Ching "), "Parapolystichum (Keyserl.) Ching");
  });
  test("GBIF: nome canônico recebe a autoria uma vez", () => {
    assert.equal(nomeComAutoria("Astyanax bimaculatus", "(Linnaeus, 1758)"), "Astyanax bimaculatus (Linnaeus, 1758)");
    assert.equal(autoriaQueFalta("Astyanax bimaculatus", "(Linnaeus, 1758)"), "(Linnaeus, 1758)");
  });
  test("sem autoria: só o nome", () => {
    assert.equal(nomeComAutoria("Sinteticus communis", null), "Sinteticus communis");
    assert.equal(nomeComAutoria("Sinteticus communis", "  "), "Sinteticus communis");
  });
});
