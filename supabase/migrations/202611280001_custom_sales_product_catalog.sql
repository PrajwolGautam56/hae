-- Remember custom sales names in the same transaction as the invoice line.
-- The original line remains non-inventory: do not invent stock, COGS or a
-- movement for a custom item. Future invoices can explicitly select the master.
-- No historical invoice, quantity, price or ledger row is rewritten/backfilled.
alter table public.products add column catalog_source_voucher_id uuid;
alter table public.products add constraint products_catalog_company_voucher_fkey
 foreign key(company_id,catalog_source_voucher_id) references public.vouchers(company_id,id);

create index products_company_catalog_name_idx on public.products
 (company_id,lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g'))));

create function public.remember_custom_sales_product() returns trigger
language plpgsql security definer set search_path=public as $$
declare owner_id uuid; invoice_type text; invoice_status text; product_name text; name_key text;
begin
 if new.product_id is not null then return new; end if;
 select company_id,voucher_type,document_status into owner_id,invoice_type,invoice_status
  from vouchers where id=new.voucher_id;
 if not found or invoice_type is distinct from 'sale' or invoice_status is distinct from 'posted' then return new; end if;
 product_name:=btrim(regexp_replace(coalesce(new.description,''),'[[:space:]]+',' ','g'));
 if product_name='' then return new; end if;
 name_key:=lower(product_name);
 -- Serialize automatic registrations per company, including multi-line bills,
 -- so simultaneous invoices cannot create case/whitespace duplicate masters.
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||':custom-sales-catalog',0));
 if exists(select 1 from products where company_id=owner_id
    and lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g')))=name_key) then
  return new; -- Preserve existing prices, stock, category and inactive status.
 end if;
 insert into products(company_id,name,item_type,unit,stock_qty,sale_price,purchase_price,mrp,low_stock_at,active,catalog_source_voucher_id)
 values(owner_id,product_name,'resale_good','pcs',0,0,0,0,0,true,new.voucher_id)
 on conflict(company_id,name) do nothing;
 return new;
end $$;

create trigger remember_custom_sales_product
 after insert or update of description,product_id,voucher_id on public.voucher_lines
 for each row execute function public.remember_custom_sales_product();

revoke all on function public.remember_custom_sales_product() from public,anon,authenticated;
grant execute on function public.remember_custom_sales_product() to service_role;
