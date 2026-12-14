// Diagnóstico da conexão com o Supabase, por camadas, SOMENTE LEITURA.
//
//   node --use-system-ca scripts/auditoria/diagnostico-conexao.mjs             rede, TLS e HTTPS (sem autenticar)
//   node --use-system-ca scripts/auditoria/diagnostico-conexao.mjs --consulta  e também uma consulta de leitura por credencial
//
// Para cada string de conexão do .env.local (SUPABASE_DB_URL, BANCO_LEITURA_URL), testa em ordem e para na primeira
// camada que falhar: 1. DNS; 2. TCP; 3. pedido de SSL do protocolo do PostgreSQL (SSLRequest); 4. handshake TLS
// validado pela raiz do Supabase (prod-ca-2021.crt), registrando o emissor apresentado, para distinguir interceptação
// por proxy da rede; 5. (--consulta) autenticação e "select" dentro de BEGIN READ ONLY. Também testa o HTTPS do
// projeto (NEXT_PUBLIC_SUPABASE_URL), para separar "rede bloqueia o PostgreSQL" de "projeto fora do ar".
// Nada é escrito no banco. Nenhuma senha, usuário ou string de conexão é impressa; o host aparece mascarado.
import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { connect as conectarTcp } from "node:net";
import { join } from "node:path";
import { connect as conectarTls } from "node:tls";
import postgres from "postgres";
import { RAIZ } from "../banco/local.mjs";
import { certificadoSupabase } from "../banco/remoto.mjs";

const PRAZO = 10_000;
const mascarar = (host) => host.replace(/^([a-z0-9]{4})[a-z0-9]{8,}/i, "$1…").replace(/(postgres\.)([a-z0-9]{4})[a-z0-9]+/i, "$1$2…");
const tempo = (inicio) => `${Date.now() - inicio} ms`;
const erroLimpo = (e) => `${e?.code ? `${e.code}: ` : ""}${String(e?.message ?? e).replace(/postgres(ql)?:\/\/\S+/g, "[conexão omitida]")}`;

function tcp(host, porta) {
  return new Promise((resolve, reject) => {
    const s = conectarTcp({ host, port: porta, timeout: PRAZO });
    s.once("connect", () => resolve(s));
    s.once("timeout", () => s.destroy(Object.assign(new Error("sem resposta no prazo"), { code: "ETIMEDOUT" })));
    s.once("error", reject);
  });
}

// SSLRequest (protocolo do PostgreSQL): 8 bytes; o servidor responde 'S' (aceita TLS) ou 'N'.
function pedirSsl(socket) {
  return new Promise((resolve, reject) => {
    const pedido = Buffer.alloc(8);
    pedido.writeInt32BE(8, 0);
    pedido.writeInt32BE(80877103, 4);
    socket.setTimeout(PRAZO, () => socket.destroy(Object.assign(new Error("sem resposta ao SSLRequest"), { code: "ETIMEDOUT" })));
    socket.once("data", (d) => resolve(String.fromCharCode(d[0])));
    socket.once("error", reject);
    socket.once("close", () => reject(Object.assign(new Error("conexão fechada antes da resposta ao SSLRequest"), { code: "ECONNRESET" })));
    socket.write(pedido);
  });
}

// Handshake sem validar primeiro (para ver quem apresenta o certificado) e, em seguida, a validação pela raiz do Supabase.
function tls(socket, host, ca) {
  return new Promise((resolve, reject) => {
    const t = conectarTls({ socket, servername: host, ca, rejectUnauthorized: false, timeout: PRAZO });
    t.once("secureConnect", () => {
      const cert = t.getPeerCertificate(true);
      let raiz = cert;
      while (raiz?.issuerCertificate && raiz.issuerCertificate !== raiz) raiz = raiz.issuerCertificate;
      resolve({ protocolo: t.getProtocol(), validado_pela_raiz_supabase: t.authorized, erro_validacao: t.authorizationError ?? null,
        emissor: cert?.issuer?.O ?? cert?.issuer?.CN ?? null, raiz_apresentada: raiz?.subject?.O ?? raiz?.subject?.CN ?? null });
      t.end();
    });
    t.once("error", reject);
    t.once("timeout", () => t.destroy(Object.assign(new Error("handshake TLS sem resposta"), { code: "ETIMEDOUT" })));
  });
}

