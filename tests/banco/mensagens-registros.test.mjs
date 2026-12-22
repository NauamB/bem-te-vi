// Textos de ausência de registros (lib/conteudo/mensagens-registros.ts), com as situações REAIS conferidas em
// 14/12/2026 na base publicada (diagnóstico pós-publicação). Sem banco: só a regra dos textos.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AUSENCIA_NAO_E_AUSENCIA, COBERTURA_FAUNA, RESTRICAO_COM_REGISTROS, RESTRICAO_SEM_REGISTROS, SEM_REGISTROS, textoSemRegistros,
} from "../../lib/conteudo/mensagens-registros.ts";

describe("mensagens de ausência de registros", () => {
  test("Panthera onca (fauna, sensível, 0 registros): restrição no condicional, cobertura da fauna e ressalva da ausência", () => {
    const t = textoSemRegistros({ grupo: "fauna", sensivel: true });
    assert.equal(t, `${RESTRICAO_SEM_REGISTROS} ${COBERTURA_FAUNA.texto} ${AUSENCIA_NAO_E_AUSENCIA}`);
    assert.match(t, /Caso existam registros aprovados, eles serão apresentados somente por município\. Atualmente, não há registros/);
    // Nada sugere registros existentes e ocultos, e a ausência não é dita duas vezes.
    assert.doesNotMatch(t, /aparecem só por município/);
    assert.ok(!t.includes(SEM_REGISTROS));
  });

  test("fauna não sensível sem registros: frase de ausência com a cobertura da fauna", () => {
    assert.equal(textoSemRegistros({ grupo: "fauna", sensivel: false }), `${SEM_REGISTROS} ${COBERTURA_FAUNA.texto} ${AUSENCIA_NAO_E_AUSENCIA}`);
  });

  test("flora e fungos sem registros: a cobertura da fauna não é generalizada", () => {
    for (const grupo of ["flora", "fungos", null]) {
      const t = textoSemRegistros({ grupo, sensivel: false });
      assert.equal(t, `${SEM_REGISTROS} ${AUSENCIA_NAO_E_AUSENCIA}`, String(grupo));
      assert.ok(!t.includes(COBERTURA_FAUNA.texto));
    }
    assert.ok(!textoSemRegistros({ grupo: "flora", sensivel: true }).includes(COBERTURA_FAUNA.texto));
  });

  test("a cobertura da fauna tem procedência registrada (download do GBIF com DOI) e data de conferência", () => {
    assert.match(COBERTURA_FAUNA.procedencia, /GBIF/);
    assert.match(COBERTURA_FAUNA.procedencia, /10\.15468\/dl\.msfnuh/);
    assert.match(COBERTURA_FAUNA.procedencia, /PRESERVED_SPECIMEN/);
    assert.equal(COBERTURA_FAUNA.verificadoEm, "14/12/2026");
  });

  test("Paratrygon aiereba e Astyanax bimaculatus (com registros) não usam os textos de ausência", () => {
    // Com registros, a interface usa o texto de visualização limitada (sensível) ou nenhum aviso (não sensível).
    assert.match(RESTRICAO_COM_REGISTROS, /^aparecem só por município/);
    assert.ok(!RESTRICAO_COM_REGISTROS.includes("Caso existam"));
  });
});
