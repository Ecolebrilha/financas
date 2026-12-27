-- Só dados, sem mudança de tabela. As parcelas geradas pelo app gravavam a
-- data da compra somada de 1 mês por parcela. Agora todas guardam a data real
-- da compra (a da primeira parcela lançada no grupo), e a data antiga vai pra
-- "billingDate", que é a que decide a fatura: nenhuma parcela muda de fatura.
-- Parcela cuja data não segue essa progressão (corrigida à mão) fica como está.
UPDATE "Expense" AS e
SET "billingDate" = COALESCE(e."billingDate", e."date"),
    "date" = f."date"
FROM (
  SELECT DISTINCT ON ("installmentGroupId") "installmentGroupId", "installmentNumber", "date"
  FROM "Expense"
  WHERE "installmentGroupId" IS NOT NULL AND "installmentNumber" IS NOT NULL
  ORDER BY "installmentGroupId", "installmentNumber", "date"
) AS f
WHERE e."installmentGroupId" = f."installmentGroupId"
  AND e."installmentNumber" > f."installmentNumber"
  AND e."date" = f."date" + make_interval(months => e."installmentNumber" - f."installmentNumber");
