export type DealType = "lease" | "finance" | "cash";

export type RebateItem = { id: number | null; name: string; amount: number; requires_proof: string };

export type DeskOption = {
  deal_type: DealType;
  lender_id: number | null;
  lender_name: string;
  program_id?: number | null;
  program_code?: string;
  term: number;
  annual_miles?: number;
  base_money_factor?: number;
  money_factor?: number;
  apr?: number;
  base_apr?: number;
  residual_pct?: number;
  residual_estimated?: boolean;
  acquisition_fee?: number;
  rebates: RebateItem[];
  rebate_total: number;
  cash_down?: number;
  monthly_payment: number;
  due_at_signing: number;
  overrides?: Record<string, boolean>;
  profit: { front: number | null; markup?: number | null; broker_fee: number; reserve_estimate: number };
  result: Record<string, any>;
};

export type DeskResponse = {
  options: DeskOption[];
  tax: { name: string; rate: number; method: string };
  fees: { doc_fee: number; registration_fee: number; other_fees: number };
  optional_rebates: { id: number; name: string; amount: number; requires_proof: string; applies_to: string }[];
  warnings: string[];
};

export type Person = { id: number; first_name: string; last_name: string; email: string; phone: string; source: string; tags: string[]; notes: string; is_dead: boolean; household_id: number | null; created_at: string };

export type Quote = {
  id: number;
  title: string;
  person_id: number | null;
  opportunity_id: number | null;
  model_year: number | null;
  make: string;
  model: string;
  trim: string;
  msrp: number;
  selling_price: number;
  request: Record<string, any>;
  options: DeskOption[];
  selected: DeskOption | null;
  status: string;
  created_at: string;
  updated_at: string;
};

export type Stage = { id: number; name: string; position: number; kind: "open" | "won" | "lost"; color: string };

export type Opportunity = {
  id: number;
  person_id: number;
  person_name: string;
  stage_id: number;
  title: string;
  position: number;
  source: string;
  sold_on: string | null;
  deal_type: string;
  lender: string;
  front_profit: number;
  broker_fee: number;
  is_renewal: boolean;
  assigned_user_id: number | null;
  created_at: string;
  updated_at: string;
  person_phone?: string;
  vehicle?: string;
  follow_up?: "on_track" | "due_soon" | "overdue" | "stale" | "closed";
  next_task_due?: string | null;
};
