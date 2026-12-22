import {
  AppUser,
  CatalogItem,
  Category,
  Customer,
  Expense,
  Invoice,
  SalonSettings,
  Staff,
  StaffStatus,
  AttendanceRecord,
  AttendanceStatus,
  MembershipSettings,
  MembershipServiceRule,
  MembershipRecord,
  LoyaltySettings,
  CustomerLoyalty,
  LoyaltyTransaction,
  WhatsAppReminderLog,
} from "@/types";
import { WheelInventoryItem, DEFAULT_WHEEL_INVENTORY } from "@/types/rewards";
import { DEFAULT_MEMBERSHIP_SETTINGS, SALON_MEMBERSHIP_ITEM_ID } from "./membershipUtils";
import { DEFAULT_LOYALTY_SETTINGS } from "./loyaltyUtils";
import { generateUUID } from "./utils";
import {
  deduplicateCustomerArray,
  normalizePhoneNumber,
  normalizeCustomerName,
  isAnonymousCustomerName,
} from "./customerUtils";

// STORAGE KEYS
const STORAGE_PREFIX = "belezia_pos_";
const KEYS = {
  USERS: `${STORAGE_PREFIX}users`,
  CURRENT_USER: `${STORAGE_PREFIX}current_user`,
  SETTINGS: `${STORAGE_PREFIX}settings`,
  STAFF: `${STORAGE_PREFIX}staff`,
  ATTENDANCE: `${STORAGE_PREFIX}attendance`,
  CATEGORIES: `${STORAGE_PREFIX}categories`,
  CATALOG: `${STORAGE_PREFIX}catalog`,
  CUSTOMERS: `${STORAGE_PREFIX}customers`,
  INVOICES: `${STORAGE_PREFIX}invoices`,
  INVOICES_ARCHIVE: `${STORAGE_PREFIX}invoices_archive`,
  INVOICE_SYNC_QUEUE: `${STORAGE_PREFIX}invoice_sync_queue`,
  EXPENSES: `${STORAGE_PREFIX}expenses`,
  DELETED_CATALOG_IDS: `${STORAGE_PREFIX}deleted_catalog_ids`,
  DELETED_INVOICES: `${STORAGE_PREFIX}deleted_invoices`,
  DELETED_CUSTOMERS: `${STORAGE_PREFIX}deleted_customers`,
  STAFF_STATUS_DATE: `${STORAGE_PREFIX}staff_status_date`,
  WHEEL_INVENTORY: `${STORAGE_PREFIX}wheel_inventory_v2`,
  MEMBERSHIP_SETTINGS: `${STORAGE_PREFIX}membership_settings_v1`,
  MEMBERSHIP_RULES: `${STORAGE_PREFIX}membership_rules_v1`,
  MEMBERSHIPS: `${STORAGE_PREFIX}memberships_v1`,
  MEMBERSHIP_CATALOG_SEEDED: `${STORAGE_PREFIX}membership_catalog_seeded_v1`,
  LOYALTY_SETTINGS: `${STORAGE_PREFIX}loyalty_settings_v1`,
  CUSTOMER_LOYALTY: `${STORAGE_PREFIX}customer_loyalty_v1`,
  LOYALTY_TRANSACTIONS: `${STORAGE_PREFIX}loyalty_transactions_v1`,
  WHATSAPP_REMINDER_LOGS: `${STORAGE_PREFIX}whatsapp_reminder_logs_v1`,
  LAST_SYNC: `${STORAGE_PREFIX}last_sync_timestamp`,
  INITIALIZED: `${STORAGE_PREFIX}full_catalog_v5`,
};

export const MAX_LOCAL_INVOICES = 2000;
export const MAX_LOCAL_DAYS = 90;

export function isQuotaExceededError(err: unknown): boolean {
  return (
    Boolean(err) &&
    typeof err === "object" &&
    (((err as any) instanceof DOMException &&
      ((err as any).code === 22 ||
        (err as any).code === 1014 ||
        (err as any).name === "QuotaExceededError" ||
        (err as any).name === "NS_ERROR_DOM_QUOTA_REACHED")) ||
      (err as any).name === "QuotaExceededError" ||
      String((err as any).message || "").toLowerCase().includes("quota"))
  );
}

// PRODUCTION USERS: 2 ADMINS (SUSHOBHIT & PRABHAT) + 1 RECEPTIONIST (AMIT) (@belezia.com)
export const DEFAULT_USERS: AppUser[] = [
  {
    id: "usr-admin-01",
    name: "Sushobhit Jain",
    email: "sushobhit@belezia.com",
    role: "admin",
    pin: "9999",
    avatar_color: "#8b5cf6", // Purple
    phone: "+91 98765 00099",
    is_active: true,
    created_at: new Date().toISOString(),
  },
  {
    id: "usr-admin-02",
    name: "Prabhat Jain",
    email: "prabhat@belezia.com",
    role: "admin",
    pin: "3112",
    avatar_color: "#3b82f6", // Blue
    phone: "+91 98765 00098",
    is_active: true,
    created_at: new Date().toISOString(),
  },
  {
    id: "usr-rec-01",
    name: "Amit Sharma",
    email: "amit@belezia.com",
    role: "receptionist",
    pin: "1001",
    avatar_color: "#ec4899", // Pink
    phone: "+91 98765 00101",
    is_active: true,
    created_at: new Date().toISOString(),
  },
];

// CLEAN SALON BUSINESS SETTINGS
export const DEFAULT_SETTINGS: SalonSettings = {
  id: "00000000-0000-0000-0000-000000000001",
  salon_name: "Belezia Salon Laxmi Nagar",
  tagline: "Ultra-Premium Unisex Salon & Spa Experience",
  address: "Shop 14-16, Main Market, Laxmi Nagar, New Delhi, 110092",
  phone: "+91 98765 43210",
  email: "expertsatbelezia@gmail.com",
  gst_number: "29ABCDE1234F1Z5",
  currency_symbol: "₹",
  currency_code: "INR",
  upi_id: "belezia@okaxis",
  google_review_url: "https://g.page/r/CbGd_cwnL9zrEBM/review",
  instagram_url: "https://www.instagram.com/beleziasalonlaxminagar?igsi=MTI0ZG85dGRvdTl6aQ%3D%3D&utm_source=qr",
  thermal_width: "80mm",
  tax_rate: 18.0,
  tax_enabled: true,
  invoice_prefix: "BZ-",
};

