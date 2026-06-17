const STORAGE_KEY = "radar-modular-tag-config";

const state = {
  results: [],
  config: null
};

const $ = (id) => document.getElementById(id);

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function money(value) {
  const number = Number(value || 0);
  if (!number) return "Valor nao informado";
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function setStatus(message) {
  $("status").textContent = message;
}

function parseTags(value) {
  return [...new Set(String(value || "").split(/[,;\n]/).map((item) => item.trim()).filter(Boolean))];
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function mergeConfig(saved, defaults) {
  const base = clone(defaults);
  if (!saved || !saved.groups || saved.version !== defaults.version) return base;
  base.minimumScore = 0;
  base.noConstructionPenalty = Number.isFinite(Number(saved.noConstructionPenalty)) ? Number(saved.noConstructionPenalty) : base.noConstructionPenalty;
  base.pregaoBonus = Number.isFinite(Number(saved.pregaoBonus)) ? Number(saved.pregaoBonus) : base.pregaoBonus;
  Object.keys(base.groups).forEach((key) => {
    const group = saved.groups[key];
    if (!group) return;
    base.groups[key].label = group.label || base.groups[key].label;
    base.groups[key].weight = Number.isFinite(Number(group.weight)) ? Number(group.weight) : base.groups[key].weight;
    base.groups[key].tags = Array.isArray(group.tags) ? group.tags : parseTags(group.tags);
  });
  return base;
}

function configuredKeywords(config = state.config) {
  return Object.entries(config.groups)
    .filter(([key]) => key !== "negative")
    .flatMap(([, group]) => group.tags);
}

function sourceLabel(item) {
  return item.source || "PNCP";
}

function pills(values, emptyLabel, className = "") {
  const list = values?.length ? values : [emptyLabel];
  return list.map((value) => `<span class="pill ${className}">${escapeHtml(value)}</span>`).join("");
}

function groupLabel(key) {
  return state.config?.groups?.[key]?.label || key;
}

function renderTabs() {
  document.querySelectorAll(".tab-button").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".tab-button").forEach((item) => item.classList.remove("active"));
      document.querySelectorAll(".tab-view").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      $(button.dataset.tab).classList.add("active");
    });
  });
}

function renderActiveTags() {
  const tags = configuredKeywords();
  $("activeTags").innerHTML = tags.map((tag) => `<span class="tag-chip">${escapeHtml(tag)}</span>`).join("");
  $("minimumScoreView").textContent = "> 0";
}

function renderSettings() {
  $("minimumScore").value = 0;
  $("noConstructionPenalty").value = state.config.noConstructionPenalty;
  $("pregaoBonus").value = state.config.pregaoBonus;

  const descriptions = {
    strong: "Termos diretos e correlatos: modular, unidades habitacionais, HIS, salas/UBS/creches modulares.",
    construction: "Termos obrigatorios de obra, execucao, projeto, engenharia, montagem ou implantacao.",
    material: "Sistemas construtivos que reforcam modularidade, como pre-fabricado, steel frame e paineis.",
    official: "Sinais de edital, pregao e contratacao publica.",
    negative: "Compras comuns que devem sair do radar: materiais, equipamentos, pneus, combustivel e itens de consumo."
  };

  $("tagEditor").innerHTML = Object.entries(state.config.groups).map(([key, group]) => `
    <article class="tag-card">
      <div class="tag-card-head">
        <div>
          <h3>${escapeHtml(group.label)}</h3>
          <p>${escapeHtml(descriptions[key] || "Grupo de tags configuravel.")}</p>
        </div>
        <label>
          Peso
          <input class="group-weight" data-group="${key}" type="number" step="1" value="${escapeHtml(group.weight)}">
        </label>
      </div>
      <label>
        Tags
        <textarea class="group-tags" data-group="${key}" rows="5">${escapeHtml(group.tags.join(", "))}</textarea>
      </label>
    </article>
  `).join("");
}

function readSettingsFromForm() {
  state.config.minimumScore = 0;
  state.config.noConstructionPenalty = Number($("noConstructionPenalty").value || 0);
  state.config.pregaoBonus = Number($("pregaoBonus").value || 0);

  document.querySelectorAll(".group-weight").forEach((input) => {
    state.config.groups[input.dataset.group].weight = Number(input.value || 0);
  });
  document.querySelectorAll(".group-tags").forEach((textarea) => {
    state.config.groups[textarea.dataset.group].tags = parseTags(textarea.value);
  });
}

