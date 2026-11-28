import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import pg from "pg";
import { maintenanceConnection } from "./supabase-maintenance-connection.mjs";
const parse = (text) =>
  Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const i = line.indexOf("=");
        return [
          line.slice(0, i).trim(),
          line
            .slice(i + 1)
            .trim()
            .replace(/^['"]|['"]$/g, ""),
        ];
      }),
  );
const env = { ...parse(await readFile(".env.local", "utf8")), ...process.env },
  ref = new URL(
    env.UNIFIED_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL,
  ).hostname.split(".")[0];
if (ref !== "qwxbacfnmumibihffdoj")
  throw new Error("Only the approved HAE business project is allowed");
env.SUPABASE_DB_POOLER_HOST ||= "aws-1-ap-northeast-2.pooler.supabase.com";
const mode = process.argv[2],
  version = "202611280001",
  name = "custom_sales_product_catalog";
if (!["inspect", "dry-run", "apply"].includes(mode))
  throw new Error("Use inspect, dry-run or apply <backup directory>");
const sql = await readFile(
    `supabase/migrations/${version}_${name}.sql`,
    "utf8",
  ),
  db = new pg.Client(await maintenanceConnection(env, ref));
async function backupCheck(directory) {
  if (!directory) throw new Error("A fresh verified backup is required");
  const manifest = JSON.parse(
    await readFile(path.join(directory, "manifest.json"), "utf8"),
  );
  const age = Date.now() - Date.parse(manifest.createdAt);
  if (
    manifest.projectRef !== ref ||
    manifest.schema !== "public" ||
    age < 0 ||
    age > 4 * 3600000 ||
    !Number.isFinite(age) ||
    !manifest.functions?.length ||
    !manifest.triggers?.length
  )
    throw new Error("Invalid or expired HAE backup");
  for (const table of manifest.tables) {
    if (path.basename(table.file) !== table.file)
      throw new Error("Invalid backup path");
    const bytes = await readFile(path.join(directory, table.file));
    if (
      createHash("sha256").update(bytes).digest("hex") !== table.sha256 ||
      JSON.parse(bytes).length !== table.rows
    )
      throw new Error(`Backup verification failed: ${table.name}`);
  }
  for (const table of [
    "companies",
    "products",
    "vouchers",
    "voucher_lines",
    "stock_movements",
    "stock_adjustment_details",
    "journal_entries",
    "journal_lines",
    "ledger_entries",
    "voucher_sequences",
  ])
    if (!manifest.tables.some((row) => row.name === table))
      throw new Error(`Backup missing ${table}`);
  console.log(
    JSON.stringify({ backupVerified: true, tables: manifest.tables.length }),
  );
}
async function fingerprints(tables) {
  return (
    await db.query(
      tables
        .map((table) => {
          if (!/^[a-zA-Z0-9_]+$/.test(table))
            throw new Error("Invalid identifier");
          return `select '${table}' as name,count(*)::text rows,md5(coalesce(string_agg((to_jsonb(t)-'catalog_source_voucher_id')::text,E'\n' order by (to_jsonb(t)-'catalog_source_voucher_id')::text),'')) hash from public."${table}" t`;
        })
        .join(" union all "),
    )
  ).rows.sort((a, b) => a.name.localeCompare(b.name));
}
async function preflight() {
  const fields = (
    await db.query(
      "select column_name from information_schema.columns where table_schema='public' and table_name='products'",
    )
  ).rows.map((row) => row.column_name);
  for (const field of [
    "company_id",
    "name",
    "item_type",
    "stock_qty",
    "mrp",
    "low_stock_at",
  ])
    if (!fields.includes(field))
      throw new Error("Missing product prerequisite: " + field);
  if (fields.includes("catalog_source_voucher_id"))
    throw new Error(
      "Unexpected existing catalog field; review prior migration state",
    );
  const existing = (
    await db.query(
      "select to_regprocedure('public.remember_custom_sales_product()') existing",
    )
  ).rows[0].existing;
  if (existing)
    throw new Error(
      "Unexpected existing catalog trigger function; review before applying",
    );
  console.log(JSON.stringify({ productPrerequisitesVerified: true }));
}
async function verify() {
  const row = (
    await db.query(
      "select p.prosecdef,p.prorettype='trigger'::regtype trigger_result,has_function_privilege('anon',p.oid,'EXECUTE') a,has_function_privilege('authenticated',p.oid,'EXECUTE') u,has_function_privilege('service_role',p.oid,'EXECUTE') s from pg_proc p where p.oid='public.remember_custom_sales_product()'::regprocedure",
    )
  ).rows[0];
  if (!row || !row.prosecdef || !row.trigger_result || row.a || row.u || !row.s)
    throw new Error("Unsafe catalog trigger function privileges");
  const trigger = (
    await db.query(
      "select tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where tgrelid='public.voucher_lines'::regclass and tgname='remember_custom_sales_product' and not tgisinternal",
    )
  ).rows[0];
  if (
    !trigger ||
    trigger.tgenabled !== "O" ||
    !trigger.definition.includes("AFTER INSERT OR UPDATE")
  )
    throw new Error("Custom catalog trigger is not active");
  const constraint = (
    await db.query(
      "select pg_get_constraintdef(oid) definition from pg_constraint where conrelid='public.products'::regclass and conname='products_catalog_company_voucher_fkey'",
    )
  ).rows[0];
  if (
    !constraint ||
    !constraint.definition.includes("company_id, catalog_source_voucher_id")
  )
    throw new Error("Company-isolated source invoice relationship missing");
  console.log(
    JSON.stringify({
      serverOnlyTrigger: true,
      companyScopedSourceInvoice: true,
      catalogRegistrationActive: true,
    }),
  );
}

