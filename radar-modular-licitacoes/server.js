const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function loadLocalEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    const value = rawValue.replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

loadLocalEnv();

const PORT = process.env.PORT || 3000;
const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";
const PNCP_GESTAO = "https://pncp.gov.br/api/pncp/v1";
const PORTAL_TRANSPARENCIA_API = "https://api.portaldatransparencia.gov.br/api-de-dados";
const DOU_SEARCH = "https://www.in.gov.br/consulta/-/buscar/dou";
const BLL_PUBLIC_SEARCH = "https://bllcompras.com/Process/ProcessSearchPublic?param1=0";
const SISLOG_GO_SEARCH = "https://sislog.go.gov.br/PanelAquisicao?interno=sim";
const SISLOG_GO_LIST = "https://sislog.go.gov.br/PanelAquisicao/ListarAquisicoes";
const DOWNLOAD_DIR = path.join(__dirname, "work", "editais");

fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

const defaultKeywords = [
  "construcao modular",
  "sistema modular",
  "modulo habitacional",
  "unidade modular",
  "salas modulares",
  "pre-fabricado",
  "pre moldado",
  "container",
  "steel frame",
  "wood frame",
  "painel isotermico"
];

const scoringTags = {
  strong: [
    "construcao modular",
    "sistema modular",
    "ambiente modular",
    "edificacao modular",
    "modulo habitacional",
    "unidade modular",
    "salas modulares",
    "sala modular",
    "predio modular",
    "predio pre-fabricado",
    "obra modular",
    "projeto modular",
    "construcao industrializada",
    "sistema construtivo industrializado",
    "unidade habitacional",
    "unidades habitacionais",
    "provisao de unidades habitacionais",
    "habitacao de interesse social",
    "moradia popular",
    "escola",
    "unidade escolar",
    "educacao infantil",
    "unidade de ensino",
    "creche",
    "modulo escolar",
    "creche modular",
    "ubs modular",
    "unidade de saude modular"
  ],
  construction: [
    "obra",
    "construcao",
    "construir",
    "execucao",
    "execucao de obra",
    "servicos de engenharia",
    "engenharia",
    "instalacao",
    "montagem",
    "implantacao",
    "fornecimento e instalacao",
    "edificacao",
    "projeto executivo",
    "projeto arquitetonico",
    "base civil",
    "estrutura metalica",
    "fundacao",
    "terraplenagem",
    "habitacional"
  ],
  material: [
    "pre-fabricado",
    "pre moldado",
    "pre-fabricada",
    "pre moldada",
    "container habitacional",
    "container modular",
    "conteiner habitacional",
    "conteiner",
    "steel frame",
    "wood frame",
    "painel isotermico",
    "painel termoacustico",
    "painel sandwich",
    "modulo construtivo",
    "estrutura modular",
    "sistema construtivo"
  ],
  official: [
    "pregao",
    "edital",
    "licitacao",
    "registro de precos",
    "contratacao",
    "termo de referencia",
    "aviso de licitacao"
  ],
  negative: [
    "aquisicao de material",
    "aquisicao de materiais",
    "aquisicao das obras literarias",
    "obra literaria",
    "obras literarias",
    "livro",
    "livros",
    "material de consumo",
    "material de expediente",
    "material escolar",
    "materiais pedagogicos",
    "brinquedos",
    "playgrounds",
    "assistencia tecnica",
    "material hospitalar",
    "equipamento de informatica",
    "equipamentos de informatica",
    "suprimentos",
    "pneus",
    "combustiveis",
    "oleo diesel",
    "gasolina",
    "medicamentos",
    "generos alimenticios",
    "merenda escolar",
    "hortifrutigranjeiros",
    "mudas",
    "reagente",
    "veiculos",
    "frota",
    "manutencao de veiculos",
    "container de lixo",
    "contentor de lixo",
    "cacamba",
    "coletor",
    "lixeira",
    "recipiente",
    "transporte de container",
    "locacao de container",
    "aluguel de container",
    "container para canteiro",
    "canteiro de obras",
    "locacao de cacamba",
    "container refrigerado",
    "container maritimo usado"
  ]
};

const defaultScoringConfig = {
  version: 3,
  minimumScore: 0,
  noConstructionPenalty: 35,
  valueBonusMid: 5,
  valueBonusHigh: 10,
  pregaoBonus: 4,
  groups: {
    strong: { label: "Projeto modular/correlato", weight: 42, tags: scoringTags.strong },
    construction: { label: "Obra, projeto ou instalacao", weight: 18, tags: scoringTags.construction },
    material: { label: "Sistema construtivo modular", weight: 18, tags: scoringTags.material },
    official: { label: "Contexto oficial", weight: 4, tags: scoringTags.official },
    negative: { label: "Excluir compras comuns", weight: -80, tags: scoringTags.negative }
  }
};

function sendJson(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(body, null, 2));
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(__dirname, "public", safePath);

  if (!filePath.startsWith(path.join(__dirname, "public"))) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    };
    res.writeHead(200, { "content-type": types[ext] || "application/octet-stream" });
    res.end(data);
  });
}

function yyyymmdd(input) {
  return String(input || "").replaceAll("-", "");
}

function ddmmyyyy(input) {
  const [year, month, day] = String(input || "").split("-");
  return year && month && day ? `${day}-${month}-${year}` : String(input || "");
}

function ddmmslashyyyy(input) {
  const [year, month, day] = String(input || "").split("-");
  return year && month && day ? `${day}/${month}/${year}` : String(input || "");
}

