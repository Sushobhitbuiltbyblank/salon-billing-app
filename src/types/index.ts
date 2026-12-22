export type AttendanceStatus = 'present' | 'half_day' | 'on_leave' | 'weekly_off' | 'absent';
export type StaffStatus = 'active' | 'half_day' | 'on_leave' | 'weekly_off' | 'inactive';

export interface AttendanceRecord {
  id: string;
  staff_id: string;
  staff_name?: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  check_in?: string;
  check_out?: string;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export type ItemType = 'service' | 'product' | 'package';
export type PaymentMode = 'cash' | 'card' | 'upi' | 'split';
export type InvoiceStatus = 'paid' | 'pending' | 'void';
export type DiscountType = 'flat' | 'percentage';
export type UserRole = 'admin' | 'receptionist';
export type AppTab = 'pos' | 'customers' | 'staff' | 'expenses' | 'history' | 'admin' | 'settings' | 'lucky_wheel' | 'memberships' | 'loyalty';

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  pin: string; // 4-digit numeric PIN
  avatar_color: string;
  phone?: string;
  is_active: boolean;
  created_at?: string;
}

export type IncentiveType = 'percent' | 'fixed';

export interface Staff {
  id: string;
  name: string;
  phone?: string;
  role: string;
  commission_rate: number; // e.g. 15 for 15% or 150 for ₹150 flat per service
  commission_type?: IncentiveType; // 'percent' (default) or 'fixed'
  product_commission_rate?: number; // e.g. 10 for 10% or 100 for ₹100 flat per product
  product_commission_type?: IncentiveType; // 'percent' (default) or 'fixed'
  status: StaffStatus;
  color?: string;
  notes?: string;
  created_at?: string;
}

export interface Category {
  id: string;
  name: string;
  type: ItemType;
  icon?: string;
  created_at?: string;
}

export interface CatalogItem {
  id: string;
  category_id?: string;
  name: string;
  type: ItemType;
  price: number;
  duration_mins?: number;
  cost_price?: number;
  sku?: string;
  stock_qty?: number;
  package_service_ids?: string[]; // Included service item IDs for combos/packages
  package_regular_price?: number; // Original unbundled total price
  is_active?: boolean;
  created_at?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  gender?: 'female' | 'male' | 'other' | 'unspecified';
  birthday?: string;
  anniversary?: string;
  total_visits: number;
  total_spent: number;
  last_visit?: string;
  last_reminder_sent_at?: string;
  reminder_history?: CustomerReminderRecord[];
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface CustomerReminderRecord {
  id?: string;
  sent_at: string;
  channel: 'whatsapp' | 'call' | 'sms' | 'manual';
  service_name?: string;
  notes?: string;
}

export interface CustomerReminderInfo {
  customer: Customer;
  lastVisitDate: string;
  dueDate: string;
  daysElapsed: number;
  serviceName: string;
  serviceType?: string;
  intervalDays?: number;
  isOverdue: boolean;
  overdueDays: number;
  isDueToday: boolean;
  lastReminderSentAt?: string;
  reminderSentToday: boolean;
  inCooldown: boolean;
  cooldownRemainingDays: number;
  hasVisitedSinceReminder?: boolean;
  reminderHistory?: CustomerReminderRecord[];
}

export type ReminderFilterType = 'all_due' | 'sent_today' | 'sent' | 'pending' | 'today';

export interface StaffSplitAssignment {
  staff_id: string;
  staff_name?: string;
  amount: number; // Allocated sales volume in ₹
  ratio?: number; // Calculated percentage (e.g. 50%)
  notes?: string;
}

export interface PackageServiceItem {
  service_id: string;
  service_name: string;
  price: number; // custom / allocated service amount in this package
  regular_price?: number;
  duration_mins?: number;
  guest_name?: string; // Optional companion / guest tag (e.g. Ram / Sam)
  guest_gender?: 'female' | 'male' | 'other' | 'unspecified';
  guest_phone?: string;
  staff_splits?: StaffSplitAssignment[];
  primary_staff_id?: string;
  secondary_staff_id?: string;
  primary_split_ratio?: number;
  secondary_split_ratio?: number;
}

export interface InvoiceItem {
  id: string;
  item_id?: string;
  item_name: string;
  item_type: ItemType;
  quantity: number;
  unit_price: number;
  discount: number; // Discount per item
  total_price: number;
  
  // Guest / Multi-Person assignment (e.g. Ram, Sam, Partner, Friend)
  guest_name?: string;
  guest_gender?: 'female' | 'male' | 'other' | 'unspecified';
  guest_phone?: string;