function saveSettings() {
  readSettingsFromForm();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config));
  renderActiveTags();
  setStatus("Configuracao de tags salva. A proxima busca usara esses termos.");
}

function resetSettings() {
  state.config = clone(window.defaultScoringConfig);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config));
  renderSettings();
  renderActiveTags();
  setStatus("Configuracao padrao restaurada.");
}

function renderCards() {
  $("resultCount").textContent = state.results.length;
  $("cards").innerHTML = state.results.map((item, index) => {
    const title = item.objetoCompra || item.title || item.informacaoComplementar || "Objeto nao informado";
    const org = item.orgaoEntidade?.razaoSocial || item.unidadeOrgao?.nomeUnidade || sourceLabel(item);
    const opening = item.dataAberturaProposta || item.dataEncerramentoProposta || item.dataPublicacaoPncp || item.publicationDate || "Data nao informada";
    const triage = item.triage || {};
    const source = sourceLabel(item);
    const isDou = source === "DOU";
    const isBll = source === "BLL";
    const isSislog = source === "SISLOG-GO";
    const isPortal = source === "Portal Transparencia";
    const actionText = isBll || isSislog || isPortal ? "Analisar processo" : isDou ? "Analisar publicacao" : "Baixar e analisar edital";
    const pregaoUrl = item.pregaoUrl || item.url || "";
    const pregaoLink = pregaoUrl
      ? `<a class="button-link" href="${escapeHtml(pregaoUrl)}" target="_blank" rel="noreferrer">Pagina do pregao</a>`
      : "";

    return `
      <article class="card">
        <div class="card-head">
          <div>
            <div class="meta compact">
              <span class="pill source">${escapeHtml(sourceLabel(item))}</span>
              <span class="pill">${escapeHtml(item.modalidadeNome || "Modalidade nao informada")}</span>
            </div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(org)}</p>
          </div>
          <div class="score" title="Pontuacao por tags">${triage.score ?? 0}</div>
        </div>
        <div class="meta">
          <span class="pill">Abertura/Publicacao: ${escapeHtml(opening)}</span>
          <span class="pill">${money(item.valorTotalEstimado || item.valorTotalHomologado)}</span>
          <span class="pill">${escapeHtml(item.uf || item.unidadeOrgao?.ufNome || "")}</span>
        </div>
        <div class="evidence">
          <div>
            <strong>Regra de entrada</strong>
            <div class="meta compact"><span class="pill ${triage.eligible ? "source" : "danger"}">${escapeHtml(triage.relevanceReason || "sem avaliacao")}</span></div>
          </div>
          <div>
            <strong>${escapeHtml(groupLabel("strong"))}</strong>
            <div class="meta compact">${pills(triage.strongHits, "nenhuma")}</div>
          </div>
          <div>
            <strong>${escapeHtml(groupLabel("construction"))}</strong>
            <div class="meta compact">${pills(triage.constructionHits, "nenhum")}</div>
          </div>
          <div>
            <strong>${escapeHtml(groupLabel("material"))}</strong>
            <div class="meta compact">${pills(triage.materialHits, "nenhum")}</div>
          </div>
          <div>
            <strong>${escapeHtml(groupLabel("negative"))}</strong>
            <div class="meta compact">${pills(triage.negativeHits, "nenhuma", triage.negativeHits?.length ? "danger" : "")}</div>
          </div>
        </div>
        ${item.summary ? `<p class="snippet">${escapeHtml(item.summary)}</p>` : ""}
        <div class="actions">
          <strong>${escapeHtml(triage.recommendation || "Triagem pendente")}</strong>
          <div class="action-links">
            ${pregaoLink}
            <button class="secondary" type="button" data-index="${index}">${actionText}</button>
          </div>
        </div>
      </article>
    `;
  }).join("");

  document.querySelectorAll("[data-index]").forEach((button) => {
    button.addEventListener("click", () => analyze(Number(button.dataset.index)));
  });
}

function renderApiErrors(errors = []) {
  const panel = $("apiErrors");
  if (!errors.length) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }

  panel.hidden = false;
  panel.innerHTML = `
    <strong>Algumas fontes nao responderam</strong>
    <div class="api-error-list">
      ${errors.map((err) => `
        <div class="api-error-item">
          <span>${escapeHtml(err.source || "Fonte")}</span>
          <p>${escapeHtml(err.error || "Erro nao informado")}</p>
        </div>
      `).join("")}
    </div>
  `;
}