function isoToday() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(input, days) {
  const date = new Date(`${dateOnly(input)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoToday();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function resolveDateRange(params) {
  const requestedStartDate = dateOnly(params.get("startDate") || isoToday());
  const requestedEndDate = dateOnly(params.get("endDate") || isoToday());
  const today = isoToday();
  const startDate = requestedStartDate > today ? today : requestedStartDate;
  const endDate = requestedEndDate > today ? today : requestedEndDate;
  return {
    startDate,
    endDate: startDate > endDate ? startDate : endDate
  };
}

function resolvePncpProposalDate(params, startDate) {
  const explicitDate = dateOnly(params.get("pncpProposalUntil") || "");
  return explicitDate || addDaysIso(startDate || isoToday(), 90);
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function parseTags(value) {
  return unique(
    String(value || "")
      .split(/[,;\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

function containsTag(text, tag) {
  const normalizedTag = normalizeText(tag);
  return Boolean(normalizedTag) && text.includes(normalizedTag);
}

function toNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeGroup(group, fallback) {
  return {
    label: String(group?.label || fallback.label || ""),
    weight: toNumber(group?.weight, fallback.weight),
    tags: parseTags(Array.isArray(group?.tags) ? group.tags.join(",") : group?.tags || fallback.tags.join(","))
  };
}

function getScoringConfig(params) {
  const raw = params.get("tagConfig");
  if (!raw) return defaultScoringConfig;
  try {
    const parsed = JSON.parse(raw);
    return {
      version: defaultScoringConfig.version,
      minimumScore: toNumber(parsed.minimumScore, defaultScoringConfig.minimumScore),
      noConstructionPenalty: toNumber(parsed.noConstructionPenalty, defaultScoringConfig.noConstructionPenalty),
      valueBonusMid: toNumber(parsed.valueBonusMid, defaultScoringConfig.valueBonusMid),
      valueBonusHigh: toNumber(parsed.valueBonusHigh, defaultScoringConfig.valueBonusHigh),
      pregaoBonus: toNumber(parsed.pregaoBonus, defaultScoringConfig.pregaoBonus),
      groups: Object.fromEntries(
        Object.entries(defaultScoringConfig.groups).map(([key, fallback]) => [
          key,
          normalizeGroup(parsed.groups?.[key], fallback)
        ])
      )
    };
  } catch {
    return defaultScoringConfig;
  }
}

function configuredKeywords(config) {
  return unique(
    Object.entries(config.groups)
      .filter(([key]) => key !== "negative" && key !== "official")
      .flatMap(([, group]) => group.tags)
  );
}

function getPurchaseKey(item) {
  return {
    cnpj: item?.orgaoEntidade?.cnpj || item?.unidadeOrgao?.codigoUnidade || "",
    ano: item?.anoCompra || item?.ano || "",
    sequencial: item?.sequencialCompra || item?.numeroControlePNCP?.split("-").pop()?.split("/")[0] || ""
  };
}

function getPncpPublicUrl(item) {
  const key = getPurchaseKey(item);
  if (!key.cnpj || !key.ano || !key.sequencial) return "";
  return `https://pncp.gov.br/app/editais/${encodeURIComponent(key.cnpj)}/${encodeURIComponent(key.ano)}/${encodeURIComponent(key.sequencial)}`;
}

function scoreOpportunity(item, keywords, config = defaultScoringConfig) {
  const text = normalizeText([
    item.objetoCompra,
    item.informacaoComplementar,
    item.modalidadeNome,
    item.modoDisputaNome,
    item.orgaoEntidade?.razaoSocial,
    item.title,
    item.summary,
    item.body
  ].join(" "));
  const userTags = Array.isArray(keywords) ? keywords : parseTags(keywords);
  const userHits = userTags.filter((kw) => containsTag(text, kw));
  const strongHits = config.groups.strong.tags.filter((kw) => containsTag(text, kw));
  const constructionHits = config.groups.construction.tags.filter((kw) => containsTag(text, kw));
  const materialHits = config.groups.material.tags.filter((kw) => containsTag(text, kw));
  const officialHits = config.groups.official.tags.filter((kw) => containsTag(text, kw));
  const negativeHits = config.groups.negative.tags.filter((kw) => containsTag(text, kw));
  const hits = unique([...userHits, ...strongHits, ...constructionHits, ...materialHits, ...officialHits]);
  const value = Number(item.valorTotalEstimado || item.valorTotalHomologado || 0);
  const openingDate = item.dataAberturaProposta || item.dataEncerramentoProposta || item.dataPublicacaoPncp || item.publicationDate;
  const hasPregao = normalizeText(item.modalidadeNome).includes("pregao") || officialHits.includes("pregao");
  const hasWorkSignal = constructionHits.length > 0;
  const hasModularSignal = strongHits.length > 0 || materialHits.length > 0;
  const hardExcluded = negativeHits.length > 0;
  const eligible = hasWorkSignal && hasModularSignal && !hardExcluded;
  const contextBonus = officialHits.length ? Math.max(0, config.groups.official.weight) : 0;
  const modularScore =
    strongHits.length * config.groups.strong.weight +
    materialHits.length * config.groups.material.weight +
    constructionHits.length * config.groups.construction.weight;
  const noConstructionPenalty = !constructionHits.length && !strongHits.length ? config.noConstructionPenalty : 0;
  const penalty = Math.abs(Math.min(0, config.groups.negative.weight)) * negativeHits.length + noConstructionPenalty;
  const score = eligible
    ? Math.max(
        0,
        Math.min(
          100,
          modularScore +
            contextBonus +
            (hasPregao ? config.pregaoBonus : 0) +
            (value > 500000 ? config.valueBonusHigh : value > 100000 ? config.valueBonusMid : 0) -
            penalty
        )
      )
    : 0;

  return {
    score,
    hits,
    userHits,
    strongHits,
    constructionHits,
    materialHits,
    officialHits,
    negativeHits,
    eligible,
    relevanceReason: eligible
      ? "Obra/projeto com sinal modular ou correlato"
      : hardExcluded
        ? "Excluido por compra comum/material/equipamento"
        : !hasWorkSignal
          ? "Sem contexto de obra, projeto ou instalacao"
          : "Sem sinal modular ou correlato",
    weights: {
      strong: config.groups.strong.weight,
      construction: config.groups.construction.weight,
      material: config.groups.material.weight,
      official: config.groups.official.weight,
      negative: config.groups.negative.weight
    },
    openingDate,
    recommendation: score >= 75 ? "Alta prioridade" : score >= 50 ? "Avaliar com atencao" : "Baixa aderencia inicial"
  };
}

function hasPositiveModularWorkScore(item) {
  return Number(item?.triage?.score || 0) > 0;
}

function pncpHeaders(extraHeaders = {}) {
  return {
    accept: "*/*",
    "user-agent": "licitacoes-modulares-mvp/1.1",
    ...extraHeaders
  };
}

function portalTransparenciaHeaders(extraHeaders = {}) {
  const apiKey = process.env.TRANSPARENCIA_API_KEY || process.env.PNCP_API_KEY;
  return {
    accept: "application/json",
    "user-agent": "licitacoes-modulares-mvp/1.4",
    ...(apiKey ? { "chave-api-dados": apiKey } : {}),
    ...extraHeaders
  };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientPncpError(error) {
  const message = String(error?.message || "");
  return error?.name === "TimeoutError" || error?.name === "AbortError" || /PNCP 5\d\d|JDBC Connection|HikariPool|timed out|banco de dados/i.test(message);
}

async function pncpFetch(url, options = {}) {
  const retries = Math.max(0, Number(options.retries ?? 1));
  const timeoutMs = Math.max(5000, Number(options.timeoutMs ?? 15000));
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: pncpHeaders(),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`PNCP ${response.status}: ${body.slice(0, 300)}`);
      }
      if (response.status === 204) {
        return { data: [], totalRegistros: 0, totalPaginas: 0, numeroPagina: 0, paginasRestantes: 0, empty: true };
      }
      return response.json();
    } catch (error) {
      lastError = error;
      if (attempt >= retries || !isTransientPncpError(error)) break;
      await wait(900 * (attempt + 1));
    }
  }

  throw lastError;
}

