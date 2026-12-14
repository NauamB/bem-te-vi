# PostgreSQL local descartável (testes da Fase 20.5)

Servidor PostgreSQL **real**, com PostGIS, só para os testes de `tests/postgres/`. Não substitui nem toca o banco local persistente do Bem-te-vi (PGlite em `dados/`), não é usado pelo site e não tem dados reais.

## Versões instaladas (03/12/2026)

| Componente | Versão | Origem | Conferência |
|---|---|---|---|
| PostgreSQL | 17.11 (x86_64-windows, msvc-19.44) | Binários ZIP da EDB: `get.enterprisedb.com/postgresql/postgresql-17.11-1-windows-x64-binaries.zip` | A EDB não publica hash; SHA-256 do arquivo baixado: `6eabdf00d2893713b75db4336a23c3fdf505f056e217ec6e2e95d901750cfea3` |
| PostGIS | 3.6.2 (GEOS 3.14.1, PROJ 8.2.1) | Bundle ZIP do OSGeo: `download.osgeo.org/postgis/windows/pg17/archive/postgis-bundle-pg17-3.6.2x64.zip` | MD5 oficial conferido (`faca768cc580c4ab2eef621be05b408e`); SHA-256 `7ba180ee2a352987b9a2f194673652c59483b55852295ccf401dceccd8765425` |

**Diferenças em relação ao Supabase** (Fase 19: PostgreSQL 17.11, PostGIS 3.3.7 no schema `extensions`): mesma versão do PostgreSQL; PostGIS 3.6.2 (o OSGeo não publica 3.3 para o PostgreSQL 17; é a mesma versão do PGlite do projeto). O cluster local não tem pooler, papéis nem schemas do Supabase além dos que os testes criam (`anon`, `authenticated`, `supabase_migrations`).

## Como foi instalado e isolado

Sem instalador, sem serviço do Windows, sem elevação de privilégio, sem Docker nem WSL, sem alterar o `PATH`. Tudo numa pasta do usuário, fora do repositório: `%LOCALAPPDATA%\bemtevi-pg-teste\`.

1. Download dos dois ZIPs para `downloads\`; conferência do MD5 do PostGIS.
2. Extração do PostgreSQL **sem** pgAdmin e StackBuilder (`pgsql\`).
3. Cópia do bundle PostGIS (`bin`, `lib`, `share`, `gdal-data`) para `pgsql\` **sem sobrescrever** arquivos existentes: as DLLs do próprio PostgreSQL (OpenSSL, zlib, curl, iconv, lz4, zstd) foram mantidas.
4. `initdb` em `dados\`: superusuário `postgres`, autenticação `scram-sha-256`, UTF-8, `--locale=C`. Senha aleatória de 48 caracteres hexadecimais em `senha.txt` (nunca impressa).
5. `postgresql.conf`: `listen_addresses = '127.0.0.1'` (nada exposto na rede), `port = 54329` (não conflita com 5432), `timezone = 'America/Cuiaba'` (de propósito diferente de UTC: os testes conferem que o adaptador impõe UTC), `ssl = on`.
6. TLS: CA local descartável (`tls\ca.crt`, validade 30 dias) que assina o certificado do servidor (CN e SAN `localhost`/`127.0.0.1`), e uma segunda CA (`tls\outra-ca.crt`) que **não** o assina. As chaves privadas das CAs foram apagadas logo depois da emissão.
7. `ambiente.env` com `TESTE_POSTGRES_URL`, `TESTE_POSTGRES_CA` e `TESTE_POSTGRES_OUTRA_CA`. Fica fora do repositório e é passado com `node --env-file`.

Cada arquivo de teste cria bancos próprios (`bemtevi_*_<carimbo>`) e os apaga no fim (`drop database … with (force)`), junto com os papéis do cluster (`bemtevi_site`, `bemtevi_leitura`, `anon`, `authenticated`). Os testes recusam: URL fora de loopback ou com parâmetros; cluster que já tenha os papéis do projeto; servidor com papéis do Supabase (conferido depois de conectar).

## Uso

```powershell
# iniciar (fica em segundo plano; log em servidor.log)
& "$env:LOCALAPPDATA\bemtevi-pg-teste\pgsql\bin\pg_ctl.exe" -D "$env:LOCALAPPDATA\bemtevi-pg-teste\dados" -l "$env:LOCALAPPDATA\bemtevi-pg-teste\servidor.log" start

# testes (um arquivo por vez: papéis são do cluster inteiro)
node --env-file="$env:LOCALAPPDATA\bemtevi-pg-teste\ambiente.env" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-concurrency=1 "tests/postgres/*.test.mjs"

# parar
& "$env:LOCALAPPDATA\bemtevi-pg-teste\pgsql\bin\pg_ctl.exe" -D "$env:LOCALAPPDATA\bemtevi-pg-teste\dados" stop
```

`npm run test:postgres` roda os mesmos arquivos, mas só executa os testes se `TESTE_POSTGRES_URL` estiver no ambiente; sem ela, todos aparecem como **pulados** (não aprovados).

## Limpeza completa

```powershell
& "$env:LOCALAPPDATA\bemtevi-pg-teste\pgsql\bin\pg_ctl.exe" -D "$env:LOCALAPPDATA\bemtevi-pg-teste\dados" stop
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\bemtevi-pg-teste"
# o PROJ do PostGIS pode criar esta pasta de cache ao transformar coordenadas:
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\proj" -ErrorAction SilentlyContinue
```

Nada foi registrado no sistema (serviço, registro do Windows, variável de ambiente ou `PATH`); apagar a pasta remove tudo.
