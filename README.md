# Finanças — controle financeiro pessoal/familiar

Sistema web para substituir a planilha do Google Sheets/Excel de controle de
gastos. Uso estritamente pessoal (você, sogra, esposa, cunhada), sem
autenticação multiusuário — as "pessoas" são só uma categoria de quem gastou.

## Stack

- **Backend**: Node.js + Express + Prisma ORM + SQLite (padrão local, sem
  precisar instalar nada além do Node). Dá pra trocar pra Postgres depois
  (ver seção própria abaixo).
- **Frontend**: React + Vite + Tailwind CSS + Recharts, responsivo e
  pensado pra uso rápido no celular (bottom nav, formulário de lançamento
  como tela inicial).

## Estrutura do projeto

```
finanças/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma      # modelagem do banco
│   │   ├── seed.js            # pessoas/categorias/cartões padrão
│   │   └── migrations/
│   ├── scripts/
│   │   └── import-xlsx.js     # importador da planilha antiga
│   └── src/
│       ├── app.js             # Express app + rotas
│       ├── server.js          # entrypoint
│       ├── db.js              # cliente Prisma
│       ├── constants.js
│       ├── routes/            # people, categories, payment-methods,
│       │                        expenses, incomes, recurring, summary
│       └── utils/             # datas/faturas, agregações, parcelamento,
│                                 recorrência, CRUD genérico
└── frontend/
    └── src/
        ├── api/client.js      # cliente HTTP da API
        ├── context/           # dados compartilhados (pessoas/categorias/
        │                        cartões) + toast de notificação
        ├── components/        # peças de UI reutilizáveis
        ├── hooks/             # exclusão de gasto/receita (igual em todas as telas)
        ├── pages/             # Lançar, Painel, Gastos, Caixa, Mais…
        └── lib/                # formatação, paleta de cores, constantes
```

## Como rodar localmente

Pré-requisito: Node.js 18+ instalado.

### 1. Backend

