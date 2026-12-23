"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import {
  AppTab,
  AppUser,
  CatalogItem,
  Category,
  Customer,
  DiscountType,
  Expense,
  Invoice,
  InvoiceItem,
  PackageServiceItem,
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
import { WheelInventoryItem, SpinLog, DEFAULT_WHEEL_INVENTORY } from "@/types/rewards";
import { Storage, initStorage, DEFAULT_SETTINGS, DEFAULT_USERS } from "@/lib/storage";
import {
  DEFAULT_MEMBERSHIP_SETTINGS,
  checkMembershipPurchaseEligibility,
  findDuplicateMembership,
  isSalonMembershipItem,
  seedDefaultMembershipRules,
  generateNextMemberCardId,
} from "@/lib/membershipUtils";
import { DEFAULT_LOYALTY_SETTINGS, hasValidLoyaltyPhone } from "@/lib/loyaltyUtils";
import { SupabaseSync, getQuarterWindowStart } from "@/lib/supabaseSync";
import { isSupabaseConfigured } from "@/lib/supabaseClient";
import { calculateItemTotal } from "@/lib/calculations";
import { normalizePhoneNumber, deduplicateCustomerArray } from "@/lib/customerUtils";
import { ServerDailySalesRow } from "@/lib/salesAnalytics";

interface AppContextType {
  users: AppUser[];
  currentUser: AppUser | null;
  loginWithPin: (userId: string, pin: string) => boolean;
  loginWithEmailAndPin: (email: string, pin: string) => { success: boolean; error?: string };
  loginAs: (user: AppUser) => void;
  logout: () => void;
  saveUser: (user: AppUser) => void;
  deleteUser: (userId: string) => void;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;

  // SETTINGS
  settings: SalonSettings;
  updateSettings: (newSettings: SalonSettings) => void;
  
  // STAFF CRUD & ATTENDANCE
  staff: Staff[];
  addStaff: (staffMember: Staff) => Staff;
  updateStaff: (staffMember: Staff) => void;
  deleteStaff: (staffId: string) => void;
  toggleStaffStatus: (staffId: string) => void;
  setStaffDailyStatus: (staffId: string, status: StaffStatus) => void;
  attendance: AttendanceRecord[];
  markStaffAttendance: (staffId: string, date: string, status: AttendanceStatus, notes?: string) => AttendanceRecord;
  
  // CATEGORIES CRUD
  categories: Category[];
  addCategory: (category: Category) => void;
  saveCategory: (category: Category) => void;
  deleteCategory: (categoryId: string) => void;

  // CATALOG CRUD
  catalog: CatalogItem[];
  addCatalogItem: (item: CatalogItem) => void;
  saveCatalogItem: (item: CatalogItem) => void;
  deleteCatalogItem: (itemId: string) => void;
  
  // CUSTOMERS
  customers: Customer[];
  saveCustomer: (customer: Customer) => Promise<Customer>;
  saveCustomerDirect: (customer: Customer) => Promise<Customer>;
  deleteCustomer: (customerId: string, customerPhone?: string) => Promise<void> | void;
  
  // INVOICES
  invoices: Invoice[];
  createInvoice: (invoice: Invoice) => Invoice;
  updateInvoice: (invoice: Invoice) => Promise<Invoice>;
  voidInvoice: (invoiceId: string) => void;
  deleteInvoice: (invoiceId: string) => void;
  editingInvoice: Invoice | null;
  setEditingInvoice: (invoice: Invoice | null) => void;
  isOnline: boolean;
  pendingSyncCount: number;
  syncPendingInvoices: () => Promise<void>;
  isInvoicePendingSync: (invoiceId: string) => boolean;
  
  // EXPENSES
  expenses: Expense[];
  addExpense: (expense: Expense) => void;
  deleteExpense: (expenseId: string) => void;

  // NAVIGATION TABS
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;

  // POS DRAFT STATE
  draftCustomer: Partial<Customer> | null;
  setDraftCustomer: (cust: Partial<Customer> | null) => void;
  draftItems: InvoiceItem[];
  addDraftItem: (item: CatalogItem, defaultStaffId?: string) => void;
  updateDraftItem: (itemId: string, updates: Partial<InvoiceItem>) => void;
  removeDraftItem: (itemId: string) => void;
  clearDraft: () => void;
  draftDiscountType: DiscountType;
  setDraftDiscountType: (type: DiscountType) => void;
  draftDiscountValue: number;
  setDraftDiscountValue: (val: number) => void;
  draftNotes: string;
  setDraftNotes: (notes: string) => void;
  utilizeLoyaltyPoints: boolean;
  setUtilizeLoyaltyPoints: (val: boolean) => void;
  requestedLoyaltyPoints: number | null;
  setRequestedLoyaltyPoints: (val: number | null) => void;

  // PRINT / RECEIPT MODAL STATE
  printInvoice: Invoice | null;
  setPrintInvoice: (invoice: Invoice | null) => void;

  // WHATSAPP DIGITAL BILL MODAL STATE
  whatsAppInvoice: Invoice | null;
  setWhatsAppInvoice: (invoice: Invoice | null) => void;

  // SPIN THE WHEEL MODAL & INVENTORY STATE
  isSpinWheelOpen: boolean;
  setIsSpinWheelOpen: (open: boolean) => void;
  wheelInventory: WheelInventoryItem[];
  saveWheelInventoryItem: (item: WheelInventoryItem) => Promise<void>;
  deleteWheelInventoryItem: (itemId: string) => Promise<void>;
  resetWheelInventory: () => Promise<void>;
  decrementWheelItemQuantity: (itemId: string) => Promise<WheelInventoryItem | null>;
  checkPhoneHasClaimed: (phone: string) => Promise<boolean>;
  validateOfferToken: (
    token: string
  ) => Promise<{ valid: boolean; isRedeemed: boolean; record?: SpinLog | null }>;
  recordSpinLog: (logData: {
    offer_token?: string;
    customer_name?: string;
    phone_number: string;
    won_item: string;
    prize_id?: string;
    is_redeemed?: boolean;
  }) => Promise<SpinLog>;
  verifyOfferById: (offerId: string) => Promise<{
    isValid: boolean;
    offerDetails?: {
      id: string;
      offerToken: string;
      customerName: string;
      phoneNumber: string;
      wonItem: string;
      prizeId?: string;
      isRedeemed: boolean;
      redeemedAt?: string;
      createdAt: string;
      eventDate: string;
      terms: string;
      venue: string;
    } | null;
    error?: string;
  }>;
  deleteClaimRecord: (id: string, offerCode?: string, phone?: string) => Promise<boolean>;
  clearAllClaimRecords: () => Promise<boolean>;

  // GLOBAL ACTIONS
  resetDemoData: () => void;
  refreshData: () => void;

  // ON-DEMAND HISTORICAL INVOICES & INCREMENTAL SYNC
  fetchHistoricalInvoices: (params: {
    startDate?: string;
    endDate?: string;
    searchQuery?: string;
    customerId?: string;
    customerPhone?: string;
    limit?: number;
    offset?: number;
  }) => Promise<{ invoices: Invoice[]; totalCount: number }>;
  fetchInvoiceById: (invoiceId: string) => Promise<Invoice | null>;
  fetchDailySalesSummary: (startDate: string, endDate: string) => Promise<ServerDailySalesRow[] | null>;
  loadInvoicesForDateRange: (startDate: string, endDate: string) => Promise<Invoice[]>;
  fetchAnalyticsData: (params?: { startDate?: string; endDate?: string }) => Promise<{ invoices: Invoice[]; expenses: Expense[] }>;
  quarterWindowStartIso: string;
  syncIncremental: () => Promise<void>;

  // MEMBERSHIPS
  membershipSettings: MembershipSettings;
  membershipRules: MembershipServiceRule[];
  memberships: MembershipRecord[];
  updateMembershipSettings: (next: MembershipSettings) => Promise<MembershipSettings>;
  saveMembershipRule: (rule: Partial<MembershipServiceRule> & { service_id: string }) => Promise<MembershipServiceRule[]>;
  deleteMembershipRule: (serviceIdOrRuleId: string) => Promise<MembershipServiceRule[]>;
  allotMembership: (payload: {
    id?: string;
    customer_id: string;
    phone?: string;
    start_date: string;
    expiry_date: string;
    fee_paid: number;
    member_card_id?: string;
  }) => Promise<MembershipRecord>;
  deleteMembership: (membershipId: string) => Promise<void>;
  refreshMemberships: () => Promise<void>;

