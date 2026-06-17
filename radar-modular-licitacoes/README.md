# Radar Modular

Plataforma web para pesquisar licitacoes publicas, cruzando fontes oficiais, baixando editais e classificando oportunidades para construcao modular.

## Como rodar

```powershell
npm.cmd run dev
```

Acesse `http://localhost:3000`.

## Fontes oficiais

- PNCP: `https://pncp.gov.br/api/consulta/swagger-ui/index.html`
- Diario Oficial da Uniao / Imprensa Nacional: `https://www.in.gov.br/consulta/-/buscar/dou`
- BLL Compras, acesso publico de processos: `https://bllcompras.com/Process/ProcessSearchPublic?param1=0`

O PNCP e usado para consultar contratacoes e baixar arquivos de edital/anexos. O DOU e usado como fonte oficial complementar de avisos e publicacoes. O BLL Compras e consultado pela busca publica de processos e entra com link direto para a pagina publica do processo.

Se precisar enviar uma chave no header das consultas PNCP, inicie o servidor com a variavel de ambiente `PNCP_API_KEY`. O backend enviara o header `chave-api-dados` sem gravar a chave no codigo.

PowerShell:

```powershell
$env:PNCP_API_KEY="sua-chave"
npm.cmd run dev
```

Tambem foi verificado o Licitacoes-e/Banco do Brasil, mas a consulta automatizada publica retornou bloqueio HTTP 403 no ambiente de teste. Por isso ele nao foi incluido como fonte ativa para evitar resultados instaveis.

## Precisao por tags

A triagem deixou de ser uma busca simples por palavra solta. Agora existe uma regra de entrada antes da pontuacao: o resultado precisa ter contexto de obra/projeto/instalacao e tambem um sinal modular ou correlato. Se for apenas compra de material, equipamento, combustivel, pneu, medicamento ou item de consumo, a nota vira zero.

- projeto modular/correlato: construcao modular, unidade habitacional, provisao de unidades habitacionais, habitacao de interesse social, sala/UBS/creche modular;
- contexto obrigatorio de obra: obra, execucao, servicos de engenharia, projeto executivo, montagem, implantacao;
- sistema construtivo: pre-fabricado, steel frame, wood frame, painel isotermico, estrutura modular;
- contexto oficial: pregao, edital, licitacao, termo de referencia;
- exclusoes: aquisicao de material, equipamento de informatica, suprimentos, pneus, combustiveis, medicamentos, generos alimenticios, frota, cacamba, lixeira, container de lixo.

As tags tambem funcionam como expansao semantica simples: uma licitacao pode aparecer por termos correlatos como `unidades habitacionais` ou `habitacao de interesse social`, mesmo sem trazer literalmente `construcao modular`.

## IA

Sem configuracao adicional, a aplicacao usa uma analise heuristica local. Para analise semantica por IA, defina:

```powershell
$env:OPENAI_API_KEY="sua-chave"
$env:OPENAI_MODEL="gpt-4.1-mini"
& 'C:\Users\Lucas\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' server.js
```

Os editais baixados do PNCP sao salvos automaticamente em `work/editais`.
