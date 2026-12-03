// Posts virais no orgânico: reconhece a rede pelo link e padroniza a URL (para não duplicar).

export const PLATAFORMAS_VIRAIS = {
  tiktok:    { nome: "TikTok",         icone: "tiktok" },
  instagram: { nome: "Instagram",      icone: "instagram" },
  youtube:   { nome: "YouTube Shorts", icone: "youtubeshorts" },
};

// Logos oficiais servidas pela biblioteca Simple Icons (CDN), com versão fixa.
export function logoViralUrl(plataforma) {
  const info = PLATAFORMAS_VIRAIS[plataforma];
  return info ? `https://cdn.jsdelivr.net/npm/simple-icons@16.38.1/icons/${info.icone}.svg` : "";
}

// ─── Etiquetas: nicho (digitável), idioma e GEO ─────────────────────────────

export const NICHOS_PADRAO = ["Emagrecimento", "Diabetes", "Menopausa", "Renda extra", "Rejuvenescimento", "Relacionamento"];
export const NICHO_MAX = 40;

export const IDIOMAS = {
  en: "Inglês", es: "Espanhol", pt: "Português", fr: "Francês", de: "Alemão", it: "Italiano",
  nl: "Holandês", pl: "Polonês", sv: "Sueco", da: "Dinamarquês", no: "Norueguês", fi: "Finlandês",
  ro: "Romeno", cs: "Tcheco", el: "Grego", hu: "Húngaro", tr: "Turco", ru: "Russo", ar: "Árabe",
  he: "Hebraico", hi: "Hindi", id: "Indonésio", vi: "Vietnamita", th: "Tailandês", ja: "Japonês",
  ko: "Coreano", zh: "Chinês",
};

// "chave" ignora maiúsculas, acentos e espaços repetidos: é o que impede nicho duplicado.
export function normalizarNicho(texto) {
  const limpo = String(texto ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (!limpo || limpo.length > NICHO_MAX || !/[\p{L}\p{N}]/u.test(limpo)) return null;
  return {
    nome: limpo.charAt(0).toLocaleUpperCase("pt-BR") + limpo.slice(1),
    chave: limpo.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(),
  };
}

export function normalizarIdioma(codigo) {
  const base = String(codigo ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return /^[a-z]{2,3}$/.test(base) && base !== "und" ? base : null;
}

export function normalizarGeo(codigo) {
  const geo = String(codigo ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(geo) ? geo : null;
}

export function normalizarLegenda(texto) {
  const limpo = String(texto ?? "").replace(/\s+/g, " ").trim();
  return limpo ? limpo.slice(0, 500) : null;
}

export function normalizarAutor(autor) {
  const limpo = String(autor ?? "").trim().replace(/^@+/, "");
  return /^[A-Za-z0-9._-]{1,60}$/.test(limpo) ? limpo : null;
}

function post(plataforma, url, autor = null) {
  return { plataforma, url, autor: normalizarAutor(autor) };
}

function parseTiktok(host, path) {
  const video = path.match(/^\/@([\w.-]+)\/(video|photo)\/(\d+)/);
  if (video) return post("tiktok", `https://www.tiktok.com/@${video[1]}/${video[2]}/${video[3]}`, video[1]);
  const curto = host === "vm.tiktok.com" || host === "vt.tiktok.com"
    ? path.match(/^\/([\w-]+)/)
    : path.match(/^\/t\/([\w-]+)/);
  if (!curto) return null;
  const prefixo = host === "vm.tiktok.com" || host === "vt.tiktok.com" ? host : "www.tiktok.com/t";
  return post("tiktok", `https://${prefixo}/${curto[1]}/`);
}

function parseInstagram(path) {
  const share = path.match(/^\/share\/(?:(?:p|reel)\/)?([\w-]+)/);
  if (share) return post("instagram", `https://www.instagram.com${share[0]}/`);
  const match = path.match(/^\/(?:([\w.]+)\/)?(?:p|reel|reels|tv)\/([\w-]+)/);
  if (!match || match[2] === "audio") return null;
  return post("instagram", `https://www.instagram.com/p/${match[2]}/`, match[1]);
}

function parseYoutube(host, url) {
  const shorts = url.pathname.match(/^\/shorts\/([\w-]{6,20})/);
  if (shorts) return post("youtube", `https://www.youtube.com/shorts/${shorts[1]}`);
  const id = host === "youtu.be"
    ? url.pathname.slice(1).split("/")[0]
    : url.pathname === "/watch" ? url.searchParams.get("v") : null;
  return id && /^[\w-]{6,20}$/.test(id) ? post("youtube", `https://www.youtube.com/watch?v=${id}`) : null;
}

/** Devolve { plataforma, url, autor } ou null se o link não for de um post das três redes. */
export function parseViralUrl(raw) {
  const texto = String(raw ?? "").trim();
  if (!texto || texto.length > 600) return null;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(texto) ? texto : `https://${texto}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") return parseTiktok(host, url.pathname);
  if (host === "instagram.com") return parseInstagram(url.pathname);
  if (host === "youtube.com" || host === "youtu.be") return parseYoutube(host, url);
  return null;
}
