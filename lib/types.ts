export const BILLING_CYCLES = ["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"] as const;
export const REMINDER_LEAD_TIMES = ["NONE", "DAY_1", "DAY_3", "WEEK_1"] as const;
export const REMINDER_STATUSES = ["PENDING", "SENT", "VIEWED", "DISMISSED"] as const;
export const REPORTING_PERIODS = ["MONTH", "YEAR"] as const;

export type BillingCycle = (typeof BILLING_CYCLES)[number];
export type ReminderLeadTime = (typeof REMINDER_LEAD_TIMES)[number];
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];
export type ReportingPeriod = (typeof REPORTING_PERIODS)[number];

export interface CategorySeed {
  slug: string;
  name: string;
  color: string;
  icon: string;
}

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  color: string;
  icon: string;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface SubscriptionRecord {
  id: string;
  serviceName: string;
  planName: string | null;
  amount: number;
  currencyCode: string;
  billingCycle: BillingCycle;
  firstBilledOn: Date;
  categoryId: string;
  category: CategoryRecord;
  reminderLeadTime: ReminderLeadTime;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AppSettingsRecord {
  id: string;
  reportingCurrency: string;
  locale: string;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExchangeRateRecord {
  id: string;
  effectiveDate: Date;
  baseCurrency: string;
  quoteCurrency: string;
  rate: number;
  createdAt: Date;
}

export interface ReminderEventRecord {
  id: string;
  subscriptionId: string;
  dueDate: Date;
  notifyAt: Date;
  leadTime: ReminderLeadTime;
  status: ReminderStatus;
  sentAt: Date | null;
  viewedAt: Date | null;
  dismissedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  subscription?: Pick<
    SubscriptionRecord,
    "id" | "serviceName" | "planName" | "amount" | "currencyCode" | "billingCycle"
  > & {
    category: CategoryRecord;
  };
}

export interface AppContext {
  databaseReady: boolean;
  databaseError: string | null;
  settings: AppSettingsRecord;
  categories: CategoryRecord[];
  subscriptions: SubscriptionRecord[];
  exchangeRates: ExchangeRateRecord[];
  reminders: ReminderEventRecord[];
}

export interface SubscriptionMutationInput {
  serviceName: string;
  planName: string | null;
  amount: number;
  currencyCode: string;
  billingCycle: BillingCycle;
  firstBilledOn: Date;
  categoryId: string;
  reminderLeadTime: ReminderLeadTime;
  isActive: boolean;
}

export interface SettingsMutationInput {
  reportingCurrency: string;
  locale: string;
  timezone: string;
}

export interface CategoryMutationInput {
  name: string;
  color?: string;
  icon?: string;
}