function summarizePncpError(error, modalityCode, page) {
  const message = String(error?.message || "Erro nao informado");
  const modalityLabel = modalityCode || "todas";
  let normalized = message;
  if (error?.name === "TimeoutError" || error?.name === "AbortError" || /aborted|timeout/i.test(message)) {
    normalized = "PNCP demorou demais para responder. Tente novamente em alguns minutos.";
  } else if (/PNCP 503|Service Unavailable|No server is available/i.test(message)) {
    normalized = "PNCP indisponivel no momento: nenhum servidor respondeu a requisicao. Tente novamente em alguns minutos.";
  } else if (/PNCP 5\d\d/i.test(message)) {
    normalized = "PNCP retornou erro interno temporario. Tente novamente em alguns minutos.";
  } else if (message.includes("Failed to obtain JDBC Connection") || message.includes("HikariPool")) {
    normalized = "PNCP indisponivel/sobrecarregado: falha ao obter conexao com banco de dados.";
  }
  return `Modalidade ${modalityLabel}, pagina ${page}: ${normalized}`;
}

async function searchPncp(params) {
  const { startDate, endDate } = resolveDateRange(params);
  const page = Number(params.get("page") || "1");
  const scanPages = Math.max(1, Math.min(8, Number(params.get("scanPages") || 2)));
  const size = String(Math.max(10, Math.min(50, Number(params.get("size") || 50))));
  const modality = params.get("modality") || "6";
  const pncpMode = normalizeText(params.get("pncpMode") || "proposta");
  const useProposalEndpoint = pncpMode !== "publicacao";
  const scoringConfig = getScoringConfig(params);
  const keywords = parseTags(params.get("keywords") || configuredKeywords(scoringConfig).join(","));

  if (!startDate) {
    return { error: "Informe startDate no formato YYYY-MM-DD." };
  }

  const modalities = modality === "all" ? ["4", "5", "6", "7", "8", "9"] : [modality];
  const proposalUntil = resolvePncpProposalDate(params, startDate);
  const pages = [];
  const pncpErrors = [];
  const sourceUrls = [];
  let totalRegistros = 0;
  let totalPages = null;

  for (const modalityCode of modalities) {
    const url = new URL(`${PNCP_CONSULTA}/contratacoes/${useProposalEndpoint ? "proposta" : "publicacao"}`);
    if (useProposalEndpoint) {
      url.searchParams.set("dataFinal", yyyymmdd(proposalUntil));
    } else {
      url.searchParams.set("dataInicial", yyyymmdd(startDate));
      url.searchParams.set("dataFinal", yyyymmdd(endDate));
    }
    url.searchParams.set("pagina", String(page));
    url.searchParams.set("tamanhoPagina", size);
    if (modalityCode) url.searchParams.set("codigoModalidadeContratacao", modalityCode);
    sourceUrls.push(url.toString());

    for (let currentPage = page; currentPage < page + scanPages; currentPage += 1) {
      url.searchParams.set("pagina", String(currentPage));
      let raw = null;
      try {
        raw = await pncpFetch(url, { retries: modalities.length > 1 ? 0 : 1 });
      } catch (error) {
        pncpErrors.push({ source: "PNCP", error: summarizePncpError(error, modalityCode, currentPage) });
        break;
      }
      const pageData = Array.isArray(raw?.data) ? raw.data : Array.isArray(raw) ? raw : [];
      pages.push(...pageData);
      totalRegistros += Number(raw?.totalRegistros || 0);
      totalPages = Math.max(totalPages || 0, Number(raw?.totalPaginas || 0)) || totalPages;
      if (raw?.totalPaginas && currentPage >= raw.totalPaginas) break;
    }
  }

  const dedupedPages = [...new Map(pages.map((item) => [
    item.numeroControlePNCP || `${getPurchaseKey(item).cnpj}-${getPurchaseKey(item).ano}-${getPurchaseKey(item).sequencial}`,
    item
  ])).values()];

  const results = dedupedPages
    .map((item) => ({
      ...item,
      source: "PNCP",
      triage: scoreOpportunity(item, keywords, scoringConfig),
      purchaseKey: getPurchaseKey(item),
      pregaoUrl: getPncpPublicUrl(item)
    }))
    .filter(hasPositiveModularWorkScore)
    .sort((a, b) => b.triage.score - a.triage.score);

  return {
    source: "PNCP",
    sourceUrl: sourceUrls.join(" | "),
    total: totalRegistros || dedupedPages.length,
    totalPages,
    page,
    scannedPages: scanPages,
    pncpMode: useProposalEndpoint ? "proposta" : "publicacao",
    proposalUntil: useProposalEndpoint ? proposalUntil : null,
    scannedModalities: modalities,
    keywords,
    errors: pncpErrors,
    results
  };
}