// 9 SERVICE, PRODUCT & PACKAGE CATEGORIES
export const DEFAULT_CATEGORIES: Category[] = [
  { id: "22222222-2222-2222-2222-222222222209", name: "Packages & Combos", type: "package", icon: "Sparkles" },
  { id: "22222222-2222-2222-2222-222222222201", name: "Basic Services (Men)", type: "service", icon: "Scissors" },
  { id: "22222222-2222-2222-2222-222222222202", name: "Detan (Men)", type: "service", icon: "Sparkles" },
  { id: "22222222-2222-2222-2222-222222222203", name: "Bleach", type: "service", icon: "Sun" },
  { id: "22222222-2222-2222-2222-222222222204", name: "Facial & Mask", type: "service", icon: "Smile" },
  { id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa (Loreal)", type: "service", icon: "Droplet" },
  { id: "22222222-2222-2222-2222-222222222206", name: "Hair Colour (Loreal Majirel)", type: "service", icon: "Palette" },
  { id: "22222222-2222-2222-2222-222222222207", name: "Haircare Products", type: "product", icon: "Package" },
  { id: "22222222-2222-2222-2222-222222222208", name: "Skincare Products", type: "product", icon: "Droplet" },
];

// 5 REAL STAFF MEMBERS (WITH UUIDs FOR POSTGRESQL COMPATIBILITY)
export const DEFAULT_STAFF: Staff[] = [
  {
    id: "11111111-1111-1111-1111-111111111101",
    name: "Aamir",
    role: "Senior Stylist",
    phone: "",
    commission_rate: 15,
    commission_type: "percent",
    product_commission_rate: 10,
    product_commission_type: "percent",
    status: "active",
    color: "#6366f1",
    notes: "Senior Stylist",
  },
  {
    id: "11111111-1111-1111-1111-111111111102",
    name: "Subhaan",
    role: "Stylist",
    phone: "",
    commission_rate: 15,
    commission_type: "percent",
    product_commission_rate: 10,
    product_commission_type: "percent",
    status: "active",
    color: "#ec4899",
    notes: "Stylist",
  },
  {
    id: "11111111-1111-1111-1111-111111111103",
    name: "Arbaaz",
    role: "Stylist",
    phone: "",
    commission_rate: 15,
    commission_type: "percent",
    product_commission_rate: 10,
    product_commission_type: "percent",
    status: "active",
    color: "#06b6d4",
    notes: "Stylist",
  },
  {
    id: "11111111-1111-1111-1111-111111111104",
    name: "Mahi",
    role: "Beautician Stylist",
    phone: "",
    commission_rate: 15,
    commission_type: "percent",
    product_commission_rate: 10,
    product_commission_type: "percent",
    status: "active",
    color: "#10b981",
    notes: "Beautician Stylist",
  },
  {
    id: "11111111-1111-1111-1111-111111111105",
    name: "Sitara",
    role: "Beautician Stylist",
    phone: "",
    commission_rate: 15,
    commission_type: "percent",
    product_commission_rate: 10,
    product_commission_type: "percent",
    status: "active",
    color: "#f59e0b",
    notes: "Beautician Stylist",
  },
  {
    id: "016b5ed4-ab1f-4ae5-9ffb-750a9cdcfcda",
    name: "Farhan",
    role: "Stylist",
    phone: "",
    commission_rate: 15,
    commission_type: "percent",
    product_commission_rate: 10,
    product_commission_type: "percent",
    status: "active",
    color: "#0284c7",
    notes: "Stylist",
  },
];

// 49 REAL SERVICES + 36 REAL RETAIL PRODUCTS (85 TOTAL CATALOG ITEMS)
export const DEFAULT_CATALOG: CatalogItem[] = [
  // 1. Basic services (Men)
  { id: "33333333-3333-3333-3333-333333330001", category_id: "22222222-2222-2222-2222-222222222201", name: "Shaving", type: "service", price: 100, is_active: true },
  { id: "33333333-3333-3333-3333-333333330002", category_id: "22222222-2222-2222-2222-222222222201", name: "Haircut", type: "service", price: 150, is_active: true },
  { id: "33333333-3333-3333-3333-333333330003", category_id: "22222222-2222-2222-2222-222222222201", name: "Hair Wash - Shampoo + Conditioner", type: "service", price: 100, is_active: true },
  { id: "33333333-3333-3333-3333-333333330004", category_id: "22222222-2222-2222-2222-222222222201", name: "Hair Wash - Shampoo Only", type: "service", price: 50, is_active: true },

  // 2. Detan (Men)
  { id: "33333333-3333-3333-3333-333333330005", category_id: "22222222-2222-2222-2222-222222222202", name: "Detan - Beardo", type: "service", price: 300, is_active: true },
  { id: "33333333-3333-3333-3333-333333330006", category_id: "22222222-2222-2222-2222-222222222202", name: "Detan - Ozon", type: "service", price: 400, is_active: true },
  { id: "33333333-3333-3333-3333-333333330007", category_id: "22222222-2222-2222-2222-222222222202", name: "Detan - O3+", type: "service", price: 500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330008", category_id: "22222222-2222-2222-2222-222222222202", name: "Detan - Kanpeki", type: "service", price: 700, is_active: true },
  { id: "33333333-3333-3333-3333-333333330009", category_id: "22222222-2222-2222-2222-222222222202", name: "Detan - Sara", type: "service", price: 400, is_active: true },

  // 3. Bleach (Men / Women)
  { id: "33333333-3333-3333-3333-333333330010", category_id: "22222222-2222-2222-2222-222222222203", name: "Bleach - Fruit", type: "service", price: 300, is_active: true },
  { id: "33333333-3333-3333-3333-333333330011", category_id: "22222222-2222-2222-2222-222222222203", name: "Bleach - Ozon", type: "service", price: 500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330012", category_id: "22222222-2222-2222-2222-222222222203", name: "Bleach - Oxy", type: "service", price: 700, is_active: true },

  // 4. Facial & mask
  { id: "33333333-3333-3333-3333-333333330013", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Just O2 - Mask", type: "service", price: 500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330014", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Just O2 - Facial", type: "service", price: 1500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330015", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Aroma Magic - Facial", type: "service", price: 1500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330016", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - O3+ - Whitening", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330017", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - O3+ - Power Glow Cleanup", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330018", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - O3+ - MelaDerm", type: "service", price: 4000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330019", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - O3+ - Derma Cult", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330020", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Beardo - Power Glow", type: "service", price: 1500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330021", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Beardo - War Zone", type: "service", price: 1500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330022", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Beardo - Gold", type: "service", price: 1500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330023", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Lotus - Gold Sheen", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330024", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Lotus - Insta Fair", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330025", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Sara - Korean Facial", type: "service", price: 4200, is_active: true },
  { id: "33333333-3333-3333-3333-333333330026", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - 4-Step", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330027", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - Mango", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330028", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - Papaya", type: "service", price: 4000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330029", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - Coconut", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330030", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - Avocado", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330031", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - Pumpkin", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330032", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - Quinoa", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330033", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Kanpeki - Chocolate", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330034", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - De-Tan", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330035", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - Glow For Sure", type: "service", price: 2500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330036", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - Acne", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330037", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - PST", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330038", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - CBT", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330039", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - Restoring Youth", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330040", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - Vitamin C", type: "service", price: 2000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330041", category_id: "22222222-2222-2222-2222-222222222204", name: "Facial - Ozone - Illuminous Gold", type: "service", price: 2500, is_active: true },

  // 5. Men's hair spa (Loreal)
  { id: "33333333-3333-3333-3333-333333330042", category_id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa - Loreal - Nourishment", type: "service", price: 600, is_active: true },
  { id: "33333333-3333-3333-3333-333333330043", category_id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa - Loreal - Absolute Repair", type: "service", price: 1000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330044", category_id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa - Loreal - Liss Unlimited", type: "service", price: 1000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330045", category_id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa - Loreal - Inforcer", type: "service", price: 1000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330046", category_id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa - Loreal - Vitamin O", type: "service", price: 1000, is_active: true },
  { id: "33333333-3333-3333-3333-333333330047", category_id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa - Loreal - Scalp Advance", type: "service", price: 1500, is_active: true },
  { id: "33333333-3333-3333-3333-333333330048", category_id: "22222222-2222-2222-2222-222222222205", name: "Hair Spa - Loreal - Absolute Repair Molecule", type: "service", price: 2500, is_active: true },

  // 6. Men's hair colour (Loreal Majirel)
  { id: "33333333-3333-3333-3333-333333330049", category_id: "22222222-2222-2222-2222-222222222206", name: "Hair Colour - Loreal Majirel - Base 3 No", type: "service", price: 600, is_active: true },
  { id: "33333333-3333-3333-3333-333333330050", category_id: "22222222-2222-2222-2222-222222222206", name: "Hair Colour - Loreal Majirel - Base 3 No Inoa", type: "service", price: 800, is_active: true },

  // 7. Haircare Products (Retail for sale: 4x Sale Price + Cost Price Tracking)
  { id: "33333333-3333-3333-3333-333333330101", category_id: "22222222-2222-2222-2222-222222222207", name: "L'Oréal Absolute Repair - Shampoo", type: "product", cost_price: 790, price: 790 * 4, sku: "PRD-LRL-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330102", category_id: "22222222-2222-2222-2222-222222222207", name: "L'Oréal xtansho Blue - Shampoo", type: "product", cost_price: 690, price: 690 * 4, sku: "PRD-LRL-02", is_active: true },
  { id: "33333333-3333-3333-3333-333333330103", category_id: "22222222-2222-2222-2222-222222222207", name: "L'Oréal xtansho Blue - Mask", type: "product", cost_price: 850, price: 850 * 4, sku: "PRD-LRL-03", is_active: true },
  { id: "33333333-3333-3333-3333-333333330104", category_id: "22222222-2222-2222-2222-222222222207", name: "L'Oréal xtansho Gold - Shampoo", type: "product", cost_price: 1120, price: 1120 * 4, sku: "PRD-LRL-04", is_active: true },
  { id: "33333333-3333-3333-3333-333333330105", category_id: "22222222-2222-2222-2222-222222222207", name: "L'Oréal xtansho Gold - Mask", type: "product", cost_price: 1290, price: 1290 * 4, sku: "PRD-LRL-05", is_active: true },
  { id: "33333333-3333-3333-3333-333333330106", category_id: "22222222-2222-2222-2222-222222222207", name: "Krone - Shampoo", type: "product", cost_price: 850, price: 850 * 4, sku: "PRD-KRN-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330107", category_id: "22222222-2222-2222-2222-222222222207", name: "Krone - Mask", type: "product", cost_price: 600, price: 600 * 4, sku: "PRD-KRN-02", is_active: true },
  { id: "33333333-3333-3333-3333-333333330108", category_id: "22222222-2222-2222-2222-222222222207", name: "Godrej - Serum", type: "product", cost_price: 299, price: 299 * 4, sku: "PRD-GDJ-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330109", category_id: "22222222-2222-2222-2222-222222222207", name: "Godrej - Keracare Shampoo", type: "product", cost_price: 1200, price: 1200 * 4, sku: "PRD-GDJ-02", is_active: true },
  { id: "33333333-3333-3333-3333-333333330110", category_id: "22222222-2222-2222-2222-222222222207", name: "Godrej - Keracare Conditioner", type: "product", cost_price: 1200, price: 1200 * 4, sku: "PRD-GDJ-03", is_active: true },
  { id: "33333333-3333-3333-3333-333333330111", category_id: "22222222-2222-2222-2222-222222222207", name: "72 - Shampoo", type: "product", cost_price: 1395, price: 1395 * 4, sku: "PRD-72-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330112", category_id: "22222222-2222-2222-2222-222222222207", name: "72 - Mask", type: "product", cost_price: 1695, price: 1695 * 4, sku: "PRD-72-02", is_active: true },
  { id: "33333333-3333-3333-3333-333333330113", category_id: "22222222-2222-2222-2222-222222222207", name: "72 - Serum", type: "product", cost_price: 1195, price: 1195 * 4, sku: "PRD-72-03", is_active: true },
  { id: "33333333-3333-3333-3333-333333330114", category_id: "22222222-2222-2222-2222-222222222207", name: "72 - Conditioner", type: "product", cost_price: 1395, price: 1395 * 4, sku: "PRD-72-04", is_active: true },
  { id: "33333333-3333-3333-3333-333333330115", category_id: "22222222-2222-2222-2222-222222222207", name: "Pro Viva Smooth - Shampoo", type: "product", cost_price: 1150, price: 1150 * 4, sku: "PRD-PV-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330116", category_id: "22222222-2222-2222-2222-222222222207", name: "Pro Viva Smooth - Conditioner", type: "product", cost_price: 1200, price: 1200 * 4, sku: "PRD-PV-02", is_active: true },
  { id: "33333333-3333-3333-3333-333333330117", category_id: "22222222-2222-2222-2222-222222222207", name: "Pro Viva Hydration - Shampoo", type: "product", cost_price: 1150, price: 1150 * 4, sku: "PRD-PV-03", is_active: true },
  { id: "33333333-3333-3333-3333-333333330118", category_id: "22222222-2222-2222-2222-222222222207", name: "Pro Viva Hydration - Conditioner", type: "product", cost_price: 1200, price: 1200 * 4, sku: "PRD-PV-04", is_active: true },
  { id: "33333333-3333-3333-3333-333333330119", category_id: "22222222-2222-2222-2222-222222222207", name: "Pro Viva Repair - Shampoo", type: "product", cost_price: 1150, price: 1150 * 4, sku: "PRD-PV-05", is_active: true },
  { id: "33333333-3333-3333-3333-333333330120", category_id: "22222222-2222-2222-2222-222222222207", name: "Pro Viva Repair - Conditioner", type: "product", cost_price: 1200, price: 1200 * 4, sku: "PRD-PV-06", is_active: true },
  { id: "33333333-3333-3333-3333-333333330121", category_id: "22222222-2222-2222-2222-222222222207", name: "Loreal KAS - Shampoo", type: "product", cost_price: 990, price: 990 * 4, sku: "PRD-KAS-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330122", category_id: "22222222-2222-2222-2222-222222222207", name: "Loreal KAS - Mask", type: "product", cost_price: 1290, price: 1290 * 4, sku: "PRD-KAS-02", is_active: true },
  { id: "33333333-3333-3333-3333-333333330123", category_id: "22222222-2222-2222-2222-222222222207", name: "Loreal KAS - Transform Creame", type: "product", cost_price: 1800, price: 1800 * 4, sku: "PRD-KAS-03", is_active: true },

  // 8. Skincare Products (Retail for sale: 4x Sale Price + Cost Price Tracking)
  { id: "33333333-3333-3333-3333-333333330124", category_id: "22222222-2222-2222-2222-222222222208", name: "ABC - Serum", type: "product", cost_price: 1799, price: 1799 * 4, sku: "PRD-ABC-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330125", category_id: "22222222-2222-2222-2222-222222222208", name: "C-10 - Serum", type: "product", cost_price: 1199, price: 1199 * 4, sku: "PRD-C10-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330126", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Face Oil - Oil", type: "product", cost_price: 1903, price: 1903 * 4, sku: "PRD-OZN-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330127", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Complexion Brightening - Facewash", type: "product", cost_price: 290, price: 290 * 4, sku: "PRD-OZN-02", is_active: true },
  { id: "33333333-3333-3333-3333-333333330128", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Complexion Brightening - Cream", type: "product", cost_price: 350, price: 350 * 4, sku: "PRD-OZN-03", is_active: true },
  { id: "33333333-3333-3333-3333-333333330129", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Perfect Skin Tone - Facewash", type: "product", cost_price: 290, price: 290 * 4, sku: "PRD-OZN-04", is_active: true },
  { id: "33333333-3333-3333-3333-333333330130", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Perfect Skin Tone - Cream", type: "product", cost_price: 350, price: 350 * 4, sku: "PRD-OZN-05", is_active: true },
  { id: "33333333-3333-3333-3333-333333330131", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Youth Restoring - Facewash", type: "product", cost_price: 290, price: 290 * 4, sku: "PRD-OZN-06", is_active: true },
  { id: "33333333-3333-3333-3333-333333330132", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Youth Restoring - Cream", type: "product", cost_price: 350, price: 350 * 4, sku: "PRD-OZN-07", is_active: true },
  { id: "33333333-3333-3333-3333-333333330133", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Acne Check - Facewash", type: "product", cost_price: 290, price: 290 * 4, sku: "PRD-OZN-08", is_active: true },
  { id: "33333333-3333-3333-3333-333333330134", category_id: "22222222-2222-2222-2222-222222222208", name: "Ozone Acne Check - Cream", type: "product", cost_price: 350, price: 350 * 4, sku: "PRD-OZN-09", is_active: true },
  { id: "33333333-3333-3333-3333-333333330135", category_id: "22222222-2222-2222-2222-222222222208", name: "Kanpeki - Balancing Cleanser", type: "product", cost_price: 960, price: 960 * 4, sku: "PRD-KNP-01", is_active: true },
  { id: "33333333-3333-3333-3333-333333330136", category_id: "22222222-2222-2222-2222-222222222208", name: "Kanpeki - Facial Wash", type: "product", cost_price: 960, price: 960 * 4, sku: "PRD-KNP-02", is_active: true },

  // 9. Billable Salon Membership Card
  { id: SALON_MEMBERSHIP_ITEM_ID, category_id: "22222222-2222-2222-2222-222222222207", name: "Salon Membership", type: "product", cost_price: 0, price: 100, sku: "MBR-001", is_active: true },
];

export const DEFAULT_CUSTOMERS: Customer[] = [];
export const DEFAULT_INVOICES: Invoice[] = [];
export const DEFAULT_EXPENSES: Expense[] = [];

// INITIALIZATION: CLEARS OLD DEMO DATA & SETS FRESH SLATE WITH REAL STAFF
export function initStorage() {
  if (typeof window === "undefined") return;

  try {
    const initialized = localStorage.getItem(KEYS.INITIALIZED);
    if (!initialized) {
      localStorage.setItem(KEYS.USERS, JSON.stringify(DEFAULT_USERS));
      // Do NOT auto-login user on first visit — prompt for PIN/Email login
      localStorage.removeItem(KEYS.CURRENT_USER);
      localStorage.setItem(KEYS.SETTINGS, JSON.stringify(DEFAULT_SETTINGS));
      localStorage.setItem(KEYS.STAFF, JSON.stringify(DEFAULT_STAFF));
      localStorage.setItem(KEYS.CATEGORIES, JSON.stringify(DEFAULT_CATEGORIES));
      localStorage.setItem(KEYS.CATALOG, JSON.stringify(DEFAULT_CATALOG));
      localStorage.setItem(KEYS.CUSTOMERS, JSON.stringify(DEFAULT_CUSTOMERS));
      localStorage.setItem(KEYS.INVOICES, JSON.stringify(DEFAULT_INVOICES));
      localStorage.setItem(KEYS.EXPENSES, JSON.stringify(DEFAULT_EXPENSES));
      localStorage.setItem(KEYS.INITIALIZED, "true");
    } else {
      // Migrate existing users and preserve registered credentials
      const rawUsers = localStorage.getItem(KEYS.USERS);
      if (rawUsers) {
        try {
          const storedUsers = JSON.parse(rawUsers);
          if (Array.isArray(storedUsers)) {
            const filteredUsers = storedUsers
              .filter((u) => u && typeof u === "object" && (u.id === "usr-admin-01" || u.id === "usr-admin-02" || u.id === "usr-rec-01"))
              .map((u) => {
                if (u.id === "usr-admin-01") {
                  return { ...u, name: "Sushobhit Jain", email: "sushobhit@belezia.com", role: "admin" as const, pin: u.pin || "9999" };
                }
                if (u.id === "usr-admin-02") {
                  return { ...u, name: "Prabhat Jain", email: "prabhat@belezia.com", role: "admin" as const, pin: u.pin || "3112" };
                }
                if (u.id === "usr-rec-01") {
                  return { ...u, name: "Amit Sharma", email: "amit@belezia.com", role: "receptionist" as const, pin: u.pin || "1001" };
                }
                return u;
              });

            // Ensure Sushobhit, Prabhat, and Amit exist in user list
            if (!filteredUsers.some((u) => u.id === "usr-admin-01")) {
              filteredUsers.unshift(DEFAULT_USERS[0]);
            }
            if (!filteredUsers.some((u) => u.id === "usr-admin-02")) {
              filteredUsers.splice(1, 0, DEFAULT_USERS[1]);
            }
            if (!filteredUsers.some((u) => u.id === "usr-rec-01")) {
              filteredUsers.push(DEFAULT_USERS[2]);
            }

            localStorage.setItem(KEYS.USERS, JSON.stringify(filteredUsers.length > 0 ? filteredUsers : DEFAULT_USERS));
          } else {
            localStorage.setItem(KEYS.USERS, JSON.stringify(DEFAULT_USERS));
          }
        } catch {
          localStorage.setItem(KEYS.USERS, JSON.stringify(DEFAULT_USERS));
        }
      } else {
        localStorage.setItem(KEYS.USERS, JSON.stringify(DEFAULT_USERS));
      }

      // Migrate categories if package category missing
      const rawCategories = localStorage.getItem(KEYS.CATEGORIES);
      if (rawCategories) {
        try {
          const storedCats: Category[] = JSON.parse(rawCategories);
          if (Array.isArray(storedCats) && !storedCats.some((c) => c.type === "package" || c.id === "22222222-2222-2222-2222-222222222209")) {
            storedCats.unshift(DEFAULT_CATEGORIES[0]);
            localStorage.setItem(KEYS.CATEGORIES, JSON.stringify(storedCats));
          }
        } catch {}
      }

      // Migrate salon settings to ensure updated name and email
      const rawSettings = localStorage.getItem(KEYS.SETTINGS);
      if (rawSettings) {
        try {
          const storedSettings = JSON.parse(rawSettings);
          let settingsChanged = false;
          if (
            storedSettings &&
            (storedSettings.salon_name?.includes("Luxe") ||
              storedSettings.salon_name?.includes("Belezia Luxury"))
          ) {
            storedSettings.salon_name = "Belezia Salon Laxmi Nagar";
            storedSettings.address = "Shop 14-16, Main Market, Laxmi Nagar, New Delhi, 110092";
            settingsChanged = true;
          }
          if (
            storedSettings &&
            (!storedSettings.email ||
              storedSettings.email === "hello@belezia.com" ||
              storedSettings.email.includes("@belezia.com"))
          ) {
            storedSettings.email = "expertsatbelezia@gmail.com";
            settingsChanged = true;
          }
          if (settingsChanged) {
            localStorage.setItem(KEYS.SETTINGS, JSON.stringify(storedSettings));
          }
        } catch {}
      }
      // 1. Generic self-healing invoice reconciliation: ensure single-stylist assignments on items and packages remain strictly in sync with primary_staff_id
      const localInvoices = Storage.getInvoices();
      let invChanged = false;
      localInvoices.forEach((inv) => {
        (inv.items || []).forEach((it) => {
          if (
            it.primary_staff_id &&
            it.staff_splits &&
            it.staff_splits.length === 1 &&
            it.staff_splits[0].staff_id !== it.primary_staff_id
          ) {
            it.staff_splits[0].staff_id = it.primary_staff_id;
            invChanged = true;
          }
          if (it.package_services) {
            it.package_services.forEach((s) => {
              if (
                s.primary_staff_id &&
                s.staff_splits &&
                s.staff_splits.length === 1 &&
                s.staff_splits[0].staff_id !== s.primary_staff_id
              ) {
                s.staff_splits[0].staff_id = s.primary_staff_id;
                invChanged = true;
              }
            });
          }
        });
      });
      if (invChanged) {
        Storage.saveInvoices(localInvoices);
      }

      // 2. Generic customer metrics and deduplication reconciliation across all customers
      const allCustomers = Storage.getCustomers();
      if (allCustomers && allCustomers.length > 0) {
        const invoiceStatsByPhone = new Map<string, { visits: number; spent: number; lastVisit?: string }>();
        localInvoices
          .filter((inv) => (inv.status as string) !== "void" && (inv.status as string) !== "cancelled")
          .forEach((inv) => {
            const phone = normalizePhoneNumber(inv.customer_phone);
            if (!phone || phone.length < 7) return;
            const existingStat = invoiceStatsByPhone.get(phone) || { visits: 0, spent: 0 };
            existingStat.visits += 1;
            existingStat.spent += Number(inv.grand_total) || 0;
            if (inv.created_at && (!existingStat.lastVisit || new Date(inv.created_at) > new Date(existingStat.lastVisit))) {
              existingStat.lastVisit = inv.created_at;
            }
            invoiceStatsByPhone.set(phone, existingStat);
          });

        let custChanged = false;
        allCustomers.forEach((c) => {
          const phone = normalizePhoneNumber(c.phone);
          if (!phone || phone.length < 7) return;
          const stats = invoiceStatsByPhone.get(phone);
          if (stats) {
            if (c.total_visits !== stats.visits || c.total_spent !== stats.spent) {
              c.total_visits = stats.visits;
              c.total_spent = stats.spent;
              if (stats.lastVisit && (!c.last_visit || new Date(stats.lastVisit) > new Date(c.last_visit))) {
                c.last_visit = stats.lastVisit;
              }
              custChanged = true;
            }
          }
        });

        const dedupedCustomers = deduplicateCustomerArray(allCustomers);
        if (custChanged || dedupedCustomers.length !== allCustomers.length) {
          Storage.saveCustomers(dedupedCustomers);
        }
      }

      // One-time seed for Billable "Salon Membership" catalog item on existing installations
      if (!localStorage.getItem(KEYS.MEMBERSHIP_CATALOG_SEEDED)) {
        const currentCatalog = Storage.getCatalog();
        const hasMembershipItem = currentCatalog.some(
          (item) =>
            item.id === SALON_MEMBERSHIP_ITEM_ID ||
            item.name.toLowerCase().trim() === "salon membership"
        );
        if (!hasMembershipItem) {
          const membershipItem = DEFAULT_CATALOG.find((i) => i.id === SALON_MEMBERSHIP_ITEM_ID);
          if (membershipItem) {
            Storage.saveCatalog([...currentCatalog, membershipItem]);
          }
        }
        localStorage.setItem(KEYS.MEMBERSHIP_CATALOG_SEEDED, "true");
      }
    }
  } catch (err) {
    console.error("initStorage error:", err);
  }
}

// STORAGE API
export const Storage = {
  // USERS & AUTH
  getUsers(): AppUser[] {
    if (typeof window === "undefined") return DEFAULT_USERS;
    try {
      const raw = localStorage.getItem(KEYS.USERS);
      if (!raw) return DEFAULT_USERS;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_USERS;

      // Deduplicate by ID and Email
      const seenIds = new Set<string>();
      const seenEmails = new Set<string>();
      const uniqueList: AppUser[] = [];
      for (const u of parsed) {
        if (!u || typeof u !== "object" || !u.id) continue;
        const cleanEmail = (u.email || "").toLowerCase().trim();
        if (!seenIds.has(u.id) && (!cleanEmail || !seenEmails.has(cleanEmail))) {
          seenIds.add(u.id);
          if (cleanEmail) seenEmails.add(cleanEmail);
          uniqueList.push(u);
        }
      }
      return uniqueList.length > 0 ? uniqueList : DEFAULT_USERS;
    } catch {
      return DEFAULT_USERS;
    }
  },
  saveUsers(users: AppUser[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.USERS, JSON.stringify(users));
    } catch (e) {
      console.error(e);
    }
  },
  saveUser(user: AppUser): AppUser {
    const list = this.getUsers();
    const idx = list.findIndex((u) => u.id === user.id);
    if (idx >= 0) {
      list[idx] = user;
    } else {
      list.push(user);
    }
    this.saveUsers(list);
    return user;
  },
  deleteUser(userId: string): void {
    const list = this.getUsers().filter((u) => u.id !== userId);
    this.saveUsers(list);
  },
  getCurrentUser(): AppUser | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(KEYS.CURRENT_USER);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  setCurrentUser(user: AppUser | null): void {
    if (typeof window === "undefined") return;
    try {
      if (user) {
        localStorage.setItem(KEYS.CURRENT_USER, JSON.stringify(user));
      } else {
        localStorage.removeItem(KEYS.CURRENT_USER);
      }
    } catch (e) {
      console.error(e);
    }
  },

  // SETTINGS
  getSettings(): SalonSettings {
    if (typeof window === "undefined") return DEFAULT_SETTINGS;
    try {
      const raw = localStorage.getItem(KEYS.SETTINGS);
      return raw ? JSON.parse(raw) : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  },
  saveSettings(settings: SalonSettings): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.error(e);
    }
  },

  // STAFF
  getStaff(): Staff[] {
    if (typeof window === "undefined") return DEFAULT_STAFF;
    try {
      const raw = localStorage.getItem(KEYS.STAFF);
      if (!raw) return DEFAULT_STAFF;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_STAFF;
    } catch {
      return DEFAULT_STAFF;
    }
  },
  saveStaff(staffList: Staff[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.STAFF, JSON.stringify(staffList));
    } catch (e) {
      console.error(e);
    }
  },
  addStaffMember(staffMember: Staff): Staff {
    const list = this.getStaff();
    list.push(staffMember);
    this.saveStaff(list);
    return staffMember;
  },
  updateStaffMember(staffMember: Staff): void {
    const list = this.getStaff();
    const index = list.findIndex((s) => s.id === staffMember.id);
    if (index >= 0) {
      list[index] = staffMember;
    } else {
      list.push(staffMember);
    }
    this.saveStaff(list);
  },
  deleteStaffMember(staffId: string): void {
    const list = this.getStaff().filter((s) => s.id !== staffId);
    this.saveStaff(list);
  },

  // DAILY AUTOMATIC STAFF RESET TO ACTIVE (PRESENT) ON DATE ROLLOVER
  checkAndResetDailyStaffStatus(): { didReset: boolean; staff: Staff[]; attendance: AttendanceRecord[] } {
    if (typeof window === "undefined") {
      return { didReset: false, staff: [], attendance: [] };
    }
    try {
      const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
      const lastResetDate = localStorage.getItem(KEYS.STAFF_STATUS_DATE);

      if (lastResetDate === today) {
        return { didReset: false, staff: this.getStaff(), attendance: this.getAttendance() };
      }

      // New day detected: Reset all non-inactive staff to active (present) unless an attendance record exists for today
      const staffList = this.getStaff();
      const attendanceRecords = this.getAttendance();
      let changed = false;

      const updatedStaff = staffList.map((member) => {
        if (member.status === "inactive") {
          return member;
        }

        // Check if there is already a specific attendance record logged for today
        const todayRecord = attendanceRecords.find(
          (r) => r.staff_id === member.id && (r.date === today || r.date === new Date().toISOString().slice(0, 10))
        );

        if (todayRecord) {
          let syncedStatus: StaffStatus = "active";
          if (todayRecord.status === "half_day") syncedStatus = "half_day";
          else if (todayRecord.status === "on_leave" || todayRecord.status === "absent") syncedStatus = "on_leave";
          else if (todayRecord.status === "weekly_off") syncedStatus = "weekly_off";
          else syncedStatus = "active";

          if (member.status !== syncedStatus) {
            changed = true;
            return { ...member, status: syncedStatus };
          }
          return member;
        }

        // Reset to active (present) on new day
        if (member.status !== "active") {
          changed = true;
        }
        return { ...member, status: "active" as StaffStatus };
      });

      if (changed || !lastResetDate) {
        this.saveStaff(updatedStaff);
      }

      localStorage.setItem(KEYS.STAFF_STATUS_DATE, today);
      return { didReset: true, staff: updatedStaff, attendance: attendanceRecords };
    } catch (e) {
      console.error("checkAndResetDailyStaffStatus error:", e);
      return { didReset: false, staff: this.getStaff(), attendance: this.getAttendance() };
    }
  },

  // STAFF ATTENDANCE
  getAttendance(): AttendanceRecord[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.ATTENDANCE);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },
  saveAttendance(records: AttendanceRecord[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.ATTENDANCE, JSON.stringify(records));
    } catch (e) {
      console.error(e);
    }
  },
  markAttendance(
    staffId: string,
    date: string, // YYYY-MM-DD
    status: AttendanceStatus,
    notes?: string,
    staffName?: string
  ): AttendanceRecord {
    const records = this.getAttendance();
    const existingIndex = records.findIndex(
      (r) => r.staff_id === staffId && r.date === date
    );

    const now = new Date().toISOString();
    let updatedRecord: AttendanceRecord;

    if (existingIndex >= 0) {
      updatedRecord = {
        ...records[existingIndex],
        status,
        notes: notes !== undefined ? notes : records[existingIndex].notes,
        staff_name: staffName || records[existingIndex].staff_name,
        updated_at: now,
      };
      records[existingIndex] = updatedRecord;
    } else {
      updatedRecord = {
        id: generateUUID(),
        staff_id: staffId,
        staff_name: staffName,
        date,
        status,
        notes,
        created_at: now,
        updated_at: now,
      };
      records.push(updatedRecord);
    }

    this.saveAttendance(records);

    // If marking for today's date, also sync the staff status on the floor
    const today = new Date().toISOString().slice(0, 10);
    const todayLocale = new Date().toLocaleDateString("en-CA");
    if (date === today || date === todayLocale) {
      const staffList = this.getStaff();
      const st = staffList.find((s) => s.id === staffId);
      if (st) {
        if (status === "present") st.status = "active";
        else if (status === "half_day") st.status = "half_day";
        else if (status === "on_leave") st.status = "on_leave";
        else if (status === "weekly_off") st.status = "weekly_off";
        else if (status === "absent") st.status = "on_leave";
        this.saveStaff(staffList);
      }
    }

    return updatedRecord;
  },

  // CATEGORIES
  getCategories(): Category[] {
    if (typeof window === "undefined") return DEFAULT_CATEGORIES;
    try {
      const raw = localStorage.getItem(KEYS.CATEGORIES);
      if (!raw) return DEFAULT_CATEGORIES;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_CATEGORIES;
    } catch {
      return DEFAULT_CATEGORIES;
    }
  },
  saveCategories(categories: Category[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.CATEGORIES, JSON.stringify(categories));
    } catch (e) {
      console.error(e);
    }
  },
  saveCategory(category: Category): Category {
    const list = this.getCategories();
    const idx = list.findIndex((c) => c.id === category.id);
    if (idx >= 0) {
      list[idx] = category;
    } else {
      list.push(category);
    }
    this.saveCategories(list);
    return category;
  },
  deleteCategory(categoryId: string): void {
    const list = this.getCategories().filter((c) => c.id !== categoryId);
    this.saveCategories(list);
  },

  // CATALOG
  getCatalog(): CatalogItem[] {
    if (typeof window === "undefined") return DEFAULT_CATALOG;
    try {
      const raw = localStorage.getItem(KEYS.CATALOG);
      if (!raw) return DEFAULT_CATALOG;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_CATALOG;
    } catch {
      return DEFAULT_CATALOG;
    }
  },
  saveCatalog(items: CatalogItem[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.CATALOG, JSON.stringify(items));
    } catch (e) {
      console.error(e);
    }
  },
  saveCatalogItem(item: CatalogItem): void {
    const list = this.getCatalog();
    const index = list.findIndex((i) => i.id === item.id);
    if (index >= 0) {
      list[index] = item;
    } else {
      list.push(item);
    }
    this.saveCatalog(list);
  },
  deleteCatalogItem(itemId: string): void {
    const list = this.getCatalog().filter((i) => i.id !== itemId);
    this.saveCatalog(list);
  },

  // CUSTOMERS
  getCustomers(): Customer[] {
    if (typeof window === "undefined") return DEFAULT_CUSTOMERS;
    try {
      const raw = localStorage.getItem(KEYS.CUSTOMERS);
      if (!raw) return DEFAULT_CUSTOMERS;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return DEFAULT_CUSTOMERS;
      const deletedSet = new Set(this.getDeletedCustomers());
      const active = parsed.filter((c) => {
        if (!c) return false;
        if (c.id && deletedSet.has(c.id)) return false;
        const cleanPhone = normalizePhoneNumber(c.phone);
        if (cleanPhone && deletedSet.has(cleanPhone)) return false;
        return true;
      });
      return deduplicateCustomerArray(active);
    } catch {
      return DEFAULT_CUSTOMERS;
    }
  },
  saveCustomers(customers: Customer[]): void {
    if (typeof window === "undefined") return;
    try {
      const deletedSet = new Set(this.getDeletedCustomers());
      const active = (Array.isArray(customers) ? customers : []).filter((c) => {
        if (!c) return false;
        if (c.id && deletedSet.has(c.id)) return false;
        const cleanPhone = normalizePhoneNumber(c.phone);
        if (cleanPhone && deletedSet.has(cleanPhone)) return false;
        return true;
      });
      const deduped = deduplicateCustomerArray(active);
      try {
        localStorage.setItem(KEYS.CUSTOMERS, JSON.stringify(deduped));
      } catch (err) {
        if (isQuotaExceededError(err)) {
          console.warn("LocalStorage quota exceeded in saveCustomers. Evicting secondary archive to free space...");
          try {
            localStorage.removeItem(KEYS.INVOICES_ARCHIVE);
            localStorage.setItem(KEYS.CUSTOMERS, JSON.stringify(deduped));
          } catch (retryErr) {
            console.error("Critical: Storage quota exceeded even after clearing archive:", retryErr);
          }
        } else {
          throw err;
        }
      }
    } catch (e) {
      console.error(e);
    }
  },
  saveCustomer(customer: Customer): Customer {
    const cleanPhone = normalizePhoneNumber(customer.phone);
    // STRICT CRM RULE: Only save customer if they have a valid mobile number (>= 7 digits)
    if (!cleanPhone || cleanPhone.length < 7) {
      console.warn("CRM customer skipped: No valid mobile number provided for", customer.name);
      return customer;
    }

    // Clear any tombstone if user intentionally creates or saves this customer
    if (customer.id) this.removeDeletedCustomer(customer.id);
    if (cleanPhone) this.removeDeletedCustomer(cleanPhone);

    const list = this.getCustomers();

    const existing = list.find((c) => {
      if (customer.id && c.id && c.id === customer.id) return true;
      if (cleanPhone.length >= 7 && normalizePhoneNumber(c.phone) === cleanPhone) return true;
      return false;
    });

    const otherCustomers = list.filter((c) => {
      if (customer.id && c.id && c.id === customer.id) return false;
      if (existing?.id && c.id && c.id === existing.id) return false;
      if (cleanPhone.length >= 7 && normalizePhoneNumber(c.phone) === cleanPhone) return false;
      return true;
    });

    const merged: Customer = {
      ...(existing || {}),
      ...customer,
      id: existing?.id || customer.id || generateUUID(),
      name:
        (!customer.name || isAnonymousCustomerName(customer.name)) && existing && !isAnonymousCustomerName(existing.name)
          ? existing.name
          : customer.name || existing?.name || `Guest (${cleanPhone})`,
      phone: cleanPhone.length === 10 ? cleanPhone : customer.phone || existing?.phone || "",
      gender:
        customer.gender && customer.gender !== "unspecified"
          ? customer.gender
          : existing?.gender && existing.gender !== "unspecified"
          ? existing.gender
          : "female",
      email:
        customer.email !== undefined
          ? (typeof customer.email === "string" ? customer.email.trim() || undefined : undefined)
          : existing?.email,
      birthday:
        customer.birthday !== undefined
          ? (typeof customer.birthday === "string" ? customer.birthday.trim() || undefined : undefined)
          : existing?.birthday,
      anniversary:
        customer.anniversary !== undefined
          ? (typeof customer.anniversary === "string" ? customer.anniversary.trim() || undefined : undefined)
          : existing?.anniversary,
      notes:
        customer.notes !== undefined
          ? (typeof customer.notes === "string" ? customer.notes.trim() || undefined : undefined)
          : existing?.notes,
      total_visits: customer.total_visits !== undefined ? customer.total_visits : (existing?.total_visits || 0),
      last_visit: customer.last_visit || existing?.last_visit,
      reminder_history:
        customer.reminder_history !== undefined
          ? customer.reminder_history
          : (existing?.reminder_history || []),
      created_at: existing?.created_at || customer.created_at || new Date().toISOString(),
      updated_at: customer.updated_at || new Date().toISOString(),
    };

    if (customer.last_reminder_sent_at === null || customer.last_reminder_sent_at === "") {
      delete merged.last_reminder_sent_at;
    } else if (customer.last_reminder_sent_at !== undefined) {
      merged.last_reminder_sent_at = customer.last_reminder_sent_at;
    } else if (existing?.last_reminder_sent_at) {
      merged.last_reminder_sent_at = existing.last_reminder_sent_at;
    }

    otherCustomers.unshift(merged);
    this.saveCustomers(otherCustomers);

    // Keep all linked invoices in local storage synchronized with updated customer details
    const localInvoices = this.getInvoices();
    let invoicesModified = false;
    const oldPhone = existing ? normalizePhoneNumber(existing.phone) : "";

    localInvoices.forEach((inv) => {
      const isLinkedById = inv.customer_id && inv.customer_id === merged.id;
      const isLinkedByOldPhone = oldPhone && oldPhone.length >= 7 && normalizePhoneNumber(inv.customer_phone) === oldPhone;
      const isLinkedByNewPhone = cleanPhone.length >= 7 && normalizePhoneNumber(inv.customer_phone) === cleanPhone;

      if (isLinkedById || isLinkedByOldPhone || isLinkedByNewPhone) {
        inv.customer_id = merged.id;
        inv.customer_name = merged.name;
        inv.customer_phone = merged.phone;
        if (merged.gender && merged.gender !== "unspecified") {
          inv.customer_gender = merged.gender;
        }
        if (merged.email !== undefined) {
          inv.customer_email = merged.email;
        }
        this.archiveInvoice(inv);
        invoicesModified = true;
      }
    });

    if (invoicesModified) {
      this.saveInvoices(localInvoices);
    }

    return merged;
  },
  deleteCustomer(id: string, phone?: string): void {
    const list = this.getCustomers();
    const target = list.find((c) => (id && c.id === id) || (phone && normalizePhoneNumber(c.phone) === normalizePhoneNumber(phone)));
    const targetPhone = phone || target?.phone;
    const cleanPhone = normalizePhoneNumber(targetPhone);

    // 1. Add tombstones to prevent resurrection from Supabase or cloud sync
    if (id) this.addDeletedCustomer(id);
    if (target?.id && target.id !== id) this.addDeletedCustomer(target.id);
    if (cleanPhone && cleanPhone.length >= 7) {
      this.addDeletedCustomer(cleanPhone);
    }

    // 2. Filter local customers (both by ID and by normalized phone)
    const filtered = list.filter((c) => {
      if (id && c.id === id) return false;
      if (target?.id && c.id === target.id) return false;
      if (cleanPhone && cleanPhone.length >= 7 && normalizePhoneNumber(c.phone) === cleanPhone) return false;
      return true;
    });
    this.saveCustomers(filtered);

    // 3. Unlink customer_id from any local invoices referencing this customer
    const localInvoices = this.getInvoices();
    let invModified = false;
    localInvoices.forEach((inv) => {
      if ((id && inv.customer_id === id) || (target?.id && inv.customer_id === target.id)) {
        inv.customer_id = undefined;
        invModified = true;
      }
    });
    if (invModified) {
      this.saveInvoices(localInvoices);
    }
  },

  // INVOICES
  getInvoices(): Invoice[] {
    if (typeof window === "undefined") return DEFAULT_INVOICES;
    try {
      const raw = localStorage.getItem(KEYS.INVOICES);
      if (!raw) return DEFAULT_INVOICES;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : DEFAULT_INVOICES;
    } catch {
      return DEFAULT_INVOICES;
    }
  },
  saveInvoices(invoices: Invoice[]): void {
    if (typeof window === "undefined") return;
    try {
      const pendingQueue = new Set(this.getPendingInvoiceSyncQueue());
      const now = Date.now();
      const cutoffTime = now - MAX_LOCAL_DAYS * 24 * 60 * 60 * 1000;

      // Always preserve all pending sync invoices (never evict unsynced bills!)
      const pendingInvoices: Invoice[] = [];
      const syncedInvoices: Invoice[] = [];

      (invoices || []).forEach((inv) => {
        if (!inv) return;
        if (inv.id && pendingQueue.has(inv.id)) {
          pendingInvoices.push(inv);
        } else {
          syncedInvoices.push(inv);
        }
      });

      // Sort synced invoices descending by created_at
      syncedInvoices.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

      // Cap total active invoices strictly to MAX_LOCAL_INVOICES (2000)
      // Pending invoices take top priority so they are never evicted before sync
      let allowedSynced = Math.max(0, MAX_LOCAL_INVOICES - pendingInvoices.length);
      let recentSynced = syncedInvoices.slice(0, allowedSynced);
      let windowed = [...pendingInvoices, ...recentSynced];

      try {
        localStorage.setItem(KEYS.INVOICES, JSON.stringify(windowed));
      } catch (err) {
        if (isQuotaExceededError(err)) {
          console.warn("LocalStorage quota exceeded in saveInvoices. Shedding archive and older synced invoices...");
          try {
            localStorage.removeItem(KEYS.INVOICES_ARCHIVE);
          } catch {
            // Ignore
          }
          // Progressively reduce synced invoices limit until it fits, while keeping 100% of pending invoices
          const fallbackLimits = [1000, 500, 250, 100, 50];
          let saved = false;
          for (const limit of fallbackLimits) {
            allowedSynced = Math.max(0, limit - pendingInvoices.length);
            recentSynced = syncedInvoices.slice(0, allowedSynced);
            windowed = [...pendingInvoices, ...recentSynced];
            try {
              localStorage.setItem(KEYS.INVOICES, JSON.stringify(windowed));
              saved = true;
              break;
            } catch (retryErr) {
              if (!isQuotaExceededError(retryErr)) throw retryErr;
            }
          }
          if (!saved) {
            // Emergency fallback: save ONLY pending invoices
            localStorage.setItem(KEYS.INVOICES, JSON.stringify(pendingInvoices));
          }
        } else {
          throw err;
        }
      }
    } catch (e) {
      console.error("Storage saveInvoices error:", e);
    }
  },
  createInvoice(invoice: Invoice): Invoice {
    const invoices = this.getInvoices();
    if (!invoices.some((i) => i.id === invoice.id || (i.invoice_number && i.invoice_number === invoice.invoice_number))) {
      invoices.unshift(invoice);
      this.saveInvoices(invoices);
    }
    this.addToInvoiceSyncQueue(invoice.id);
    this.archiveInvoice(invoice);

    // STRICT CRM RULE: Update customer stats ONLY if phone has a valid mobile number (>= 7 digits)
    const cleanPhone = normalizePhoneNumber(invoice.customer_phone);
    const isAnon = isAnonymousCustomerName(invoice.customer_name);

    if (cleanPhone && cleanPhone.length >= 7) {
      const customers = this.getCustomers();
      const existing = customers.find((c) => {
        if (invoice.customer_id && c.id === invoice.customer_id) return true;
        const cPhone = normalizePhoneNumber(c.phone);
        if (!invoice.customer_id && cleanPhone === cPhone) return true;
        return false;
      });

      const allInvoices = this.getInvoices().filter((inv) => inv.status !== "void");
      const custInvoices = allInvoices.filter((inv) => {
        if (invoice.customer_id && inv.customer_id) return invoice.customer_id === inv.customer_id;
        const invPhone = normalizePhoneNumber(inv.customer_phone);
        if (!invoice.customer_id && cleanPhone.length >= 7 && invPhone.length >= 7) return cleanPhone === invPhone;
        return false;
      });
      const accurateVisits = Math.max(1, custInvoices.length);
      const accurateSpent = custInvoices.reduce((sum, inv) => sum + (Number(inv.grand_total) || 0), 0);

      if (existing) {
        existing.total_visits = accurateVisits;
        existing.total_spent = accurateSpent;
        existing.last_visit = invoice.created_at || existing.last_visit;
        if ((!existing.phone || existing.phone.length < 10) && cleanPhone.length === 10) {
          existing.phone = cleanPhone;
        }
        if (invoice.customer_name && !isAnon && invoice.customer_name.trim() !== (existing.name?.trim() || "")) {
          existing.name = invoice.customer_name.trim();
        }
        if (invoice.customer_email && !existing.email) {
          existing.email = invoice.customer_email;
        }
        this.saveCustomers(customers);
      } else if (!isAnon && invoice.customer_name) {
        this.saveCustomer({
          id: invoice.customer_id || generateUUID(),
          name: invoice.customer_name,
          phone: cleanPhone.length === 10 ? cleanPhone : invoice.customer_phone || "",
          email: invoice.customer_email,
          gender:
            invoice.customer_gender && invoice.customer_gender !== "unspecified"
              ? invoice.customer_gender
              : "female",
          total_visits: accurateVisits,
          total_spent: accurateSpent,
          last_visit: invoice.created_at,
          created_at: invoice.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
    }

    return invoice;
  },
  updateInvoice(invoice: Invoice): Invoice {
    const invoices = this.getInvoices();
    const index = invoices.findIndex((inv) => inv.id === invoice.id);
    if (index !== -1) {
      invoices[index] = invoice;
      this.saveInvoices(invoices);
      this.addToInvoiceSyncQueue(invoice.id);
      this.archiveInvoice(invoice);

      // Reconcile and update customer profile if linked
      const cleanPhone = normalizePhoneNumber(invoice.customer_phone);
      const customers = this.getCustomers();
      let custIdx = -1;
      if (invoice.customer_id) {
        custIdx = customers.findIndex((c) => c.id === invoice.customer_id);
      }
      if (custIdx === -1 && cleanPhone && cleanPhone.length >= 7) {
        custIdx = customers.findIndex((c) => normalizePhoneNumber(c.phone) === cleanPhone);
      }

      if (custIdx !== -1) {
        const nowIso = new Date().toISOString();
        customers[custIdx].updated_at = nowIso;
        if (cleanPhone && cleanPhone.length >= 7) {
          customers[custIdx].phone = cleanPhone.length === 10 ? cleanPhone : (invoice.customer_phone || customers[custIdx].phone);
        }
        if (invoice.customer_name && !isAnonymousCustomerName(invoice.customer_name)) {
          customers[custIdx].name = invoice.customer_name.trim();
        }
        if (invoice.customer_email) {
          customers[custIdx].email = invoice.customer_email.trim();
        }
        if (invoice.customer_gender && invoice.customer_gender !== "unspecified") {
          customers[custIdx].gender = invoice.customer_gender;
        }
        this.saveCustomers(customers);

        // Keep all other linked invoices synchronized with the updated customer details
        const targetId = customers[custIdx].id;
        const targetName = customers[custIdx].name;
        const targetPhone = customers[custIdx].phone;
        const targetGender = customers[custIdx].gender;
        const targetEmail = customers[custIdx].email;

        let otherInvoicesModified = false;
        invoices.forEach((inv) => {
          if (inv.id !== invoice.id && inv.customer_id && inv.customer_id === targetId) {
            inv.customer_name = targetName;
            inv.customer_phone = targetPhone;
            if (targetGender && targetGender !== "unspecified") inv.customer_gender = targetGender;
            if (targetEmail !== undefined) inv.customer_email = targetEmail;
            this.archiveInvoice(inv);
            otherInvoicesModified = true;
          }
        });
        if (otherInvoicesModified) {
          this.saveInvoices(invoices);
        }
      }
    }
    return invoice;
  },

  // APPEND-ONLY LOCAL INVOICE ARCHIVE (PREVENTS ANY LOCAL DATA LOSS)
  getInvoicesArchive(): Invoice[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.INVOICES_ARCHIVE);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  archiveInvoice(invoice: Invoice): void {
    if (typeof window === "undefined") return;
    try {
      const archive = this.getInvoicesArchive();
      const idx = archive.findIndex(
        (i) => i.id === invoice.id || (i.invoice_number && i.invoice_number === invoice.invoice_number)
      );
      if (idx !== -1) {
        archive[idx] = invoice;
      } else {
        archive.unshift(invoice);
      }
      const trimmed = archive.slice(0, MAX_LOCAL_INVOICES);
      try {
        localStorage.setItem(KEYS.INVOICES_ARCHIVE, JSON.stringify(trimmed));
      } catch (err) {
        if (isQuotaExceededError(err)) {
          console.warn("LocalStorage quota exceeded in archiveInvoice. Capping archive window...");
          const fallbackLimits = [500, 200, 50];
          for (const limit of fallbackLimits) {
            try {
              localStorage.setItem(KEYS.INVOICES_ARCHIVE, JSON.stringify(trimmed.slice(0, limit)));
              break;
            } catch (retryErr) {
              if (!isQuotaExceededError(retryErr)) throw retryErr;
            }
          }
        } else {
          throw err;
        }
      }
    } catch (e) {
      console.warn("Failed to update local invoice archive:", e);
    }
  },

  getLastSyncTimestamp(): string | null {
    if (typeof window === "undefined") return null;
    try {
      return localStorage.getItem(KEYS.LAST_SYNC);
    } catch {
      return null;
    }
  },

  saveLastSyncTimestamp(timestamp: string): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.LAST_SYNC, timestamp);
    } catch (e) {
      console.error(e);
    }
  },

  voidInvoice(invoiceId: string): void {
    const invoices = this.getInvoices();
    const target = invoices.find((inv) => inv.id === invoiceId);
    if (target) {
      target.status = "void";
      this.saveInvoices(invoices);
      this.addToInvoiceSyncQueue(invoiceId);
    }
  },
  deleteInvoice(invoiceIdentifier: string): void {
    if (typeof window === "undefined" || !invoiceIdentifier) return;
    const allInvoices = this.getInvoices();
    const target = allInvoices.find(
      (inv) => inv.id === invoiceIdentifier || inv.invoice_number === invoiceIdentifier
    );
    const targetId = target?.id || invoiceIdentifier;
    const targetNum = target?.invoice_number || invoiceIdentifier;

    // 1. Remove from active local invoices
    const filtered = allInvoices.filter(
      (inv) => inv.id !== targetId && inv.invoice_number !== targetNum
    );
    this.saveInvoices(filtered);

    // 2. Remove from local archive (CRITICAL: prevents resurrection from archive!)
    try {
      const archive = this.getInvoicesArchive().filter(
        (inv) => inv.id !== targetId && inv.invoice_number !== targetNum
      );
      localStorage.setItem(KEYS.INVOICES_ARCHIVE, JSON.stringify(archive));
    } catch (e) {
      console.error("Failed to remove deleted invoice from archive:", e);
    }

    // 3. Remove from pending sync queue
    this.removeFromInvoiceSyncQueue(targetId);
    this.removeFromInvoiceSyncQueue(targetNum);

    // 4. Record in deleted invoices tombstone set
    this.addDeletedInvoice(targetId);
    if (targetNum) {
      this.addDeletedInvoice(targetNum);
    }

    // 5. Recompute customer visit & spend statistics after deletion
    const targetCustPhone = normalizePhoneNumber(target?.customer_phone);
    const targetCustId = target?.customer_id;
    if (targetCustPhone || targetCustId) {
      const customers = this.getCustomers();
      const matchedCust = customers.find((c) => {
        const cPhone = normalizePhoneNumber(c.phone);
        if (targetCustPhone && cPhone && targetCustPhone === cPhone) return true;
        if (targetCustId && c.id === targetCustId) return true;
        return false;
      });

      if (matchedCust) {
        const remainingInvoices = filtered.filter((inv) => {
          if (inv.status === "void") return false;
          const invPhone = normalizePhoneNumber(inv.customer_phone);
          if (targetCustPhone && invPhone && targetCustPhone === invPhone) return true;
          if (targetCustId && inv.customer_id === targetCustId) return true;
          return false;
        });

        matchedCust.total_visits = remainingInvoices.length;
        matchedCust.total_spent = remainingInvoices.reduce(
          (sum, inv) => sum + (Number(inv.grand_total) || 0),
          0
        );
        let latest: string | undefined = undefined;
        remainingInvoices.forEach((inv) => {
          if (inv.created_at && (!latest || new Date(inv.created_at) > new Date(latest))) {
            latest = inv.created_at;
          }
        });
        matchedCust.last_visit = latest;
        this.saveCustomers(customers);
      }
    }
  },

  // TOMBSTONES FOR PERMANENTLY DELETED INVOICES (PREVENTS ACCIDENTAL RESURRECTION)
  getDeletedInvoices(): string[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.DELETED_INVOICES);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  addDeletedInvoice(idOrNum: string): void {
    if (typeof window === "undefined" || !idOrNum) return;
    try {
      const list = this.getDeletedInvoices();
      if (!list.includes(idOrNum)) {
        list.push(idOrNum);
        localStorage.setItem(KEYS.DELETED_INVOICES, JSON.stringify(list.slice(-500)));
      }
    } catch (e) {
      console.error("Failed to record deleted invoice tombstone:", e);
    }
  },

  // TOMBSTONES FOR PERMANENTLY DELETED CUSTOMERS (PREVENTS ACCIDENTAL RESURRECTION)
  getDeletedCustomers(): string[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.DELETED_CUSTOMERS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  addDeletedCustomer(idOrPhone: string): void {
    if (typeof window === "undefined" || !idOrPhone) return;
    try {
      const list = this.getDeletedCustomers();
      const normalized = normalizePhoneNumber(idOrPhone) || idOrPhone;
      let modified = false;
      if (!list.includes(idOrPhone)) {
        list.push(idOrPhone);
        modified = true;
      }
      if (normalized && normalized !== idOrPhone && !list.includes(normalized)) {
        list.push(normalized);
        modified = true;
      }
      if (modified) {
        localStorage.setItem(KEYS.DELETED_CUSTOMERS, JSON.stringify(list.slice(-500)));
      }
    } catch (e) {
      console.error("Failed to record deleted customer tombstone:", e);
    }
  },

  removeDeletedCustomer(idOrPhone: string): void {
    if (typeof window === "undefined" || !idOrPhone) return;
    try {
      const list = this.getDeletedCustomers();
      const normalized = normalizePhoneNumber(idOrPhone) || idOrPhone;
      const filtered = list.filter((item) => item !== idOrPhone && item !== normalized);
      if (filtered.length !== list.length) {
        localStorage.setItem(KEYS.DELETED_CUSTOMERS, JSON.stringify(filtered));
      }
    } catch (e) {
      console.error(e);
    }
  },

  isCustomerDeleted(id?: string, phone?: string): boolean {
    const deletedSet = new Set(this.getDeletedCustomers());
    if (id && deletedSet.has(id)) return true;
    const cleanPhone = normalizePhoneNumber(phone);
    if (cleanPhone && deletedSet.has(cleanPhone)) return true;
    return false;
  },

  // OFFLINE INVOICE SYNC QUEUE
  getPendingInvoiceSyncQueue(): string[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.INVOICE_SYNC_QUEUE);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  savePendingInvoiceSyncQueue(queue: string[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.INVOICE_SYNC_QUEUE, JSON.stringify(queue));
    } catch (e) {
      console.error("Failed to persist invoice sync queue:", e);
    }
  },

  addToInvoiceSyncQueue(invoiceId: string): void {
    const queue = this.getPendingInvoiceSyncQueue();
    if (!queue.includes(invoiceId)) {
      queue.push(invoiceId);
      this.savePendingInvoiceSyncQueue(queue);
    }
  },

  removeFromInvoiceSyncQueue(invoiceId: string): void {
    const queue = this.getPendingInvoiceSyncQueue().filter((id) => id !== invoiceId);
    this.savePendingInvoiceSyncQueue(queue);
  },

  isInvoicePendingSync(invoiceId: string): boolean {
    return this.getPendingInvoiceSyncQueue().includes(invoiceId);
  },

  /**
   * Safe Two-Way Invoices Merge:
   * Merges cloud data with local storage without EVER deleting an invoice that only
   * exists locally (e.g. created offline, in-flight, or pending sync), while strictly
   * respecting tombstones for intentionally deleted invoices.
   */
  mergeInvoices(
    localInvoices: Invoice[],
    cloudInvoices: Invoice[],
    options?: { isIncremental?: boolean; windowStartIso?: string }
  ): Invoice[] {
    const deletedSet = new Set(this.getDeletedInvoices());
    const pendingQueue = new Set(this.getPendingInvoiceSyncQueue());

    // Filter out any intentionally deleted invoices from BOTH local and cloud
    const activeLocal = (Array.isArray(localInvoices) ? localInvoices : []).filter(
      (inv) => !(inv.id && deletedSet.has(inv.id)) && !(inv.invoice_number && deletedSet.has(inv.invoice_number))
    );
    const validCloud = (Array.isArray(cloudInvoices) ? cloudInvoices : []).filter(
      (inv) => !(inv.id && deletedSet.has(inv.id)) && !(inv.invoice_number && deletedSet.has(inv.invoice_number))
    );

    // 1. Recover locally created invoices from append-only archive ONLY if:
    //    a) activeLocal was completely wiped (e.g. storage reset or crash), OR
    //    b) an invoice in archive is genuinely pending sync (in pendingQueue) and missing from activeLocal.
    // NEVER do archive recovery during incremental sync (delta update) to avoid reviving pruned historical bills!
    if (!options?.isIncremental) {
      const archive = this.getInvoicesArchive().filter(
        (inv) => !(inv.id && deletedSet.has(inv.id)) && !(inv.invoice_number && deletedSet.has(inv.invoice_number))
      );
      const existingLocalMap = new Map<string, Invoice>();
      activeLocal.forEach((inv) => {
        if (inv.id) existingLocalMap.set(inv.id, inv);
        if (inv.invoice_number) existingLocalMap.set(inv.invoice_number, inv);
      });

      if (activeLocal.length === 0) {
        // Complete wipe recovery
        archive.forEach((archivedInv) => {
          activeLocal.push(archivedInv);
        });
      } else {
        // Selective recovery: ONLY restore genuine offline pending bills that got lost from activeLocal
        archive.forEach((archivedInv) => {
          const isPending =
            (archivedInv.id && pendingQueue.has(archivedInv.id)) ||
            (archivedInv.invoice_number && pendingQueue.has(archivedInv.invoice_number));
          const existsInLocal =
            (archivedInv.id && existingLocalMap.has(archivedInv.id)) ||
            (archivedInv.invoice_number && existingLocalMap.has(archivedInv.invoice_number));

          if (isPending && !existsInLocal) {
            activeLocal.push(archivedInv);
          }
        });
      }
    }

    if (validCloud.length === 0) {
      return activeLocal;
    }
    if (activeLocal.length === 0) {
      return validCloud;
    }

    const cloudMap = new Map<string, Invoice>();
    const cloudNumberMap = new Map<string, Invoice>();
    validCloud.forEach((inv) => {
      if (inv.id) cloudMap.set(inv.id, inv);
      if (inv.invoice_number) cloudNumberMap.set(inv.invoice_number, inv);
    });

    const mergedList: Invoice[] = [...validCloud];

    const windowStartMs = options?.windowStartIso ? new Date(options.windowStartIso).getTime() : null;

    activeLocal.forEach((localInv) => {
      const existsById = localInv.id && cloudMap.has(localInv.id);
      const existsByNum = localInv.invoice_number && cloudNumberMap.has(localInv.invoice_number);
      const isPending =
        (localInv.id && pendingQueue.has(localInv.id)) ||
        (localInv.invoice_number && pendingQueue.has(localInv.invoice_number));

      if (!existsById && !existsByNum) {
        // When syncing a bounded window (e.g. 1 quarter), keep only pending offline bills
        // or recent bills within the window; older synced bills stay in Supabase & archive.
        const invTime = localInv.created_at ? new Date(localInv.created_at).getTime() : 0;
        const outsideWindow =
          windowStartMs !== null && !Number.isNaN(windowStartMs) && invTime > 0 && invTime < windowStartMs;
        if (!outsideWindow || isPending) {
          mergedList.push(localInv);
        }
      } else if (isPending) {
        // If locally modified while offline (e.g. voided), preserve local void state
        const cloudMatch =
          (localInv.id ? cloudMap.get(localInv.id) : null) ||
          (localInv.invoice_number ? cloudNumberMap.get(localInv.invoice_number) : null);
        if (cloudMatch && localInv.status === "void" && cloudMatch.status !== "void") {
          const idx = mergedList.findIndex((m) => m.id === localInv.id || m.invoice_number === localInv.invoice_number);
          if (idx !== -1) {
            mergedList[idx] = { ...cloudMatch, status: "void" };
          }
        }
      }
    });

    return mergedList
      .filter((inv) => !(inv.id && deletedSet.has(inv.id)) && !(inv.invoice_number && deletedSet.has(inv.invoice_number)))
      .sort((a, b) => {
        const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return timeB - timeA;
      });
  },

  // EXPENSES
  getExpenses(): Expense[] {
    if (typeof window === "undefined") return DEFAULT_EXPENSES;
    try {
      const raw = localStorage.getItem(KEYS.EXPENSES);
      if (!raw) return DEFAULT_EXPENSES;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : DEFAULT_EXPENSES;
    } catch {
      return DEFAULT_EXPENSES;
    }
  },
  saveExpenses(expenses: Expense[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.EXPENSES, JSON.stringify(expenses));
    } catch (e) {
      console.error(e);
    }
  },
  addExpense(expense: Expense): void {
    const list = this.getExpenses();
    list.unshift(expense);
    this.saveExpenses(list);
  },
  deleteExpense(expenseId: string): void {
    const list = this.getExpenses().filter((e) => e.id !== expenseId);
    this.saveExpenses(list);
  },

  // WHEEL INVENTORY STORAGE
  getWheelInventory(): WheelInventoryItem[] {
    if (typeof window === "undefined") return DEFAULT_WHEEL_INVENTORY;
    try {
      const raw = localStorage.getItem(KEYS.WHEEL_INVENTORY);
      if (!raw) {
        localStorage.setItem(KEYS.WHEEL_INVENTORY, JSON.stringify(DEFAULT_WHEEL_INVENTORY));
        return DEFAULT_WHEEL_INVENTORY;
      }
      const parsed = JSON.parse(raw);
      // Migrate legacy inventory (if old items exist or invalid list)
      if (
        !Array.isArray(parsed) ||
        parsed.length === 0 ||
        parsed.some((i: WheelInventoryItem) => i.id?.startsWith("00000000-0000-0000-0000-00000000010"))
      ) {
        localStorage.setItem(KEYS.WHEEL_INVENTORY, JSON.stringify(DEFAULT_WHEEL_INVENTORY));
        return DEFAULT_WHEEL_INVENTORY;
      }
      // Cleanse any legacy facewash / cleanser items
      const isFacewash = (i: WheelInventoryItem) => {
        if (!i) return false;
        if (i.id === "00000000-0000-0000-0000-000000000202" || i.id === "prize-loreal-facewash" || i.id?.includes("facewash")) return true;
        const clean = (i.title || "").toLowerCase().replace(/[\s\-_]/g, "");
        return clean.includes("facewash") || clean.includes("facecleaner");
      };
      const cleaned = parsed.filter((i: WheelInventoryItem) => !isFacewash(i));
      if (cleaned.length !== parsed.length) {
        localStorage.setItem(KEYS.WHEEL_INVENTORY, JSON.stringify(cleaned));
      }
      return cleaned.length > 0 ? cleaned : DEFAULT_WHEEL_INVENTORY;
    } catch {
      return DEFAULT_WHEEL_INVENTORY;
    }
  },
  saveWheelInventory(items: WheelInventoryItem[]): void {
    if (typeof window === "undefined") return;
    try {
      const isFacewash = (i: WheelInventoryItem) => {
        if (!i) return false;
        if (i.id === "00000000-0000-0000-0000-000000000202" || i.id === "prize-loreal-facewash" || i.id?.includes("facewash")) return true;
        const clean = (i.title || "").toLowerCase().replace(/[\s\-_]/g, "");
        return clean.includes("facewash") || clean.includes("facecleaner");
      };
      const cleanItems = (Array.isArray(items) ? items : []).filter((i) => !isFacewash(i));
      localStorage.setItem(KEYS.WHEEL_INVENTORY, JSON.stringify(cleanItems.length > 0 ? cleanItems : DEFAULT_WHEEL_INVENTORY));
    } catch (e) {
      console.error(e);
    }
  },
  saveWheelInventoryItem(item: WheelInventoryItem): void {
    const isFacewash = (i: WheelInventoryItem) => {
      if (!i) return false;
      if (i.id === "00000000-0000-0000-0000-000000000202" || i.id === "prize-loreal-facewash" || i.id?.includes("facewash")) return true;
      const clean = (i.title || "").toLowerCase().replace(/[\s\-_]/g, "");
      return clean.includes("facewash") || clean.includes("facecleaner");
    };
    if (isFacewash(item)) return; // Never save facewash item

    const list = this.getWheelInventory();
    const idx = list.findIndex((i) => i.id === item.id);
    if (idx >= 0) {
      list[idx] = item;
    } else {
      list.push(item);
    }
    this.saveWheelInventory(list);
  },
  decrementWheelInventoryStock(itemId: string): WheelInventoryItem | null {
    const list = this.getWheelInventory();
    const item = list.find((i) => i.id === itemId);
    if (!item) return null;
    item.quantity = Math.max(0, item.quantity - 1);
    this.saveWheelInventory(list);
    return item;
  },
  deleteWheelInventoryItem(itemId: string): void {
    const list = this.getWheelInventory().filter((i) => i.id !== itemId);
    this.saveWheelInventory(list);
  },

  // MEMBERSHIP STORAGE
  getMembershipSettings(): MembershipSettings {
    if (typeof window === "undefined") return DEFAULT_MEMBERSHIP_SETTINGS;
    try {
      const raw = localStorage.getItem(KEYS.MEMBERSHIP_SETTINGS);
      if (!raw) return DEFAULT_MEMBERSHIP_SETTINGS;
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_MEMBERSHIP_SETTINGS,
        ...parsed,
        membership_fee: Number(parsed?.membership_fee ?? DEFAULT_MEMBERSHIP_SETTINGS.membership_fee),
        duration_days: Number(parsed?.duration_days ?? DEFAULT_MEMBERSHIP_SETTINGS.duration_days),
        default_discount_percent: Number(
          parsed?.default_discount_percent ?? DEFAULT_MEMBERSHIP_SETTINGS.default_discount_percent
        ),
      };
    } catch {
      return DEFAULT_MEMBERSHIP_SETTINGS;
    }
  },
  saveMembershipSettings(settings: MembershipSettings): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.MEMBERSHIP_SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.error(e);
    }
  },
  getMembershipRules(): MembershipServiceRule[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.MEMBERSHIP_RULES);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },
  saveMembershipRules(rules: MembershipServiceRule[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.MEMBERSHIP_RULES, JSON.stringify(rules));
    } catch (e) {
      console.error(e);
    }
  },
  getMemberships(): MembershipRecord[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.MEMBERSHIPS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },
  saveMemberships(memberships: MembershipRecord[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.MEMBERSHIPS, JSON.stringify(memberships));
    } catch (e) {
      console.error(e);
    }
  },

  // LOYALTY CACHE
  getLoyaltySettings(): LoyaltySettings {
    if (typeof window === "undefined") return DEFAULT_LOYALTY_SETTINGS;
    try {
      const raw = localStorage.getItem(KEYS.LOYALTY_SETTINGS);
      if (!raw) return DEFAULT_LOYALTY_SETTINGS;
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_LOYALTY_SETTINGS,
        ...parsed,
        points_per_rupee: Number(parsed?.points_per_rupee ?? DEFAULT_LOYALTY_SETTINGS.points_per_rupee),
        point_value_inr: Number(parsed?.point_value_inr ?? DEFAULT_LOYALTY_SETTINGS.point_value_inr),
        expiry_days: Number(parsed?.expiry_days ?? DEFAULT_LOYALTY_SETTINGS.expiry_days),
        max_redeem_percent: Number(parsed?.max_redeem_percent ?? DEFAULT_LOYALTY_SETTINGS.max_redeem_percent),
        min_points_for_reminder: Number(
          parsed?.min_points_for_reminder ?? DEFAULT_LOYALTY_SETTINGS.min_points_for_reminder
        ),
        exclude_memberships_and_products:
          parsed?.exclude_memberships_and_products !== undefined
            ? Boolean(parsed.exclude_memberships_and_products)
            : DEFAULT_LOYALTY_SETTINGS.exclude_memberships_and_products,
        is_active: parsed?.is_active !== undefined ? Boolean(parsed.is_active) : DEFAULT_LOYALTY_SETTINGS.is_active,
      };
    } catch {
      return DEFAULT_LOYALTY_SETTINGS;
    }
  },
  saveLoyaltySettings(settings: LoyaltySettings): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.LOYALTY_SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.error(e);
    }
  },
  getCustomerLoyalty(): CustomerLoyalty[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.CUSTOMER_LOYALTY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },
  saveCustomerLoyalty(list: CustomerLoyalty[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.CUSTOMER_LOYALTY, JSON.stringify(list));
    } catch (e) {
      console.error(e);
    }
  },
  getLoyaltyTransactions(): LoyaltyTransaction[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.LOYALTY_TRANSACTIONS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },
  saveLoyaltyTransactions(txs: LoyaltyTransaction[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.LOYALTY_TRANSACTIONS, JSON.stringify(txs.slice(0, 5000)));
    } catch (e) {
      console.error(e);
    }
  },
  getWhatsAppReminderLogs(): WhatsAppReminderLog[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(KEYS.WHATSAPP_REMINDER_LOGS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },
  saveWhatsAppReminderLogs(logs: WhatsAppReminderLog[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(KEYS.WHATSAPP_REMINDER_LOGS, JSON.stringify(logs.slice(0, 2000)));
    } catch (e) {
      console.error(e);
    }
  },

  // WIPE / FRESH START
  clearAll(): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(KEYS.USERS, JSON.stringify(DEFAULT_USERS));
    localStorage.setItem(KEYS.CURRENT_USER, JSON.stringify(DEFAULT_USERS[0]));
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(DEFAULT_SETTINGS));
    localStorage.setItem(KEYS.STAFF, JSON.stringify(DEFAULT_STAFF));
    localStorage.setItem(KEYS.CATEGORIES, JSON.stringify(DEFAULT_CATEGORIES));
    localStorage.setItem(KEYS.CATALOG, JSON.stringify(DEFAULT_CATALOG));
    localStorage.setItem(KEYS.CUSTOMERS, JSON.stringify(DEFAULT_CUSTOMERS));
    localStorage.setItem(KEYS.INVOICES, JSON.stringify(DEFAULT_INVOICES));
    localStorage.setItem(KEYS.EXPENSES, JSON.stringify(DEFAULT_EXPENSES));
    localStorage.setItem(KEYS.INITIALIZED, "true");
  },
  resetDemo(): void {
    this.clearAll();
  },
};