  // LOYALTY PROGRAM
  loyaltySettings: LoyaltySettings;
  customerLoyalty: CustomerLoyalty[];
  loyaltyTransactions: LoyaltyTransaction[];
  whatsappReminderLogs: WhatsAppReminderLog[];
  refreshLoyalty: () => Promise<void>;
  updateLoyaltySettings: (next: LoyaltySettings) => Promise<LoyaltySettings>;
  recordInvoiceLoyalty: (invoice: Invoice) => Promise<CustomerLoyalty | null>;
  sendLoyaltyWhatsApp: (payload: Record<string, any>) => Promise<{ success: boolean; error?: string; messageId?: string }>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({
  children,
  initialTab = "pos",
}: {
  children: React.ReactNode;
  initialTab?: AppTab;
}) {
  const [users, setUsers] = useState<AppUser[]>(DEFAULT_USERS);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(true);
  const [isSpinWheelOpen, setIsSpinWheelOpen] = useState(false);

  const [settings, setSettings] = useState<SalonSettings>(DEFAULT_SETTINGS);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [wheelInventory, setWheelInventory] = useState<WheelInventoryItem[]>(DEFAULT_WHEEL_INVENTORY);
  const [membershipSettings, setMembershipSettings] = useState<MembershipSettings>(DEFAULT_MEMBERSHIP_SETTINGS);
  const [membershipRules, setMembershipRules] = useState<MembershipServiceRule[]>([]);
  const [memberships, setMemberships] = useState<MembershipRecord[]>([]);
  const [loyaltySettings, setLoyaltySettings] = useState<LoyaltySettings>(DEFAULT_LOYALTY_SETTINGS);
  const [customerLoyalty, setCustomerLoyalty] = useState<CustomerLoyalty[]>([]);
  const [loyaltyTransactions, setLoyaltyTransactions] = useState<LoyaltyTransaction[]>([]);
  const [whatsappReminderLogs, setWhatsappReminderLogs] = useState<WhatsAppReminderLog[]>([]);

  const [activeTab, setActiveTab] = useState<AppTab>(initialTab);

  // DRAFT POS STATE
  const [draftCustomer, setDraftCustomer] = useState<Partial<Customer> | null>(null);
  const [draftItems, setDraftItems] = useState<InvoiceItem[]>([]);
  const [draftDiscountType, setDraftDiscountType] = useState<DiscountType>("flat");
  const [draftDiscountValue, setDraftDiscountValue] = useState<number>(0);
  const [draftNotes, setDraftNotes] = useState<string>("");
  const [utilizeLoyaltyPoints, setUtilizeLoyaltyPoints] = useState<boolean>(false);
  const [requestedLoyaltyPoints, setRequestedLoyaltyPoints] = useState<number | null>(null);

  // PRINT & EDIT & WHATSAPP MODAL
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [whatsAppInvoice, setWhatsAppInvoice] = useState<Invoice | null>(null);

  // OFFLINE & SYNC STATE
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [quarterWindowStartIso, setQuarterWindowStartIso] = useState<string>(() =>
    getQuarterWindowStart().toISOString()
  );
  const isSyncingQueueRef = useRef(false);

  const initialLoadedRef = useRef(false);

  // OFFLINE QUEUE PROCESSOR: Retries sending locally created/updated/voided invoices to Supabase
  const syncPendingInvoices = useCallback(async () => {
    if (typeof window === "undefined" || !isSupabaseConfigured() || isSyncingQueueRef.current) return;
    const queue = Storage.getPendingInvoiceSyncQueue();
    if (queue.length === 0) {
      setPendingSyncCount(0);
      return;
    }

    try {
      isSyncingQueueRef.current = true;
      const allLocalInvoices = Storage.getInvoices();

      for (const invoiceId of queue) {
        const inv = allLocalInvoices.find((i) => i.id === invoiceId || i.invoice_number === invoiceId);
        if (!inv) {
          // If invoice no longer exists, discard from queue
          Storage.removeFromInvoiceSyncQueue(invoiceId);
          continue;
        }

        if (inv.status === "void") {
          const res = await SupabaseSync.voidInvoice(inv.id);
          if (res) {
            Storage.removeFromInvoiceSyncQueue(invoiceId);
          }
        } else {
          const res = await SupabaseSync.createInvoice(inv);
          if (res) {
            Storage.removeFromInvoiceSyncQueue(invoiceId);
          }
        }
      }
      setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);
    } catch (e) {
      console.warn("Offline invoice queue sync encountered an error; will auto-retry:", e);
    } finally {
      isSyncingQueueRef.current = false;
    }
  }, []);