function getPortalOrgaos(params) {
  const defaults = "26000,36000,39000,53000,56000,30000,52000";
  return parseTags(params.get("portalOrgaos") || process.env.TRANSPARENCIA_ORGAOS || defaults).slice(0, 12);
}

function summarizePortalError(error, codigoOrgao, page) {
  const message = String(error?.message || "Erro nao informado");
  const normalized = error?.name === "TimeoutError" || error?.name === "AbortError" || /aborted|timeout/i.test(message)
    ? "Portal da Transparencia demorou demais para responder."
    : message;
  return `Orgao ${codigoOrgao}, pagina ${page}: ${normalized}`;
}

async function portalTransparenciaFetch(url, options = {}) {
  const timeoutMs = Math.max(5000, Number(options.timeoutMs ?? 15000));
  const response = await fetch(url, {
    headers: portalTransparenciaHeaders(),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Portal Transparencia ${response.status}: ${body.slice(0, 300)}`);
  }
  return response.json();
}

function normalizePortalLicitacao(item, codigoOrgao) {
  const licitacao = item.licitacao || {};
  const unidadeGestora = item.unidadeGestora || {};
  const orgaoMaximo = unidadeGestora.orgaoMaximo || {};
  const orgaoVinculado = unidadeGestora.orgaoVinculado || {};
  const municipio = item.municipio || {};
  const uf = municipio.uf || {};
  const objeto = licitacao.objeto || "";
  const processo = licitacao.numeroProcesso ? `Processo ${licitacao.numeroProcesso}` : "";
  const numero = licitacao.numero ? `Licitacao ${licitacao.numero}` : "";
  const situacao = item.situacaoCompra ? `Situacao ${item.situacaoCompra}` : "";
  const contato = licitacao.contatoResponsavel ? `Contato ${licitacao.contatoResponsavel}` : "";
  const sourceUrl = item.id
    ? `${PORTAL_TRANSPARENCIA_API}/licitacoes/${encodeURIComponent(item.id)}`
    : `${PORTAL_TRANSPARENCIA_API}/licitacoes`;

  return {
    ...item,
    source: "Portal Transparencia",
    objetoCompra: objeto,
    informacaoComplementar: [numero, processo, situacao, contato].filter(Boolean).join(" | "),
    modalidadeNome: item.modalidadeLicitacao || "Licitacao Federal",
    dataAberturaProposta: item.dataAbertura || item.dataPublicacao || item.dataReferencia,
    dataPublicacaoPncp: item.dataPublicacao || item.dataReferencia,
    valorTotalEstimado: item.valor,
    orgaoEntidade: {
      razaoSocial: orgaoVinculado.nome || orgaoMaximo.nome || unidadeGestora.nome || `Orgao ${codigoOrgao}`
    },
    unidadeOrgao: {
      codigoUnidade: unidadeGestora.codigo || codigoOrgao,
      nomeUnidade: unidadeGestora.nome || orgaoVinculado.nome || orgaoMaximo.nome || `Orgao ${codigoOrgao}`,
      ufNome: uf.sigla || uf.nome || municipio.nomeIBGE || ""
    },
    uf: uf.sigla || uf.nome || "",
    title: objeto,
    summary: [objeto, numero, processo, situacao, unidadeGestora.nome, orgaoVinculado.nome, orgaoMaximo.nome].filter(Boolean).join(" | "),
    url: sourceUrl,
    pregaoUrl: sourceUrl
  };
}

async function searchPortalTransparencia(params, keywords) {
  const { startDate, endDate } = resolveDateRange(params);
  const page = Number(params.get("page") || "1");
  const scanPages = Math.max(1, Math.min(5, Number(params.get("scanPages") || 2)));
  const scoringConfig = getScoringConfig(params);
  const orgaos = getPortalOrgaos(params);
  const errors = [];
  const sourceUrls = [];
  const rows = [];

  if (!process.env.TRANSPARENCIA_API_KEY && !process.env.PNCP_API_KEY) {
    return {
      source: "Portal Transparencia",
      sourceUrl: `${PORTAL_TRANSPARENCIA_API}/licitacoes`,
      total: 0,
      errors: [{ source: "Portal Transparencia", error: "Configure TRANSPARENCIA_API_KEY ou PNCP_API_KEY para enviar o header chave-api-dados." }],
      results: []
    };
  }

  for (const codigoOrgao of orgaos) {
    for (let currentPage = page; currentPage < page + scanPages; currentPage += 1) {
      const url = new URL(`${PORTAL_TRANSPARENCIA_API}/licitacoes`);
      url.searchParams.set("codigoOrgao", codigoOrgao);
      url.searchParams.set("pagina", String(currentPage));
      url.searchParams.set("dataInicial", ddmmslashyyyy(startDate));
      url.searchParams.set("dataFinal", ddmmslashyyyy(endDate));
      sourceUrls.push(url.toString());

      try {
        const raw = await portalTransparenciaFetch(url);
        const pageData = Array.isArray(raw) ? raw : raw?.data || [];
        rows.push(...pageData.map((item) => normalizePortalLicitacao(item, codigoOrgao)));
        if (!pageData.length) break;
      } catch (error) {
        errors.push({ source: "Portal Transparencia", error: summarizePortalError(error, codigoOrgao, currentPage) });
        break;
      }
    }
  }

  const dedupedRows = [...new Map(rows.map((item) => [
    item.id || `${item.unidadeOrgao?.codigoUnidade}-${item.licitacao?.numero}-${item.licitacao?.numeroProcesso}-${item.dataAbertura}`,
    item
  ])).values()];

  const results = dedupedRows
    .map((item) => ({
      ...item,
      triage: scoreOpportunity(item, keywords, scoringConfig)
    }))
    .filter(hasPositiveModularWorkScore)
    .sort((a, b) => b.triage.score - a.triage.score);

  return {
    source: "Portal Transparencia",
    sourceUrl: sourceUrls.slice(0, 8).join(" | "),
    total: dedupedRows.length,
    page,
    scannedPages: scanPages,
    scannedOrgaos: orgaos,
    errors,
    results
  };
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([a-f0-9]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function cleanHtml(value) {
  return decodeHtml(value)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dateOnly(value) {
  return String(value || "").slice(0, 10);
}

function parseBrazilianDate(value) {
  const match = String(value || "").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!match) return null;
  const [, day, month, year, hour = "00", minute = "00"] = match;
  return new Date(`${year}-${month}-${day}T${hour}:${minute}:00`);
}

function isBetweenDate(value, startDate, endDate) {
  const parsed = parseBrazilianDate(value);
  if (!parsed || !startDate || !endDate) return true;
  const start = new Date(`${dateOnly(startDate)}T00:00:00`);
  const end = new Date(`${dateOnly(endDate)}T23:59:59`);
  return parsed >= start && parsed <= end;
}

function extractHtmlResults(html) {
  const blocks = html.split(/<article|class=["']resultado-busca["']|class=["']resultados-wrapper["']/i).slice(1);
  const candidates = blocks.length ? blocks : html.split(/<h5|<h3/i).slice(1);
  return candidates.slice(0, 30).map((block) => {
    const linkMatch = block.match(/href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    const rawTitle = linkMatch?.[2] || block.match(/<h\d[^>]*>([\s\S]*?)<\/h\d>/i)?.[1] || "";
    const dateMatch = block.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
    const cleaned = cleanHtml(block);
    const href = linkMatch?.[1] || "";
    return {
      source: "DOU",
      title: decodeHtml(rawTitle).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || cleaned.slice(0, 120),
      summary: cleaned.slice(0, 700),
      publicationDate: dateMatch?.[1] || "",
      url: href.startsWith("http") ? href : href ? `https://www.in.gov.br${href}` : DOU_SEARCH
    };
  }).filter((item) => item.title || item.summary);
}