try {
  await db.connect();
  const prior = (
    await db.query(
      "select version from supabase_migrations.schema_migrations where version=$1",
      [version],
    )
  ).rowCount;
  console.log(
    JSON.stringify({
      project: ref,
      mode,
      migration: version,
      alreadyApplied: Boolean(prior),
    }),
  );
  if (prior) await verify();
  else {
    await preflight();
    if (mode !== "inspect") {
      if (mode === "apply") await backupCheck(process.argv[3]);
      await db.query("begin isolation level repeatable read");
      try {
        await db.query("set local lock_timeout='5s'");
        await db.query("set local statement_timeout='45s'");
        if (
          !(
            await db.query(
              "select pg_try_advisory_xact_lock(hashtextextended('hae-custom-sales-catalog-release',0)) locked",
            )
          ).rows[0].locked
        )
          throw new Error("Another stock release is running");
        const tables = (
            await db.query(
              "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by table_name",
            )
          ).rows.map((row) => row.table_name),
          before = await fingerprints(tables);
        await db.query(sql);
        await db.query(
          "insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)",
          [version, name, [sql]],
        );
        await verify();
        if (
          JSON.stringify(before) !== JSON.stringify(await fingerprints(tables))
        )
          throw new Error("Existing data changed; rolling back");
        console.log(
          JSON.stringify({
            existingTablesUnchanged: tables.length,
            existingRows: before.reduce((n, row) => n + Number(row.rows), 0),
            stockAndFinancialDataUnchanged: true,
          }),
        );
        if (mode === "dry-run") {
          await db.query("rollback");
          console.log("Dry-run rolled back successfully");
        } else {
          await db.query("notify pgrst, 'reload schema'");
          await db.query("commit");
          console.log("Approved custom sales catalog migration committed");
        }
      } catch (error) {
        await db.query("rollback");
        throw error;
      }
    }
  }
} catch (error) {
  console.error(
    "Custom sales catalog release stopped:",
    error.code || error.name,
    String(error.message).replaceAll(
      env.SUPABASE_DB_PASSWORD || "___",
      "[redacted]",
    ),
  );
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