  const loadAllData = useCallback(async () => {
    if (typeof window === "undefined") return;

    // 1. Initial instant load from local cache (runs once on startup)
    if (!initialLoadedRef.current) {
      initialLoadedRef.current = true;
      initStorage();
      const resetResult = Storage.checkAndResetDailyStaffStatus();

      const cachedUsers = Storage.getUsers().filter(
        (u) => u && !u.id?.startsWith("usr-visitor-")
      );
      const cachedCurrent = Storage.getCurrentUser();
      if (cachedCurrent && (cachedCurrent.id?.startsWith("usr-visitor-") || (cachedCurrent as any).role === "guest")) {
        Storage.setCurrentUser(null);
        setCurrentUser(null);
        setIsAuthModalOpen(true);
      } else {
        setCurrentUser(cachedCurrent);
        if (!cachedCurrent) {
          setIsAuthModalOpen(true);
        }
      }
      setUsers(cachedUsers);
      setSettings(Storage.getSettings());
      setStaff(resetResult.staff);
      setCategories(Storage.getCategories());
      setCatalog(Storage.getCatalog());
      setCustomers(Storage.getCustomers());
      setInvoices(Storage.getInvoices());
      setExpenses(Storage.getExpenses());
      setAttendance(Storage.getAttendance());
      setWheelInventory(Storage.getWheelInventory());
      setMembershipSettings(Storage.getMembershipSettings());
      const localRules = Storage.getMembershipRules();
      if (localRules.length > 0) {
        setMembershipRules(localRules);
      } else {
        const seeded = seedDefaultMembershipRules(Storage.getCatalog(), Storage.getMembershipSettings().default_discount_percent);
        setMembershipRules(seeded);
        Storage.saveMembershipRules(seeded);
      }
      setMemberships(Storage.getMemberships());
      setLoyaltySettings(Storage.getLoyaltySettings());
      setCustomerLoyalty(Storage.getCustomerLoyalty());
      setLoyaltyTransactions(Storage.getLoyaltyTransactions());
      setWhatsappReminderLogs(Storage.getWhatsAppReminderLogs());
      setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);
      setIsOnline(navigator.onLine);
    } else {
      // Check if day rolled over while app was running or tab was idle
      const resetResult = Storage.checkAndResetDailyStaffStatus();
      if (resetResult.didReset) {
        setStaff(resetResult.staff);
      }
    }

    // 2. If Supabase configured, sync from remote PostgreSQL in background
    if (isSupabaseConfigured()) {
      const cloudData = await SupabaseSync.loadAllData();
      if (cloudData) {
        if (cloudData.windowStartIso) {
          setQuarterWindowStartIso(cloudData.windowStartIso);
        }
        if (cloudData.settings) {
          setSettings((prev) => (JSON.stringify(prev) !== JSON.stringify(cloudData.settings) ? cloudData.settings : prev));
          Storage.saveSettings(cloudData.settings);
        }
        if (cloudData.staff) {
          setStaff((prev) => (JSON.stringify(prev) !== JSON.stringify(cloudData.staff) ? cloudData.staff : prev));
          Storage.saveStaff(cloudData.staff);
        }
        if (cloudData.categories) {
          setCategories((prev) =>
            JSON.stringify(prev) !== JSON.stringify(cloudData.categories) ? cloudData.categories! : prev
          );
          Storage.saveCategories(cloudData.categories);
        }

        if (cloudData.catalog) {
          setCatalog((prev) =>
            JSON.stringify(prev) !== JSON.stringify(cloudData.catalog) ? cloudData.catalog! : prev
          );
          Storage.saveCatalog(cloudData.catalog);
        }
        if (cloudData.customers) {
          const deletedSet = new Set(Storage.getDeletedCustomers());
          const cloudList = deduplicateCustomerArray(cloudData.customers).filter(
            (c) => !(c.id && deletedSet.has(c.id)) && !(c.phone && deletedSet.has(normalizePhoneNumber(c.phone)))
          );
          const localList = Storage.getCustomers().filter(
            (c) => !(c.id && deletedSet.has(c.id)) && !(c.phone && deletedSet.has(normalizePhoneNumber(c.phone)))
          );

          // Merge cloud customers with local customers using versioned deduplicateCustomerArray
          const deduplicatedCloud = deduplicateCustomerArray([...cloudList, ...localList]);
          setCustomers((prev) =>
            JSON.stringify(prev) !== JSON.stringify(deduplicatedCloud) ? deduplicatedCloud : prev
          );
          Storage.saveCustomers(deduplicatedCloud);
        }
        if (cloudData.invoices) {
          // SAFE TWO-WAY MERGE: Never overwrite local unsynced invoices!
          const localInvoices = Storage.getInvoices();
          const mergedInvoices = Storage.mergeInvoices(localInvoices, cloudData.invoices, {
            windowStartIso: cloudData.windowStartIso,
          });
          setInvoices((prev) => {
            if (
              prev.length === mergedInvoices.length &&
              prev.every(
                (inv, i) =>
                  inv.id === mergedInvoices[i]?.id &&
                  inv.status === mergedInvoices[i]?.status &&
                  inv.grand_total === mergedInvoices[i]?.grand_total
              )
            ) {
              return prev;
            }
            return mergedInvoices;
          });
          Storage.saveInvoices(mergedInvoices);

          // Authoritative Cloud Truth Check:
          // Reconcile ONLY the genuinely pending queue against the cloud.
          // Never promote all missing historical invoices into the pending sync queue!
          const cloudIds = new Set(cloudData.invoices.map((c) => c.id).filter(Boolean));
          const cloudNumbers = new Set(cloudData.invoices.map((c) => c.invoice_number).filter(Boolean));

          const currentQueue = Storage.getPendingInvoiceSyncQueue();
          const remainingQueue = currentQueue.filter((id) => !cloudIds.has(id) && !cloudNumbers.has(id));
          Storage.savePendingInvoiceSyncQueue(remainingQueue);
          setPendingSyncCount(remainingQueue.length);
        }
        if (cloudData.expenses) {
          setExpenses((prev) => (JSON.stringify(prev) !== JSON.stringify(cloudData.expenses) ? cloudData.expenses : prev));
          Storage.saveExpenses(cloudData.expenses);
        }
        if (cloudData.users) {
          setUsers((prev) => (JSON.stringify(prev) !== JSON.stringify(cloudData.users) ? cloudData.users : prev));
          Storage.saveUsers(cloudData.users);
        }
        if (cloudData.wheelInventory) {
          setWheelInventory((prev) => (JSON.stringify(prev) !== JSON.stringify(cloudData.wheelInventory) ? cloudData.wheelInventory : prev));
          Storage.saveWheelInventory(cloudData.wheelInventory);
        }
        if (cloudData.syncTimestamp) {
          Storage.saveLastSyncTimestamp(cloudData.syncTimestamp);
        }
      }
    }

    // 3. Hydrate Membership Settings, Rate Chart Rules & Active Members from API
    try {
      const res = await fetch(`/api/memberships?_t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success) {
          if (data.settings) {
            setMembershipSettings(data.settings);
            Storage.saveMembershipSettings(data.settings);
          }
          if (Array.isArray(data.rules)) {
            setMembershipRules(data.rules);
            Storage.saveMembershipRules(data.rules);
          }
          if (Array.isArray(data.memberships)) {
            setMemberships(data.memberships);
            Storage.saveMemberships(data.memberships);
          }
        }
      }
    } catch {}

    // 4. Hydrate Loyalty Settings, Balances, Transactions & WhatsApp Logs
    try {
      const lRes = await fetch(`/api/loyalty?_t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (lRes.ok) {
        const lData = await lRes.json();
        if (lData?.success) {
          if (lData.settings) {
            setLoyaltySettings(lData.settings);
            Storage.saveLoyaltySettings(lData.settings);
          }
          if (Array.isArray(lData.customerLoyalty)) {
            setCustomerLoyalty(lData.customerLoyalty);
            Storage.saveCustomerLoyalty(lData.customerLoyalty);
          }
          if (Array.isArray(lData.transactions)) {
            setLoyaltyTransactions(lData.transactions);
            Storage.saveLoyaltyTransactions(lData.transactions);
          }
          if (Array.isArray(lData.reminderLogs)) {
            setWhatsappReminderLogs(lData.reminderLogs);
            Storage.saveWhatsAppReminderLogs(lData.reminderLogs);
          }
        }
      }
    } catch {}
  }, []);

  // INCREMENTAL DELTA SYNC: Lightweight sync querying only delta records since last sync
  const syncIncremental = useCallback(async () => {
    if (typeof window === "undefined" || !isSupabaseConfigured()) return;

    const lastSync = Storage.getLastSyncTimestamp();
    // If no sync timestamp exists yet, perform initial full load
    if (!lastSync) {
      return loadAllData();
    }

    try {
      const delta = await SupabaseSync.loadIncrementalData(lastSync);
      if (!delta) return;

      if (delta.syncTimestamp) {
        Storage.saveLastSyncTimestamp(delta.syncTimestamp);
      }

      // Merge incremental invoices
      if (delta.invoices && delta.invoices.length > 0) {
        const localInvoices = Storage.getInvoices();
        const mergedInvoices = Storage.mergeInvoices(localInvoices, delta.invoices, { isIncremental: true });
        setInvoices((prev) => {
          if (
            prev.length === mergedInvoices.length &&
            prev.every(
              (inv, i) =>
                inv.id === mergedInvoices[i]?.id &&
                inv.status === mergedInvoices[i]?.status &&
                inv.grand_total === mergedInvoices[i]?.grand_total
            )
          ) {
            return prev;
          }
          return mergedInvoices;
        });
        Storage.saveInvoices(mergedInvoices);

        // Reconcile pending queue against delta
        const deltaIds = new Set(delta.invoices.map((c) => c.id).filter(Boolean));
        const deltaNumbers = new Set(delta.invoices.map((c) => c.invoice_number).filter(Boolean));
        const currentQueue = Storage.getPendingInvoiceSyncQueue();
        const filteredQueue = currentQueue.filter((id) => !deltaIds.has(id) && !deltaNumbers.has(id));
        if (filteredQueue.length !== currentQueue.length) {
          Storage.savePendingInvoiceSyncQueue(filteredQueue);
          setPendingSyncCount(filteredQueue.length);
        }
      }

      // Merge incremental customers
      if (delta.customers && delta.customers.length > 0) {
        const deletedSet = new Set(Storage.getDeletedCustomers());
        const validDelta = delta.customers.filter(
          (c) => !(c.id && deletedSet.has(c.id)) && !(c.phone && deletedSet.has(normalizePhoneNumber(c.phone)))
        );
        const localCustomers = Storage.getCustomers().filter(
          (c) => !(c.id && deletedSet.has(c.id)) && !(c.phone && deletedSet.has(normalizePhoneNumber(c.phone)))
        );
        const mergedCusts = deduplicateCustomerArray([...validDelta, ...localCustomers]);
        setCustomers((prev) => {
          if (
            prev.length === mergedCusts.length &&
            prev.every(
              (c, i) =>
                c.id === mergedCusts[i]?.id &&
                c.updated_at === mergedCusts[i]?.updated_at &&
                c.total_visits === mergedCusts[i]?.total_visits &&
                c.total_spent === mergedCusts[i]?.total_spent
            )
          ) {
            return prev;
          }
          return mergedCusts;
        });
        Storage.saveCustomers(mergedCusts);
      }

      // Merge incremental expenses
      if (delta.expenses && delta.expenses.length > 0) {
        const localExpenses = Storage.getExpenses();
        const expMap = new Map<string, Expense>();
        localExpenses.forEach((e) => expMap.set(e.id, e));
        delta.expenses.forEach((e) => expMap.set(e.id, e));
        const mergedExpenses = Array.from(expMap.values()).sort(
          (a, b) => new Date(b.expense_date || b.created_at || "").getTime() - new Date(a.expense_date || a.created_at || "").getTime()
        );
        setExpenses((prev) => {
          if (
            prev.length === mergedExpenses.length &&
            prev.every(
              (e, i) =>
                e.id === mergedExpenses[i]?.id &&
                e.amount === mergedExpenses[i]?.amount &&
                e.expense_date === mergedExpenses[i]?.expense_date
            )
          ) {
            return prev;
          }
          return mergedExpenses;
        });
        Storage.saveExpenses(mergedExpenses);
      }

      // Wheel inventory
      if (delta.wheelInventory && delta.wheelInventory.length > 0) {
        const incomingWheel = delta.wheelInventory;
        setWheelInventory((prev) => {
          if (
            prev.length === incomingWheel.length &&
            prev.every(
              (w, i) =>
                w.id === incomingWheel[i]?.id &&
                w.quantity === incomingWheel[i]?.quantity &&
                w.is_active === incomingWheel[i]?.is_active
            )
          ) {
            return prev;
          }
          return incomingWheel;
        });
        Storage.saveWheelInventory(delta.wheelInventory);
      }
    } catch (err) {
      console.warn("Incremental delta sync error:", err);
    }
  }, [loadAllData]);