  // Package / Combo details
  package_service_ids?: string[];
  package_regular_price?: number;
  package_services?: PackageServiceItem[];

  // N-Staff Split Assignment with explicit amounts (₹)
  staff_splits?: StaffSplitAssignment[];

  // Backwards compatibility fields
  primary_staff_id?: string;
  secondary_staff_id?: string;
  primary_split_ratio?: number; // e.g. 100 or 50 or 60
  secondary_split_ratio?: number; // e.g. 0 or 50 or 40
  
  notes?: string;
}

export interface PaymentBreakdown {
  cash?: number;
  card?: number;
  upi?: number;
  other?: number;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  customer_id?: string;
  customer_name: string;
  customer_phone?: string;
  customer_email?: string;
  customer_gender?: "female" | "male" | "other" | "unspecified";
  subtotal: number;
  discount_amount: number;
  discount_type: DiscountType;
  discount_value: number;
  tax_amount: number;
  tax_rate: number;
  grand_total: number;
  payment_mode: PaymentMode;
  payment_breakdown?: PaymentBreakdown;
  status: InvoiceStatus;
  notes?: string;
  created_at: string;
  items: InvoiceItem[];
  // Loyalty program historical snapshots
  eligible_service_amount?: number;
  points_earned?: number;
  points_used?: number;
  loyalty_discount_amount?: number;
  point_value_snapshot?: number;
  expiry_days_snapshot?: number;
}

export interface Expense {
  id: string;
  category: string;
  amount: number;
  payment_mode: string;
  description?: string;
  expense_date: string;
  logged_by?: string;
  created_at?: string;
}

export interface SalonSettings {
  id: string;
  salon_name: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  gst_number: string;
  currency_symbol: string;
  currency_code: string;
  upi_id: string;
  google_review_url: string;
  instagram_url: string;
  thermal_width: '80mm' | '58mm';
  tax_rate: number;
  tax_enabled: boolean;
  invoice_prefix: string;
}

export interface StaffPerformanceSummary {
  staff: Staff;
  services_count: number;
  products_count: number;
  total_sales_generated: number;
  total_commission_earned: number;
  invoices_count: number;
}

export type MembershipRuleType = 'fixed_price' | 'percentage_off';

export interface MembershipSettings {
  id: string;
  membership_fee: number;
  duration_days: number;
  default_discount_percent: number;
  updated_at?: string;
}

export interface MembershipServiceRule {
  id: string;
  service_id: string;
  rule_type: MembershipRuleType;
  rule_value: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface MembershipRecord {
  id: string;
  member_card_id: string;
  customer_id: string;
  start_date: string; // YYYY-MM-DD
  expiry_date: string; // YYYY-MM-DD
  fee_paid: number;
  created_at?: string;
}

export interface MembershipStatusResult {
  status: 'active' | 'expired' | 'none';
  membership: MembershipRecord | null;
  isActive: boolean;
}

export interface LoyaltySettings {
  id: string;
  points_per_rupee: number;
  point_value_inr: number;
  expiry_days: number;
  max_redeem_percent: number;
  min_points_for_reminder: number;
  exclude_memberships_and_products: boolean;
  is_active: boolean;
  updated_at?: string;
}

export interface CustomerLoyalty {
  customer_id: string;
  points_balance: number;
  total_points_earned: number;
  total_points_used: number;
  last_visit_date?: string | null; // YYYY-MM-DD
  expiry_date?: string | null; // YYYY-MM-DD
  updated_at?: string;
}

export type LoyaltyTxType = 'earn' | 'redeem' | 'reversal' | 'expire' | 'adjust';

export interface LoyaltyTransaction {
  id: string;
  customer_id: string;
  invoice_id?: string | null;
  tx_type: LoyaltyTxType;
  points: number; // positive for earn/reversal-of-redeem, negative for redeem/expire/reversal-of-earn
  rupee_value: number;
  note?: string | null;
  created_at: string;
}

export type WhatsAppReminderType = 'bill_summary' | 'expiry_15d' | 'expiry_7d' | 'expiry_1d';
export type WhatsAppReminderStatus = 'sent' | 'failed';

export interface WhatsAppReminderLog {
  id: string;
  customer_id: string;
  reminder_type: WhatsAppReminderType;
  invoice_id?: string | null;
  points_snapshot: number;
  expiry_date_snapshot?: string | null;
  status: WhatsAppReminderStatus;
  meta_message_id?: string | null;
  sent_at: string;
}