function renderAnalysis(result) {
  const analysis = result.analysis || {};
  const decision = analysis.decision || "Sem decisao";
  const className = decision.includes("Vale") ? "good" : decision.includes("validacao") ? "warn" : "bad";
  const list = (items) => (items || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("") || "<li>Nao identificado</li>";
  const download = result.downloaded?.url
    ? `<a href="${escapeHtml(result.downloaded.url)}" target="_blank" rel="noreferrer">${escapeHtml(result.downloaded.fileName || "arquivo/publicacao")}</a>`
    : escapeHtml(result.downloaded?.fileName || "arquivo salvo");
  const pregao = result.pregaoUrl
    ? `<a href="${escapeHtml(result.pregaoUrl)}" target="_blank" rel="noreferrer">Pagina do pregao</a>`
    : "";

  $("analysisPanel").innerHTML = `
    <h3>${escapeHtml(decision)}</h3>
    <span class="decision ${className}">Score ${escapeHtml(analysis.viabilityScore ?? "n/a")}</span>
    <p>${escapeHtml(analysis.resumo || "Analise concluida.")}</p>
    <h3>Acervos tecnicos exigidos</h3>
    <ul>${list(analysis.acervosTecnicosExigidos)}</ul>
    <h3>Riscos</h3>
    <ul>${list(analysis.riscos)}</ul>
    ${analysis.oportunidades ? `<h3>Oportunidades</h3><ul>${list(analysis.oportunidades)}</ul>` : ""}
    <p class="analysis-links"><strong>Links:</strong> ${download} ${pregao}</p>
  `;
}

async function loadConfig() {
  const response = await fetch("/api/config");
  const config = await response.json();
  window.defaultScoringConfig = config.defaultScoringConfig;

  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    saved = null;
  }
  state.config = mergeConfig(saved, config.defaultScoringConfig);

  const today = new Date();
  $("startDate").value = isoDate(today);

  renderSettings();
  renderActiveTags();
}

async function search() {
  readSettingsFromForm();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config));

  const params = new URLSearchParams({
    startDate: $("startDate").value,
    keywords: configuredKeywords().join(","),
    tagConfig: JSON.stringify(state.config),
    modality: $("modality").value,
    pncpMode: $("pncpMode").value,
    sources: $("sources").value,
    portalOrgaos: $("portalOrgaos").value,
    size: "50",
    scanPages: "8",
    bllScanLimit: "160",
    bllEnrichLimit: "120"
  });
  const sourceText = $("sources").selectedOptions[0].textContent;
  setStatus(`Consultando ${sourceText} com as tags configuradas...`);
  $("sourceStatus").textContent = sourceText;
  $("searchButton").disabled = true;
  renderApiErrors();
  renderActiveTags();

  try {
    const response = await fetch(`/api/search?${params}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Falha na consulta");
    state.results = payload.results || [];
    const sourceSummary = (payload.sources || []).map((source) => `${source.source}: ${source.matched ?? 0}/${source.total}`).join(" | ");
    const errors = payload.errors || [];
    $("sourceLine").textContent = `${sourceSummary || payload.source}. ${state.results.length} oportunidades com correlacao e score maior que 0.`;
    renderApiErrors(errors);
    setStatus(errors.length ? "Consulta concluida com avisos de fonte." : state.results.length ? "Consulta concluida." : "Nada teve correlacao com score maior que 0. Ajuste as tags/pesos ou amplie o periodo.");
    renderCards();
  } catch (error) {
    setStatus(error.message);
    renderApiErrors([{ source: "Busca", error: error.message }]);
  } finally {
    $("searchButton").disabled = false;
  }
}

async function analyze(index) {
  const item = state.results[index];
  $("analysisPanel").textContent = item.source === "BLL"
    ? "Analisando processo publico do BLL Compras..."
    : item.source === "SISLOG-GO"
      ? "Analisando contratacao publica do SISLOG-GO..."
      : item.source === "Portal Transparencia"
        ? "Analisando registro do Portal da Transparencia..."
      : item.source === "DOU"
        ? "Analisando publicacao do Diario Oficial..."
        : "Baixando edital e analisando requisitos tecnicos...";
  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ item })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Falha na analise");
    renderAnalysis(payload);
  } catch (error) {
    $("analysisPanel").textContent = error.message;
  }
}

renderTabs();
$("searchButton").addEventListener("click", search);
$("saveSettings").addEventListener("click", saveSettings);
$("resetSettings").addEventListener("click", resetSettings);
loadConfig();