function extractBllRows(html) {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((match) => match[1]);
  return rows.map((row) => {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => match[1]);
    if (cells.length < 8) return null;
    const href = cells[0].match(/href=["']([^"']+)["']/i)?.[1] || "";
    const url = href.startsWith("http") ? href : href ? `https://bllcompras.com${href}` : BLL_PUBLIC_SEARCH;
    return {
      source: "BLL",
      promoter: cleanHtml(cells[1]),
      number: cleanHtml(cells[2]),
      modality: cleanHtml(cells[3]),
      city: cleanHtml(cells[4]),
      status: cleanHtml(cells[5]),
      publicationDate: cleanHtml(cells[6]),
      disputeDate: cleanHtml(cells[7]),
      url
    };
  }).filter(Boolean);
}

async function enrichBllItem(item) {
  try {
    const response = await fetch(item.url, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "licitacoes-modulares-mvp/1.2"
      }
    });
    if (!response.ok) return item;
    const html = await response.text();
    const plain = cleanHtml(html);
    const objectMatch = plain.match(/OBJETO\s+(.+?)\s+OBSERVA(?:CAO|ÇÃO|ÇÃO)/i);
    const object = objectMatch?.[1]?.trim();
    return {
      ...item,
      object: object || item.object || "",
      body: plain.slice(0, 5000)
    };
  } catch {
    return item;
  }
}

