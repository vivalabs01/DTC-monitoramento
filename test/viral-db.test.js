// Precisa de um Postgres de teste: VIRAL_TEST_DATABASE_URL=... npm test (sem a variável, é pulado).
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import pg from "pg";
import { criarEsquemaVirais, registrarRotasVirais } from "../viral-web.js";

const url = process.env.VIRAL_TEST_DATABASE_URL;

test("nichos e etiquetas dos posts virais", { skip: !url && "sem VIRAL_TEST_DATABASE_URL" }, async (t) => {
  const esquema = `teste_virais_${process.pid}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${esquema}`);
  const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${esquema}` });
  const query = (sql, params = []) => pool.query(sql, params);

  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  registrarRotasVirais(app, query);
  const servidor = app.listen(0);
  const base = `http://127.0.0.1:${servidor.address().port}`;
  t.after(async () => {
    servidor.close();
    await pool.end();
    await admin.query(`DROP SCHEMA ${esquema} CASCADE`);
    await admin.end();
  });

  const api = async (caminho, corpo) => {
    const resposta = await fetch(base + caminho, corpo
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }
      : undefined);
    return { status: resposta.status, dados: await resposta.json() };
  };
  const form = async (caminho, corpo) => {
    const resposta = await fetch(base + caminho, { method: "POST", redirect: "manual", body: new URLSearchParams(corpo) });
    return resposta.headers.get("location");
  };
  const nomes = async () => (await api("/api/nichos")).dados.nichos.map((n) => n.nome);

  // Banco como estava na versão anterior, com um post já salvo.
  await query(`CREATE TABLE posts_virais (id SERIAL PRIMARY KEY, plataforma TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
    autor TEXT, created_at TIMESTAMP NOT NULL DEFAULT NOW())`);
  await query("INSERT INTO posts_virais (plataforma, url) VALUES ('tiktok', 'https://www.tiktok.com/@antigo/video/1')");
  await criarEsquemaVirais(query);
  await criarEsquemaVirais(query);
  assert.deepEqual(await nomes(), ["Emagrecimento", "Diabetes", "Menopausa", "Renda extra", "Rejuvenescimento", "Relacionamento"]);

  const link = "https://www.tiktok.com/@maria/video/73012345";
  const antiga = await api("/api/virais", { url: link });
  assert.equal(antiga.dados.criado, true, "extensão 1.12 continua salvando sem etiquetas");
  assert.equal(antiga.dados.nicho, null);

  const marcado = await api("/api/virais", { url: link, nicho: "diabetes", idioma: "en", geo: "us", legenda: "Blood sugar trick" });
  assert.deepEqual([marcado.dados.criado, marcado.dados.id, marcado.dados.nicho, marcado.dados.idioma, marcado.dados.geo],
    [false, antiga.dados.id, "Diabetes", "en", "US"]);
  const parcial = await api("/api/virais", { url: link, nicho: "Menopausa" });
  assert.deepEqual([parcial.dados.nicho, parcial.dados.idioma, parcial.dados.geo], ["Menopausa", "en", "US"]);

  const consulta = await api(`/api/virais/consulta?url=${encodeURIComponent(link + "?x=1")}`);
  assert.deepEqual([consulta.dados.salvo, consulta.dados.nicho], [true, "Menopausa"]);
  assert.equal((await api("/api/virais/consulta?url=https://youtube.com/shorts/abcdefgh123")).dados.salvo, false);

  await api("/api/virais", { url: "https://www.instagram.com/p/C1/", nicho: "  próstata " });
  await api("/api/virais", { url: "https://www.instagram.com/p/C2/", nicho: "PROSTATA" });
  assert.equal((await nomes()).filter((n) => /pr[óo]stata/i.test(n)).length, 1);
  assert.equal((await api("/api/virais", { url: link, nicho: "x".repeat(41) })).status, 400);
  assert.equal((await api("/api/virais", { url: link, nicho: { a: 1 } })).status, 400);

  const idDe = async (nome) => (await query("SELECT id FROM nichos WHERE nome = $1", [nome])).rows[0].id;
  assert.match(await form("/admin/nichos/renomear", { id: await idDe("Próstata"), nome: "menopausa" }), /nicho-juntado/);
  assert.ok(!(await nomes()).includes("Próstata"));
  const emMenopausa = await query("SELECT COUNT(*)::int AS n FROM posts_virais WHERE nicho_id = $1", [await idDe("Menopausa")]);
  assert.equal(emMenopausa.rows[0].n, 3);

  await form("/admin/nichos/alternar", { id: await idDe("Relacionamento") });
  assert.ok(!(await nomes()).includes("Relacionamento"));
  await api("/api/virais", { url: link, nicho: "relacionamento" });
  assert.ok((await nomes()).includes("Relacionamento"), "digitar um oculto reativa");

  assert.match(await form("/admin/virais/editar", { id: antiga.dados.id, nicho: "", idioma: "es", geo: "" }), /viral-editado/);
  const editado = (await api(`/api/virais/consulta?url=${encodeURIComponent(link)}`)).dados;
  assert.deepEqual([editado.nicho, editado.idioma, editado.geo], [null, "es", null]);

  await query("INSERT INTO nichos (nome, chave) SELECT 'n' || i, 'n' || i FROM generate_series(1, 100) i");
  const cheio = await api("/api/virais", { url: "https://www.instagram.com/p/C3/", nicho: "Mais um" });
  assert.equal(cheio.status, 400);
  assert.equal((await api("/api/virais/consulta?url=https://www.instagram.com/p/C3/")).dados.salvo, false);
});
