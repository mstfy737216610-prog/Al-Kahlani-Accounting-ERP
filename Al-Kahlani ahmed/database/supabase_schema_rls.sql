-- ============================================================================
-- Al-Kahlani Accounting ERP — Supabase PostgreSQL + Auth + RLS Schema
-- Offline-First Multi-Tenant SaaS Synchronization & Branch Join Key Engine
-- Tenant Isolation via user_id / tenant_id + Platform Super Admin Overrides
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 0. Identity & Security Helpers (Tenant Isolation + Platform Admin)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.platform_admins (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  auth_uid TEXT UNIQUE,
  email TEXT UNIQUE NOT NULL,
  phone TEXT DEFAULT '',
  full_name TEXT NOT NULL DEFAULT 'Platform Owner',
  role TEXT NOT NULL DEFAULT 'super_admin',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.platform_admins (id, email, phone, full_name, role, is_active)
VALUES (
  'platform-owner-1',
  'mstfyahmed737@gmail.com',
  '737216610',
  'مصطفى احمد سيف عبده',
  'super_admin',
  TRUE
)
ON CONFLICT (email) DO NOTHING;

CREATE OR REPLACE FUNCTION public.current_merchant_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.sub', true), ''),
    auth.uid()::text,
    ''
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT LOWER(
    COALESCE(
      NULLIF(current_setting('request.jwt.claim.email', true), ''),
      NULLIF((auth.jwt() ->> 'email'), ''),
      ''
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_phone()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT RIGHT(
    REGEXP_REPLACE(
      COALESCE(
        NULLIF(current_setting('request.jwt.claim.phone', true), ''),
        NULLIF((auth.jwt() ->> 'phone'), ''),
        ''
      ),
      '[^0-9]',
      '',
      'g'
    ),
    9
  );
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.is_active = TRUE
      AND (
        (pa.auth_uid IS NOT NULL AND pa.auth_uid <> '' AND pa.auth_uid = public.current_merchant_user_id())
        OR (pa.email IS NOT NULL AND LOWER(pa.email) = public.current_user_email() AND public.current_user_email() <> '')
        OR (
          pa.phone IS NOT NULL
          AND pa.phone <> ''
          AND public.current_user_phone() <> ''
          AND RIGHT(REGEXP_REPLACE(pa.phone, '[^0-9]', '', 'g'), 9) = public.current_user_phone()
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := public.current_merchant_user_id();
  v_tenant TEXT;
BEGIN
  IF v_uid = '' THEN
    RETURN '';
  END IF;

  SELECT NULLIF(u.tenant_id, '')
  INTO v_tenant
  FROM public.users u
  WHERE u.id = v_uid OR u.user_id = v_uid
  LIMIT 1;

  IF v_tenant IS NOT NULL THEN
    RETURN v_tenant;
  END IF;

  SELECT NULLIF(COALESCE(NULLIF(b.tenant_id, ''), b.user_id), '')
  INTO v_tenant
  FROM public.branches b
  WHERE b.branch_auth_uid = v_uid
  LIMIT 1;

  RETURN COALESCE(v_tenant, v_uid);
END;
$$;

-- ============================================================================
-- 1. Subscriptions & Tenant Governance
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  office_name TEXT NOT NULL DEFAULT '',
  owner_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '+967',
  plan TEXT NOT NULL DEFAULT 'trial',
  max_branches INTEGER NOT NULL DEFAULT 3,
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  subscription_mode TEXT NOT NULL DEFAULT 'drive_only',
  notes TEXT NOT NULL DEFAULT '',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sub_select_policy ON public.subscriptions;
CREATE POLICY sub_select_policy ON public.subscriptions
  FOR SELECT USING (
    public.is_platform_admin()
    OR user_id = public.current_merchant_user_id()
    OR (tenant_id <> '' AND tenant_id = public.current_tenant_id())
  );

-- SECURITY: Only platform super admins can activate, renew, suspend, or modify subscriptions!
-- Subscribers CANNOT self-activate or extend their own subscription via direct API calls.
DROP POLICY IF EXISTS sub_insert_policy ON public.subscriptions;
CREATE POLICY sub_insert_policy ON public.subscriptions
  FOR INSERT WITH CHECK (
    public.is_platform_admin()
  );

DROP POLICY IF EXISTS sub_update_policy ON public.subscriptions;
CREATE POLICY sub_update_policy ON public.subscriptions
  FOR UPDATE USING (
    public.is_platform_admin()
  )
  WITH CHECK (
    public.is_platform_admin()
  );

DROP POLICY IF EXISTS sub_delete_policy ON public.subscriptions;
CREATE POLICY sub_delete_policy ON public.subscriptions
  FOR DELETE USING (public.is_platform_admin());

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_admins_self ON public.platform_admins;
CREATE POLICY platform_admins_self ON public.platform_admins
  FOR SELECT USING (
    public.is_platform_admin()
    OR LOWER(email) = public.current_user_email()
    OR (
      phone <> ''
      AND public.current_user_phone() <> ''
      AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 9) = public.current_user_phone()
    )
    OR auth_uid = public.current_merchant_user_id()
  );

-- ============================================================================
-- 2. Core Identity & Organization Tables (Safe NOT NULL Defaults)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '+967',
  phone TEXT,
  email TEXT NOT NULL DEFAULT '',
  employee_number TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'owner',
  role_id TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.branches (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  branch_prefix TEXT NOT NULL DEFAULT 'B1',
  branch_join_key TEXT UNIQUE,
  one_time_join_token TEXT,
  doc_number_range_start INTEGER NOT NULL DEFAULT 1000,
  doc_number_range_end INTEGER NOT NULL DEFAULT 199999,
  daily_expense_limit NUMERIC(18, 2),
  branch_auth_uid TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  is_main BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.warehouses (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.cashboxes (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  opening_balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.roles (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  base_role TEXT NOT NULL DEFAULT 'trusted',
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.employees (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  role_id TEXT NOT NULL DEFAULT '',
  employee_number TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ============================================================================
-- 3. Commercial, Parties, Inventory & Ledger Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.customers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  next_payment_due_date TEXT,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  cost_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.product_ledger (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  warehouse_id TEXT NOT NULL DEFAULT '',
  item_id TEXT NOT NULL DEFAULT '',
  movement_type TEXT NOT NULL DEFAULT 'sale',
  reference_number TEXT NOT NULL DEFAULT '',
  qty_in NUMERIC(18, 3) NOT NULL DEFAULT 0,
  qty_out NUMERIC(18, 3) NOT NULL DEFAULT 0,
  balance_after NUMERIC(18, 3) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  invoice_number TEXT NOT NULL DEFAULT '',
  invoice_type TEXT NOT NULL DEFAULT 'sale',
  party_id TEXT NOT NULL DEFAULT '',
  party_name TEXT NOT NULL DEFAULT '',
  net_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_unique_number
  ON public.invoices (tenant_id, branch_id, invoice_type, UPPER(TRIM(invoice_number)))
  WHERE sync_flag <> 2 AND TRIM(invoice_number) <> '';

CREATE TABLE IF NOT EXISTS public.returns (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  invoice_number TEXT NOT NULL DEFAULT '',
  return_type TEXT NOT NULL DEFAULT 'sale_return',
  party_id TEXT NOT NULL DEFAULT '',
  party_name TEXT NOT NULL DEFAULT '',
  net_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_returns_unique_number
  ON public.returns (tenant_id, branch_id, return_type, UPPER(TRIM(invoice_number)))
  WHERE sync_flag <> 2 AND TRIM(invoice_number) <> '';

CREATE TABLE IF NOT EXISTS public.expenses (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  voucher_number TEXT NOT NULL DEFAULT '',
  voucher_type TEXT NOT NULL DEFAULT 'general_expense',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ============================================================================
-- 4. Multi-Branch Transfers, Reconciliations, Approvals & Shift Closings
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  transfer_number TEXT NOT NULL DEFAULT '',
  from_branch_id TEXT NOT NULL DEFAULT '',
  to_branch_id TEXT NOT NULL DEFAULT '',
  item_id TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(18, 3) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.cash_transfers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  transfer_number TEXT NOT NULL DEFAULT '',
  from_branch_id TEXT NOT NULL DEFAULT '',
  to_branch_id TEXT NOT NULL DEFAULT '',
  from_cashbox_id TEXT NOT NULL DEFAULT '',
  to_cashbox_id TEXT NOT NULL DEFAULT '',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.transfer_reconciliations (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  reconciliation_number TEXT NOT NULL DEFAULT '',
  transfer_kind TEXT NOT NULL DEFAULT 'stock',
  transfer_id TEXT NOT NULL DEFAULT '',
  expected_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
  actual_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
  discrepancy NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'reconciled',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.branch_approvals (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  target_branch_id TEXT NOT NULL DEFAULT '',
  request_number TEXT NOT NULL DEFAULT '',
  request_type TEXT NOT NULL DEFAULT 'discount_override',
  reference_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.daily_shift_closings (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  cashbox_id TEXT NOT NULL DEFAULT '',
  shift_number TEXT NOT NULL DEFAULT '',
  expected_cash NUMERIC(18, 2) NOT NULL DEFAULT 0,
  actual_cash NUMERIC(18, 2) NOT NULL DEFAULT 0,
  variance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'closed',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ============================================================================
-- 5. Safe Schema Evolution for Existing Installations (Idempotent ALTER)
-- ============================================================================

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS branch_prefix TEXT NOT NULL DEFAULT 'B1',
  ADD COLUMN IF NOT EXISTS branch_join_key TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS one_time_join_token TEXT,
  ADD COLUMN IF NOT EXISTS doc_number_range_start INTEGER NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS doc_number_range_end INTEGER NOT NULL DEFAULT 199999,
  ADD COLUMN IF NOT EXISTS daily_expense_limit NUMERIC(18, 2),
  ADD COLUMN IF NOT EXISTS branch_auth_uid TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_branches_one_time_join_token
  ON public.branches (one_time_join_token)
  WHERE one_time_join_token IS NOT NULL AND one_time_join_token <> '';

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.warehouses ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.cashboxes ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS next_payment_due_date TEXT;
ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.inventory_items ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.product_ledger ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.returns ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_transfers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.cash_transfers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.transfer_reconciliations ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.branch_approvals ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.daily_shift_closings ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';

-- ============================================================================
-- 5B. Full Domain Sync Tables (Regions, Accounting, Warehouse Entries, HR, Stocktake, CRM)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.regions (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.customer_groups (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.special_groups (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  grace_period_days INTEGER,
  max_debt_limit NUMERIC(18, 2),
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.accounts (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'asset',
  balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  account_id TEXT NOT NULL DEFAULT '',
  fiscal_year INTEGER NOT NULL DEFAULT 2026,
  planned_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.currencies (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT 'YER',
  name TEXT NOT NULL DEFAULT '',
  rate_to_base NUMERIC(18, 6) NOT NULL DEFAULT 1,
  is_base BOOLEAN NOT NULL DEFAULT FALSE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.warehouse_entries (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  entry_number TEXT NOT NULL DEFAULT '',
  entry_kind TEXT NOT NULL DEFAULT 'main_inbound',
  status TEXT NOT NULL DEFAULT 'posted',
  total_quantity NUMERIC(18, 3) NOT NULL DEFAULT 0,
  total_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.opening_balances (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'customer',
  entity_id TEXT NOT NULL DEFAULT '',
  entity_name TEXT NOT NULL DEFAULT '',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.quotes (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  quote_number TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  net_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.remittances (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  transfer_number TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'in',
  company TEXT NOT NULL DEFAULT '',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  local_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.checks (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  check_number TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'in',
  bank_name TEXT NOT NULL DEFAULT '',
  party_name TEXT NOT NULL DEFAULT '',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.customer_transfers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  transfer_number TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  from_branch_id TEXT NOT NULL DEFAULT '',
  to_branch_id TEXT NOT NULL DEFAULT '',
  transferred_balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  employee_id TEXT NOT NULL DEFAULT '',
  att_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'present',
  late_minutes INTEGER NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.holidays (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  holiday_date TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'official',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.stocktake_reports (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  report_number TEXT NOT NULL DEFAULT '',
  warehouse_id TEXT NOT NULL DEFAULT '',
  net_variance_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'saved',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.reminders (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium',
  is_done BOOLEAN NOT NULL DEFAULT FALSE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.network_partners (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  network_code TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'connected',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.ticker_announcements (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL DEFAULT 'info',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.message_logs (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ============================================================================
-- 6. Differential Pull Indexes + Row-Level Security (Multi-Tenant Isolation)
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'users', 'branches', 'warehouses', 'cashboxes', 'roles', 'employees',
    'customers', 'suppliers', 'inventory_items', 'product_ledger',
    'invoices', 'returns', 'expenses',
    'stock_transfers', 'cash_transfers', 'transfer_reconciliations',
    'branch_approvals', 'daily_shift_closings'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_user_updated ON public.%I (user_id, updated_at);', tbl, tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_tenant_updated ON public.%I (tenant_id, updated_at);', tbl, tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_user_sync_time ON public.%I (user_id, last_sync_time);', tbl, tbl);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

    EXECUTE format('DROP POLICY IF EXISTS tenant_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_select_%I ON public.%I FOR SELECT USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_insert_%I ON public.%I FOR INSERT WITH CHECK (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_update_%I ON public.%I FOR UPDATE USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      ) WITH CHECK (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_delete_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_delete_%I ON public.%I FOR DELETE USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ============================================================================
-- 7. Secure Branch Onboarding via one_time_join_token (UUID) or branch_join_key
-- ============================================================================

CREATE OR REPLACE FUNCTION public.verify_and_join_branch(p_join_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw TEXT := TRIM(COALESCE(p_join_key, ''));
  v_key_upper TEXT := UPPER(v_raw);
  v_key_lower TEXT := LOWER(v_raw);
  v_branch public.branches%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_has_sub BOOLEAN := FALSE;
  v_used_one_time BOOLEAN := FALSE;
  v_today TEXT := TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD');
BEGIN
  IF v_raw = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'يرجى إدخال رمز الدخول المؤقت أو مفتاح ربط الفرع.');
  END IF;

  SELECT *
  INTO v_branch
  FROM public.branches b
  WHERE (
    TRIM(COALESCE(b.one_time_join_token, '')) <> ''
    AND LOWER(TRIM(b.one_time_join_token)) = v_key_lower
  )
  OR (
    TRIM(COALESCE(b.branch_join_key, '')) <> ''
    AND UPPER(TRIM(b.branch_join_key)) = v_key_upper
  )
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'مفتاح ربط الفرع أو الرمز المؤقت غير صحيح أو منتهي الاستخدام.');
  END IF;

  IF (COALESCE(v_branch.tenant_id, '') = '' AND COALESCE(v_branch.user_id, '') = '') THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'بيانات ربط الفرع غير مكتملة لدى الإدارة.');
  END IF;

  IF v_branch.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'هذا الفرع موقوف حالياً من قِبل مدير الشركة.');
  END IF;

  SELECT *
  INTO v_sub
  FROM public.subscriptions s
  WHERE (
    (v_branch.tenant_id <> '' AND s.tenant_id = v_branch.tenant_id)
    OR (v_branch.user_id <> '' AND s.user_id = v_branch.user_id)
  )
  ORDER BY s.updated_at DESC
  LIMIT 1;

  v_has_sub := FOUND;

  IF v_has_sub THEN
    IF v_sub.status <> 'active' THEN
      RETURN jsonb_build_object('ok', FALSE, 'error', 'اشتراك الشركة موقوف أو غير مفعّل حالياً.');
    END IF;
    IF v_sub.end_date <> '' AND v_sub.end_date < v_today THEN
      RETURN jsonb_build_object('ok', FALSE, 'error', 'انتهت صلاحية اشتراك الشركة بتاريخ ' || v_sub.end_date || '.');
    END IF;
  END IF;

  v_used_one_time := (
    TRIM(COALESCE(v_branch.one_time_join_token, '')) <> ''
    AND LOWER(TRIM(v_branch.one_time_join_token)) = v_key_lower
  );

  IF v_used_one_time THEN
    UPDATE public.branches
    SET
      one_time_join_token = NULL,
      updated_at = NOW(),
      payload_json = (COALESCE(payload_json, '{}'::jsonb) - 'oneTimeJoinToken' - 'oneTimeJoinTokenCreatedAt')
    WHERE id = v_branch.id;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'used_one_time', v_used_one_time,
    'tenant_id', COALESCE(NULLIF(v_branch.tenant_id, ''), v_branch.user_id),
    'user_id', v_branch.user_id,
    'company', jsonb_build_object(
      'companyName', COALESCE(NULLIF(v_sub.office_name, ''), NULLIF(v_branch.name, ''), 'مؤسسة الكحلاني'),
      'phone', COALESCE(NULLIF(v_sub.phone, ''), v_branch.phone, '')
    ),
    'branch', (COALESCE(v_branch.payload_json, '{}'::jsonb) - 'oneTimeJoinToken' - 'oneTimeJoinTokenCreatedAt' - 'branchAuthUid') || jsonb_build_object(
      'id', v_branch.id,
      'globalId', v_branch.global_id,
      'tenantId', COALESCE(NULLIF(v_branch.tenant_id, ''), v_branch.user_id),
      'userId', v_branch.user_id,
      'code', v_branch.code,
      'branchPrefix', v_branch.branch_prefix,
      'branchJoinKey', v_branch.branch_join_key,
      'docNumberRangeStart', v_branch.doc_number_range_start,
      'docNumberRangeEnd', v_branch.doc_number_range_end,
      'name', v_branch.name,
      'address', v_branch.address,
      'phone', v_branch.phone,
      'isMain', v_branch.is_main,
      'isActive', v_branch.is_active
    ),
    'subscription', CASE WHEN v_has_sub THEN to_jsonb(v_sub) ELSE NULL END,
    'branches', COALESCE((
      SELECT jsonb_agg(COALESCE(b2.payload_json, to_jsonb(b2)) - 'oneTimeJoinToken' - 'oneTimeJoinTokenCreatedAt' - 'branchAuthUid')
      FROM public.branches b2
      WHERE b2.id = v_branch.id
         OR (v_branch.tenant_id <> '' AND b2.tenant_id = v_branch.tenant_id)
    ), '[]'::jsonb),
    'warehouses', COALESCE((
      SELECT jsonb_agg(COALESCE(w.payload_json, to_jsonb(w)))
      FROM public.warehouses w
      WHERE ((v_branch.tenant_id <> '' AND w.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND w.user_id = v_branch.user_id))
        AND w.branch_id = v_branch.id
    ), '[]'::jsonb),
    'cashboxes', COALESCE((
      SELECT jsonb_agg(COALESCE(cb.payload_json, to_jsonb(cb)))
      FROM public.cashboxes cb
      WHERE ((v_branch.tenant_id <> '' AND cb.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND cb.user_id = v_branch.user_id))
        AND cb.branch_id = v_branch.id
    ), '[]'::jsonb),
    'customers', COALESCE((
      SELECT jsonb_agg(COALESCE(c.payload_json, to_jsonb(c)))
      FROM public.customers c
      WHERE ((v_branch.tenant_id <> '' AND c.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND c.user_id = v_branch.user_id))
        AND c.branch_id = v_branch.id
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(COALESCE(it.payload_json, to_jsonb(it)))
      FROM public.inventory_items it
      WHERE ((v_branch.tenant_id <> '' AND it.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND it.user_id = v_branch.user_id))
        AND (it.branch_id = v_branch.id OR it.branch_id = '')
    ), '[]'::jsonb),
    'roles', COALESCE((
      SELECT jsonb_agg(COALESCE(r.payload_json, to_jsonb(r)))
      FROM public.roles r
      WHERE (v_branch.tenant_id <> '' AND r.tenant_id = v_branch.tenant_id)
         OR (v_branch.user_id <> '' AND r.user_id = v_branch.user_id)
    ), '[]'::jsonb),
    'employees', COALESCE((
      SELECT jsonb_agg(
        COALESCE(e.payload_json, to_jsonb(e))
        - ARRAY['password', 'passwordHash', 'password_hash', 'pin', 'pinHash']
      )
      FROM public.employees e
      WHERE ((v_branch.tenant_id <> '' AND e.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND e.user_id = v_branch.user_id))
        AND e.branch_id = v_branch.id
    ), '[]'::jsonb),
    'users', COALESCE((
      SELECT jsonb_agg(
        COALESCE(u.payload_json, to_jsonb(u))
        - ARRAY['password', 'passwordHash', 'password_hash', 'pin', 'pinHash']
      )
      FROM public.users u
      WHERE ((v_branch.tenant_id <> '' AND u.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND u.user_id = v_branch.user_id))
        AND (u.branch_id = v_branch.id OR u.role = 'admin')
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_and_join_branch(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_and_join_branch(TEXT) TO anon, authenticated;

-- ============================================================================
-- 8. Per-Branch JWT Binding & Uniform Login Verification (Zero Enumeration)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.register_branch_auth_account(p_branch_id TEXT, p_join_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := public.current_merchant_user_id();
  v_branch public.branches%ROWTYPE;
  v_key_upper TEXT := UPPER(TRIM(COALESCE(p_join_key, '')));
BEGIN
  IF v_uid = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'مصادقة الفرع مطلوبة.');
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = TRIM(COALESCE(p_branch_id, '')) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'الفرع غير موجود.');
  END IF;

  IF v_key_upper = '' OR UPPER(TRIM(COALESCE(v_branch.branch_join_key, ''))) <> v_key_upper THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'مفتاح ربط الفرع غير مطابق.');
  END IF;

  UPDATE public.branches
  SET branch_auth_uid = v_uid, updated_at = NOW()
  WHERE id = v_branch.id;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'branch_id', v_branch.id,
    'tenant_id', COALESCE(NULLIF(v_branch.tenant_id, ''), v_branch.user_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_branch_auth_account(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_branch_auth_account(TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_cloud_user_login(p_identifier TEXT, p_password_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id TEXT := LOWER(TRIM(COALESCE(p_identifier, '')));
  v_hash TEXT := TRIM(COALESCE(p_password_hash, ''));
  v_user public.users%ROWTYPE;
  v_stored_hash TEXT;
BEGIN
  IF v_id = '' OR v_hash = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'بيانات الدخول غير صحيحة.');
  END IF;

  SELECT *
  INTO v_user
  FROM public.users u
  WHERE LOWER(TRIM(COALESCE(u.username, ''))) = v_id
     OR LOWER(TRIM(COALESCE(u.email, ''))) = v_id
     OR LOWER(TRIM(COALESCE(u.employee_number, ''))) = v_id
     OR RIGHT(REGEXP_REPLACE(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = RIGHT(REGEXP_REPLACE(v_id, '[^0-9]', '', 'g'), 9)
  LIMIT 1;

  IF NOT FOUND OR v_user.is_active <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'بيانات الدخول غير صحيحة.');
  END IF;

  v_stored_hash := COALESCE(NULLIF(v_user.payload_json ->> 'passwordHash', ''), '');
  IF v_stored_hash = '' OR v_stored_hash <> v_hash THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'بيانات الدخول غير صحيحة.');
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'user_id', v_user.id,
    'tenant_id', COALESCE(NULLIF(v_user.tenant_id, ''), v_user.user_id),
    'branch_id', v_user.branch_id,
    'role', v_user.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_cloud_user_login(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_cloud_user_login(TEXT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 9. Enterprise Double-Entry Ledger, Stock Requests, Sessions & Broadcasts
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.journal_entries (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  entry_number TEXT NOT NULL DEFAULT '',
  entry_date TEXT NOT NULL DEFAULT '',
  reference_type TEXT NOT NULL DEFAULT 'manual',
  reference_id TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  total_debit NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_credit NUMERIC(18, 2) NOT NULL DEFAULT 0,
  is_balanced BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS entry_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS entry_date TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reference_type TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS reference_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS total_debit NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_credit NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_balanced BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS payload_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.device_sessions (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  device_label TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'web',
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.stock_requests (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  from_branch_id TEXT NOT NULL DEFAULT '',
  to_branch_id TEXT NOT NULL DEFAULT '',
  requesting_branch_id TEXT NOT NULL DEFAULT '',
  target_branch_id TEXT NOT NULL DEFAULT '',
  item_id TEXT NOT NULL DEFAULT '',
  requested_qty NUMERIC(18, 3) NOT NULL DEFAULT 0,
  request_number TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_target',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.stock_requests
  ADD COLUMN IF NOT EXISTS requesting_branch_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS target_branch_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS item_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS requested_qty NUMERIC(18, 3) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'system',
  severity TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.owner_broadcasts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL DEFAULT 'info',
  promo_code TEXT NOT NULL DEFAULT '',
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0,
  cta_label TEXT NOT NULL DEFAULT '',
  cta_url TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.owner_broadcasts ADD COLUMN IF NOT EXISTS cta_label TEXT NOT NULL DEFAULT '';
ALTER TABLE public.owner_broadcasts ADD COLUMN IF NOT EXISTS cta_url TEXT NOT NULL DEFAULT '';
ALTER TABLE public.owner_broadcasts ADD COLUMN IF NOT EXISTS expires_at TEXT NOT NULL DEFAULT '';

DO $$
DECLARE
  tbl TEXT;
  ext_tables TEXT[] := ARRAY[
    'journal_entries', 'device_sessions', 'stock_requests', 'notifications',
    'regions', 'customer_groups', 'special_groups', 'accounts', 'budgets', 'currencies',
    'warehouse_entries', 'opening_balances', 'quotes', 'remittances', 'checks',
    'customer_transfers', 'attendance_records', 'holidays', 'stocktake_reports',
    'reminders', 'network_partners', 'ticker_announcements', 'message_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY ext_tables LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_user_updated ON public.%I (user_id, updated_at);', tbl, tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_tenant_updated ON public.%I (tenant_id, updated_at);', tbl, tbl);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

    EXECUTE format('DROP POLICY IF EXISTS tenant_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_select_%I ON public.%I FOR SELECT USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_insert_%I ON public.%I FOR INSERT WITH CHECK (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_update_%I ON public.%I FOR UPDATE USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      ) WITH CHECK (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_delete_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_delete_%I ON public.%I FOR DELETE USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );
  END LOOP;
END $$;

ALTER TABLE public.owner_broadcasts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_broadcasts_read ON public.owner_broadcasts;
CREATE POLICY owner_broadcasts_read ON public.owner_broadcasts
  FOR SELECT USING (is_active = TRUE OR public.is_platform_admin());
DROP POLICY IF EXISTS owner_broadcasts_write ON public.owner_broadcasts;
CREATE POLICY owner_broadcasts_write ON public.owner_broadcasts
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

GRANT SELECT ON public.owner_broadcasts TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.owner_broadcasts TO authenticated;

-- ============================================================================
-- 10. Governance & Platform Overview RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_overview_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'للمطوّر العام فقط.');
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'total_subscriptions', (SELECT COUNT(*) FROM public.subscriptions),
    'active_subscriptions', (SELECT COUNT(*) FROM public.subscriptions WHERE status = 'active'),
    'trial_subscriptions', (SELECT COUNT(*) FROM public.subscriptions WHERE plan = 'trial' AND status = 'active'),
    'total_branches', (SELECT COUNT(*) FROM public.branches),
    'total_users', (SELECT COUNT(*) FROM public.users),
    'active_devices', (SELECT COUNT(*) FROM public.device_sessions WHERE is_revoked = FALSE),
    'active_broadcasts', (SELECT COUNT(*) FROM public.owner_broadcasts WHERE is_active = TRUE),
    'total_revenue', COALESCE((SELECT SUM(amount) FROM public.subscriptions WHERE status <> 'suspended'), 0),
    'generated_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_overview_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_overview_stats() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_tenant_daily_expense_limit(p_branch_id TEXT, p_limit NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_branch public.branches%ROWTYPE;
BEGIN
  SELECT * INTO v_branch FROM public.branches WHERE id = TRIM(COALESCE(p_branch_id, '')) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'الفرع غير موجود.');
  END IF;

  IF NOT (
    public.is_platform_admin()
    OR v_branch.user_id = public.current_merchant_user_id()
    OR (v_branch.tenant_id <> '' AND v_branch.tenant_id = public.current_tenant_id())
  ) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'غير مصرح بتعديل سقف الفرع.');
  END IF;

  UPDATE public.branches
  SET
    daily_expense_limit = p_limit,
    updated_at = NOW(),
    payload_json = jsonb_set(COALESCE(payload_json, '{}'::jsonb), '{dailyExpenseLimit}', to_jsonb(p_limit), TRUE)
  WHERE id = v_branch.id;

  RETURN jsonb_build_object('ok', TRUE, 'branch_id', v_branch.id, 'daily_expense_limit', p_limit);
END;
$$;

REVOKE ALL ON FUNCTION public.set_tenant_daily_expense_limit(TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_tenant_daily_expense_limit(TEXT, NUMERIC) TO authenticated;

-- ============================================================================
-- 11. Sync Schema Health Diagnostic RPC (Checks tables + evolved columns)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.check_sync_schema_health()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_missing_tables TEXT[];
  v_has_journal_desc BOOLEAN := FALSE;
  v_has_stock_req_cols BOOLEAN := FALSE;
  v_expected_tables TEXT[] := ARRAY[
    'users', 'branches', 'warehouses', 'cashboxes', 'employees', 'roles',
    'regions', 'customer_groups', 'special_groups', 'accounts', 'budgets', 'currencies',
    'customers', 'suppliers', 'inventory_items', 'product_ledger',
    'warehouse_entries', 'opening_balances', 'invoices', 'returns', 'quotes',
    'expenses', 'remittances', 'checks', 'cash_transfers', 'stock_transfers',
    'customer_transfers', 'daily_shift_closings', 'transfer_reconciliations',
    'branch_approvals', 'journal_entries', 'stock_requests',
    'attendance_records', 'holidays', 'stocktake_reports',
    'reminders', 'network_partners', 'ticker_announcements', 'message_logs'
  ];
  v_tbl TEXT;
BEGIN
  v_missing_tables := ARRAY[]::TEXT[];
  FOREACH v_tbl IN ARRAY v_expected_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      v_missing_tables := array_append(v_missing_tables, v_tbl);
    END IF;
  END LOOP;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'journal_entries' AND column_name = 'description'
  ) INTO v_has_journal_desc;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_requests' AND column_name = 'requesting_branch_id'
  ) INTO v_has_stock_req_cols;

  RETURN jsonb_build_object(
    'ok', (COALESCE(array_length(v_missing_tables, 1), 0) = 0 AND v_has_journal_desc AND v_has_stock_req_cols),
    'expected_tables_count', array_length(v_expected_tables, 1),
    'missing_tables', v_missing_tables,
    'has_journal_description', v_has_journal_desc,
    'has_stock_request_columns', v_has_stock_req_cols,
    'checked_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_sync_schema_health() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_sync_schema_health() TO anon, authenticated;

-- ============================================================================
-- 12. Schema Evolution Safeguards (Regions, Groups, Cashboxes, Subscriptions)
-- ============================================================================

ALTER TABLE public.regions
  ADD COLUMN IF NOT EXISTS code TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';

ALTER TABLE public.customer_groups
  ADD COLUMN IF NOT EXISTS code TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';

ALTER TABLE public.cashboxes
  ADD COLUMN IF NOT EXISTS account_id TEXT NOT NULL DEFAULT '';

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS subscription_mode TEXT NOT NULL DEFAULT 'cloud_and_drive';

-- ============================================================================
-- 13. Developer Cloud Archive & Sync Offload (Keep Supabase Fast & Lightweight)
--     Strictly restricted to public.is_platform_admin() (Developer Portal)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_archive_logs (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  tenant_id TEXT NOT NULL DEFAULT '',
  cutoff_before TIMESTAMPTZ NOT NULL,
  archived_count INTEGER NOT NULL DEFAULT 0,
  deleted_count INTEGER NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL,
  executed_by TEXT NOT NULL DEFAULT '',
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT NOT NULL DEFAULT ''
);

ALTER TABLE public.admin_archive_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS admin_archive_logs_admin_only ON public.admin_archive_logs;
CREATE POLICY admin_archive_logs_admin_only ON public.admin_archive_logs
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
GRANT SELECT, INSERT ON public.admin_archive_logs TO authenticated;

CREATE OR REPLACE FUNCTION public.is_archivable_sync_table(p_table TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_table = ANY (ARRAY[
    'invoices', 'returns', 'quotes', 'expenses', 'remittances', 'checks',
    'cash_transfers', 'stock_transfers', 'customer_transfers',
    'daily_shift_closings', 'transfer_reconciliations', 'branch_approvals',
    'journal_entries', 'product_ledger', 'warehouse_entries', 'stock_requests',
    'attendance_records', 'stocktake_reports', 'message_logs', 'reminders',
    'ticker_announcements'
  ]);
$$;

CREATE OR REPLACE FUNCTION public.admin_cloud_storage_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tables TEXT[] := ARRAY[
    'users', 'branches', 'warehouses', 'cashboxes', 'employees', 'roles',
    'regions', 'customer_groups', 'special_groups', 'accounts', 'budgets', 'currencies',
    'customers', 'suppliers', 'inventory_items', 'product_ledger',
    'warehouse_entries', 'opening_balances', 'invoices', 'returns', 'quotes',
    'expenses', 'remittances', 'checks', 'cash_transfers', 'stock_transfers',
    'customer_transfers', 'daily_shift_closings', 'transfer_reconciliations',
    'branch_approvals', 'journal_entries', 'stock_requests',
    'attendance_records', 'holidays', 'stocktake_reports',
    'reminders', 'network_partners', 'ticker_announcements', 'message_logs'
  ];
  v_tbl TEXT;
  v_cnt BIGINT;
  v_bytes BIGINT;
  v_oldest TIMESTAMPTZ;
  v_result JSONB := '[]'::jsonb;
  v_total_rows BIGINT := 0;
  v_total_bytes BIGINT := 0;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'هذه الوظيفة محصورة بمطوّر النظام العام فقط.');
  END IF;

  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      EXECUTE format('SELECT COUNT(*), MIN(updated_at) FROM public.%I', v_tbl)
        INTO v_cnt, v_oldest;
      SELECT pg_total_relation_size(format('public.%I', v_tbl)::regclass)
        INTO v_bytes;
      v_total_rows := v_total_rows + COALESCE(v_cnt, 0);
      v_total_bytes := v_total_bytes + COALESCE(v_bytes, 0);
      v_result := v_result || jsonb_build_object(
        'table_name', v_tbl,
        'row_count', COALESCE(v_cnt, 0),
        'size_bytes', COALESCE(v_bytes, 0),
        'oldest_updated_at', v_oldest,
        'archivable', public.is_archivable_sync_table(v_tbl)
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'total_rows', v_total_rows,
    'total_bytes', v_total_bytes,
    'tables', v_result,
    'generated_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_cloud_storage_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cloud_storage_stats() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_export_archive_batch(
  p_table TEXT,
  p_before_iso TIMESTAMPTZ,
  p_tenant_id TEXT DEFAULT '',
  p_limit INTEGER DEFAULT 500,
  p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_tbl TEXT := LOWER(TRIM(COALESCE(p_table, '')));
  v_clean_tenant TEXT := TRIM(COALESCE(p_tenant_id, ''));
  v_limit INTEGER := GREATEST(1, LEAST(1000, COALESCE(p_limit, 500)));
  v_offset INTEGER := GREATEST(0, COALESCE(p_offset, 0));
  v_rows JSONB := '[]'::jsonb;
  v_total BIGINT := 0;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'غير مصرح — للمطوّر العام فقط.');
  END IF;

  IF NOT public.is_archivable_sync_table(v_clean_tbl) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'هذا الجدول أساسي ومحمي من الأرشفة والحذف السحابي.');
  END IF;

  IF v_clean_tenant <> '' THEN
    EXECUTE format(
      'SELECT COUNT(*) FROM public.%I WHERE updated_at < $1 AND (tenant_id = $2 OR user_id = $2)',
      v_clean_tbl
    ) INTO v_total USING p_before_iso, v_clean_tenant;

    EXECUTE format(
      'SELECT COALESCE(jsonb_agg(row_to_json(t)), ''[]''::jsonb)
         FROM (
           SELECT id, global_id, tenant_id, user_id, branch_id, sync_flag, updated_at, payload_json
           FROM public.%I
           WHERE updated_at < $1 AND (tenant_id = $2 OR user_id = $2)
           ORDER BY updated_at ASC, id ASC
           LIMIT $3 OFFSET $4
         ) t',
      v_clean_tbl
    ) INTO v_rows USING p_before_iso, v_clean_tenant, v_limit, v_offset;
  ELSE
    EXECUTE format(
      'SELECT COUNT(*) FROM public.%I WHERE updated_at < $1',
      v_clean_tbl
    ) INTO v_total USING p_before_iso;

    EXECUTE format(
      'SELECT COALESCE(jsonb_agg(row_to_json(t)), ''[]''::jsonb)
         FROM (
           SELECT id, global_id, tenant_id, user_id, branch_id, sync_flag, updated_at, payload_json
           FROM public.%I
           WHERE updated_at < $1
           ORDER BY updated_at ASC, id ASC
           LIMIT $2 OFFSET $3
         ) t',
      v_clean_tbl
    ) INTO v_rows USING p_before_iso, v_limit, v_offset;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'table_name', v_clean_tbl,
    'total_matching', COALESCE(v_total, 0),
    'offset', v_offset,
    'limit', v_limit,
    'rows', COALESCE(v_rows, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_export_archive_batch(TEXT, TIMESTAMPTZ, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_export_archive_batch(TEXT, TIMESTAMPTZ, TEXT, INTEGER, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_prune_archived_records(
  p_table TEXT,
  p_before_iso TIMESTAMPTZ,
  p_record_ids TEXT[],
  p_tenant_id TEXT DEFAULT '',
  p_expected_sha256 TEXT DEFAULT '',
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_tbl TEXT := LOWER(TRIM(COALESCE(p_table, '')));
  v_clean_tenant TEXT := TRIM(COALESCE(p_tenant_id, ''));
  v_hash TEXT := TRIM(COALESCE(p_expected_sha256, ''));
  v_deleted INTEGER := 0;
  v_log_id TEXT := 'arc-' || replace(gen_random_uuid()::text, '-', '');
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'غير مصرح — للمطوّر العام فقط.');
  END IF;

  IF NOT public.is_archivable_sync_table(v_clean_tbl) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'ممنوع حذف السجلات من الجداول الأساسية المحمية.');
  END IF;

  IF p_record_ids IS NULL OR COALESCE(array_length(p_record_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'قائمة معرّفات السجلات المؤرشفة فارغة.');
  END IF;

  IF LENGTH(v_hash) < 32 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'يجب تمرير بصمة SHA-256 للأرشيف المحلي قبل الحذف من السحابة.');
  END IF;

  IF v_clean_tenant <> '' THEN
    EXECUTE format(
      'DELETE FROM public.%I
       WHERE id = ANY($1)
         AND updated_at < $2
         AND (tenant_id = $3 OR user_id = $3)',
      v_clean_tbl
    ) USING p_record_ids, p_before_iso, v_clean_tenant;
  ELSE
    EXECUTE format(
      'DELETE FROM public.%I
       WHERE id = ANY($1)
         AND updated_at < $2',
      v_clean_tbl
    ) USING p_record_ids, p_before_iso;
  END IF;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  INSERT INTO public.admin_archive_logs (
    id, table_name, tenant_id, cutoff_before, archived_count, deleted_count,
    checksum_sha256, executed_by, notes
  ) VALUES (
    v_log_id, v_clean_tbl, v_clean_tenant, p_before_iso,
    array_length(p_record_ids, 1), v_deleted,
    v_hash, COALESCE(public.current_user_email(), 'platform_admin'),
    COALESCE(p_notes, 'Offloaded to developer device (.alkarchive)')
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'log_id', v_log_id,
    'table_name', v_clean_tbl,
    'deleted_count', v_deleted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_prune_archived_records(TEXT, TIMESTAMPTZ, TEXT[], TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_prune_archived_records(TEXT, TIMESTAMPTZ, TEXT[], TEXT, TEXT, TEXT) TO authenticated;

-- ============================================================================
-- 14. Master Item Catalog (Two-Layer Separation: Shared Definitions + Isolated Branch Stocks)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.master_items (
  global_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  active_ingredient TEXT NOT NULL DEFAULT '',
  category_id TEXT,
  base_unit TEXT NOT NULL DEFAULT 'حبة',
  item_type TEXT NOT NULL DEFAULT 'normal',
  extra_units_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  unified_sell_price NUMERIC(14,2),
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  sync_flag INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_master_items_owner ON public.master_items(user_id, is_archived, updated_at DESC);

ALTER TABLE public.master_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS master_items_select_tenant ON public.master_items;
CREATE POLICY master_items_select_tenant ON public.master_items
  FOR SELECT USING (
    auth.uid() = user_id OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS master_items_write_admin ON public.master_items;
CREATE POLICY master_items_write_admin ON public.master_items
  FOR INSERT WITH CHECK (
    auth.uid() = user_id OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS master_items_update_admin ON public.master_items;
CREATE POLICY master_items_update_admin ON public.master_items
  FOR UPDATE USING (
    auth.uid() = user_id OR public.is_platform_admin()
  ) WITH CHECK (
    auth.uid() = user_id OR public.is_platform_admin()
  );

GRANT SELECT, INSERT, UPDATE ON public.master_items TO authenticated;

CREATE TABLE IF NOT EXISTS public.branch_item_stocks (
  id TEXT PRIMARY KEY,
  global_id TEXT NOT NULL REFERENCES public.master_items(global_id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL,
  stock_by_warehouse_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  reorder_level NUMERIC(14,4) NOT NULL DEFAULT 0,
  cost_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  min_sell_price NUMERIC(14,2),
  max_sell_price NUMERIC(14,2),
  expiry_date TEXT,
  sync_flag INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, branch_id, global_id)
);

CREATE INDEX IF NOT EXISTS idx_branch_item_stocks_scope ON public.branch_item_stocks(user_id, branch_id, updated_at DESC);

ALTER TABLE public.branch_item_stocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS branch_item_stocks_select_tenant ON public.branch_item_stocks;
CREATE POLICY branch_item_stocks_select_tenant ON public.branch_item_stocks
  FOR SELECT USING (
    auth.uid() = user_id OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS branch_item_stocks_insert_tenant ON public.branch_item_stocks;
CREATE POLICY branch_item_stocks_insert_tenant ON public.branch_item_stocks
  FOR INSERT WITH CHECK (
    auth.uid() = user_id OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS branch_item_stocks_update_tenant ON public.branch_item_stocks;
CREATE POLICY branch_item_stocks_update_tenant ON public.branch_item_stocks
  FOR UPDATE USING (
    auth.uid() = user_id OR public.is_platform_admin()
  ) WITH CHECK (
    auth.uid() = user_id OR public.is_platform_admin()
  );

GRANT SELECT, INSERT, UPDATE ON public.branch_item_stocks TO authenticated;

-- ============================================================================
-- 15. Strict Server-Side Subscription Governance, Trial Trigger,
--     Branch Pull Checkpoints, Safe Soft-Delete & Full Authenticated GRANTs
-- ============================================================================

-- 15.1 Platform-level registration default (controlled strictly by developer)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value_text TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_settings_admin_only ON public.platform_settings;
CREATE POLICY platform_settings_admin_only ON public.platform_settings
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
GRANT SELECT, INSERT, UPDATE ON public.platform_settings TO authenticated;

INSERT INTO public.platform_settings (key, value_text)
VALUES ('default_new_subscriber_mode', 'trial_14_days')
ON CONFLICT (key) DO NOTHING;

-- 15.2 Track last_pulled_at on every active branch (Archive-Then-Prune safety)
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS last_pulled_at TIMESTAMPTZ;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS subscription_mode TEXT NOT NULL DEFAULT 'cloud_and_drive';

-- 15.3 Server-side helper: verifies whether a tenant is allowed to sync to cloud
CREATE OR REPLACE FUNCTION public.is_tenant_cloud_sync_allowed(
  p_tenant_id TEXT DEFAULT '',
  p_user_id TEXT DEFAULT ''
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.subscriptions s
      WHERE (
        (COALESCE(NULLIF(p_tenant_id, ''), public.current_tenant_id()) <> ''
          AND s.tenant_id = COALESCE(NULLIF(p_tenant_id, ''), public.current_tenant_id()))
        OR (COALESCE(NULLIF(p_user_id, ''), public.current_merchant_user_id()) <> ''
          AND s.user_id = COALESCE(NULLIF(p_user_id, ''), public.current_merchant_user_id()))
      )
      AND s.status IN ('active', 'trial')
      AND COALESCE(s.subscription_mode, 'cloud_and_drive') <> 'drive_only'
      AND (
        COALESCE(s.end_date, '') = ''
        OR s.end_date >= TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD')
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_tenant_cloud_sync_allowed(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_tenant_cloud_sync_allowed(TEXT, TEXT) TO authenticated;

-- 15.4 Branch pull checkpoint RPC (records when an active branch pulled latest rows)
CREATE OR REPLACE FUNCTION public.record_branch_pull_checkpoint(p_branch_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bid TEXT := TRIM(COALESCE(p_branch_id, ''));
BEGIN
  IF v_bid = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'معرّف الفرع مطلوب.');
  END IF;

  UPDATE public.branches
  SET last_pulled_at = NOW(), updated_at = NOW()
  WHERE id = v_bid
    AND (
      public.is_platform_admin()
      OR user_id = public.current_merchant_user_id()
      OR (tenant_id <> '' AND tenant_id = public.current_tenant_id())
    );

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'الفرع غير موجود أو غير مصرح.');
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'branch_id', v_bid, 'last_pulled_at', NOW());
END;
$$;

REVOKE ALL ON FUNCTION public.record_branch_pull_checkpoint(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_branch_pull_checkpoint(TEXT) TO authenticated;

-- 15.5 Auto-register every newly signed-up auth.users row as 14-day trial or pending manual activation
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode TEXT := 'trial_14_days';
  v_status TEXT := 'trial';
  v_plan TEXT := 'trial';
  v_sub_mode TEXT := 'cloud_and_drive';
  v_today TEXT := TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD');
  v_end TEXT := TO_CHAR(CURRENT_DATE + INTERVAL '14 days', 'YYYY-MM-DD');
  v_email TEXT := LOWER(COALESCE(NEW.email, ''));
  v_phone TEXT := COALESCE(NEW.phone, '');
  v_meta_name TEXT := COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'company_name', 'مشترك جديد');
BEGIN
  -- Skip platform super admin accounts
  IF EXISTS (SELECT 1 FROM public.platform_admins pa WHERE LOWER(pa.email) = v_email AND v_email <> '') THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(ps.value_text, 'trial_14_days')
  INTO v_mode
  FROM public.platform_settings ps
  WHERE ps.key = 'default_new_subscriber_mode'
  LIMIT 1;

  IF v_mode = 'pending_manual_activation' THEN
    v_status := 'pending';
    v_plan := 'trial';
    v_sub_mode := 'drive_only';
    v_end := v_today;
  END IF;

  INSERT INTO public.subscriptions (
    id, tenant_id, user_id, office_name, owner_name, phone,
    plan, max_branches, amount, start_date, end_date, status,
    subscription_mode, notes, sync_flag, last_sync_time
  ) VALUES (
    'sub-' || replace(gen_random_uuid()::text, '-', ''),
    NEW.id::text,
    NEW.id::text,
    v_meta_name,
    v_meta_name,
    v_phone,
    v_plan,
    2,
    0,
    v_today,
    v_end,
    v_status,
    v_sub_mode,
    'تسجيل تلقائي — خاضع لإدارة المطوّر اليدوية',
    1,
    EXTRACT(EPOCH FROM NOW())::bigint * 1000
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- 15.6 Developer-only RPC to safely mutate subscription status/plan/mode on server
CREATE OR REPLACE FUNCTION public.admin_upsert_subscription(
  p_tenant_id TEXT,
  p_status TEXT,
  p_plan TEXT,
  p_subscription_mode TEXT,
  p_end_date TEXT,
  p_max_branches INTEGER DEFAULT 3,
  p_amount NUMERIC DEFAULT 0,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tid TEXT := TRIM(COALESCE(p_tenant_id, ''));
  v_mode TEXT := CASE WHEN p_subscription_mode = 'drive_only' THEN 'drive_only' ELSE 'cloud_and_drive' END;
  v_existing_id TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'هذه العملية محصورة بحساب المطوّر العام فقط.');
  END IF;
  IF v_tid = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'معرّف المشترك مطلوب.');
  END IF;

  SELECT id INTO v_existing_id
  FROM public.subscriptions
  WHERE tenant_id = v_tid OR user_id = v_tid
  ORDER BY updated_at DESC
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.subscriptions
    SET
      status = COALESCE(NULLIF(TRIM(p_status), ''), status),
      plan = COALESCE(NULLIF(TRIM(p_plan), ''), plan),
      subscription_mode = v_mode,
      end_date = COALESCE(NULLIF(TRIM(p_end_date), ''), end_date),
      max_branches = GREATEST(1, COALESCE(p_max_branches, max_branches)),
      amount = COALESCE(p_amount, amount),
      notes = COALESCE(p_notes, notes),
      sync_flag = 1,
      updated_at = NOW(),
      last_sync_time = EXTRACT(EPOCH FROM NOW())::bigint * 1000
    WHERE id = v_existing_id;
  ELSE
    INSERT INTO public.subscriptions (
      id, tenant_id, user_id, plan, status, subscription_mode,
      start_date, end_date, max_branches, amount, notes, sync_flag, last_sync_time
    ) VALUES (
      'sub-' || replace(gen_random_uuid()::text, '-', ''),
      v_tid, v_tid,
      COALESCE(NULLIF(TRIM(p_plan), ''), 'trial'),
      COALESCE(NULLIF(TRIM(p_status), ''), 'pending'),
      v_mode,
      TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'),
      COALESCE(NULLIF(TRIM(p_end_date), ''), TO_CHAR(CURRENT_DATE + INTERVAL '14 days', 'YYYY-MM-DD')),
      GREATEST(1, COALESCE(p_max_branches, 3)),
      COALESCE(p_amount, 0),
      COALESCE(p_notes, ''),
      1,
      EXTRACT(EPOCH FROM NOW())::bigint * 1000
    );
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'tenant_id', v_tid, 'subscription_mode', v_mode, 'status', p_status, 'saved_at', NOW());
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_subscription(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_upsert_subscription(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT) TO authenticated;

-- 15.7 Harden admin_prune_archived_records: enforce 48h minimum retention + active branch pull check
CREATE OR REPLACE FUNCTION public.admin_prune_archived_records(
  p_table TEXT,
  p_before_iso TIMESTAMPTZ,
  p_record_ids TEXT[],
  p_tenant_id TEXT DEFAULT '',
  p_expected_sha256 TEXT DEFAULT '',
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_tbl TEXT := LOWER(TRIM(COALESCE(p_table, '')));
  v_clean_tenant TEXT := TRIM(COALESCE(p_tenant_id, ''));
  v_hash TEXT := TRIM(COALESCE(p_expected_sha256, ''));
  v_min_cutoff TIMESTAMPTZ := NOW() - INTERVAL '48 hours';
  v_unpulled_branches INTEGER := 0;
  v_deleted INTEGER := 0;
  v_log_id TEXT := 'arc-' || replace(gen_random_uuid()::text, '-', '');
BEGIN
  IF NOT public.is_platform_admin() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'غير مصرح — للمطوّر العام فقط.');
  END IF;

  IF NOT public.is_archivable_sync_table(v_clean_tbl) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'ممنوع حذف السجلات من الجداول الأساسية المحمية.');
  END IF;

  IF p_before_iso > v_min_cutoff THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'يُمنع حذف بيانات اليوم أو آخر 48 ساعة حمايةً للفروع.');
  END IF;

  -- Verify no active branch lags behind cutoff before deleting cloud records
  SELECT COUNT(*)
  INTO v_unpulled_branches
  FROM public.branches b
  WHERE b.is_active = TRUE
    AND (v_clean_tenant = '' OR b.tenant_id = v_clean_tenant OR b.user_id = v_clean_tenant)
    AND (b.last_pulled_at IS NULL OR b.last_pulled_at < p_before_iso);

  IF v_unpulled_branches > 0 THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'error', 'لا يمكن الحذف السحابي حالياً: يوجد (' || v_unpulled_branches || ') فرع نشط لم يسحب هذه البيانات بعد.'
    );
  END IF;

  IF p_record_ids IS NULL OR COALESCE(array_length(p_record_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'قائمة معرّفات السجلات المؤرشفة فارغة.');
  END IF;

  IF LENGTH(v_hash) < 32 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'يجب تمرير بصمة SHA-256 للأرشيف المحلي قبل الحذف من السحابة.');
  END IF;

  IF v_clean_tenant <> '' THEN
    EXECUTE format(
      'DELETE FROM public.%I
       WHERE id = ANY($1)
         AND updated_at < $2
         AND (tenant_id = $3 OR user_id = $3)',
      v_clean_tbl
    ) USING p_record_ids, p_before_iso, v_clean_tenant;
  ELSE
    EXECUTE format(
      'DELETE FROM public.%I
       WHERE id = ANY($1)
         AND updated_at < $2',
      v_clean_tbl
    ) USING p_record_ids, p_before_iso;
  END IF;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  INSERT INTO public.admin_archive_logs (
    id, table_name, tenant_id, cutoff_before, archived_count, deleted_count,
    checksum_sha256, executed_by, notes
  ) VALUES (
    v_log_id, v_clean_tbl, v_clean_tenant, p_before_iso,
    array_length(p_record_ids, 1), v_deleted,
    v_hash, COALESCE(public.current_user_email(), 'platform_admin'),
    COALESCE(p_notes, 'Offloaded to developer device (.alkarchive)')
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'log_id', v_log_id,
    'table_name', v_clean_tbl,
    'deleted_count', v_deleted
  );
END;
$$;

-- 15.8 Enforce explicit GRANTs for authenticated + subscription-active check on all 39 sync tables
DO $$
DECLARE
  tbl TEXT;
  all_sync_tables TEXT[] := ARRAY[
    'users', 'branches', 'warehouses', 'cashboxes', 'employees', 'roles',
    'regions', 'customer_groups', 'special_groups', 'accounts', 'budgets', 'currencies',
    'customers', 'suppliers', 'inventory_items', 'product_ledger',
    'warehouse_entries', 'opening_balances', 'invoices', 'returns', 'quotes',
    'expenses', 'remittances', 'checks', 'cash_transfers', 'stock_transfers',
    'customer_transfers', 'daily_shift_closings', 'transfer_reconciliations',
    'branch_approvals', 'journal_entries', 'stock_requests',
    'attendance_records', 'holidays', 'stocktake_reports',
    'reminders', 'network_partners', 'ticker_announcements', 'message_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_sync_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      -- Safe UUID global_id column check (no empty-string comparison)
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated;', tbl);
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

      EXECUTE format('DROP POLICY IF EXISTS tenant_insert_%I ON public.%I;', tbl, tbl);
      EXECUTE format(
        'CREATE POLICY tenant_insert_%I ON public.%I FOR INSERT WITH CHECK (
          public.is_platform_admin()
          OR (
            (user_id = public.current_merchant_user_id() OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id()))
            AND public.is_tenant_cloud_sync_allowed(tenant_id, user_id)
          )
        );',
        tbl, tbl
      );

      EXECUTE format('DROP POLICY IF EXISTS tenant_update_%I ON public.%I;', tbl, tbl);
      EXECUTE format(
        'CREATE POLICY tenant_update_%I ON public.%I FOR UPDATE USING (
          public.is_platform_admin()
          OR user_id = public.current_merchant_user_id()
          OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
        ) WITH CHECK (
          public.is_platform_admin()
          OR (
            (user_id = public.current_merchant_user_id() OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id()))
            AND public.is_tenant_cloud_sync_allowed(tenant_id, user_id)
          )
        );',
        tbl, tbl
      );
    END IF;
  END LOOP;
END $$;

GRANT SELECT ON public.subscriptions TO authenticated;
GRANT ALL ON public.subscriptions TO service_role;

NOTIFY pgrst, 'reload schema';