async function searchBll(params, keywords) {
  const scoringConfig = getScoringConfig(params);
  const { startDate, endDate } = resolveDateRange(params);
  const scanLimit = Math.max(30, Math.min(200, Number(params.get("bllScanLimit") || params.get("size") || 120)));
  const enrichLimit = Math.max(20, Math.min(scanLimit, Number(params.get("bllEnrichLimit") || 80)));
  const response = await fetch(BLL_PUBLIC_SEARCH, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "user-agent": "licitacoes-modulares-mvp/1.2"
    }
  });
  if (!response.ok) throw new Error(`BLL ${response.status}`);
  const html = await response.text();
  const rows = extractBllRows(html)
    .filter((item) => isBetweenDate(item.disputeDate || item.publicationDate, startDate, endDate))
    .slice(0, scanLimit);
  const enriched = await Promise.all(rows.slice(0, enrichLimit).map(enrichBllItem));
  const enrichedByUrl = new Map(enriched.map((item) => [item.url, item]));

  const results = rows
    .map((item) => enrichedByUrl.get(item.url) || item)
    .map((item) => ({
      ...item,
      objetoCompra: item.object || `${item.number} - ${item.promoter}`,
      informacaoComplementar: `${item.modality} ${item.city} ${item.status} ${item.publicationDate} ${item.disputeDate} ${item.object || ""}`,
      modalidadeNome: item.modality,
      dataPublicacaoPncp: item.publicationDate,
      pregaoUrl: item.url,
      triage: scoreOpportunity(
        {
          ...item,
          objetoCompra: item.object || `${item.number} - ${item.promoter}`,
          informacaoComplementar: `${item.modality} ${item.city} ${item.status} ${item.publicationDate} ${item.disputeDate}`,
          modalidadeNome: item.modality,
          summary: item.object || "",
          body: item.body || ""
        },
        keywords,
        scoringConfig
      )
    }))
    .filter(hasPositiveModularWorkScore)
    .sort((a, b) => b.triage.score - a.triage.score);

  return {
    source: "BLL",
    sourceUrl: BLL_PUBLIC_SEARCH,
    total: rows.length,
    results
  };
}

function extractSislogRows(html) {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((match) => match[1]);
  return rows.map((row) => {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => match[1]);
    if (cells.length < 8 || cleanHtml(cells.join(" ")).includes("Nenhuma contratacao exibida")) return null;
    const href = cells[1].match(/href=["']([^"']+)["']/i)?.[1] || "";
    const url = href.startsWith("http") ? href : href ? `https://sislog.go.gov.br${href}` : SISLOG_GO_SEARCH;
    return {
      source: "SISLOG-GO",
      id: cleanHtml(cells[1]),
      number: cleanHtml(cells[2]),
      object: cleanHtml(cells[3]),
      promoter: cleanHtml(cells[4]),
      publicationDate: cleanHtml(cells[5]),
      modality: cleanHtml(cells[6]),
      status: cleanHtml(cells[7]),
      url
    };
  }).filter(Boolean);
}

async function searchSislogGo(params, keywords) {
  const scoringConfig = getScoringConfig(params);
  const { startDate, endDate } = resolveDateRange(params);
  const defaultSislogTerms = [
    "modular",
    "pre-fabricado",
    "pre moldado",
    "steel frame",
    "wood frame",
    "container modular",
    "construcao modular",
    "sistema construtivo",
    "unidade habitacional",
    "creche modular",
    "ubs modular"
  ];
  const searchTerms = unique(parseTags(params.get("sislogTerms") || defaultSislogTerms.join(",")).slice(0, 12));
  const terms = searchTerms.length ? searchTerms : [""];
  const rowsByKey = new Map();

  for (const term of terms) {
    const body = new URLSearchParams({
      ofertaCompras: term,
      comboModalidades: "",
      comboOrgaos: "",
      txtSequencial: "",
      txtDataInicioTramite: ddmmyyyy(startDate),
      txtDataFimTramite: ddmmyyyy(endDate),
      status: ""
    });
    const response = await fetch(SISLOG_GO_LIST, {
      method: "POST",
      headers: {
        accept: "text/html,*/*",
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "x-requested-with": "XMLHttpRequest",
        referer: SISLOG_GO_SEARCH,
        "user-agent": "licitacoes-modulares-mvp/1.3"
      },
      body
    });
    if (!response.ok) throw new Error(`SISLOG-GO ${response.status}`);
    const html = await response.text();
    extractSislogRows(html)
      .filter((item) => isBetweenDate(item.publicationDate, startDate, endDate))
      .forEach((item) => rowsByKey.set(item.id || item.url || `${item.number}-${item.object}`, item));
  }

  const rows = [...rowsByKey.values()];
  const results = rows
    .map((item) => ({
      ...item,
      objetoCompra: item.object || `${item.number} - ${item.promoter}`,
      informacaoComplementar: `${item.number} ${item.promoter} ${item.modality} ${item.status} ${item.publicationDate}`,
      modalidadeNome: item.modality,
      dataPublicacaoPncp: item.publicationDate,
      pregaoUrl: item.url,
      summary: item.object,
      triage: scoreOpportunity(
        {
          ...item,
          objetoCompra: item.object || `${item.number} - ${item.promoter}`,
          informacaoComplementar: `${item.number} ${item.promoter} ${item.modality} ${item.status} ${item.publicationDate}`,
          modalidadeNome: item.modality,
          summary: item.object,
          body: `${item.object} ${item.promoter} ${item.modality} ${item.status}`
        },
        keywords,
        scoringConfig
      )
    }))
    .filter(hasPositiveModularWorkScore)
    .sort((a, b) => b.triage.score - a.triage.score);

  return {
    source: "SISLOG-GO",
    sourceUrl: SISLOG_GO_SEARCH,
    total: rows.length,
    results
  };
}

