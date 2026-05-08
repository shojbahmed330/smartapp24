## Goal

Apnar purono Supabase project (`iezlqsacshgxlgptqwhe`) er **schema, data, auth users, storage files, RLS policies, functions, triggers, cron jobs** — sob ei Lovable Cloud project e migrate kora.

## Scope

Purono project e ache:
- **39 public tables** (profiles, orders, projects, agent_runs, credit_transactions, etc.)
- **66 database functions** (admin ops, RLS helpers, triggers, cron handlers)
- **3 auth users**
- **1 storage bucket**: `avatars` (public)
- **cron schema** (scheduled jobs — pg_cron extension)
- Triggers, RLS policies, custom types

## Migration Steps

### Step 1: Dump purono project er schema
- `pg_dump --schema-only` diye public schema er full DDL (tables, functions, triggers, policies, types) ber kora
- Cron jobs alada kore export kora

### Step 2: Dump data
- `pg_dump --data-only` diye sob public table er data export
- `auth.users` er essential columns (id, email, encrypted_password, created_at, raw_user_meta_data) export

### Step 3: Lovable Cloud e schema apply
- Migration tool diye porjayikrome (extensions → types → tables → functions → triggers → policies) apply kora
- Reserved schema (auth, storage) e direct touch korbo na — Supabase managed

### Step 4: Data restore
- Public tables e data insert kora (FK order maintain kore)
- Auth users alada handle (Supabase Admin API diye, password hash soho)

### Step 5: Storage migration
- `avatars` bucket create
- Files download kore notun bucket e upload

### Step 6: Cron jobs
- `pg_cron` extension enable kore scheduled jobs recreate

### Step 7: Verify
- Row counts match kora
- Sample queries chalano
- Auth login test

## Important Considerations

1. **Eta long process** — kichu hours lagte pare, multiple migration approval lagbe apnake.
2. **Auth users er password hash transfer:** Supabase auth.users e direct insert sensitive — Admin API use korbo.
3. **Cron jobs:** Lovable Cloud e pg_cron available kina age check korte hobe.
4. **Edge functions:** Eta DB te nai — purono project er edge functions thakle alada export korte hobe (Supabase CLI diye).
5. **Frontend code:** Apnar ei Lovable project er frontend code alada — sheta ei migration e include na, sudhu backend data.
6. **Password reset:** Migration ses hole purono password (chat e shared) reset kore deben.

## Approach

Ami step-by-step kore jabo, prottek borge apnar approval nibo (especially data write operations e). Schema dump diye shuru korbo, apnake review korte dibo, tarpor apply korbo.

## Approve korle ami Step 1 (schema dump) shuru korbo.
