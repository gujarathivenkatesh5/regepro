CREATE OR REPLACE FUNCTION public.finance_dashboard_summary(_business_id text, _from date, _to date) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
WITH inv AS (SELECT * FROM public.invoices WHERE business_id=_business_id), exp AS (SELECT * FROM public.expenses WHERE business_id=_business_id), po AS (SELECT * FROM public.purchase_orders WHERE business_id=_business_id),
pl AS (SELECT coalesce(sum((CASE WHEN kind='credit_note' THEN -1 ELSE 1 END)*(subtotal-discount)),0) revenue, coalesce(sum((CASE WHEN kind='credit_note' THEN -1 ELSE 1 END)*tax_total),0) tax FROM inv WHERE status NOT IN ('draft','void') AND issue_date BETWEEN _from AND _to),
spent AS (SELECT coalesce(sum(amount),0) amount FROM exp WHERE status IN ('approved','reimbursed') AND expense_date BETWEEN _from AND _to),
cat AS (SELECT category, sum(amount) amount FROM exp WHERE status IN ('approved','reimbursed') AND to_char(expense_date,'YYYY-MM')=to_char(_to,'YYYY-MM') GROUP BY category),
bud AS (SELECT category,sum(amount) amount FROM public.budgets WHERE business_id=_business_id AND month=to_char(_to,'YYYY-MM') GROUP BY category)
SELECT jsonb_build_object('pl',jsonb_build_object('revenue',pl.revenue,'tax',pl.tax,'expenses',spent.amount,'profit',pl.revenue-spent.amount),
'receivable',(SELECT coalesce(sum(balance),0) FROM inv WHERE kind='invoice' AND status IN ('issued','partially_paid')),
'payable',(SELECT coalesce(sum(total-amount_paid),0) FROM po WHERE status='received'),
'draftCount',(SELECT count(*) FROM inv WHERE status='draft'),
'overdueCount',(SELECT count(*) FROM inv WHERE status IN ('issued','partially_paid') AND due_date<CURRENT_DATE),
'overdue',coalesce((SELECT jsonb_agg(x) FROM (SELECT number,customer_name,balance,due_date,status FROM inv WHERE status IN ('issued','partially_paid') AND due_date<CURRENT_DATE ORDER BY due_date,id LIMIT 20) x),'[]'::jsonb),
'budgets',coalesce((SELECT jsonb_agg(x) FROM (SELECT coalesce(bud.category,cat.category) category,coalesce(bud.amount,0) budget,coalesce(cat.amount,0) spent FROM bud FULL JOIN cat USING(category)) x),'[]'::jsonb)) FROM pl,spent;
$$;
REVOKE ALL ON FUNCTION public.finance_dashboard_summary(text,date,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.finance_dashboard_summary(text,date,date) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.feedback_summary(_business_id text) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT jsonb_build_object('total',count(*),'average',coalesce(avg(rating),0),'high',count(*) FILTER (WHERE rating>=4),'low',count(*) FILTER (WHERE rating<=2)) FROM public.feedback WHERE business_id=_business_id $$;
REVOKE ALL ON FUNCTION public.feedback_summary(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.feedback_summary(text) TO authenticated,service_role;