async function searchDou(params, keywords) {
  const scoringConfig = getScoringConfig(params);
  const { startDate, endDate } = resolveDateRange(params);
  const defaultDouTerms = [
    "construcao modular",
    "sistema modular",
    "pre-fabricado",
    "pre moldado",
    "steel frame",
    "container modular",
    "unidade modular",
    "obra modular"
  ];
  const terms = unique(parseTags(params.get("douTerms") || defaultDouTerms.join(",")).slice(0, 8));
  const rowsByKey = new Map();
  const sourceUrls = [];

  for (const term of terms) {
    const url = new URL(DOU_SEARCH);
    url.searchParams.set("q", `${term} licitacao edital`);
    url.searchParams.set("s", "do3");
    url.searchParams.set("exactDate", "personalizado");
    url.searchParams.set("sortType", "0");
    url.searchParams.set("delta", "20");
    url.searchParams.set("currentPage", "1");
    url.searchParams.set("from", ddmmyyyy(startDate));
    url.searchParams.set("to", ddmmyyyy(endDate));
    sourceUrls.push(url.toString());

    const response = await fetch(url, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "licitacoes-modulares-mvp/1.1"
      }
    });
    if (!response.ok) throw new Error(`DOU ${response.status}`);
    const html = await response.text();
    extractHtmlResults(html).forEach((item) => {
      rowsByKey.set(item.url || `${item.title}-${item.publicationDate}`, item);
    });
  }

  const rows = [...rowsByKey.values()];
  const results = rows
    .map((item) => ({
      ...item,
      objetoCompra: item.title,
      informacaoComplementar: item.summary,
      modalidadeNome: normalizeText(item.summary).includes("pregao") ? "Pregao / aviso no DOU" : "Publicacao DOU",
      dataPublicacaoPncp: item.publicationDate,
      pregaoUrl: item.url,
      triage: scoreOpportunity(item, keywords, scoringConfig)
    }))
    .filter(hasPositiveModularWorkScore)
    .sort((a, b) => b.triage.score - a.triage.score);

  return {
    source: "DOU",
    sourceUrl: sourceUrls.join(" | "),
    total: rows.length,
    results
  };
}

async function searchAll(params) {
  const scoringConfig = getScoringConfig(params);
  const keywords = parseTags(params.get("keywords") || configuredKeywords(scoringConfig).join(","));
  const sources = parseTags(params.get("sources") || "pncp,dou,bll,sislog-go").map((source) => normalizeText(source));
  const responses = [];
  const errors = [];

  if (sources.includes("pncp")) {
    try {
      responses.push(await searchPncp(params));
    } catch (err) {
      errors.push({ source: "PNCP", error: err.message });
    }
  }

  if (sources.includes("portal-transparencia") || sources.includes("portal") || sources.includes("transparencia")) {
    try {
      responses.push(await searchPortalTransparencia(params, keywords));
    } catch (err) {
      errors.push({ source: "Portal Transparencia", error: err.message });
    }
  }

  if (sources.includes("dou")) {
    try {
      responses.push(await searchDou(params, keywords));
    } catch (err) {
      errors.push({ source: "DOU", error: err.message });
    }
  }

  if (sources.includes("bll")) {
    try {
      responses.push(await searchBll(params, keywords));
    } catch (err) {
      errors.push({ source: "BLL", error: err.message });
    }
  }

  if (sources.includes("sislog-go") || sources.includes("sisloggo") || sources.includes("sislog")) {
    try {
      responses.push(await searchSislogGo(params, keywords));
    } catch (err) {
      errors.push({ source: "SISLOG-GO", error: err.message });
    }
  }

  errors.push(...responses.flatMap((response) => response.errors || []));

  const results = responses.flatMap((response) => response.results || []).sort((a, b) => b.triage.score - a.triage.score);
  return {
    source: responses.map((response) => response.source).join(" + ") || "Nenhuma fonte",
    sources: responses.map((response) => ({
      source: response.source,
      total: response.total,
      matched: response.results?.length || 0,
      sourceUrl: response.sourceUrl
    })),
    errors,
    total: responses.reduce((sum, response) => sum + Number(response.total || 0), 0),
    keywords,
    results
  };
}

async function listFiles(cnpj, ano, sequencial) {
  const url = `${PNCP_GESTAO}/orgaos/${encodeURIComponent(cnpj)}/compras/${encodeURIComponent(ano)}/${encodeURIComponent(sequencial)}/arquivos`;
  const raw = await pncpFetch(url);
  return Array.isArray(raw) ? raw : raw?.data || [];
}

