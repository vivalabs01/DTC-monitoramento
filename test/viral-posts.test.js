import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  NICHOS_PADRAO, logoViralUrl, normalizarAutor, normalizarGeo, normalizarIdioma, normalizarNicho, parseViralUrl,
} from "../viral-posts.js";
import { CSS_VIRAL_ADMIN, renderBlocoViraisDashboard, renderCartaoViraisAdmin } from "../viral-web.js";

test("reconhece a rede e padroniza o link", () => {
  assert.deepEqual(parseViralUrl("https://www.tiktok.com/@maria.fit/video/7301234567890123456?is_from_webapp=1"),
    { plataforma: "tiktok", url: "https://www.tiktok.com/@maria.fit/video/7301234567890123456", autor: "maria.fit" });
  assert.equal(parseViralUrl("vm.tiktok.com/ZMabc123/").url, "https://vm.tiktok.com/ZMabc123/");
  assert.equal(parseViralUrl("https://www.instagram.com/reel/C1abc-_9/?igsh=x").url, "https://www.instagram.com/p/C1abc-_9/");
  assert.equal(parseViralUrl("https://www.instagram.com/reels/C1abc-_9/").url, "https://www.instagram.com/p/C1abc-_9/");
  assert.equal(parseViralUrl("https://www.instagram.com/joao/p/C1abc/").autor, "joao");
  assert.equal(parseViralUrl("https://youtube.com/shorts/dQw4w9WgXcQ?si=1").url, "https://www.youtube.com/shorts/dQw4w9WgXcQ");
  assert.equal(parseViralUrl("https://youtu.be/dQw4w9WgXcQ").plataforma, "youtube");
});

test("recusa o que não é post das três redes", () => {
  for (const url of ["", "javascript:alert(1)", "https://www.tiktok.com/foryou", "https://www.instagram.com/",
    "https://www.instagram.com/reels/audio/123/", "https://www.youtube.com/", "https://evil.com/shorts/dQw4w9WgXcQ",
    "https://tiktok.com.evil.com/@a/video/1"]) {
    assert.equal(parseViralUrl(url), null, url);
  }
  assert.equal(normalizarAutor('<script>'), null);
  assert.equal(normalizarAutor("@ana"), "ana");
  assert.match(logoViralUrl("youtube"), /youtubeshorts\.svg$/);
});

test("dashboard segue a ordem ADS, posts virais, funis, histórico", async () => {
  const source = await readFile(new URL("../index.js", import.meta.url), "utf8");
  const dashboard = source.slice(source.indexOf('app.get("/dashboard"'));
  const titulos = ["📢 Mapeamento ADS</div>", "Mapeamento de Posts Virais no Orgânico</div>", "🔀 Mapeamento de Funis</div>", "📅 Histórico de Coletas</div>"];
  const posicoes = titulos.map(t => dashboard.indexOf(t));
  assert.ok(posicoes.every((p, i) => p > -1 && (i === 0 || p > posicoes[i - 1])), String(posicoes));
});

test("Dockerfile copia todo módulo local importado pelo servidor", async () => {
  const source = await readFile(new URL("../index.js", import.meta.url), "utf8");
  const docker = await readFile(new URL("../Dockerfile", import.meta.url), "utf8");
  for (const [, file] of source.matchAll(/from "\.\/([\w-]+\.js)"/g)) assert.ok(docker.includes(`COPY ${file} `), file);
});

test("nicho digitado não duplica por maiúscula, acento ou espaço", () => {
  assert.deepEqual(normalizarNicho("  próstata  "), { nome: "Próstata", chave: "prostata" });
  assert.equal(normalizarNicho("PROSTATA").chave, "prostata");
  assert.equal(normalizarNicho("Renda    Extra").chave, normalizarNicho("renda extra").chave);
  for (const ruim of ["", "   ", "---", "x".repeat(41)]) assert.equal(normalizarNicho(ruim), null, ruim);
  assert.equal(NICHOS_PADRAO.length, 6);
});

test("idioma e GEO aceitam só códigos", () => {
  assert.equal(normalizarIdioma("EN"), "en");
  assert.equal(normalizarIdioma("zh-Hant"), "zh");
  for (const ruim of ["", "und", "english", "<b>"]) assert.equal(normalizarIdioma(ruim), null, ruim);
  assert.equal(normalizarGeo("us"), "US");
  for (const ruim of ["", "USA", "1a"]) assert.equal(normalizarGeo(ruim), null, ruim);
});

test("telas escapam o que foi digitado", () => {
  const post = { id: 1, plataforma: "tiktok", url: "https://www.tiktok.com/@a/video/1", autor: "a", created_at: new Date(),
    nicho_id: 7, nicho: '<img src=x onerror="a()">', idioma: "en", geo: "US", legenda: '"><script>x()</script>' };
  const html = renderBlocoViraisDashboard([post]) + renderCartaoViraisAdmin([post], [{ id: 7, nome: post.nicho, ativo: true, posts: 1 }]);
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes("<script>x()"));
  assert.match(html, /data-nicho="7" data-idioma="en"/);
});

test("exclusão usa o pop-up próprio, sem nome de marca na tela", () => {
  const post = { id: 1, plataforma: "tiktok", url: "https://www.tiktok.com/@a/video/1", autor: 'a"><img src=x>', created_at: new Date() };
  const html = renderCartaoViraisAdmin([post], []);
  assert.doesNotMatch(html, /confirm\(/);
  assert.match(html, /<dialog class="viral-alerta"/);
  assert.match(html, /class="viral-form-excluir" data-post="@a&quot;&gt;&lt;img src=x&gt; · TikTok"/);
  assert.doesNotMatch(html + CSS_VIRAL_ADMIN, /apple/i);
});