Precisa de um banco Postgres (local ou gratuito na nuvem, ex:
[neon.tech](https://neon.tech) — é o que este projeto usa em produção).

```bash
cd backend
npm install
copy .env.example .env        # (no Windows; no Mac/Linux: cp .env.example .env)
# edite o .env com a DATABASE_URL do seu Postgres
npm run prisma:migrate        # cria as tabelas
npm run seed                  # cadastra as 4 pessoas, categorias e cartões padrão
npm run dev                   # sobe a API em http://localhost:3001
```

### 2. Importar o histórico da planilha (opcional, uma vez)

Com o backend já migrado e "seedado" (passo acima), rode a partir da pasta
`backend`:

```bash
npm run import:xlsx -- "C:\caminho\para\R$ FINANÇAS.xlsx"
```

Se omitir o caminho, o script tenta achar `R$ FINANÇAS.xlsx` na pasta
`Downloads` (um nível acima da pasta do projeto). Para reimportar do zero
(apaga todos os gastos antes de reimportar):

```bash
npm run import:xlsx -- --force
```

**Importante sobre a importação**: a planilha antiga nem sempre tem pessoa
ou cartão específicos por lançamento (só valores totais por cartão numa
seção separada). Pra não inventar dado que a planilha não tem, o
importador marca esses casos com:
- pessoa **"Histórico (a revisar)"** quando a aba não separava por pessoa
  (abas de 2023 a meados de 2025);
- cartão **"A revisar (importado)"** quando não deu pra identificar o
  método de pagamento pelo texto da descrição;
- observação **"data aproximada"** quando só se sabia o mês, não o dia
  exato.

No final o script imprime quantos lançamentos caem em cada caso. Vale a
pena revisar esses lançamentos pela tela de **Gastos** (filtrando por
pessoa "Histórico (a revisar)" ou cartão "A revisar (importado)") e
corrigir manualmente — o histórico fica menos preciso, mas nada é
perdido.

### 3. Frontend

Em outro terminal:

```bash
cd frontend
npm install
npm run dev                   # abre em http://localhost:5173
```

O Vite já está configurado pra redirecionar `/api` pro backend
(`http://localhost:3001`), então basta abrir `http://localhost:5173` no
navegador (ou no celular, pela rede local — o terminal do Vite mostra um
endereço tipo `http://192.168.x.x:5173`, desde que celular e computador
estejam na mesma rede Wi-Fi).

## Hospedagem (deploy)

- **Banco**: Postgres no [Neon](https://neon.tech) (plano free) — mesmo
  banco usado local e em produção, pra ver os mesmos dados de qualquer
  lugar.
- **Backend**: [Render](https://render.com), Web Service apontando pra
  pasta `backend`, com `DATABASE_URL` configurada nas variáveis de
  ambiente. Build command: `npm install && npx prisma migrate deploy`.
  Start command: `npm start`. Plano free "dorme" depois de ~15min sem
  uso (a primeira requisição depois disso demora ~1min pra acordar).
- **Frontend**: [Vercel](https://vercel.com), apontando pra pasta
  `frontend`. Configure a env var `VITE_API_URL` com a URL pública do
  backend no Render (ex: `https://financas-api.onrender.com/api`).

## Lógica de fatura/vencimento de cartão

Todos os cartões têm um **dia de vencimento** cadastrável (padrão: dia 10
para os seus cartões; dia 2 para o cartão do seu tio). Como a planilha não
tinha o dia de fechamento de cada fatura, o sistema assume que a fatura
fecha no próprio dia do vencimento: uma compra feita até o dia do
vencimento (inclusive) entra na fatura deste mês; depois disso, entra na
fatura do mês seguinte. Isso é usado tanto pra:
- calcular o **próximo vencimento** de cada cartão (painel mensal), e
- somar quanto já está **lançado na fatura em aberto** de cada cartão.

Se algum cartão tiver um fechamento bem diferente do vencimento, dá pra
ajustar a lógica depois — por ora ela cobre bem o caso descrito (a maioria
vence dia 10, exceção do cartão do tio no dia 2).

Quando o banco muda a data de **uma fatura só** (ex: o dia 10 caiu no
sábado e ela vence na segunda, 12), use "Mudar vencimento" em Painel →
Cartões ou em Contas do mês. Muda só o vencimento daquela fatura: as
compras continuam nela, os totais não mudam e os outros meses seguem o dia
cadastrado no cartão.

O **Painel mensal** também navega por esse período de fatura (dia 11 de
um mês até dia 10 do seguinte), em vez de mês civil — assim os totais de
gasto/receita/saldo do painel refletem o ciclo real de pagamento, não o
calendário. As outras telas (Gastos, Histórico, Receitas) continuam
usando mês civil, com filtro de período customizado disponível quando
precisar de outro recorte.

Todo gasto tem um campo opcional **"Fatura prevista para"**: quando a
cobrança de uma compra vai cair num período bem diferente da data em que
ela foi feita (ex: comprou hoje mas a fatura só vem em dezembro), esse
campo sobrepõe a data da compra só pra fins de cálculo de período/fatura
— a data original continua registrada como "data da compra" pro
histórico. Fica em branco por padrão (usa a data da compra normalmente).

Ao navegar pra um período **futuro**, o saldo vira uma **simulação**: soma
o saldo (ou dívida) acumulado de cada período entre hoje e o período
visto — considerando despesas fixas e parcelas já lançadas nesse
meio-tempo — com a receita/gastos previstos do próprio período. Gastos
avulsos que você ainda não lançou não entram na conta, claro.

## Cobranças: quem deve quanto em cada fatura

A seção "Vencimento dos cartões" do Painel segue o período selecionado
lá em cima: cada cartão mostra as compras daquele período específico
(não sempre "hoje"). Se ainda sobrar algo pendente de fatura(s)
anteriores àquele período, aparece como um total à parte ("+ RX de
fatura(s) anterior(es)"), sem misturar com o valor do período atual —
assim uma dívida antiga não some nem infla o número do mês que você está
vendo.

Tem um seletor de pessoa no topo (começa em você). Tocando num cartão, a
lista expande e mostra as compras **individuais** daquela pessoa no
período — cada uma com uma caixinha de marcar. Marcar uma compra como
quitada é por item, não por fatura inteira: ela fica riscada e some do
valor pendente daquela pessoa naquele cartão; o total pendente (somando
todo mundo) aparece destacado no topo da seção. Serve tanto pra "fulano
me pagou essa compra" quanto pro caso inverso do cartão do seu tio (aí a
caixinha marca que **você** já pagou aquela compra pra ele). Pix e Flash
não entram nesse formato de dívida (Pix já sai pago na hora; Flash é
saldo de benefício) — só listam a soma do período, e o Flash mostra
quanto ainda resta do limite.

## Funcionalidades

- **Lançar** (tela inicial): gasto, receita ou "me pagaram" (abatimento).
  Os gastos que se repetem viram botões que preenchem tudo de uma vez;
  forma de pagamento e categoria aparecem na ordem do que você mais usa, e
  a categoria é sugerida pela descrição. Parcelado aceita o valor da
  parcela ou o total da compra. Todo lançamento tem "Desfazer" (menos o
  fixo, que se pausa em Mais → Gastos fixos).
- **Painel**: dividido em Resumo (avisos, saldo e contas do mês), Pessoas,
  Cartões e Detalhes. Aba e período ficam no endereço da página.
- **Gastos**: por mês, por fatura (mesmo recorte do Painel) ou entre datas,
  com busca que ignora acento. Tocar num gasto edita ou apaga.
- **Caixa**: quanto dinheiro você tem e vai ter até o fim do período.
- **Mais**: extrato por pessoa (com envio pelo WhatsApp), planejamento,
  histórico, gastos e receitas fixas, e os cadastros.

O abatimento guarda a data em que foi pago e, à parte, a fatura que ele
abate: dá pra registrar em 20/12 o pagamento da fatura que venceu em 10/12.
O que vem do Telegram não tem fatura escolhida e segue a data.

Apagar um gasto fixo (ou receita fixa) de um mês só "pula" aquele mês: o
lançamento fica com valor zero, porque se fosse apagado seria gerado de
novo. Ele some das listas e aparece como "pulado" em Painel → Detalhes,
onde dá pra tocar e colocar o valor de volta.

No celular, use "Adicionar à tela inicial" no navegador pra abrir o app em
tela cheia, com ícone próprio.

## Observações técnicas

- O pacote `xlsx` (usado só no script de importação, que roda localmente
  sobre o seu próprio arquivo) tem vulnerabilidades conhecidas sem
  correção disponível — como ele nunca roda no servidor nem processa
  arquivo de terceiros, o risco é baixo, mas vale saber.
- Todas as exclusões de pessoa/categoria/cartão são "soft delete"
  (marcadas como inativas) pra não quebrar o histórico de gastos já
  lançados — elas somem dos formulários de novos lançamentos mas
  continuam aparecendo nos gastos antigos.