function fileNameFromResponse(response, fallback) {
  const cd = response.headers.get("content-disposition") || "";
  const match = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return decodeURIComponent(match?.[1] || fallback).replace(/[<>:"/\\|?*]+/g, "_");
}

async function downloadFile(file, cnpj, ano, sequencial) {
  const candidateUrls = [
    file.url,
    file.uri,
    file.link,
    file.arquivoUrl,
    file.urlDownload,
    file.sequencialDocumento ? `${PNCP_GESTAO}/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos/${file.sequencialDocumento}` : null,
    file.sequencialArquivo ? `${PNCP_GESTAO}/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos/${file.sequencialArquivo}` : null
  ].filter(Boolean);

  let lastError = null;
  for (const candidateUrl of candidateUrls) {
    try {
      const response = await fetch(candidateUrl, { headers: pncpHeaders() });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const arrayBuffer = await response.arrayBuffer();
      const fallback = file.nome || file.titulo || `edital-${crypto.randomUUID()}.bin`;
      const fileName = fileNameFromResponse(response, fallback);
      const finalPath = path.join(DOWNLOAD_DIR, fileName);
      fs.writeFileSync(finalPath, Buffer.from(arrayBuffer));
      return { fileName, path: finalPath, bytes: arrayBuffer.byteLength, url: candidateUrl };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("Nenhuma URL de download encontrada no arquivo do PNCP.");
}

function extractReadableText(filePath) {
  const buffer = fs.readFileSync(filePath);
  return buffer
    .toString("latin1")
    .replace(/[^\x20-\x7EÀ-ÿ\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 120000);
}

function heuristicAnalysis(text, item) {
  const normalized = normalizeText(text);
  const acervoPatterns = [
    "atestado de capacidade tecnica",
    "acervo tecnico",
    "cat",
    "certidao de acervo tecnico",
    "registro no crea",
    "registro no cau",
    "responsavel tecnico",
    "execucao de obra",
    "obra similar",
    "comprovacao de experiencia"
  ];
  const acervos = acervoPatterns.filter((pattern) => normalized.includes(pattern));
  const risks = [];
  if (normalized.includes("visita tecnica obrigatoria")) risks.push("Visita tecnica obrigatoria");
  if (normalized.includes("garantia de proposta")) risks.push("Garantia de proposta");
  if (normalized.includes("menor preco global")) risks.push("Disputa por menor preco global");
  if (normalized.includes("prazo") && normalized.includes("dias")) risks.push("Checar prazo de execucao no edital");

  const triage = scoreOpportunity(item || {}, defaultKeywords);
  const viabilityScore = Math.min(100, triage.score + acervos.length * 8 - risks.length * 7);
  return {
    mode: "heuristic",
    viabilityScore,
    decision: viabilityScore >= 70 ? "Vale participar" : viabilityScore >= 45 ? "Participar somente apos validacao tecnica" : "Nao priorizar",
    acervosTecnicosExigidos: acervos.length ? acervos : ["Nao identificado no texto extraido automaticamente"],
    riscos: risks,
    resumo: "Analise automatica baseada em tags, edital e metadados. Configure OPENAI_API_KEY para analise semantica completa."
  };
}

async function aiAnalysis(text, item) {
  if (!process.env.OPENAI_API_KEY) return heuristicAnalysis(text, item);

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content: "Voce analisa editais de licitacao para empresas de construcao modular. Responda somente JSON valido."
        },
        {
          role: "user",
          content: JSON.stringify({
            tarefa: "Identifique acervos tecnicos exigidos, riscos, aderencia a construcao modular e decisao de participacao.",
            metadados: item,
            trechoEdital: text.slice(0, 90000),
            formato: {
              viabilityScore: "0-100",
              decision: "Vale participar | Participar somente apos validacao tecnica | Nao priorizar",
              acervosTecnicosExigidos: ["lista objetiva"],
              riscos: ["lista objetiva"],
              oportunidades: ["lista objetiva"],
              resumo: "paragrafo curto"
            }
          })
        }
      ],
      temperature: 0.2
    })
  });

  if (!response.ok) throw new Error(`OpenAI ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const payload = await response.json();
  const content = payload.output_text || payload.output?.flatMap((o) => o.content || []).map((c) => c.text).join("\n") || "{}";
  return JSON.parse(content);
}

async function handleAnalyze(req, res) {
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > 2_000_000) req.destroy();
  });
  req.on("end", async () => {
    try {
      const payload = JSON.parse(body || "{}");
      const item = payload.item || {};
      if (item.source === "DOU" || item.source === "BLL" || item.source === "SISLOG-GO" || item.source === "Portal Transparencia") {
        const analysis = heuristicAnalysis(`${item.title || ""} ${item.summary || ""} ${item.object || ""} ${item.body || ""}`, item);
        sendJson(res, 200, {
          files: [],
          downloaded: {
            fileName: item.source === "BLL"
              ? "Processo BLL Compras"
              : item.source === "SISLOG-GO"
                ? "Contratacao SISLOG-GO"
                : item.source === "Portal Transparencia"
                  ? "Registro Portal da Transparencia"
                  : "Publicacao DOU",
            url: item.url
          },
          pregaoUrl: item.pregaoUrl || item.url,
          analysis
        });
        return;
      }

      const key = payload.purchaseKey || item.purchaseKey || getPurchaseKey(item);
      if (!key.cnpj || !key.ano || !key.sequencial) {
        sendJson(res, 400, { error: "Nao foi possivel identificar CNPJ, ano e sequencial da compra." });
        return;
      }

      const files = await listFiles(key.cnpj, key.ano, key.sequencial);
      const editalCandidates = files.filter((file) => normalizeText([file.nome, file.titulo, file.tipoDocumentoNome].join(" ")).match(/edital|termo|referencia|anexo/));
      const selected = editalCandidates[0] || files[0];
      if (!selected) {
        sendJson(res, 404, { error: "Nenhum arquivo encontrado no PNCP para esta contratacao.", files });
        return;
      }

      const downloaded = await downloadFile(selected, key.cnpj, key.ano, key.sequencial);
      const text = extractReadableText(downloaded.path);
      const analysis = await aiAnalysis(text, item);
      sendJson(res, 200, { files, downloaded, pregaoUrl: item.pregaoUrl || getPncpPublicUrl(item), analysis });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === "/api/config") {
      sendJson(res, 200, {
        defaultKeywords,
        scoringTags,
        defaultScoringConfig,
        pncpSwagger: "https://pncp.gov.br/api/consulta/swagger-ui/index.html",
        portalTransparenciaSwagger: "https://api.portaldatransparencia.gov.br/swagger-ui/index.html",
        douSearch: DOU_SEARCH,
        bllSearch: BLL_PUBLIC_SEARCH,
        sislogGoSearch: SISLOG_GO_SEARCH,
        hasOpenAiKey: Boolean(process.env.OPENAI_API_KEY)
      });
      return;
    }
    if (url.pathname === "/api/search") {
      const result = await searchAll(url.searchParams);
      sendJson(res, result.error ? 400 : 200, result);
      return;
    }
    if (url.pathname === "/api/analyze" && req.method === "POST") {
      await handleAnalyze(req, res);
      return;
    }
    serveStatic(req, res);
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`Plataforma de licitacoes em http://localhost:${PORT}`);
});

module.exports = server;
