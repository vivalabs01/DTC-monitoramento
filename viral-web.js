// Posts virais no orgânico: banco, telas (admin e dashboard) e rotas.
import {
  IDIOMAS, NICHOS_PADRAO, NICHO_MAX, PLATAFORMAS_VIRAIS, logoViralUrl, normalizarAutor, normalizarGeo,
  normalizarIdioma, normalizarLegenda, normalizarNicho, parseViralUrl,
} from "./viral-posts.js";

// A API é aberta: o teto impede que a lista de nichos cresça sem controle.
export const NICHOS_LIMITE = 100;

class ErroDeEntrada extends Error {}

export function escapeHtml(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function idValido(valor) {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 && numero <= 2147483647 ? numero : null;
}

// ─── Banco ──────────────────────────────────────────────────────────────────

export async function criarEsquemaVirais(query) {
  await query(`
    CREATE TABLE IF NOT EXISTS posts_virais (
      id         SERIAL PRIMARY KEY,
      plataforma TEXT NOT NULL CHECK (plataforma IN ('tiktok','instagram','youtube')),
      url        TEXT NOT NULL UNIQUE,
      autor      TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS nichos (
      id         SERIAL PRIMARY KEY,
      nome       TEXT NOT NULL,
      chave      TEXT NOT NULL UNIQUE,
      ativo      BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await query("ALTER TABLE posts_virais ADD COLUMN IF NOT EXISTS nicho_id INTEGER REFERENCES nichos(id) ON DELETE SET NULL");
  await query("ALTER TABLE posts_virais ADD COLUMN IF NOT EXISTS idioma TEXT");
  await query("ALTER TABLE posts_virais ADD COLUMN IF NOT EXISTS geo TEXT");
  await query("ALTER TABLE posts_virais ADD COLUMN IF NOT EXISTS legenda TEXT");

  // Os nichos iniciais entram só com a tabela vazia, para não desfazer o que for renomeado no Admin.
  const valores = NICHOS_PADRAO.map((_, i) => `($${i * 2 + 1}::text, $${i * 2 + 2}::text)`).join(", ");
  await query(
    `INSERT INTO nichos (nome, chave)
     SELECT v.nome, v.chave FROM (VALUES ${valores}) AS v(nome, chave)
     WHERE NOT EXISTS (SELECT 1 FROM nichos)
     ON CONFLICT (chave) DO NOTHING`,
    NICHOS_PADRAO.flatMap((nome) => [nome, normalizarNicho(nome).chave])
  );
}

export async function listarNichos(query, { todos = false } = {}) {
  const { rows } = await query(
    `SELECT n.id, n.nome, n.ativo, COUNT(p.id)::int AS posts
     FROM nichos n LEFT JOIN posts_virais p ON p.nicho_id = n.id
     ${todos ? "" : "WHERE n.ativo"}
     GROUP BY n.id ORDER BY n.id`
  );
  return rows;
}

// Acha pelo texto digitado (reativando se estava oculto) ou cria.
export async function obterNicho(query, texto) {
  const nicho = normalizarNicho(texto);
  if (!nicho) return null;
  const achado = await query("UPDATE nichos SET ativo = TRUE WHERE chave = $1 RETURNING id, nome", [nicho.chave]);
  if (achado.rows[0]) return achado.rows[0];
  const criado = await query(
    `INSERT INTO nichos (nome, chave)
     SELECT $1::text, $2::text WHERE (SELECT COUNT(*) FROM nichos) < $3::int
     ON CONFLICT (chave) DO UPDATE SET ativo = TRUE
     RETURNING id, nome`,
    [nicho.nome, nicho.chave, NICHOS_LIMITE]
  );
  if (criado.rows[0]) return criado.rows[0];
  throw new ErroDeEntrada("Limite de nichos atingido. Reaproveite um existente ou organize no Admin.");
}

// Renomear para o nome de outro nicho junta os dois.
export async function renomearNicho(query, id, texto) {
  const alvo = idValido(id);
  const nicho = normalizarNicho(texto);
  if (!alvo || !nicho) return null;
  const outro = await query("SELECT id FROM nichos WHERE chave = $1 AND id <> $2", [nicho.chave, alvo]);
  if (outro.rows[0]) {
    await query("UPDATE posts_virais SET nicho_id = $1 WHERE nicho_id = $2", [outro.rows[0].id, alvo]);
    await query("DELETE FROM nichos WHERE id = $1", [alvo]);
    await query("UPDATE nichos SET ativo = TRUE WHERE id = $1", [outro.rows[0].id]);
    return "juntado";
  }
  const feito = await query("UPDATE nichos SET nome = $2, chave = $3 WHERE id = $1", [alvo, nicho.nome, nicho.chave]);
  return feito.rowCount ? "renomeado" : null;
}

export async function alternarNicho(query, id) {
  const alvo = idValido(id);
  if (!alvo) return false;
  const feito = await query("UPDATE nichos SET ativo = NOT ativo WHERE id = $1", [alvo]);
  return feito.rowCount > 0;
}

export async function consultarPostViral(query, url) {
  const { rows } = await query(
    `SELECT p.id, p.autor, n.nome AS nicho, p.idioma, p.geo
     FROM posts_virais p LEFT JOIN nichos n ON n.id = p.nicho_id WHERE p.url = $1`,
    [url]
  );
  return rows[0] || null;
}

// Mesmo link não entra duas vezes; "criado" diz se este envio foi o primeiro.
// Num link já salvo, só o que veio preenchido substitui o que estava lá.
export async function salvarPostViral(query, post) {
  const nicho = await obterNicho(query, post.nicho);
  const valores = [post.url, post.autor || null, nicho?.id ?? null, normalizarIdioma(post.idioma),
    normalizarGeo(post.geo), normalizarLegenda(post.legenda)];
  const inserido = await query(
    `INSERT INTO posts_virais (url, autor, nicho_id, idioma, geo, legenda, plataforma)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (url) DO NOTHING RETURNING id`,
    [...valores, post.plataforma]
  );
  if (!inserido.rows[0]) {
    await query(
      `UPDATE posts_virais SET autor = COALESCE(autor, $2), nicho_id = COALESCE($3, nicho_id),
         idioma = COALESCE($4, idioma), geo = COALESCE($5, geo), legenda = COALESCE($6, legenda)
       WHERE url = $1`,
      valores
    );
  }
  const atual = await consultarPostViral(query, post.url);
  return { id: atual.id, criado: Boolean(inserido.rows[0]), nicho: atual.nicho, idioma: atual.idioma, geo: atual.geo };
}

// Edição no Admin: o que ficar em branco é apagado.
export async function editarPostViral(query, id, dados) {
  const alvo = idValido(id);
  if (!alvo) return false;
  const nicho = await obterNicho(query, dados.nicho);
  const feito = await query(
    "UPDATE posts_virais SET nicho_id = $2, idioma = $3, geo = $4 WHERE id = $1",
    [alvo, nicho?.id ?? null, normalizarIdioma(dados.idioma), normalizarGeo(dados.geo)]
  );
  return feito.rowCount > 0;
}

export async function listarPostsVirais(query) {
  const { rows } = await query(
    `SELECT p.id, p.plataforma, p.url, p.autor, p.created_at, p.nicho_id, n.nome AS nicho,
            p.idioma, p.geo, p.legenda
     FROM posts_virais p LEFT JOIN nichos n ON n.id = p.nicho_id
     ORDER BY p.created_at DESC, p.id DESC`
  );
  return rows;
}

export async function removerPostViral(query, id) {
  const alvo = idValido(id);
  if (!alvo) return false;
  const resultado = await query("DELETE FROM posts_virais WHERE id = $1", [alvo]);
  return resultado.rowCount > 0;
}

// ─── Telas ──────────────────────────────────────────────────────────────────

function renderLogoViral(plataforma) {
  const nome = PLATAFORMAS_VIRAIS[plataforma]?.nome || plataforma;
  return `<span class="viral-logo"><img src="${logoViralUrl(plataforma)}" alt="${nome}" title="${nome}" width="18" height="18"></span>`;
}

function dataViral(valor) {
  return new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
}

function idiomaGeo(post) {
  return [post.idioma?.toUpperCase(), post.geo].filter(Boolean).map(escapeHtml).join(" · ");
}

function etiquetas(post) {
  const nicho = post.nicho ? `<span class="viral-nicho">${escapeHtml(post.nicho)}</span>` : "";
  const resto = idiomaGeo(post);
  return nicho + (resto ? `<span class="viral-local">${resto}</span>` : "");
}

function opcoesIdioma(atual) {
  const lista = Object.entries(IDIOMAS);
  if (atual && !IDIOMAS[atual]) lista.push([atual, atual.toUpperCase()]);
  return '<option value="">Idioma</option>' + lista.map(([codigo, nome]) =>
    `<option value="${escapeHtml(codigo)}"${codigo === atual ? " selected" : ""}>${escapeHtml(nome)}</option>`).join("");
}

function botaoFiltro(grupo, valor, rotulo, ligado = false) {
  return `<button type="button" class="viral-filtro${ligado ? " on" : ""}" data-f="${grupo}" data-v="${escapeHtml(valor)}" aria-pressed="${ligado}">${escapeHtml(rotulo)}</button>`;
}

function renderFiltrosVirais(posts) {
  const nichos = new Map(posts.filter((p) => p.nicho).map((p) => [String(p.nicho_id), p.nicho]));
  const idiomas = [...new Set(posts.map((p) => p.idioma).filter(Boolean))].sort();
  const linhas = [];
  if (nichos.size) {
    const botoes = [...nichos].sort((a, b) => a[1].localeCompare(b[1], "pt-BR")).map(([id, nome]) => botaoFiltro("nicho", id, nome));
    if (posts.some((p) => !p.nicho)) botoes.push(botaoFiltro("nicho", "sem", "Sem nicho"));
    linhas.push(`<div class="viral-filtros" role="group" aria-label="Filtrar por nicho">${botaoFiltro("nicho", "", "Todos os nichos", true)}${botoes.join("")}</div>`);
  }
  if (idiomas.length > 1) {
    const botoes = idiomas.map((codigo) => botaoFiltro("idioma", codigo, IDIOMAS[codigo] || codigo.toUpperCase()));
    linhas.push(`<div class="viral-filtros" role="group" aria-label="Filtrar por idioma">${botaoFiltro("idioma", "", "Todos os idiomas", true)}${botoes.join("")}</div>`);
  }
  return linhas.join("");
}

function renderCardsVirais(posts) {
  return posts.map((p) => `
    <a class="viral-card" data-nicho="${p.nicho ? p.nicho_id : "sem"}" data-idioma="${escapeHtml(p.idioma)}" href="${escapeHtml(p.url)}" title="${escapeHtml(p.legenda || p.url)}" target="_blank" rel="noopener noreferrer">
      ${renderLogoViral(p.plataforma)}
      <span class="viral-info">
        <span class="viral-autor">${p.autor ? "@" + escapeHtml(p.autor) : "Abrir post"}</span>
        <span class="viral-tags">${etiquetas(p)}</span>
      </span>
      <span class="viral-data">${dataViral(p.created_at)}</span>
    </a>`).join("");
}

// Filtro no próprio navegador: não recarrega a página.
const SCRIPT_FILTRO = `
(function(){
  var raiz=document.getElementById('virais-bloco');
  if(!raiz)return;
  var escolha={nicho:'',idioma:''};
  raiz.addEventListener('click',function(e){
    var botao=e.target.closest('button[data-f]');
    if(!botao)return;
    var grupo=botao.getAttribute('data-f');
    escolha[grupo]=botao.getAttribute('data-v');
    raiz.querySelectorAll('button[data-f="'+grupo+'"]').forEach(function(b){
      b.classList.toggle('on',b===botao);
      b.setAttribute('aria-pressed',String(b===botao));
    });
    var visiveis=0;
    raiz.querySelectorAll('.viral-card').forEach(function(c){
      var ok=(!escolha.nicho||c.getAttribute('data-nicho')===escolha.nicho)&&(!escolha.idioma||c.getAttribute('data-idioma')===escolha.idioma);
      c.hidden=!ok;
      if(ok)visiveis++;
    });
    raiz.querySelector('.viral-nenhum').hidden=visiveis>0;
  });
})();`;

export function renderBlocoViraisDashboard(posts) {
  if (!posts.length) {
    return '<div class="empty-hint">Nenhum post viral salvo ainda. Abra o post no TikTok, Instagram ou YouTube Shorts e escolha o nicho no cartão do Viva Spy, ou cadastre em Admin → Posts virais.</div>';
  }
  return `<div id="virais-bloco">
  ${renderFiltrosVirais(posts)}
  <div class="viral-grid">${renderCardsVirais(posts)}</div>
  <div class="empty-hint viral-nenhum" hidden>Nenhum post com esse filtro.</div>
</div>
<script>${SCRIPT_FILTRO}</script>`;
}

function nomeDoPost(post) {
  const rede = PLATAFORMAS_VIRAIS[post.plataforma]?.nome || post.plataforma;
  return post.autor ? `@${post.autor} · ${rede}` : `${rede} · ${post.url.replace(/^https:\/\/(www\.)?/, "")}`;
}

// Confirmação própria no lugar da caixa do navegador. "Cancelar" nasce focado: Enter não apaga.
const SCRIPT_EXCLUIR = `
(function(){
  var alerta=document.getElementById('viral-alerta');
  var excluir=alerta.querySelector('[data-acao="excluir"]');
  var formulario=null;
  document.addEventListener('submit',function(e){
    if(!e.target.classList.contains('viral-form-excluir'))return;
    e.preventDefault();
    formulario=e.target;
    document.getElementById('viral-alerta-post').textContent=formulario.getAttribute('data-post');
    excluir.disabled=false;
    alerta.showModal();
  });
  alerta.addEventListener('click',function(e){
    if(e.target===excluir){
      excluir.disabled=true;
      formulario.submit();
    }else if(e.target===alerta||e.target.getAttribute('data-acao')==='cancelar'){
      alerta.close();
    }
  });
})();`;

const ALERTA_EXCLUIR = `<dialog class="viral-alerta" id="viral-alerta" aria-labelledby="viral-alerta-titulo" aria-describedby="viral-alerta-texto">
  <div class="viral-alerta-texto">
    <h3 id="viral-alerta-titulo">Excluir post salvo?</h3>
    <p id="viral-alerta-texto"><strong id="viral-alerta-post"></strong>Ele sai do painel. O post continua na rede social.</p>
  </div>
  <div class="viral-alerta-botoes">
    <button type="button" data-acao="cancelar" autofocus>Cancelar</button>
    <button type="button" data-acao="excluir">Excluir</button>
  </div>
</dialog>
<script>${SCRIPT_EXCLUIR}</script>`;

function renderLinhasViraisAdmin(posts) {
  if (!posts.length) return '<div class="viral-vazio">Nenhum post salvo ainda.</div>';
  return posts.map((p) => `
    <div class="viral-linha">
      ${renderLogoViral(p.plataforma)}
      <a href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">${p.autor ? "@" + escapeHtml(p.autor) + " · " : ""}${escapeHtml(p.url)}</a>
      ${etiquetas(p)}
      <span class="viral-data">${dataViral(p.created_at)}</span>
      <details class="viral-editar">
        <summary>✏️ Etiquetas</summary>
        <form method="POST" action="/admin/virais/editar" class="viral-form">
          <input type="hidden" name="id" value="${p.id}">
          <input type="text" name="nicho" list="lista-nichos" maxlength="${NICHO_MAX}" value="${escapeHtml(p.nicho)}" placeholder="Nicho: escolha ou digite" aria-label="Nicho">
          <select name="idioma" aria-label="Idioma">${opcoesIdioma(p.idioma)}</select>
          <input type="text" name="geo" maxlength="2" value="${escapeHtml(p.geo)}" placeholder="GEO" aria-label="GEO">
          <button type="submit">Salvar</button>
        </form>
      </details>
      <form method="POST" action="/admin/virais/remover" class="viral-form-excluir" data-post="${escapeHtml(nomeDoPost(p))}">
        <input type="hidden" name="id" value="${p.id}">
        <button type="submit" class="viral-excluir">✕ Excluir</button>
      </form>
    </div>`).join("");
}

function renderNichosAdmin(nichos) {
  const linhas = nichos.map((n) => `
    <div class="nicho-linha${n.ativo ? "" : " oculto"}">
      <form method="POST" action="/admin/nichos/renomear" class="viral-form">
        <input type="hidden" name="id" value="${n.id}">
        <input type="text" name="nome" required maxlength="${NICHO_MAX}" value="${escapeHtml(n.nome)}" aria-label="Nome do nicho">
        <button type="submit">Renomear</button>
      </form>
      <span class="viral-data">${n.posts} post${n.posts === 1 ? "" : "s"}</span>
      <form method="POST" action="/admin/nichos/alternar">
        <input type="hidden" name="id" value="${n.id}">
        <button type="submit" class="viral-excluir">${n.ativo ? "Ocultar" : "Mostrar"}</button>
      </form>
    </div>`).join("");
  return `<details class="nichos-admin" id="nichos">
    <summary>🏷️ Organizar nichos (${nichos.length})</summary>
    <p class="viral-vazio">Renomear para o nome de outro nicho junta os dois. Ocultar tira da extensão sem apagar os posts.</p>
    <form method="POST" action="/admin/nichos/criar" class="viral-form">
      <input type="text" name="nome" required maxlength="${NICHO_MAX}" placeholder="Digite um novo nicho" aria-label="Novo nicho">
      <button type="submit">Criar nicho</button>
    </form>
    ${linhas}
  </details>`;
}

export function renderCartaoViraisAdmin(posts, nichos) {
  return `<div class="card" id="virais">
  <h2>🔥 Posts virais no orgânico</h2>
  <form method="POST" action="/admin/virais/salvar" class="viral-form">
    <input type="text" name="url" required placeholder="Cole o link do TikTok, Instagram ou YouTube Shorts" aria-label="Link do post">
    <input type="text" name="autor" placeholder="@perfil (opcional)" aria-label="Perfil" maxlength="61">
    <input type="text" name="nicho" list="lista-nichos" maxlength="${NICHO_MAX}" placeholder="Nicho: escolha ou digite" aria-label="Nicho">
    <select name="idioma" aria-label="Idioma">${opcoesIdioma(null)}</select>
    <input type="text" name="geo" maxlength="2" placeholder="GEO" aria-label="GEO">
    <button type="submit">Salvar post</button>
  </form>
  <datalist id="lista-nichos">${nichos.filter((n) => n.ativo).map((n) => `<option value="${escapeHtml(n.nome)}"></option>`).join("")}</datalist>
  <div class="viral-lista">${renderLinhasViraisAdmin(posts)}</div>
  ${renderNichosAdmin(nichos)}
</div>
${ALERTA_EXCLUIR}`;
}

const CSS_LOGO = `.viral-logo{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:#fff;flex-shrink:0}
.viral-data{font-size:11px;color:var(--muted);white-space:nowrap}
.viral-nicho{font-size:11px;font-weight:600;color:var(--accent);border:1px solid var(--accent);border-radius:999px;padding:1px 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.viral-local{font-size:11px;color:var(--muted);white-space:nowrap}`;

export const CSS_VIRAL_ADMIN = `${CSS_LOGO}
.viral-form{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.viral-form input,.viral-form select{background:#0f0f1e;border:1px solid var(--border);border-radius:8px;color:var(--text);padding:9px 12px;font:inherit;font-size:13px;width:auto}
.viral-form input[name="url"]{flex:3;min-width:240px}
.viral-form input[name="autor"],.viral-form input[name="nicho"],.viral-form input[name="nome"]{flex:1;min-width:170px}
.viral-form input[name="geo"]{width:76px;text-transform:uppercase}
.viral-form input[name="nicho"]{min-width:210px}
.viral-form button{background:var(--accent);border:0;border-radius:8px;color:#fff;font:600 13px inherit;padding:9px 18px;cursor:pointer}
.viral-lista{display:flex;flex-direction:column;gap:6px;max-height:340px;overflow-y:auto}
.viral-linha{display:flex;align-items:center;flex-wrap:wrap;gap:10px;border:1px solid var(--border);border-radius:8px;padding:6px 10px;flex-shrink:0}
.viral-linha a{flex:1;min-width:160px;color:var(--text);font-size:12px;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.viral-excluir{background:transparent;border:1px solid var(--border);border-radius:6px;color:var(--muted);font-size:11px;padding:4px 10px;cursor:pointer}
.viral-editar summary{cursor:pointer;font-size:11px;color:var(--muted);list-style:none}
.viral-editar[open]{flex-basis:100%;order:9}
.viral-editar .viral-form{margin:8px 0 2px}
.viral-vazio{font-size:13px;color:var(--muted)}
.nichos-admin{margin-top:16px}
.nichos-admin summary{cursor:pointer;font-size:13px;font-weight:600}
.nichos-admin p{margin:10px 0}
.nicho-linha{display:flex;align-items:center;gap:10px;margin-bottom:6px}
.nicho-linha .viral-form{flex:1;margin:0}
.nicho-linha .viral-form input,.nicho-linha .viral-form button{padding:6px 12px}
.nicho-linha .viral-form button{background:transparent;border:1px solid var(--border);color:var(--muted)}
.nicho-linha.oculto input[name="nome"]{opacity:.5}
.viral-alerta{margin:auto;padding:0;border:0;width:min(280px,calc(100vw - 40px));border-radius:14px;overflow:hidden;background:rgba(44,44,46,.88);backdrop-filter:blur(30px) saturate(180%);-webkit-backdrop-filter:blur(30px) saturate(180%);box-shadow:0 20px 60px rgba(0,0,0,.55);color:#fff;text-align:center;font-family:system-ui,'Segoe UI',Roboto,sans-serif}
.viral-alerta::backdrop{background:rgba(0,0,0,.45)}
.viral-alerta[open]{animation:viral-alerta-entra .18s ease-out}
@keyframes viral-alerta-entra{from{opacity:0;transform:scale(1.12)}to{opacity:1;transform:scale(1)}}
@media(prefers-reduced-motion:reduce){.viral-alerta[open]{animation:none}}
.viral-alerta-texto{padding:20px 16px 18px}
.viral-alerta h3{margin:0 0 6px;font-size:17px;font-weight:600}
.viral-alerta p{margin:0;font-size:13px;line-height:1.45;color:rgba(235,235,245,.75);overflow-wrap:anywhere}
.viral-alerta p strong{display:block;margin-bottom:4px;font-weight:600;color:#fff}
.viral-alerta-botoes{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid rgba(255,255,255,.16)}
.viral-alerta button{background:transparent;border:0;padding:12px 0;font-family:inherit;font-size:17px;color:#0a84ff;cursor:pointer}
.viral-alerta button+button{border-left:1px solid rgba(255,255,255,.16);color:#ff453a;font-weight:600}
.viral-alerta button:hover{background:rgba(255,255,255,.07)}
.viral-alerta button:focus-visible{outline:2px solid #0a84ff;outline-offset:-3px}
.viral-alerta button:disabled{opacity:.5;cursor:default}`;

export const CSS_VIRAL_DASHBOARD = `${CSS_LOGO}
.viral-filtros{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.viral-filtro{background:var(--surface);border:1px solid var(--border);border-radius:999px;color:var(--muted);font:600 12px 'Space Grotesk',sans-serif;padding:5px 12px;cursor:pointer}
.viral-filtro.on{border-color:var(--accent);color:var(--text)}
.viral-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;max-height:420px;overflow-y:auto}
.viral-card{display:flex;align-items:center;gap:10px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:10px 12px;text-decoration:none;color:var(--text)}
.viral-card[hidden],.viral-nenhum[hidden]{display:none}
.viral-card:hover{border-color:var(--accent)}
.viral-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.viral-autor{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.viral-tags{display:flex;align-items:center;gap:6px;min-width:0}
.viral-tags:empty{display:none}`;

export function mensagemViralAdmin(q) {
  const ok = {
    "viral": "🔥 Post viral salvo.",
    "viral-repetido": "Esse post já estava salvo. As etiquetas preenchidas foram atualizadas.",
    "viral-removido": "🗑️ Post viral removido.",
    "viral-editado": "🏷️ Etiquetas atualizadas.",
    "nicho-criado": "🏷️ Nicho disponível.",
    "nicho-renomeado": "🏷️ Nicho renomeado.",
    "nicho-juntado": "🏷️ Os dois nichos foram juntados.",
    "nicho-alternado": "🏷️ Visibilidade do nicho alterada.",
  }[q.ok];
  if (ok) return `<div class="msg ok">${ok}</div>`;
  const erro = {
    "viral-invalido": "⚠️ Use o link de um post do TikTok, Instagram ou YouTube Shorts.",
    "nicho-invalido": `⚠️ Nicho inválido ou limite atingido. Use até ${NICHO_MAX} caracteres.`,
  }[q.erro];
  return erro ? `<div class="msg err">${erro}</div>` : null;
}

// ─── Rotas ──────────────────────────────────────────────────────────────────

// Vazio é permitido; o que vier preenchido precisa ser um texto aproveitável.
function nichoInvalido(texto) {
  if (texto === undefined || texto === null) return false;
  return typeof texto !== "string" || (texto.trim() !== "" && !normalizarNicho(texto));
}

export function registrarRotasVirais(app, query) {
  const falhaApi = (res, contexto, err) => {
    if (err instanceof ErroDeEntrada) return res.status(400).json({ error: err.message });
    console.error(`[VIRAIS] ${contexto}:`, err.message);
    return res.status(500).json({ error: "Internal server error" });
  };

  // Rota de formulário do Admin: executa e volta com o aviso certo.
  const noAdmin = (caminho, acao) => app.post(caminho, async (req, res) => {
    try {
      res.redirect(`/admin?${await acao(req.body || {})}`);
    } catch (err) {
      if (err instanceof ErroDeEntrada) return res.redirect("/admin?erro=nicho-invalido#virais");
      console.error(`[VIRAIS] ${caminho}:`, err.message);
      res.redirect("/admin?erro=erro-interno");
    }
  });

  app.get("/api/nichos", async (_req, res) => {
    try {
      const nichos = await listarNichos(query);
      res.json({ nichos: nichos.map(({ id, nome }) => ({ id, nome })) });
    } catch (err) {
      falhaApi(res, "erro ao listar nichos", err);
    }
  });

  app.get("/api/virais/consulta", async (req, res) => {
    const post = parseViralUrl(req.query?.url);
    if (!post) return res.status(400).json({ error: "Link não é um post do TikTok, Instagram ou YouTube Shorts." });
    try {
      const salvo = await consultarPostViral(query, post.url);
      res.json(salvo ? { salvo: true, ...salvo } : { salvo: false });
    } catch (err) {
      falhaApi(res, "erro ao consultar", err);
    }
  });

  // Usado pela extensão. Nicho, idioma, GEO e legenda são opcionais.
  app.post("/api/virais", async (req, res) => {
    const post = parseViralUrl(req.body?.url);
    if (!post) return res.status(400).json({ error: "Link não é um post do TikTok, Instagram ou YouTube Shorts." });
    if (nichoInvalido(req.body?.nicho)) return res.status(400).json({ error: `Nicho inválido (até ${NICHO_MAX} caracteres).` });
    const completo = { ...post, autor: post.autor || normalizarAutor(req.body?.autor) };
    const { nicho, idioma, geo, legenda } = req.body || {};
    try {
      res.json({ ...completo, ...(await salvarPostViral(query, { ...completo, nicho, idioma, geo, legenda })) });
    } catch (err) {
      falhaApi(res, "erro ao salvar", err);
    }
  });

  app.post("/api/virais/remover", async (req, res) => {
    try {
      res.json({ removido: await removerPostViral(query, req.body?.id) });
    } catch (err) {
      falhaApi(res, "erro ao remover", err);
    }
  });

  noAdmin("/admin/virais/salvar", async (body) => {
    const post = parseViralUrl(body.url);
    if (!post) return "erro=viral-invalido#virais";
    if (nichoInvalido(body.nicho)) return "erro=nicho-invalido#virais";
    const { criado } = await salvarPostViral(query, {
      ...post, autor: normalizarAutor(body.autor) || post.autor, nicho: body.nicho, idioma: body.idioma, geo: body.geo,
    });
    return `ok=${criado ? "viral" : "viral-repetido"}#virais`;
  });

  noAdmin("/admin/virais/editar", async (body) => {
    if (nichoInvalido(body.nicho)) return "erro=nicho-invalido#virais";
    await editarPostViral(query, body.id, body);
    return "ok=viral-editado#virais";
  });

  noAdmin("/admin/virais/remover", async (body) => {
    await removerPostViral(query, body.id);
    return "ok=viral-removido#virais";
  });

  noAdmin("/admin/nichos/criar", async (body) =>
    (await obterNicho(query, body.nome)) ? "ok=nicho-criado#virais" : "erro=nicho-invalido#virais");

  noAdmin("/admin/nichos/renomear", async (body) => {
    const resultado = await renomearNicho(query, body.id, body.nome);
    return resultado ? `ok=nicho-${resultado}#virais` : "erro=nicho-invalido#virais";
  });

  noAdmin("/admin/nichos/alternar", async (body) => {
    await alternarNicho(query, body.id);
    return "ok=nicho-alternado#virais";
  });
}