  // DATE-BOUNDED HISTORICAL INVOICES LOADER: Guarantees complete data for any selected timeframe (e.g. Month, Year, Custom)
  const loadInvoicesForDateRange = useCallback(async (startDate: string, endDate: string): Promise<Invoice[]> => {
    if (typeof window === "undefined" || !isSupabaseConfigured()) return [];
    try {
      const remoteInvoices = await SupabaseSync.fetchInvoicesByDateRange(startDate, endDate, 2000);
      if (remoteInvoices && remoteInvoices.length > 0) {
        setInvoices((prev) => {
          const currentIds = new Set(prev.map((i) => i.id || i.invoice_number));
          const hasNew = remoteInvoices.some((inv) => !currentIds.has(inv.id || inv.invoice_number));
          if (!hasNew) return prev;
          const merged = Storage.mergeInvoices(prev, remoteInvoices, { isIncremental: true });
          Storage.saveInvoices(merged);
          return merged;
        });
      }
      return remoteInvoices;
    } catch (e) {
      console.error("loadInvoicesForDateRange error:", e);
      return [];
    }
  }, []);

  // NETWORK CONNECTIVITY & BACKGROUND SYNC LISTENERS
  useEffect(() => {
    if (typeof window === "undefined") return;

    setIsOnline(navigator.onLine);
    const initialQueueCount = Storage.getPendingInvoiceSyncQueue().length;
    setPendingSyncCount((prev) => (prev !== initialQueueCount ? initialQueueCount : prev));

    const handleOnline = () => {
      setIsOnline(true);
      syncPendingInvoices().then(() => syncIncremental());
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [syncPendingInvoices, syncIncremental]);

  useEffect(() => {
    // 1. Initial boot: full load once
    loadAllData();

    // 2. Subscribe to Supabase Realtime multi-device database events (event-driven, zero polling)
    const unsubscribe = SupabaseSync.subscribeToRealtimeUpdates(() => {
      syncIncremental();
    });

    return () => {
      unsubscribe();
    };
  }, [loadAllData, syncIncremental]);

  // AUTH ACTIONS
  const loginWithPin = (userId: string, pin: string): boolean => {
    const user = users.find((u) => u.id === userId && u.pin === pin);
    if (user) {
      setCurrentUser(user);
      Storage.setCurrentUser(user);
      setIsAuthModalOpen(false);
      return true;
    }
    return false;
  };

  const loginWithEmailAndPin = (email: string, pin: string): { success: boolean; error?: string } => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = pin.trim();

    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { success: false, error: "Please enter a valid email address." };
    }
    if (!cleanPin || cleanPin.length < 4) {
      return { success: false, error: "Please enter a 4-digit PIN." };
    }

    // 1. Check existing registered staff / users
    const existingUser = users.find(
      (u) => u.email.toLowerCase() === cleanEmail && !u.id?.startsWith("usr-visitor-")
    );
    if (existingUser) {
      if (existingUser.pin === cleanPin) {
        setCurrentUser(existingUser);
        Storage.setCurrentUser(existingUser);
        setIsAuthModalOpen(false);
        return { success: true };
      } else {
        return { success: false, error: "Incorrect PIN for this registered account." };
      }
    }

    // Guest / visitor registration is strictly disabled
    return { success: false, error: "Unauthorized account. Guest access is disabled." };
  };

  const loginAs = (user: AppUser) => {
    setCurrentUser(user);
    Storage.setCurrentUser(user);
    setIsAuthModalOpen(false);
  };

  const logout = () => {
    setCurrentUser(null);
    Storage.setCurrentUser(null);
    setIsAuthModalOpen(true);
  };

  const saveUser = (user: AppUser) => {
    Storage.saveUser(user);
    setUsers(Storage.getUsers());
    if (currentUser?.id === user.id) {
      setCurrentUser(user);
    }
    if (isSupabaseConfigured()) {
      SupabaseSync.saveUser(user);
    }
  };

  const deleteUser = (userId: string) => {
    Storage.deleteUser(userId);
    setUsers(Storage.getUsers());
    if (isSupabaseConfigured()) {
      SupabaseSync.deleteUser(userId);
    }
  };

  // SETTINGS ACTIONS
  const updateSettings = (newSettings: SalonSettings) => {
    Storage.saveSettings(newSettings);
    setSettings(newSettings);
    if (isSupabaseConfigured()) {
      SupabaseSync.saveSettings(newSettings);
    }
  };

  // STAFF CRUD ACTIONS
  const addStaff = (staffMember: Staff): Staff => {
    const created = Storage.addStaffMember(staffMember);
    setStaff(Storage.getStaff());
    if (isSupabaseConfigured()) {
      SupabaseSync.saveStaff(created);
    }
    return created;
  };

  const updateStaff = (staffMember: Staff) => {
    Storage.updateStaffMember(staffMember);
    setStaff(Storage.getStaff());

    // Record today's attendance for consistency if staff status exists
    const today = new Date().toISOString().slice(0, 10);
    const todayLocale = new Date().toLocaleDateString("en-CA");
    const attStatus: AttendanceStatus =
      staffMember.status === "active"
        ? "present"
        : staffMember.status === "half_day"
        ? "half_day"
        : staffMember.status === "on_leave"
        ? "on_leave"
        : staffMember.status === "weekly_off"
        ? "weekly_off"
        : "on_leave";

    Storage.markAttendance(staffMember.id, today, attStatus, undefined, staffMember.name);
    if (todayLocale !== today) {
      Storage.markAttendance(staffMember.id, todayLocale, attStatus, undefined, staffMember.name);
    }
    setAttendance(Storage.getAttendance());

    if (isSupabaseConfigured()) {
      SupabaseSync.saveStaff(staffMember);
    }
  };

  const deleteStaff = (staffId: string) => {
    Storage.deleteStaffMember(staffId);
    setStaff(Storage.getStaff());
    if (isSupabaseConfigured()) {
      SupabaseSync.deleteStaff(staffId);
    }
  };

  const markStaffAttendance = (
    staffId: string,
    date: string,
    status: AttendanceStatus,
    notes?: string
  ): AttendanceRecord => {
    const staffMember = staff.find((s) => s.id === staffId);
    const rec = Storage.markAttendance(staffId, date, status, notes, staffMember?.name);
    setAttendance(Storage.getAttendance());
    setStaff(Storage.getStaff());

    // Also sync to Supabase staff if date is today
    const isToday =
      date === new Date().toISOString().slice(0, 10) ||
      date === new Date().toLocaleDateString("en-CA");
    if (isToday && isSupabaseConfigured()) {
      const updatedStaff = Storage.getStaff().find((s) => s.id === staffId);
      if (updatedStaff) {
        SupabaseSync.saveStaff(updatedStaff);
      }
    }
    return rec;
  };

