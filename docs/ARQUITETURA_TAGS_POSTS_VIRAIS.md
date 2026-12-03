# Posts virais: tags de nicho, idioma e GEO

Status em 27/11/2026: **implementado** (servidor e extensão 1.13.0).

## Objetivo
Saber de que nicho é cada post viral salvo, em qual idioma e GEO, sem perder a rapidez de salvar.

## Nichos: tocar ou digitar
Nichos iniciais: **Emagrecimento, Diabetes, Menopausa, Renda extra, Rejuvenescimento, Relacionamento**.

Há duas formas, as duas sempre visíveis no cartão:
1. **Tocar** em uma pílula.
2. **Digitar** no campo "Ou digite outro nicho" e apertar Enter ou "Salvar".

```
┌ Salvar post viral ────────────────── – ┐
│ tiktok.com/@perfil/video/730…          │
│ Idioma: Inglês ▾          GEO: US ▾    │
│                                        │
│ NICHO: toque em um                     │
│ (Emagrecimento) (Diabetes) (Menopausa) │
│ (Renda extra) (Rejuvenescimento)       │
│ (Relacionamento)                       │
│                                        │
│ Ou digite outro nicho:                 │
│ [ Digite aqui…              ] [Salvar] │
└────────────────────────────────────────┘
```

Para manter organizado:
- Ao digitar, o campo sugere os nichos que já existem.
- Maiúsculas, acentos e espaços sobrando não criam nicho novo ("emagrecimento " = "Emagrecimento").
- Nicho novo vira pílula para toda a equipe.
- No admin dá para renomear, juntar duplicados (ex.: "Emagrecer" em "Emagrecimento") e ocultar.

A lista fica no servidor; a extensão baixa e guarda cópia. Nicho novo não exige atualizar a extensão.

Os rastreamentos (`pages.nicho`) usam texto livre hoje. Unificar é um passo posterior, opcional.

## Cartão na página (extensão)
- Aparece no TikTok, Instagram e YouTube Shorts quando a extensão está ligada e um post está identificado (post aberto, Reels, Shorts ou o vídeo no meio do feed).
- Canto inferior direito, pequeno, pode ser minimizado (a escolha fica lembrada), some em tela cheia.
- Tocar na pílula salva direto; depois mostra "Salvo" e "Desfazer".
- O ícone da extensão não salva mais sozinho; o popup só avisa se algum envio falhar.
- Post já salvo: o cartão avisa e mostra o nicho atual; escolher outro corrige.
- Estilo isolado (Shadow DOM).

## Idioma e GEO
- Idioma: detector nativo do Chrome (`chrome.i18n.detectLanguage`) sobre a legenda. Legenda curta, só hashtags ou emojis = escolha manual (em frase curta o detector erra, então ele só preenche com segurança). Mede a legenda, não o áudio.
- GEO: não dá para deduzir do idioma (inglês pode ser EUA, Reino Unido, Canadá, Austrália). Manual, começa em US e lembra o último. Investigar se o TikTok expõe o país nos dados da página (não verificado).

## Servidor (alavanceservice-monitoramento)
- Tabela `nichos` (nome único após normalização, ativo).
- `posts_virais`: colunas opcionais `nicho_id`, `idioma`, `geo`, `legenda`. Posts antigos ficam "Sem nicho".
- `GET /api/nichos`; consulta dos posts já salvos; `POST /api/virais` aceita os campos novos (nicho por nome, criado se não existir) e atualiza as tags de um link existente.
- Admin: gerenciar nichos; editar nicho, idioma e GEO de cada post.
- Dashboard: filtro por nicho e idioma; cada cartão mostra logo da rede + nicho + idioma/GEO.
- Tabelas criadas automaticamente na inicialização.

## Extensão (vivalabs-extension)
- `viral_card.js`: o cartão (TikTok, Instagram, YouTube Shorts), junto com `viral_url.js` e `viral_page.js`.
- `viral_outbox.js`: fila de envio, lista de nichos e consulta de post salvo.

## Servidor: onde está
- `viral-web.js` (banco, rotas e telas) e `viral-posts.js` (regras de link, nicho, idioma e GEO).
- Testes de banco: `VIRAL_TEST_DATABASE_URL=... npm test`.

## O que foi conferido nos sites reais (27/11/2026, sem login)
- YouTube Shorts: legenda.
- TikTok: feed "Para você" (layout em coluna) e página de vídeo.
- Instagram: página de reel. **Com login (feed e Reels) ainda não foi conferido.**

## Risco
Mudanças de layout do TikTok/Instagram podem quebrar a leitura do feed e da legenda. Na dúvida, o cartão não salva post errado: pede para abrir o post.

## Fora do escopo
Redes chinesas e russa, crawlers, métricas de visualizações.
