// Ponte de consulta REMOTA, somente leitura, para scripts fora do Next (auditoria e validação remota, Fase 20.1).
// Equivale a lib/banco/leitura.ts (que importa "server-only" e só roda dentro do Next):
//   - conexão BANCO_LEITURA_URL (papel de login do site, membro de bemtevi_leitura), lida do ambiente ou do
//     .env.local; a string nunca é impressa nem registrada;
//   - usuários administradores são recusados (o mesmo conjunto de leitura.ts);
//   - TLS com verificação completa pela raiz do Supabase (impressão digital conferida) e nome do servidor conferido;
//   - toda consulta numa transação READ ONLY, com tempo máximo de 8 s, como no site.
// Nenhuma escrita é possível por aqui: além da transação READ ONLY, o papel só tem SELECT em publico.
import { X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { CERTIFICADO_RAIZ_SUPABASE, SHA256_RAIZ_SUPABASE } from "../../lib/banco/certificado-supabase.ts";
import { ErroBancoIndisponivel } from "../../lib/banco/tipos.ts";

const RAIZ = join(import.meta.dirname, "..", "..");
const USUARIOS_PROIBIDOS = new Set(["postgres", "supabase_admin", "service_role", "authenticator"]);

export function criarConsultaRemota() {
  const local = join(RAIZ, ".env.local");
  if (!process.env.BANCO_LEITURA_URL && existsSync(local)) process.loadEnvFile(local);
  const url = process.env.BANCO_LEITURA_URL?.trim();
  if (!url) throw new Error("BANCO_LEITURA_URL não definida");
  const endereco = new URL(url);
  const papel = decodeURIComponent(endereco.username).split(".")[0];
  if (USUARIOS_PROIBIDOS.has(papel)) throw new Error("BANCO_LEITURA_URL deve usar o papel de leitura do site, nunca um usuário administrador");
  if (new X509Certificate(CERTIFICADO_RAIZ_SUPABASE).fingerprint256 !== SHA256_RAIZ_SUPABASE) throw new Error("certificado raiz do Supabase inesperado");
  const sql = postgres(url, {
    ssl: { ca: CERTIFICADO_RAIZ_SUPABASE, rejectUnauthorized: true, servername: endereco.hostname },
    max: 1,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 20,
    connection: { application_name: "bem-te-vi-auditoria" },
    onnotice: () => {},
  });
  // Como em leitura.ts: erro com SQLSTATE veio do banco; sem ele, é falha de rede ou conexão (banco indisponível, 503).
  const consultar = async (texto, parametros = []) => {
    try {
      return await sql.begin("read only", async (tx) => {
        await tx.unsafe("set local statement_timeout = '8s'");
        return tx.unsafe(texto, parametros);
      });
    } catch (erro) {
      if (typeof erro?.code === "string" && /^[0-9A-Z]{5}$/.test(erro.code)) throw erro;
      throw Object.assign(new ErroBancoIndisponivel("banco de leitura indisponível"), { causa: erro?.code ?? "desconhecida" });
    }
  };
  return { consultar, papel, encerrar: () => sql.end() };
}