  const setStaffDailyStatus = (staffId: string, status: StaffStatus) => {
    const list = [...staff];
    const target = list.find((s) => s.id === staffId);
    if (target) {
      target.status = status;
      Storage.saveStaff(list);
      setStaff([...list]);

      // Automatically log today's attendance entry across UTC & Local day
      const today = new Date().toISOString().slice(0, 10);
      const todayLocale = new Date().toLocaleDateString("en-CA");
      const attStatus: AttendanceStatus =
        status === "active"
          ? "present"
          : status === "half_day"
          ? "half_day"
          : status === "on_leave"
          ? "on_leave"
          : status === "weekly_off"
          ? "weekly_off"
          : "on_leave";

      Storage.markAttendance(staffId, today, attStatus, undefined, target.name);
      if (todayLocale !== today) {
        Storage.markAttendance(staffId, todayLocale, attStatus, undefined, target.name);
      }
      setAttendance(Storage.getAttendance());

      if (isSupabaseConfigured()) {
        SupabaseSync.saveStaff(target);
      }
    }
  };

  const toggleStaffStatus = (staffId: string) => {
    const list = [...staff];
    const target = list.find((s) => s.id === staffId);
    if (target) {
      // Cycle: active -> half_day -> on_leave -> weekly_off -> active
      const nextStatus: StaffStatus =
        target.status === "active"
          ? "half_day"
          : target.status === "half_day"
          ? "on_leave"
          : target.status === "on_leave"
          ? "weekly_off"
          : "active";
      setStaffDailyStatus(staffId, nextStatus);
    }
  };

  const addCategory = async (category: Category) => {
    Storage.saveCategory(category);
    setCategories((prev) => [...prev.filter((c) => c.id !== category.id), category]);
    if (isSupabaseConfigured()) {
      await SupabaseSync.saveCategory(category);
      const cloudData = await SupabaseSync.loadAllData();
      if (cloudData?.categories) {
        setCategories(cloudData.categories);
        Storage.saveCategories(cloudData.categories);
      }
    }
  };

  const saveCategory = async (category: Category) => {
    Storage.saveCategory(category);
    setCategories(Storage.getCategories());
    if (isSupabaseConfigured()) {
      await SupabaseSync.saveCategory(category);
      const cloudData = await SupabaseSync.loadAllData();
      if (cloudData?.categories) {
        setCategories(cloudData.categories);
        Storage.saveCategories(cloudData.categories);
      }
    }
  };

  const deleteCategory = async (categoryId: string) => {
    Storage.deleteCategory(categoryId);
    setCategories((prev) => prev.filter((c) => c.id !== categoryId));
    if (isSupabaseConfigured()) {
      await SupabaseSync.deleteCategory(categoryId);
      const cloudData = await SupabaseSync.loadAllData();
      if (cloudData?.categories) {
        setCategories(cloudData.categories);
        Storage.saveCategories(cloudData.categories);
      }
    }
  };

  // CATALOG CRUD ACTIONS
  const addCatalogItem = async (item: CatalogItem) => {
    if (isSupabaseConfigured()) {
      await SupabaseSync.saveCatalogItem(item);
      const cloudData = await SupabaseSync.loadAllData();
      if (cloudData?.catalog) {
        setCatalog(cloudData.catalog);
        Storage.saveCatalog(cloudData.catalog);
      }
    } else {
      Storage.saveCatalogItem(item);
      setCatalog((prev) => [...prev.filter((i) => i.id !== item.id), item]);
    }
  };

  const saveCatalogItem = async (item: CatalogItem) => {
    if (isSupabaseConfigured()) {
      await SupabaseSync.saveCatalogItem(item);
      const cloudData = await SupabaseSync.loadAllData();
      if (cloudData?.catalog) {
        setCatalog(cloudData.catalog);
        Storage.saveCatalog(cloudData.catalog);
      }
    } else {
      Storage.saveCatalogItem(item);
      setCatalog((prev) => {
        const idx = prev.findIndex((i) => i.id === item.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = item;
          return next;
        }
        return [...prev, item];
      });
    }
  };

  const deleteCatalogItem = async (itemId: string) => {
    if (isSupabaseConfigured()) {
      await SupabaseSync.deleteCatalogItem(itemId);
      const cloudData = await SupabaseSync.loadAllData();
      if (cloudData?.catalog) {
        setCatalog(cloudData.catalog);
        Storage.saveCatalog(cloudData.catalog);
      }
    } else {
      Storage.deleteCatalogItem(itemId);
      setCatalog((prev) => prev.filter((i) => i.id !== itemId));
    }
  };

  // CUSTOMER ACTIONS
  const saveCustomer = async (cust: Customer): Promise<Customer> => {
    const saved = Storage.saveCustomer(cust);
    setCustomers(Storage.getCustomers());
    setInvoices(Storage.getInvoices());
    if (isSupabaseConfigured()) {
      try {
        const remoteCust = await SupabaseSync.saveCustomer(saved);
        if (remoteCust) {
          const fresh = Storage.getCustomers();
          const targetId = remoteCust.id || saved.id;
          const idx = fresh.findIndex(
            (c) => (targetId && c.id === targetId) || (saved.id && c.id === saved.id)
          );
          const effectiveReminderSentAt =
            saved.last_reminder_sent_at !== undefined
              ? (saved.last_reminder_sent_at || undefined)
              : (remoteCust.last_reminder_sent_at || undefined);
          const effectiveReminderHistory =
            (remoteCust.reminder_history && remoteCust.reminder_history.length > 0)
              ? remoteCust.reminder_history
              : (saved.reminder_history || []);

          if (idx >= 0) {
            fresh[idx] = {
              ...fresh[idx],
              ...remoteCust,
              last_reminder_sent_at: effectiveReminderSentAt,
              reminder_history: effectiveReminderHistory.length > 0 ? effectiveReminderHistory : (fresh[idx].reminder_history || []),
            };
          } else {
            const p = normalizePhoneNumber(remoteCust.phone);
            const pIdx = fresh.findIndex((c) => normalizePhoneNumber(c.phone) === p);
            if (pIdx >= 0) {
              fresh[pIdx] = {
                ...fresh[pIdx],
                ...remoteCust,
                last_reminder_sent_at: effectiveReminderSentAt,
                reminder_history: effectiveReminderHistory.length > 0 ? effectiveReminderHistory : (fresh[pIdx].reminder_history || []),
              };
            } else {
              fresh.unshift({
                ...remoteCust,
                last_reminder_sent_at: effectiveReminderSentAt,
                reminder_history: effectiveReminderHistory,
              });
            }
          }

          // Ensure no duplicate leftover with old ID if remoteCust has a different ID
          const dedupedFresh = fresh.filter((c) => {
            if (saved.id && remoteCust.id && saved.id !== remoteCust.id && c.id === saved.id) {
              return false;
            }
            return true;
          });

          Storage.saveCustomers(dedupedFresh);
          setCustomers(dedupedFresh);
          setInvoices(Storage.getInvoices());
        }
      } catch (err) {
        console.error("Supabase sync customer error:", err);
      }
    }
    return saved;
  };

