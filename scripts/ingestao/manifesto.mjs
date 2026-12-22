// Manifestos versionados de fontes (dados/referencias/*.json): baixa cada arquivo para dados/originais/
// (ignorado pelo Git) e confere tamanho e SHA-256. Divergência é erro: a fonte mudou ou o arquivo corrompeu,
// e a nova versão exige revisão e manifesto novo.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const RAIZ = join(import.meta.dirname, "..", "..");

export const sha256 = (dados) => createHash("sha256").update(dados).digest("hex");
export const caminhoLocal = (arquivo) => join(RAIZ, arquivo.caminho_local);

export async function lerManifesto(caminho) {
  return JSON.parse(await readFile(caminho, "utf8"));
}

// Download com limites de tempo e novas tentativas: servidores oficiais (IBGE, JBRJ) às vezes respondem devagar ou
// caem por instantes, sobretudo para quem acessa de fora do Brasil (como os servidores da integração contínua; do
// exterior, o IBGE entregou ~23 KB/s em 22/12/2026, o que dá ~7 min para o ZIP de 9,5 MB). Por isso o limite principal
// é de INATIVIDADE (nenhum byte por 60 s: conexão parada), e não de duração; a duração total tem um teto largo.
// Cada falha diz a causa (HTTP, tempo esgotado, rede) para o registro da execução.
export const TENTATIVAS = 3;
export const INATIVIDADE_MS = 60_000;
export const TEMPO_TOTAL_MS = 15 * 60_000;
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const causa = (e) => (e?.name === "TimeoutError" ? `tempo esgotado (${e.message})` : [e?.message, e?.cause?.code ?? e?.cause?.message].filter(Boolean).join(": "));
const tempoEsgotado = (motivo) => new DOMException(motivo, "TimeoutError");

async function baixarUmaVez(url, { buscar, inatividade, total }) {
  const parado = new AbortController();
  let relogio;
  const rearmar = () => {
    clearTimeout(relogio);
    relogio = setTimeout(() => parado.abort(tempoEsgotado(`nenhum dado por ${inatividade / 1000} s`)), inatividade);
  };
  const sinal = AbortSignal.any([parado.signal, AbortSignal.timeout(total)]);
  rearmar();
  try {
    const resposta = await buscar(url, { signal: sinal });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}${resposta.headers.get("content-type") ? ` (${resposta.headers.get("content-type")})` : ""}`);
    if (!resposta.body) throw new Error("resposta sem corpo");
    const partes = [];
    // O corpo é lido aos pedaços: cada pedaço recebido rearma o limite de inatividade. Se o sinal for abortado, a
    // leitura falha; se não, ele é conferido a cada pedaço (caso a implementação do fetch não o propague ao corpo).
    for await (const parte of resposta.body) {
      if (sinal.aborted) throw sinal.reason;
      partes.push(parte);
      rearmar();
    }
    if (sinal.aborted) throw sinal.reason;
    return Buffer.concat(partes);
  } finally {
    clearTimeout(relogio);
  }
}

export async function obter(url, { nome = url, tentativas = TENTATIVAS, inatividade = INATIVIDADE_MS, total = TEMPO_TOTAL_MS, espera = 5_000, buscar = fetch } = {}) {
  let ultima;
  for (let n = 1; n <= tentativas; n++) {
    const inicio = Date.now();
    try {
      const dados = await baixarUmaVez(url, { buscar, inatividade, total });
      console.error(`${nome}: ${dados.byteLength} bytes em ${((Date.now() - inicio) / 1000).toFixed(1)} s (tentativa ${n}/${tentativas})`);
      return dados;
    } catch (e) {
      ultima = `${causa(e)} após ${((Date.now() - inicio) / 1000).toFixed(1)} s`;
      console.error(`${nome}: tentativa ${n}/${tentativas} falhou — ${ultima}`);
      if (n < tentativas) await dormir(espera * 3 ** (n - 1));
    }
  }
  throw new Error(`${nome}: não foi possível baixar ${url} em ${tentativas} tentativas (última: ${ultima})`);
}

// Tamanho e SHA-256 iguais aos do manifesto; senão, o motivo.
export function conferir(arquivo, dados) {
  if (dados.byteLength !== arquivo.tamanho_bytes) return `tamanho ${dados.byteLength} bytes difere do manifesto (${arquivo.tamanho_bytes})`;
  const hash = sha256(dados);
  return hash === arquivo.sha256 ? null : `SHA-256 ${hash} difere do manifesto (${arquivo.sha256})`;
}

// Fonte oficial primeiro; se ela não responder (conexão, tempo esgotado, HTTP de erro) e o manifesto registrar um
// espelho (cópia idêntica, ex.: GitHub Release do projeto), tenta o espelho. Um download da fonte oficial que chega
// mas não confere NÃO cai no espelho: é sinal de que a fonte mudou e precisa de revisão.
async function obterComEspelho(arquivo, buscar, espera) {
  try {
    return { dados: await obter(arquivo.url, { nome: arquivo.nome, buscar, espera }), origem: "fonte oficial" };
  } catch (falhaOficial) {
    if (!arquivo.espelho?.url) throw falhaOficial;
    console.error(`${arquivo.nome}: fonte oficial indisponível; tentando o espelho registrado no manifesto (${arquivo.espelho.url})`);
    try {
      return { dados: await obter(arquivo.espelho.url, { nome: `${arquivo.nome} (espelho)`, buscar, espera }), origem: "espelho" };
    } catch (falhaEspelho) {
      throw new Error(`${falhaOficial.message}; espelho: ${falhaEspelho.message}`);
    }
  }
}

// Só um arquivo conferido vai para o disco (gravado num temporário e renomeado: nunca fica um arquivo pela metade),
// venha da fonte oficial ou do espelho. Um arquivo local que não confere (cache ou cópia corrompida) é baixado de novo
// uma vez; se o novo também não conferir, é erro: a fonte mudou, e a nova versão exige revisão e manifesto novo.
export async function baixarArquivos(manifesto, { forcar = false, buscar, espera, destinoDe = caminhoLocal } = {}) {
  for (const arquivo of manifesto.arquivos) {
    const destino = destinoDe(arquivo);
    const local = forcar ? null : await readFile(destino).catch(() => null);
    if (local) {
      const problema = conferir(arquivo, local);
      if (!problema) {
        console.error(`${arquivo.nome}: já presente e conferido (${local.byteLength} bytes)`);
        continue;
      }
      console.error(`${arquivo.nome}: o arquivo local não confere (${problema}); baixando de novo`);
    }
    const { dados, origem } = await obterComEspelho(arquivo, buscar, espera);
    const problema = conferir(arquivo, dados);
    if (problema) throw new Error(`${arquivo.nome} (${origem}): ${problema}. A fonte mudou ou o download veio corrompido; nada foi gravado.`);
    await mkdir(dirname(destino), { recursive: true });
    await writeFile(`${destino}.parcial`, dados);
    await rename(`${destino}.parcial`, destino);
    console.error(`${arquivo.nome}: conferido (tamanho e SHA-256 do manifesto) e gravado; origem: ${origem}`);
  }
  return manifesto;
}

export async function lerArquivo(arquivo) {
  return readFile(caminhoLocal(arquivo));
}