async function diagnosticar(nome, url, ca, consultar) {
  const r = { credencial: nome };
  let u;
  try {
    u = new URL(url);
  } catch {
    return { ...r, camada_que_falhou: "configuracao", detalhe: "string de conexão inválida" };
  }
  const host = u.hostname;
  const porta = Number(u.port || 5432);
  Object.assign(r, { host: mascarar(host), porta, tipo: /pooler\.supabase\.com$/.test(host) ? `pooler (${porta === 6543 ? "modo transação" : "modo sessão"})` : /\.supabase\.co$/.test(host) ? "conexão direta" : "outro" });

  let inicio = Date.now();
  try {
    const enderecos = await lookup(host, { all: true });
    r.dns = { ok: true, ipv4: enderecos.filter((e) => e.family === 4).length, ipv6: enderecos.filter((e) => e.family === 6).length, tempo: tempo(inicio) };
  } catch (e) {
    return { ...r, camada_que_falhou: "dns", detalhe: erroLimpo(e) };
  }
  let socket;
  inicio = Date.now();
  try {
    socket = await tcp(host, porta);
    r.tcp = { ok: true, tempo: tempo(inicio) };
  } catch (e) {
    return { ...r, camada_que_falhou: "tcp", detalhe: erroLimpo(e), tempo: tempo(inicio) };
  }
  inicio = Date.now();
  try {
    const resposta = await pedirSsl(socket);
    r.ssl_request = { resposta, tempo: tempo(inicio) };
    if (resposta !== "S") return { ...r, camada_que_falhou: "ssl_request", detalhe: `servidor respondeu '${resposta}' (não aceita TLS)` };
  } catch (e) {
    socket.destroy();
    return { ...r, camada_que_falhou: "ssl_request", detalhe: erroLimpo(e), tempo: tempo(inicio) };
  }
  inicio = Date.now();
  try {
    r.tls = { ...(await tls(socket, host, ca)), tempo: tempo(inicio) };
    if (!r.tls.validado_pela_raiz_supabase) return { ...r, camada_que_falhou: "tls_certificado", detalhe: "o certificado apresentado não é validado pela raiz do Supabase (possível interceptação por proxy da rede)" };
  } catch (e) {
    socket.destroy();
    return { ...r, camada_que_falhou: "tls_handshake", detalhe: erroLimpo(e), tempo: tempo(inicio) };
  }
  if (consultar) {
    inicio = Date.now();
    const sql = postgres(url, { ssl: { ca, rejectUnauthorized: true, servername: host }, max: 1, prepare: false, idle_timeout: 2, connect_timeout: 15, onnotice: () => {} });
    try {
      const [l] = await sql.begin("read only", (tx) => tx`select current_setting('transaction_read_only') as somente_leitura, current_setting('server_version') as versao`);
      r.consulta = { ok: true, somente_leitura: l.somente_leitura, versao: l.versao, tempo: tempo(inicio) };
    } catch (e) {
      r.consulta = { ok: false, detalhe: erroLimpo(e), tempo: tempo(inicio) };
      return { ...r, camada_que_falhou: /password|autentica|authentication|28P01|28000/i.test(erroLimpo(e)) ? "autenticacao" : "consulta", detalhe: r.consulta.detalhe };
    } finally {
      await sql.end({ timeout: 2 });
    }
  }
  return { ...r, camada_que_falhou: null };
}

async function https(url) {
  const inicio = Date.now();
  try {
    const resposta = await fetch(new URL("/auth/v1/health", url), { signal: AbortSignal.timeout(PRAZO) });
    return { ok: true, status: resposta.status, tempo: tempo(inicio) };
  } catch (e) {
    return { ok: false, detalhe: erroLimpo(e.cause ?? e), tempo: tempo(inicio) };
  }
}

if (import.meta.main) {
  const local = join(RAIZ, ".env.local");
  if (existsSync(local)) process.loadEnvFile(local);
  const ca = certificadoSupabase();
  const consultar = process.argv.includes("--consulta");
  const resultado = { executado_em: new Date().toISOString(), node: process.version, consulta_autenticada: consultar, conexoes: [] };
  for (const nome of ["SUPABASE_DB_URL", "BANCO_LEITURA_URL"]) {
    const url = process.env[nome];
    resultado.conexoes.push(url ? await diagnosticar(nome, url, ca, consultar) : { credencial: nome, camada_que_falhou: "configuracao", detalhe: "não definida no .env.local" });
  }
  const projeto = process.env.NEXT_PUBLIC_SUPABASE_URL;
  resultado.https_projeto = projeto ? { host: mascarar(new URL(projeto).hostname), ...(await https(projeto)) } : { detalhe: "NEXT_PUBLIC_SUPABASE_URL não definida" };
  console.log(JSON.stringify(resultado, null, 2));
}