  // DIRECT CUSTOMER SAVE (Requires database confirmation via API; does not update local cache if offline or API fails)
  const saveCustomerDirect = async (cust: Customer): Promise<Customer> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new Error("No internet connection. Please connect to the internet to update the database.");
    }

    if (isSupabaseConfigured()) {
      const remoteCust = await SupabaseSync.saveCustomer(cust);
      if (!remoteCust) {
        throw new Error("Database request failed. The server could not save the customer record.");
      }

      // If caller explicitly cleared last_reminder_sent_at (e.g. reset/undo), ensure it stays cleared
      if (cust.last_reminder_sent_at === null || cust.last_reminder_sent_at === "") {
        remoteCust.last_reminder_sent_at = null as any;
      }

      // Persist confirmed cloud record to storage and app context
      const saved = Storage.saveCustomer(remoteCust);
      const fresh = Storage.getCustomers();
      setCustomers(fresh);
      setInvoices(Storage.getInvoices());
      return saved;
    } else {
      // Standalone/dev environment without Supabase
      const saved = Storage.saveCustomer(cust);
      setCustomers(Storage.getCustomers());
      setInvoices(Storage.getInvoices());
      return saved;
    }
  };

  const deleteCustomer = async (customerId: string, customerPhone?: string) => {
    const target = Storage.getCustomers().find((c) => c.id === customerId);
    const phone = customerPhone || target?.phone;

    Storage.deleteCustomer(customerId, phone);
    setCustomers(Storage.getCustomers());

    if (isSupabaseConfigured()) {
      try {
        await SupabaseSync.deleteCustomer(customerId, phone);
      } catch (err) {
        console.error("Supabase deleteCustomer error:", err);
      }
    }
  };

  const applyLoyaltyPayload = useCallback((data: any) => {
    if (!data) return;
    if (data.settings) {
      setLoyaltySettings(data.settings);
      Storage.saveLoyaltySettings(data.settings);
    }
    if (Array.isArray(data.customerLoyalty)) {
      setCustomerLoyalty(data.customerLoyalty);
      Storage.saveCustomerLoyalty(data.customerLoyalty);
    }
    if (Array.isArray(data.transactions)) {
      setLoyaltyTransactions(data.transactions);
      Storage.saveLoyaltyTransactions(data.transactions);
    }
    if (Array.isArray(data.reminderLogs)) {
      setWhatsappReminderLogs(data.reminderLogs);
      Storage.saveWhatsAppReminderLogs(data.reminderLogs);
    }
  }, []);

  const refreshLoyalty = useCallback(async () => {
    try {
      const res = await fetch(`/api/loyalty?_t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success) applyLoyaltyPayload(data);
      }
    } catch {}
  }, [applyLoyaltyPayload]);

  const recordInvoiceLoyalty = useCallback(
    async (inv: Invoice): Promise<CustomerLoyalty | null> => {
      if (!inv.customer_id || !hasValidLoyaltyPhone(inv.customer_phone) || inv.status === "void") {
        return null;
      }
      try {
        const res = await fetch("/api/loyalty", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "record_invoice", invoice: inv }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success) {
          applyLoyaltyPayload(data);
          return data.customerLoyalty?.find?.((c: CustomerLoyalty) => c.customer_id === inv.customer_id) ||
            (typeof data.customerLoyalty === "object" && !Array.isArray(data.customerLoyalty)
              ? data.customerLoyalty
              : null);
        }
      } catch {}
      return null;
    },
    [applyLoyaltyPayload]
  );

  // INVOICE ACTIONS
  const createInvoice = (inv: Invoice): Invoice => {
    // 1. Immediately persist to localStorage and add to offline queue
    const created = Storage.createInvoice(inv);
    setInvoices(Storage.getInvoices());
    setCustomers(Storage.getCustomers());
    setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);

    // 1b. Optimistically reflect customer loyalty balance & rolling expiry immediately for receipts
    if (
      created.customer_id &&
      hasValidLoyaltyPhone(created.customer_phone) &&
      created.status !== "void"
    ) {
      const earned = Math.max(0, Math.round(Number(created.points_earned) || 0));
      const used = Math.max(0, Math.round(Number(created.points_used) || 0));
      const expiryDays = Math.max(
        1,
        Math.round(Number(created.expiry_days_snapshot ?? loyaltySettings.expiry_days) || 60)
      );
      const todayStr = new Date().toISOString().slice(0, 10);
      const expDateObj = new Date(`${todayStr}T00:00:00Z`);
      expDateObj.setUTCDate(expDateObj.getUTCDate() + expiryDays);
      const nextExpiry = expDateObj.toISOString().slice(0, 10);

      setCustomerLoyalty((prev) => {
        const idx = prev.findIndex((c) => c.customer_id === created.customer_id);
        const existing = idx >= 0 ? prev[idx] : null;
        const wasExpired = Boolean(existing?.expiry_date && existing.expiry_date < todayStr);
        const baseBal = wasExpired ? 0 : Math.max(0, existing?.points_balance || 0);
        const nextRow: CustomerLoyalty = {
          customer_id: created.customer_id!,
          points_balance: Math.max(0, baseBal - used + earned),
          total_points_earned: Math.max(0, (existing?.total_points_earned || 0) + earned),
          total_points_used: Math.max(0, (existing?.total_points_used || 0) + used),
          last_visit_date: todayStr,
          expiry_date: nextExpiry,
          updated_at: new Date().toISOString(),
        };
        const updatedList =
          idx >= 0
            ? prev.map((row, i) => (i === idx ? nextRow : row))
            : [...prev, nextRow];
        Storage.saveCustomerLoyalty(updatedList);
        return updatedList;
      });
    }

    // 2. Attempt immediate push to Supabase if configured, then record loyalty ledger
    if (isSupabaseConfigured()) {
      SupabaseSync.createInvoice(created)
        .then(async (remoteInv) => {
          if (remoteInv) {
            Storage.removeFromInvoiceSyncQueue(created.id);
            setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);
            if (
              created.customer_id &&
              hasValidLoyaltyPhone(created.customer_phone) &&
              created.status !== "void"
            ) {
              await recordInvoiceLoyalty({ ...created, id: remoteInv.id || created.id });
            }
            syncIncremental();
          }
        })
        .catch((err) => {
          console.warn("Immediate Supabase invoice sync failed; safely retained in offline queue:", err);
        });
    } else if (
      created.customer_id &&
      hasValidLoyaltyPhone(created.customer_phone) &&
      created.status !== "void"
    ) {
      recordInvoiceLoyalty(created);
    }
    return created;
  };

  const updateInvoice = async (inv: Invoice): Promise<Invoice> => {
    const updated = Storage.updateInvoice(inv);
    setInvoices(Storage.getInvoices());
    setCustomers(Storage.getCustomers());
    setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);
    if (isSupabaseConfigured()) {
      try {
        const res = await SupabaseSync.updateInvoice(inv);
        if (res) {
          Storage.removeFromInvoiceSyncQueue(inv.id);
          setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);
        }
        try {
          const lRes = await fetch("/api/loyalty", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "reverse_and_reapply_invoice", invoice: inv }),
          });
          const lData = await lRes.json().catch(() => null);
          if (lRes.ok && lData?.success) applyLoyaltyPayload(lData);
        } catch {}
        await syncIncremental();
      } catch (e) {
        console.warn("Failed to sync invoice update to cloud; safely retained in offline queue:", e);
      }
    } else {
      try {
        const lRes = await fetch("/api/loyalty", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reverse_and_reapply_invoice", invoice: inv }),
        });
        const lData = await lRes.json().catch(() => null);
        if (lRes.ok && lData?.success) applyLoyaltyPayload(lData);
      } catch {}
    }
    return updated;
  };

  const voidInvoice = async (invoiceId: string) => {
    const targetInv = Storage.getInvoices().find((i) => i.id === invoiceId || i.invoice_number === invoiceId);
    Storage.voidInvoice(invoiceId);
    setInvoices(Storage.getInvoices());
    setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);
    if (isSupabaseConfigured()) {
      try {
        const res = await SupabaseSync.voidInvoice(invoiceId);
        if (res) {
          Storage.removeFromInvoiceSyncQueue(invoiceId);
          setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);
        }
        try {
          const lRes = await fetch("/api/loyalty", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "reverse_invoice",
              invoiceId: targetInv?.id || invoiceId,
              invoiceNumber: targetInv?.invoice_number,
              customerId: targetInv?.customer_id,
              pointValueSnapshot: targetInv?.point_value_snapshot,
              reason: "Voided invoice",
            }),
          });
          const lData = await lRes.json().catch(() => null);
          if (lRes.ok && lData?.success) applyLoyaltyPayload(lData);
        } catch {}
        await syncIncremental();
      } catch (e) {
        console.warn("Failed to sync void invoice to cloud; safely retained in offline queue:", e);
      }
    }
  };

  const deleteInvoice = async (invoiceId: string) => {
    if (currentUser?.role !== "admin") {
      alert("Permission Denied: Only Admin can permanently delete invoices.");
      return;
    }
    const targetInv =
      Storage.getInvoices().find((i) => i.id === invoiceId || i.invoice_number === invoiceId) ||
      invoices.find((i) => i.id === invoiceId || i.invoice_number === invoiceId);

    // 1. Reverse loyalty ledger entries BEFORE deleting invoice row from Supabase
    try {
      const lRes = await fetch("/api/loyalty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reverse_invoice",
          invoiceId: targetInv?.id || invoiceId,
          invoiceNumber: targetInv?.invoice_number,
          customerId: targetInv?.customer_id,
          pointValueSnapshot: targetInv?.point_value_snapshot,
          reason: "Deleted invoice",
        }),
      });
      const lData = await lRes.json().catch(() => null);
      if (lRes.ok && lData?.success) applyLoyaltyPayload(lData);
    } catch {}

    // 2. Instantly delete from local state, archive & storage for immediate UI response
    Storage.deleteInvoice(invoiceId);
    setInvoices(Storage.getInvoices());
    setCustomers(Storage.getCustomers());
    setPendingSyncCount(Storage.getPendingInvoiceSyncQueue().length);

    // 3. Delete from Supabase PostgreSQL
    if (isSupabaseConfigured()) {
      await SupabaseSync.deleteInvoice(invoiceId);
      await syncIncremental();
    }
  };

  // EXPENSE ACTIONS
  const addExpense = (expense: Expense) => {
    Storage.addExpense(expense);
    setExpenses(Storage.getExpenses());
    if (isSupabaseConfigured()) {
      SupabaseSync.saveExpense(expense);
    }
  };

  const deleteExpense = (expenseId: string) => {
    Storage.deleteExpense(expenseId);
    setExpenses(Storage.getExpenses());
    if (isSupabaseConfigured()) {
      SupabaseSync.deleteExpense(expenseId);
    }
  };

  // POS DRAFT HELPERS
  const addDraftItem = (item: CatalogItem, defaultStaffId?: string) => {
    const primaryStaffId = defaultStaffId || undefined;

    if (isSalonMembershipItem(item)) {
      const eligibility = checkMembershipPurchaseEligibility({
        customer: draftCustomer,
        memberships,
        allCustomers: customers,
      });
      if (!eligibility.allowed) {
        return;
      }
    }

    setDraftItems((prev) => {
      const existingIdx = prev.findIndex((i) => i.item_id === item.id);
      if (existingIdx >= 0) {
        if (isSalonMembershipItem(item)) {
          return prev;
        }
        const updated = [...prev];
        const current = updated[existingIdx];
        const newQty = current.quantity + 1;
        const newTotal = calculateItemTotal(current.unit_price, newQty, current.discount);
        updated[existingIdx] = {
          ...current,
          quantity: newQty,
          total_price: newTotal,
        };
        return updated;
      } else {
        // Build package_services breakdown if this is a package combo
        let packageServices: PackageServiceItem[] | undefined = undefined;
        let unitPrice = item.price;
        let discount = 0;
        let totalPrice = item.price;

        if (item.type === "package") {
          let includedServices: CatalogItem[] = [];

          if (item.package_service_ids && item.package_service_ids.length > 0) {
            includedServices = item.package_service_ids
              .map((sId) =>
                catalog.find(
                  (c) =>
                    c.id === sId ||
                    c.id.replace(/-/g, "").endsWith(sId) ||
                    c.id.replace(/-/g, "").startsWith(sId) ||
                    c.name.toLowerCase().trim() === sId.toLowerCase().trim()
                )
              )
              .filter(Boolean) as CatalogItem[];
          }

          // Fallback if IDs were not matched and name has "+"
          if (includedServices.length === 0 && item.name.includes("+")) {
            const parts = item.name.split("+").map((p) => p.trim().toLowerCase());
            includedServices = parts
              .map((p) =>
                catalog.find(
                  (c) =>
                    c.type !== "package" &&
                    (c.name.toLowerCase().trim() === p ||
                      c.name.toLowerCase().includes(p) ||
                      p.includes(c.name.toLowerCase()))
                )
              )
              .filter(Boolean) as CatalogItem[];
          }

          if (includedServices.length > 0) {
            // Keep billed value same as service actual value
            packageServices = includedServices.map((svc) => ({
              service_id: svc.id,
              service_name: svc.name,
              price: svc.price, // Billed value same as service actual value
              regular_price: svc.price,
              duration_mins: svc.duration_mins || 30,
              primary_staff_id: primaryStaffId,
              primary_split_ratio: 100,
              secondary_split_ratio: 0,
            }));

            const sumOfServices = includedServices.reduce((sum, s) => sum + s.price, 0);
            const packagePrice = item.price;

            if (packagePrice < sumOfServices) {
              // If package price is less than sum of service values, show difference on discount
              unitPrice = sumOfServices;
              discount = sumOfServices - packagePrice;
              totalPrice = packagePrice;
            } else {
              // If total value equal to sum of services actual value
              unitPrice = sumOfServices > 0 ? sumOfServices : packagePrice;
              discount = 0;
              totalPrice = unitPrice;
            }
          }
        }

        const newItem: InvoiceItem = {
          id: `draft-item-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          item_id: item.id,
          item_name: item.name,
          item_type: item.type,
          quantity: 1,
          unit_price: unitPrice,
          discount: discount,
          total_price: totalPrice,
          package_service_ids: item.package_service_ids,
          package_regular_price: item.package_regular_price || unitPrice,
          package_services: packageServices,
          primary_staff_id: primaryStaffId,
          primary_split_ratio: 100,
          secondary_split_ratio: 0,
        };
        return [newItem, ...prev];
      }
    });
  };

  const updateDraftItem = (itemId: string, updates: Partial<InvoiceItem>) => {
    setDraftItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          const safeUpdates =
            isSalonMembershipItem(item) && updates.quantity !== undefined
              ? { ...updates, quantity: 1 }
              : updates;
          const merged = { ...item, ...safeUpdates };
          merged.total_price = calculateItemTotal(
            merged.unit_price,
            merged.quantity,
            merged.discount
          );

          // If staff_splits exist and were not explicitly provided in this update, keep their split amounts in sync with net total_price
          if (merged.staff_splits && merged.staff_splits.length > 0 && !updates.staff_splits) {
            const totalSplit = merged.staff_splits.reduce((s, x) => s + (Number(x.amount) || 0), 0);
            merged.staff_splits = merged.staff_splits.map((sp) => {
              const ratio =
                sp.ratio !== undefined && !isNaN(sp.ratio)
                  ? sp.ratio
                  : totalSplit > 0
                  ? (Number(sp.amount) / totalSplit) * 100
                  : 100;
              return {
                ...sp,
                ratio,
                amount: Math.round((merged.total_price * ratio) / 100),
              };
            });
          }

          return merged;
        }
        return item;
      })
    );
  };

  const removeDraftItem = (itemId: string) => {
    setDraftItems((prev) => prev.filter((i) => i.id !== itemId));
  };

  const clearDraft = () => {
    setDraftCustomer(null);
    setDraftItems([]);
    setDraftDiscountType("flat");
    setDraftDiscountValue(0);
    setDraftNotes("");
    setUtilizeLoyaltyPoints(false);
    setRequestedLoyaltyPoints(null);
  };

  const resetDemoData = () => {
    Storage.resetDemo();
    loadAllData();
    clearDraft();
  };

  const isInvoicePendingSync = useCallback((invoiceId: string) => {
    return Storage.isInvoicePendingSync(invoiceId);
  }, []);

  return (
    <AppContext.Provider
      value={{
        users,
        currentUser,
        loginWithPin,
        loginWithEmailAndPin,
        loginAs,
        logout,
        saveUser,
        deleteUser,
        isAuthModalOpen,
        setIsAuthModalOpen,
        settings,
        updateSettings,
        staff,
        addStaff,
        updateStaff,
        deleteStaff,
        toggleStaffStatus,
        setStaffDailyStatus,
        attendance,
        markStaffAttendance,
        categories,
        addCategory,
        saveCategory,
        deleteCategory,
        catalog,
        addCatalogItem,
        saveCatalogItem,
        deleteCatalogItem,
        customers,
        saveCustomer,
        saveCustomerDirect,
        deleteCustomer,
        invoices,
        createInvoice,
        updateInvoice,
        voidInvoice,
        deleteInvoice,
        editingInvoice,
        setEditingInvoice,
        isOnline,
        pendingSyncCount,
        syncPendingInvoices,
        isInvoicePendingSync,
        expenses,
        addExpense,
        deleteExpense,
        activeTab,
        setActiveTab,
        draftCustomer,
        setDraftCustomer,
        draftItems,
        addDraftItem,
        updateDraftItem,
        removeDraftItem,
        clearDraft,
        draftDiscountType,
        setDraftDiscountType,
        draftDiscountValue,
        setDraftDiscountValue,
        draftNotes,
        setDraftNotes,
        utilizeLoyaltyPoints,
        setUtilizeLoyaltyPoints,
        requestedLoyaltyPoints,
        setRequestedLoyaltyPoints,
        printInvoice,
        setPrintInvoice,
        whatsAppInvoice,
        setWhatsAppInvoice,
        isSpinWheelOpen,
        setIsSpinWheelOpen,
        wheelInventory,
        saveWheelInventoryItem: async (item: WheelInventoryItem) => {
          const updated = await SupabaseSync.saveWheelInventoryItem(item);
          setWheelInventory(updated);
        },
        deleteWheelInventoryItem: async (itemId: string) => {
          const updated = await SupabaseSync.deleteWheelInventoryItem(itemId);
          setWheelInventory(updated);
        },
        resetWheelInventory: async () => {
          const updated = await SupabaseSync.saveAllWheelInventory(DEFAULT_WHEEL_INVENTORY);
          setWheelInventory(updated);
        },
        decrementWheelItemQuantity: async (itemId: string) => {
          const updated = await SupabaseSync.decrementWheelInventoryQuantity(itemId);
          if (updated) {
            setWheelInventory(Storage.getWheelInventory());
          }
          return updated;
        },
        checkPhoneHasClaimed: (phone: string) => SupabaseSync.checkPhoneHasClaimed(phone),
        validateOfferToken: (token: string) => SupabaseSync.validateOfferToken(token),
        recordSpinLog: (logData) => SupabaseSync.recordSpinLog(logData),
        verifyOfferById: (offerId: string) => SupabaseSync.verifyOfferById(offerId),
        deleteClaimRecord: (id: string, offerCode?: string, phone?: string) =>
          SupabaseSync.deleteSpinLog(offerCode || id, phone),
        clearAllClaimRecords: () => SupabaseSync.clearAllSpinLogs(),
        resetDemoData,
        refreshData: loadAllData,
        fetchHistoricalInvoices: SupabaseSync.fetchHistoricalInvoices.bind(SupabaseSync),
        fetchInvoiceById: SupabaseSync.fetchInvoiceById.bind(SupabaseSync),
        fetchDailySalesSummary: SupabaseSync.fetchDailySalesSummary.bind(SupabaseSync),
        loadInvoicesForDateRange,
        fetchAnalyticsData: SupabaseSync.fetchAnalyticsData.bind(SupabaseSync),
        quarterWindowStartIso,
        syncIncremental,
        membershipSettings,
        membershipRules,
        memberships,
        loyaltySettings,
        customerLoyalty,
        loyaltyTransactions,
        whatsappReminderLogs,
        refreshLoyalty,
        updateLoyaltySettings: async (next: LoyaltySettings) => {
          setLoyaltySettings(next);
          Storage.saveLoyaltySettings(next);
          try {
            const res = await fetch("/api/loyalty", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "save_settings", settings: next }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && data?.settings) {
              setLoyaltySettings(data.settings);
              Storage.saveLoyaltySettings(data.settings);
              return data.settings;
            }
          } catch {}
          return next;
        },
        recordInvoiceLoyalty,
        sendLoyaltyWhatsApp: async (payload: Record<string, any>) => {
          try {
            const res = await fetch("/api/loyalty/whatsapp", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            const data = await res.json().catch(() => null);
            if (data) applyLoyaltyPayload(data);
            return {
              success: Boolean(res.ok && data?.success),
              error: data?.error,
              messageId: data?.messageId,
            };
          } catch (err: any) {
            return { success: false, error: err?.message || "Network error" };
          }
        },
        refreshMemberships: async () => {
          try {
            const res = await fetch(`/api/memberships?_t=${Date.now()}`, {
              cache: "no-store",
              headers: { "Cache-Control": "no-cache" },
            });
            if (res.ok) {
              const data = await res.json();
              if (data?.success) {
                if (data.settings) {
                  setMembershipSettings(data.settings);
                  Storage.saveMembershipSettings(data.settings);
                }
                if (Array.isArray(data.rules)) {
                  setMembershipRules(data.rules);
                  Storage.saveMembershipRules(data.rules);
                }
                if (Array.isArray(data.memberships)) {
                  setMemberships(data.memberships);
                  Storage.saveMemberships(data.memberships);
                }
              }
            }
          } catch {}
        },
        updateMembershipSettings: async (next: MembershipSettings) => {
          setMembershipSettings(next);
          Storage.saveMembershipSettings(next);
          try {
            const res = await fetch("/api/memberships", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "save_settings", settings: next }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && data?.settings) {
              setMembershipSettings(data.settings);
              Storage.saveMembershipSettings(data.settings);
              return data.settings;
            }
          } catch {}
          return next;
        },
        saveMembershipRule: async (rule: Partial<MembershipServiceRule> & { service_id: string }) => {
          const optimistic: MembershipServiceRule = {
            id: rule.id || `rule-${rule.service_id}`,
            service_id: rule.service_id,
            rule_type: rule.rule_type || "percentage_off",
            rule_value: Math.max(0, Number(rule.rule_value) || 0),
            is_active: rule.is_active !== undefined ? Boolean(rule.is_active) : true,
            updated_at: new Date().toISOString(),
          };
          const nextLocal = [...membershipRules];
          const idx = nextLocal.findIndex((r) => r.service_id === optimistic.service_id);
          if (idx >= 0) nextLocal[idx] = { ...nextLocal[idx], ...optimistic };
          else nextLocal.push(optimistic);
          setMembershipRules(nextLocal);
          Storage.saveMembershipRules(nextLocal);
          try {
            const res = await fetch("/api/memberships", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "upsert_rule", rule: optimistic }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && Array.isArray(data?.rules)) {
              setMembershipRules(data.rules);
              Storage.saveMembershipRules(data.rules);
              return data.rules;
            }
          } catch {}
          return nextLocal;
        },
        deleteMembershipRule: async (serviceIdOrRuleId: string) => {
          const nextLocal = membershipRules.filter(
            (r) => r.service_id !== serviceIdOrRuleId && r.id !== serviceIdOrRuleId
          );
          setMembershipRules(nextLocal);
          Storage.saveMembershipRules(nextLocal);
          try {
            const res = await fetch("/api/memberships", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "delete_rule", service_id: serviceIdOrRuleId, id: serviceIdOrRuleId }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && Array.isArray(data?.rules)) {
              setMembershipRules(data.rules);
              Storage.saveMembershipRules(data.rules);
              return data.rules;
            }
          } catch {}
          return nextLocal;
        },
        allotMembership: async (payload) => {
          const duplicate = findDuplicateMembership(
            { id: payload.id, customer_id: payload.customer_id, phone: payload.phone },
            memberships,
            customers
          );
          if (duplicate) {
            throw new Error(
              `Only one Salon Membership is allowed per customer/number (Existing Card: ${duplicate.member_card_id}). Use Renew to extend it.`
            );
          }

          const fallbackCardId = payload.member_card_id || generateNextMemberCardId(memberships);
          const localRecord: MembershipRecord = {
            id: payload.id || crypto.randomUUID(),
            member_card_id: fallbackCardId,
            customer_id: payload.customer_id,
            start_date: payload.start_date,
            expiry_date: payload.expiry_date,
            fee_paid: payload.fee_paid,
            created_at: new Date().toISOString(),
          };
          let clientRejectedError: Error | null = null;
          try {
            const res = await fetch("/api/memberships", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "allot_membership", membership: payload }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && data?.membership) {
              const updatedList = Array.isArray(data.memberships)
                ? data.memberships
                : [data.membership, ...memberships.filter((m) => m.id !== data.membership.id)];
              setMemberships(updatedList);
              Storage.saveMemberships(updatedList);
              return data.membership;
            }
            if (res.status >= 400 && res.status < 500) {
              clientRejectedError = new Error(
                data?.error || "Only one Salon Membership is allowed per customer/number."
              );
            }
          } catch {}

          if (clientRejectedError) {
            throw clientRejectedError;
          }

          const updatedList = [
            localRecord,
            ...memberships.filter((m) => m.id !== localRecord.id),
          ];
          setMemberships(updatedList);
          Storage.saveMemberships(updatedList);
          return localRecord;
        },
        deleteMembership: async (membershipId: string) => {
          const nextLocal = memberships.filter((m) => m.id !== membershipId);
          setMemberships(nextLocal);
          Storage.saveMemberships(nextLocal);
          try {
            const res = await fetch("/api/memberships", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "delete_membership", id: membershipId }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && Array.isArray(data?.memberships)) {
              setMemberships(data.memberships);
              Storage.saveMemberships(data.memberships);
            }
          } catch {}
        },
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
}
