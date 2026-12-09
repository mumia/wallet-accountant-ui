// The mock API's data: who the signed-in identity is and what it owns. Tests
// keep it in memory; mock mode keeps it in sessionStorage, so a reload in the
// tab keeps a redeemed Invitation and a new Household.
import type { components } from "../api/schema.gen";
import type { ForeignFlow, Plan } from "./budgets";
import { todayUtc, type ScheduledRecord } from "./scheduled";
import { withHomeScheduled } from "./scheduled-fixtures";

type Household = components["schemas"]["Household"];
type Admission = components["schemas"]["Admission"];
type Realm = components["schemas"]["Realm"];
type Account = components["schemas"]["Account"];
type Connection = components["schemas"]["Connection"];
type Category = components["schemas"]["Category"];
type AccountTransaction = components["schemas"]["AccountTransaction"];
type StatementImport = components["schemas"]["StatementImport"];
type CsvMapping = components["schemas"]["CsvMapping"];

type ImportedTransaction = components["schemas"]["ImportedTransaction"];
type Notification = components["schemas"]["Notification"];
type Member = components["schemas"]["Member"];
type Rule = components["schemas"]["Rule"];
type RuleApplication = components["schemas"]["RuleApplication"];
type RuleApplicationItem = components["schemas"]["RuleApplicationItem"];

/** A Rule application as the mock keeps it: with its items, in the order recorded. */
export type RuleApplicationRecord = RuleApplication & { items: RuleApplicationItem[] };

/**
 * A row a Statement import brought in. A Suspected duplicate names the earlier
 * row it resembles by ID; the API shows that row as it is now.
 */
/** A stored row: stored per Account, so its `account_id` is added when it is shown. */
export type ImportedRow = Omit<ImportedTransaction, "resembles" | "account_id"> & {
  resembles_id?: string;
};

/**
 * A stored Transaction: as the Account's Transactions list it, plus its Other
 * party, which only the full Transaction (a change, a reversal, a Transfer
 * suggestion's legs) answers with.
 */
export type StoredTransaction = AccountTransaction & { party?: string };

export interface MonthClose {
  statement_balance: components["schemas"]["Money"];
  closed_at: string;
  /** The day a cash month's Cash count was taken. */
  counted_on?: string;
}

/** The seeded User's display name; the token's name is "Sam Example" (`src/mocks/browser.ts`). */
export const mockDisplayName = "Sam";

/** The mock User's User ID, as `GET /me` gives it. */
export const mockUserId = "0190f5f2-7c00-7000-8000-0000000000aa";

/**
 * A member of a Household as the mock keeps it. The mock User's own entry
 * carries no name: `GET …/members` gives them their display name as it is now.
 */
export type MemberRecord = Member;

/**
 * A Realm the mock User is admitted to, as the mock keeps it (realms spec,
 * "Testing Decisions: Mocks"). The data under its Households stays in
 * `MockState`'s maps, keyed by IDs, which are unique across Realms.
 */
export interface RealmRecord {
  id: string;
  name: string;
  /** Whether the mock User is an Operator of the Realm. */
  isOperator: boolean;
  /** The other Users admitted to the Realm, oldest first; the mock User's own is implied. */
  admissions?: Admission[];
  /** The Realm's Notifications, newest first; `read` is the mock User's. */
  realmNotifications?: Notification[];
  /** The mock User's Households in the Realm, in the order they joined or created them. */
  households: Household[];
}

export interface MockState {
  /**
   * The Realms the mock User is admitted to, in Admission order. With none
   * they are Unregistered: `registration-required`.
   */
  realms: RealmRecord[];
  /** The User's Display name, once they have one (`POST /registrations` gives it). */
  displayName?: string;
  /** The fixed codes (`fixedInvitationCodes`) already redeemed: each works once. */
  redeemedCodes?: string[];
  /** Each Household's Accounts, by Household ID, in the order they were added. */
  accounts: Record<string, Account[]>;
  /** Each Account's Connections, by Account ID. */
  connections: Record<string, Connection[]>;
  /** Each Household's Categories, by Household ID, flat with `parent_id`. */
  categories: Record<string, Category[]>;
  /** Each Account's Transactions, by Account ID, in Booking date order. */
  transactions: Record<string, StoredTransaction[]>;
  /** Each Connection's Statement imports, by Connection ID, in the order recorded. */
  statementImports?: Record<string, StatementImport[]>;
  /** The fingerprint of each Statement import's file, by Statement import ID. */
  statementFiles?: Record<string, string>;
  /** Each Account's Imported transactions, by Account ID. */
  importedRows?: Record<string, ImportedRow[]>;
  /**
   * Each Household's members, by Household ID, oldest first. A Household
   * missing here has `seededMembers`.
   */
  members?: Record<string, MemberRecord[]>;
  /** Each Household's Invitations, by Household ID, in the order issued, open or not. */
  invitations?: Record<string, InvitationRecord[]>;
  /**
   * Each Realm's Invitations, by Realm ID, in the order issued, open or not
   * (src/mocks/realm-invitation-handlers.ts). Kept out of `realms`, as the
   * Households' are, so a code still works after the User's Admission goes.
   */
  realmInvitations?: Record<string, InvitationRecord[]>;
  /** Each Household's Notifications, by Household ID, newest first; `read` is the mock User's. */
  notifications?: Record<string, Notification[]>;
  /** Each Household's live Rules, by Household ID, in the order created; deleted ones are gone. */
  rules?: Record<string, Rule[]>;
  /** Each Household's Rule applications, by Household ID, in the order recorded. */
  ruleApplications?: Record<string, RuleApplicationRecord[]>;
  /** Each Household's Budgets, by Household ID, then by Category ID; an empty plan is none. */
  budgets?: Record<string, Record<string, Plan>>;
  /**
   * Each Household's money in other currencies than its Base currency, by
   * month, which the Budget views report as `not_converted` (src/mocks/budgets.ts).
   */
  foreignActuals?: Record<string, ForeignFlow[]>;
  /**
   * Each Household's live Scheduled transactions, by Household ID, in the
   * order created (src/mocks/scheduled.ts); a deleted one is gone.
   */
  scheduled?: Record<string, ScheduledRecord[]>;
  /** Each Account's Month closes, by Account ID, then by month (`2026-03`). */
  monthCloses?: Record<string, Record<string, MonthClose>>;
  /**
   * The Transaction each recorded cash Transaction's Idempotency-Key recorded,
   * by key, so a replay answers with it again.
   */
  cashRecords?: Record<string, { accountId: string; transactionId: string }>;
  /**
   * Who confirmed each Match `matchTransferLegs` recorded, and when, by Match
   * ID. A Match recorded another way (Accept, a cash ↔ cash leg) isn't here:
   * the mock User confirmed it at an arbitrary fixed moment.
   */
  matches?: Record<string, { confirmed_by: string; confirmed_at: string }>;
  /**
   * The next `remaining` requests whose path ends with `pathEnd` (and that use
   * `method`, when given) fail with a 503.
   */
  failures?: { method?: string; pathEnd: string; remaining: number };
  /**
   * A member removes the mock User from `householdId` once `remaining` more
   * reads of that Household (`GET /households/{id}`) have succeeded.
   */
  removal?: { householdId: string; remaining: number };
  /**
   * The other members of a Household leave just before the next
   * `DELETE …/members/{user_id}` in it, as if from another browser: removing
   * one of them gets 404 and leaving gets 409 `last-member`.
   */
  othersLeave?: boolean;
  /**
   * An Operator demotes the mock User, from another browser, just before
   * their next Operator-only call (`?mock-demote-me`): that call answers 403
   * `operator-required`, and the Realm it names lists them as no Operator.
   */
  demotion?: boolean;
  /**
   * Transactions are listed without `match_inseparable`, as a backend before
   * v0.17.0 lists them: an old row offers Unmatch on a Match that can't be
   * removed, which then gets 409 `match-inseparable`.
   */
  oldRows?: boolean;
}

/** The Realm of every seeded scenario, which holds Home, Cabin and Beach house. */
export const seededRealm = { id: "0190f5f2-7c00-7000-8000-000000000a01", name: "The Examples" };

/** A second Realm, with "Flat": `multi-realm` is admitted to it, and `REALM-2026` admits to it. */
export const neighbourRealm = {
  id: "0190f5f2-7c00-7000-8000-000000000a02",
  name: "The Neighbours",
};

/** The Realm `BOOTSTRAP-2026` founds, unnamed until then. */
export const bootstrapRealmId = "0190f5f2-7c00-7000-8000-000000000a03";

export const seededHousehold: Household = {
  household_id: "0190f5f2-7c00-7000-8000-000000000001",
  name: "Home",
  base_currency: "EUR",
};

/** A Household the mock User isn't a member of, which they can join with a code. */
export const invitingHousehold: Household = {
  household_id: "0190f5f2-7c00-7000-8000-000000000003",
  name: "Beach house",
  base_currency: "EUR",
};

/** The Household in `neighbourRealm`. */
export const neighbourHousehold: Household = {
  household_id: "0190f5f2-7c00-7000-8000-000000000004",
  name: "Flat",
  base_currency: "EUR",
};

/** What a fixed Invitation code redeems: its kind, its Realm and, for a Household's, the Household. */
export type FixedInvitation =
  | { kind: "BOOTSTRAP" | "RECOVERY" | "REALM"; realmId: string }
  | { kind: "HOUSEHOLD"; realmId: string; household: Household };

/**
 * The fixed Invitation codes, one of each kind (realms spec, "Testing
 * Decisions: Mocks"), and two more to a Household: "Beach house", which the
 * mock User can join, and "Home", which they already belong to in the
 * `household` scenario (409, the code stays unused). Each works once. Any
 * other code is invalid, unless a member or an Operator issued it.
 */
export const fixedInvitationCodes = {
  "BOOTSTRAP-2026": { kind: "BOOTSTRAP", realmId: bootstrapRealmId },
  "RECOVERY-2026": { kind: "RECOVERY", realmId: seededRealm.id },
  "REALM-2026": { kind: "REALM", realmId: neighbourRealm.id },
  "WELCOME-2026": { kind: "HOUSEHOLD", realmId: seededRealm.id, household: invitingHousehold },
  "JOIN-BEACH-2026": { kind: "HOUSEHOLD", realmId: seededRealm.id, household: invitingHousehold },
  "JOIN-HOME-2026": { kind: "HOUSEHOLD", realmId: seededRealm.id, household: seededHousehold },
} satisfies Record<string, FixedInvitation>;

/** The Realm each known Household belongs to, for the Invitations members issue to it. */
export function knownRealmOf(state: MockState, householdId: string): string | undefined {
  const mine = state.realms.find(({ households }) =>
    households.some(({ household_id }) => household_id === householdId),
  );
  if (mine !== undefined) {
    return mine.id;
  }
  return householdId === neighbourHousehold.household_id
    ? neighbourRealm.id
    : [seededHousehold, secondHousehold, invitingHousehold].some(
          ({ household_id }) => household_id === householdId,
        )
      ? seededRealm.id
      : undefined;
}

/** The name a Realm has, whether or not the mock User is admitted to it. */
export function knownRealmName(state: MockState, realmId: string): string {
  return (
    state.realms.find(({ id }) => id === realmId)?.name ??
    [seededRealm, neighbourRealm].find(({ id }) => id === realmId)?.name ??
    ""
  );
}

/** Whether the mock User is admitted to any Realm: if not, they are Unregistered. */
export const isRegistered = (state: MockState): boolean => state.realms.length > 0;

/** A Realm the mock User is admitted to. */
export function realmOf(state: MockState, realmId: string): RealmRecord | undefined {
  return state.realms.find(({ id }) => id === realmId);
}

/** A Realm as the API gives it to the mock User. */
export const realmOut = ({ id, name, isOperator }: RealmRecord): Realm => ({
  id,
  name,
  is_operator: isOperator,
});

/** Every Household of the mock User, in every Realm. */
export const allHouseholds = (state: MockState): Household[] =>
  state.realms.flatMap(({ households }) => households);

/** A Household of the mock User, in whichever Realm. */
export function findHousehold(state: MockState, householdId: string): Household | undefined {
  return allHouseholds(state).find(({ household_id }) => household_id === householdId);
}

/** Whether the mock User is a member of `householdId`. */
export const isHouseholdMember = (state: MockState, householdId: string): boolean =>
  findHousehold(state, householdId) !== undefined;

/** `state` with `realmId`'s record changed by `change`. */
export function withRealm(
  state: MockState,
  realmId: string,
  change: (realm: RealmRecord) => RealmRecord,
): MockState {
  return {
    ...state,
    realms: state.realms.map((realm) => (realm.id === realmId ? change(realm) : realm)),
  };
}

/**
 * `state` with the mock User's Admission to `realmId` revoked, as if by an
 * Operator in another browser (`?mock-revoke-me`, src/mocks/browser.ts): the
 * Realm and its Households are no longer theirs; with no Realm left they are
 * Unregistered.
 */
export function withoutAdmission(state: MockState, realmId: string): MockState {
  return { ...state, realms: state.realms.filter(({ id }) => id !== realmId) };
}

/**
 * `state` with an Operator about to demote the mock User from another browser
 * (`?mock-demote-me`, src/mocks/browser.ts): it happens at their next
 * Operator-only call (`asOperator` in src/mocks/realm-handlers.ts).
 */
export function withDemotion(state: MockState): MockState {
  return { ...state, demotion: true };
}

/** `state` with the mock User no longer a member of `householdId`, in whichever Realm. */
export function withoutHousehold(state: MockState, householdId: string): MockState {
  return {
    ...state,
    realms: state.realms.map((realm) => ({
      ...realm,
      households: realm.households.filter(({ household_id }) => household_id !== householdId),
    })),
  };
}

/** The mock User's first Household, in their first Realm that has one. */
export const firstHousehold = (state: MockState): Household | undefined => allHouseholds(state)[0];

/** The member who issued the Beach house codes, and its only member. */
const beachHouseMember: MemberRecord = {
  user_id: "0190f5f2-7c00-7000-8000-0000000000b0",
  display_name: "Rui",
  joined_at: "2026-05-02T16:20:00Z",
};

/**
 * A Household's members before anyone joins or leaves: the mock User, who
 * created Home, Cabin and Flat, or Rui for Beach house. Anything else has none.
 */
export function seededMembers(householdId: string): MemberRecord[] {
  switch (householdId) {
    case "0190f5f2-7c00-7000-8000-000000000001":
      return [{ user_id: mockUserId, joined_at: "2026-01-01T09:00:00Z" }];
    case "0190f5f2-7c00-7000-8000-000000000002":
      return [{ user_id: mockUserId, joined_at: "2026-06-12T19:45:00Z" }];
    case "0190f5f2-7c00-7000-8000-000000000003":
      return [beachHouseMember];
    case "0190f5f2-7c00-7000-8000-000000000004":
      return [{ user_id: mockUserId, joined_at: "2026-07-01T10:00:00Z" }];
    default:
      return [];
  }
}

/** A Household's members as the mock keeps them now. */
export function householdMembers(state: MockState, householdId: string): MemberRecord[] {
  return state.members?.[householdId] ?? seededMembers(householdId);
}

/**
 * `state` with one more member in the User's first Household, who joined in
 * March 2026: named `displayName`, or with no name when it is empty
 * (`?mock-member=`, `src/mocks/browser.ts`).
 */
export function withMember(state: MockState, displayName: string): MockState {
  const household = firstHousehold(state);
  if (household === undefined) {
    return state;
  }
  const members = householdMembers(state, household.household_id);
  const member: MemberRecord = {
    user_id: `0190f5f2-7c00-7000-8000-0000000000${(0xb1 + members.length).toString(16)}`,
    joined_at: `2026-03-${String(10 + members.length).padStart(2, "0")}T18:30:00Z`,
    ...(displayName === "" ? {} : { display_name: displayName }),
  };
  return {
    ...state,
    members: { ...state.members, [household.household_id]: [...members, member] },
  };
}

/**
 * An Invitation as the mock keeps it: with its code, which only the response
 * that issued it carries, and the Idempotency-Key that issued it, so a replay
 * gets the same code. A redeemed or revoked one is no longer open.
 */
export interface InvitationRecord {
  invitation_id: string;
  code: string;
  /** The User ID of the member who issued it. */
  issued_by: string;
  issued_at: string;
  expires_at: string;
  idempotency_key?: string;
  closed?: "redeemed" | "revoked";
}

/** How long an Invitation's code works: 24 hours. */
export const invitationLifetimeMs = 24 * 60 * 60 * 1000;

/** A random code, like the backend's: 32 bytes as base64url. */
export function randomInvitationCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** A Household's Invitations as the mock keeps them now, open or not. */
export function householdInvitations(state: MockState, householdId: string): InvitationRecord[] {
  return state.invitations?.[householdId] ?? [];
}

/** Whether `invitation` can still be redeemed or revoked at `now`. */
export function isOpen(invitation: InvitationRecord, now: Date = new Date()): boolean {
  return invitation.closed === undefined && new Date(invitation.expires_at) > now;
}

/**
 * `state` with an open Invitation to the User's first Household, issued an
 * hour ago by the member named `issuer`, by the first other member with no
 * name when it is empty, or by the mock User when it is "me"
 * (`?mock-invitation=`, `src/mocks/browser.ts`). An unknown name adds none.
 */
export function withInvitation(state: MockState, issuer: string): MockState {
  const household = firstHousehold(state);
  if (household === undefined) {
    return state;
  }
  const members = householdMembers(state, household.household_id);
  const issuedBy =
    issuer === "me"
      ? mockUserId
      : members.find(({ user_id, display_name }) =>
          issuer === ""
            ? user_id !== mockUserId && display_name === undefined
            : display_name === issuer,
        )?.user_id;
  if (issuedBy === undefined) {
    return state;
  }
  const issuedAt = new Date(Date.now() - 60 * 60 * 1000);
  const invitation: InvitationRecord = {
    invitation_id: crypto.randomUUID(),
    code: randomInvitationCode(),
    issued_by: issuedBy,
    issued_at: issuedAt.toISOString(),
    expires_at: new Date(issuedAt.getTime() + invitationLifetimeMs).toISOString(),
  };
  return {
    ...state,
    invitations: {
      ...state.invitations,
      [household.household_id]: [
        ...householdInvitations(state, household.household_id),
        invitation,
      ],
    },
  };
}

/** A second Household, with no Accounts yet. */
export const secondHousehold: Household = {
  household_id: "0190f5f2-7c00-7000-8000-000000000002",
  name: "Cabin",
  base_currency: "USD",
};

export const seededAccounts: Account[] = [
  {
    account_id: "0190f5f2-7c00-7000-8000-000000000101",
    name: "Main",
    kind: "BANK_ACCOUNT",
    currency: "EUR",
    start_date: "2026-01-01",
    awaiting_first_statement_import: false,
    balance: { amount: "1234.50", currency: "EUR" },
    open_month: "2026-11",
    pending: 0,
    suspected_duplicates: 0,
  },
  {
    account_id: "0190f5f2-7c00-7000-8000-000000000102",
    name: "Credit card",
    kind: "CREDIT_CARD",
    currency: "EUR",
    start_date: "2026-11-01",
    awaiting_first_statement_import: true,
    open_month: "2026-11",
    pending: 0,
    suspected_duplicates: 0,
  },
  {
    account_id: "0190f5f2-7c00-7000-8000-000000000103",
    name: "Savings",
    kind: "BANK_ACCOUNT",
    currency: "EUR",
    start_date: "2026-08-01",
    awaiting_first_statement_import: false,
    balance: { amount: "1802.10", currency: "EUR" },
    open_month: "2026-10",
    pending: 0,
    suspected_duplicates: 0,
  },
];

let nextId = 0x300;
const id = () => `0190f5f2-7c00-7000-8000-${(nextId++).toString(16).padStart(12, "0")}`;

/** The Internal Categories every Household is created with. */
export function internalCategories(): Category[] {
  return ["Account transfer", "Household transfer", "Opening balance", "Uncategorised"].map(
    (name) => ({
      category_id: id(),
      name,
      kind: "INTERNAL",
    }),
  );
}

function homeCategories(): Category[] {
  const food = id();
  const housing = id();
  return [
    ...internalCategories(),
    { category_id: food, name: "Food", kind: "EXPENSE" },
    { category_id: id(), name: "Groceries", kind: "EXPENSE", parent_id: food },
    { category_id: id(), name: "Eating out", kind: "EXPENSE", parent_id: food },
    { category_id: housing, name: "Housing", kind: "EXPENSE" },
    { category_id: id(), name: "Rent", kind: "EXPENSE", parent_id: housing },
    { category_id: id(), name: "Transport", kind: "EXPENSE" },
    { category_id: id(), name: "Salary", kind: "INCOME" },
    // A fixed ID, so the IDs id() gives after it stay as they were.
    { category_id: carInsuranceId, name: "Car insurance", kind: "EXPENSE" },
  ];
}

/** Car insurance: a root with a yearly Budget and no Transactions yet. */
const carInsuranceId = "0190f5f2-7c00-7000-8000-000000000e01";

/**
 * Home's Budgets, naming `categories`' IDs: Salary 3,200.00 a month; Food
 * 1,000.00 a month from January 2026, 1,100.00 from April, and 1,500.00 for
 * December; Car insurance 1,200.00 a year. Housing and Transport have
 * Transactions and no Budget.
 */
function homeBudgets(categories: Category[]): Record<string, Plan> {
  const categoryId = (name: string) => {
    const found = categories.find((category) => category.name === name);
    if (found === undefined) {
      throw new Error(`No Category ${name}`);
    }
    return found.category_id;
  };
  return {
    [categoryId("Salary")]: {
      changes: [{ from_month: "2026-01", period: "MONTHLY", amount: "3200.00" }],
      overrides: [],
    },
    [categoryId("Food")]: {
      changes: [
        { from_month: "2026-01", period: "MONTHLY", amount: "1000.00" },
        { from_month: "2026-04", period: "MONTHLY", amount: "1100.00" },
      ],
      overrides: [{ month: "2026-12", amount: "1500.00" }],
    },
    [categoryId("Car insurance")]: {
      changes: [{ from_month: "2026-01", period: "YEARLY", amount: "1200.00" }],
      overrides: [],
    },
  };
}

/** Home's money in USD, which the Budget views leave out: November's 19.99 out. */
const homeForeignActuals: ForeignFlow[] = [
  { month: "2026-11", currency: "USD", money_in: "0.00", money_out: "19.99" },
];

const descriptions = [
  ["Albert Heijn", "Groceries"],
  ["Jumbo", "Groceries"],
  ["Café de Jaren", "Eating out"],
  ["NS Reizigers", "Transport"],
  ["Shell", "Transport"],
  ["Bol.com", "Uncategorised"],
  ["Tikkie from Sam", "Uncategorised"],
] as const;

const mainAccountId = "0190f5f2-7c00-7000-8000-000000000101";

/**
 * Main's Transactions: its Opening balance on 2026-01-01, then about two dozen
 * a month to November (more than one page of all months), with rent and salary
 * each month, and one reversed pair in October. Only November, the open month,
 * has Uncategorised rows (Bol.com and Tikkie): a closed month can't. The
 * Transactions of Main's Accepted Imported transactions are among them: five
 * of October's (`mainHistory`) and two of 2026-11-14.
 */
function mainTransactions(categories: Category[]): AccountTransaction[] {
  const byName = (name: string) => {
    const found = categories.find((category) => category.name === name);
    if (found === undefined) {
      throw new Error(`No mock Category ${name}`);
    }
    return { category_id: found.category_id, category_name: found.name };
  };
  const row = (
    bookingDate: string,
    description: string,
    amount: string,
    category: string,
    extra: Partial<AccountTransaction> = {},
  ): AccountTransaction => ({
    transaction_id: id(),
    booking_date: bookingDate,
    transaction_date: bookingDate,
    description,
    amount: { amount: amount as AccountTransaction["amount"]["amount"], currency: "EUR" },
    ...byName(category),
    ...extra,
  });
  const rows = [row("2026-01-01", "Opening balance", "2500.00", "Opening balance")];
  for (let month = 1; month <= 11; month += 1) {
    const mm = String(month).padStart(2, "0");
    rows.push(row(`2026-${mm}-01`, "Rent", "-1150.00", "Rent"));
    for (let day = 2; day <= 23; day += 1) {
      const [description, named] =
        descriptions[(month * 3 + day) % descriptions.length] ?? descriptions[0];
      // Closing a month needed every row to have a Category.
      const category =
        month === 11 || named !== "Uncategorised"
          ? named
          : description === "Bol.com"
            ? "Groceries"
            : "Eating out";
      const cents = ((month * 37 + day * 53) % 9000) + 150;
      const dd = String(day).padStart(2, "0");
      rows.push(
        row(`2026-${mm}-${dd}`, description, `-${(cents / 100).toFixed(2)}`, category, {
          // Card payments are booked a day after the purchase.
          ...(day % 4 === 0
            ? { transaction_date: `2026-${mm}-${String(day - 1).padStart(2, "0")}` }
            : {}),
        }),
      );
    }
    rows.push(row(`2026-${mm}-25`, "Salary", "3200.00", "Salary"));
  }
  // A reversal is booked on the original's date, with its description.
  const original = row("2026-10-26", "Coolblue", "-249.00", "Uncategorised");
  const reversal = row("2026-10-26", "Coolblue", "249.00", "Uncategorised", {
    reversal_of_transaction_id: original.transaction_id,
  });
  original.reversed_by_transaction_id = reversal.transaction_id;
  rows.push(original, reversal);
  for (const accepted of [...mainHistory, ...mainImportedRows].filter(
    ({ state }) => state === "ACCEPTED",
  )) {
    rows.push(
      row(
        accepted.booking_date,
        accepted.description,
        accepted.amount.amount,
        mainAcceptedCategories[accepted.description] ?? "Uncategorised",
        {
          transaction_id: acceptedTransactionId(accepted.imported_transaction_id),
          imported_transaction_id: accepted.imported_transaction_id,
        },
      ),
    );
  }
  return rows.sort((a, b) => a.booking_date.localeCompare(b.booking_date));
}

/**
 * The mapping of the mock bank's files: `Date;Description;Amount;Id`, a header
 * row, ISO dates and a signed amount with a decimal point.
 */
export const mockCsvMapping: CsvMapping = {
  encoding: "UTF_8",
  delimiter: ";",
  has_header_row: true,
  skip_leading_lines: 0,
  skip_trailing_lines: 0,
  date_format: "YYYY-MM-DD",
  decimal_separator: ".",
  thousands_separator: "",
  amount_layout: "SIGNED",
  positive_amount_means: "MONEY_IN",
  columns: {
    booking_date: { header: "Date" },
    description: { header: "Description" },
    amount: { header: "Amount" },
    bank_transaction_id: { header: "Id" },
  },
};

/** Credit card has a Connection, with a mapping, but no Statement import yet. */
export const seededConnection: Connection = {
  connection_id: "0190f5f2-7c00-7000-8000-000000000201",
  name: "Card statements",
  account_id: "0190f5f2-7c00-7000-8000-000000000102",
  kind: "STATEMENT_FILE_IMPORT",
  csv_mapping: mockCsvMapping,
  csv_mapping_version: 1,
};

/**
 * Main has two Connections: "ING export", which its Statement imports came
 * through, and "Old export", made through the API without a mapping.
 */
export const mainConnections: Connection[] = [
  {
    connection_id: "0190f5f2-7c00-7000-8000-000000000202",
    name: "ING export",
    account_id: mainAccountId,
    kind: "STATEMENT_FILE_IMPORT",
    csv_mapping: mockCsvMapping,
    csv_mapping_version: 3,
  },
  {
    connection_id: "0190f5f2-7c00-7000-8000-000000000203",
    name: "Old export",
    account_id: mainAccountId,
    kind: "STATEMENT_FILE_IMPORT",
  },
];

/** Main's latest Statement import, through "ING export", which brought `mainImportedRows`. */
export const mainStatementImport: StatementImport = {
  statement_import_id: "0190f5f2-7c00-7000-8000-000000000401",
  connection_id: "0190f5f2-7c00-7000-8000-000000000202",
  account_id: mainAccountId,
  export_balance: { amount: "1234.50", currency: "EUR" },
  rows_imported: 9,
  rows_skipped_as_certain_repeats: 0,
  suspected_duplicates: 1,
  rows_ignored_before_start_date: 0,
  rows_ignored_in_closed_months: 0,
  rows_total: { amount: "-315.50", currency: "EUR" },
  balance_check: "WAITING",
  imported_at: "2026-11-21T09:30:00Z",
  void_blocked_by: [],
};

/**
 * Main's earlier Statement imports through "ING export", before
 * `mainStatementImport`: its first (the Opening balance), October's, and one
 * of 2026-11-20 whose Balance check failed and that was voided. Only five of
 * October's rows are kept (`mainHistory`).
 */
export const mainEarlierImports: StatementImport[] = [
  {
    ...mainStatementImport,
    statement_import_id: "0190f5f2-7c00-7000-8000-000000000398",
    export_balance: { amount: "2412.60", currency: "EUR" },
    rows_imported: 4,
    suspected_duplicates: 0,
    rows_total: { amount: "-87.40", currency: "EUR" },
    opening_balance: { amount: "2500.00", currency: "EUR" },
    balance_check: "PASSED",
    imported_at: "2026-01-03T10:00:00Z",
  },
  {
    ...mainStatementImport,
    statement_import_id: "0190f5f2-7c00-7000-8000-000000000400",
    export_balance: { amount: "1550.00", currency: "EUR" },
    rows_imported: 31,
    rows_skipped_as_certain_repeats: 3,
    suspected_duplicates: 2,
    rows_total: { amount: "-612.85", currency: "EUR" },
    balance_check: "PASSED",
    imported_at: "2026-10-15T09:30:00Z",
  },
  {
    ...mainStatementImport,
    statement_import_id: "0190f5f2-7c00-7000-8000-000000000403",
    export_balance: { amount: "1243.50", currency: "EUR" },
    balance_check: "FAILED",
    imported_at: "2026-11-20T07:45:00Z",
    voided_at: "2026-11-20T08:10:00Z",
  },
];

function importedRow(
  number: number,
  bookingDate: string,
  description: string,
  amount: string,
  extra: Partial<ImportedRow> = {},
): ImportedRow {
  return {
    imported_transaction_id: `0190f5f2-7c00-7000-8000-0000000005${String(number).padStart(2, "0")}`,
    statement_import_id: mainStatementImport.statement_import_id,
    state: "PENDING",
    line: number + 1,
    booking_date: bookingDate,
    transaction_date: bookingDate,
    amount: { amount: amount as ImportedRow["amount"]["amount"], currency: "EUR" },
    description,
    bank_transaction_id: `NL-${bookingDate.slice(5).replace("-", "")}-${String(number).padStart(2, "0")}`,
    ...extra,
  };
}

/** The Transaction an Accepted row of Main recorded: …0005NN becomes …0009NN. */
function acceptedTransactionId(importedTransactionId: string): string {
  return importedTransactionId.replace(/05(\d\d)$/, "09$1");
}

/**
 * Main's Imported transactions, all in its open month, November 2026: two
 * Accepted on 2026-11-14 (Albert Heijn NL-1114-01, Shell NL-1114-02), nine
 * Pending, and a Suspected duplicate of Shell. The last three carry the bank's
 * names: a card payment (payer SAM, Cafe Lua via SUMUP *CAFE LUA), a salary (payer ACME
 * LDA, payee Me) and a direct debit with only a payee.
 */
export const mainImportedRows: ImportedRow[] = [
  importedRow(1, "2026-11-02", "Ikea", "-89.00"),
  importedRow(2, "2026-11-14", "Albert Heijn", "-23.40", {
    state: "ACCEPTED",
    bank_transaction_id: "NL-1114-01",
    transaction_id: acceptedTransactionId("0190f5f2-7c00-7000-8000-000000000502"),
  }),
  importedRow(3, "2026-11-14", "Shell", "-38.50", {
    state: "ACCEPTED",
    bank_transaction_id: "NL-1114-02",
    transaction_id: acceptedTransactionId("0190f5f2-7c00-7000-8000-000000000503"),
  }),
  importedRow(4, "2026-11-14", "Shell Station 42", "-38.50", {
    state: "SUSPECTED_DUPLICATE",
    party: "Shell",
    resembles_id: "0190f5f2-7c00-7000-8000-000000000503",
  }),
  importedRow(5, "2026-11-17", "Jumbo", "-12.35", { transaction_date: "2026-11-16" }),
  importedRow(6, "2026-11-18", "Bol.com order 4471", "-4.20", { party: "Bol.com" }),
  importedRow(7, "2026-11-19", "Café de Jaren", "-18.00"),
  importedRow(8, "2026-11-20", "NS Reizigers", "-6.40"),
  importedRow(9, "2026-11-20", "Tikkie from Sam", "15.00"),
  importedRow(10, "2026-11-21", "Card payment 2111", "-4.80", {
    party: "Cafe Lua",
    bank_names: { payer: "SAM", payee: "SUMUP *CAFE LUA", merchant: "Cafe Lua" },
  }),
  importedRow(11, "2026-11-25", "Salary November", "2400.00", {
    party: "ACME LDA",
    bank_names: { payer: "ACME LDA", payee: "Me" },
  }),
  importedRow(12, "2026-11-26", "Direct debit 88412", "-61.30", {
    party: "Vattenfall",
    bank_names: { payee: "Vattenfall" },
  }),
];

/** October's Statement import, whose Accepted rows `mainHistory` keeps. */
const mainOctoberImportId = "0190f5f2-7c00-7000-8000-000000000400";

/**
 * Some of the rows Main's October import brought in, Accepted, which its
 * pending rows' Category suggestions learn from (src/mocks/category-suggestions.ts):
 * Jumbo is Learned (Groceries); Café de Jaren is Similar to three in three
 * Categories; NS Reizigers is Similar to one (Transport). Each has its
 * Transaction in Main's ledger, in the Category `mainAcceptedCategories` gives.
 */
const mainHistory: ImportedRow[] = (
  [
    [51, "2026-10-06", "Jumbo", "-9.80"],
    [52, "2026-10-09", "Grand Café de Jaren", "-22.50"],
    [53, "2026-10-13", "Eetcafé de Jaren", "-14.00"],
    [54, "2026-10-16", "De Jaren Deli", "-7.60"],
    [55, "2026-10-20", "NS Reizigers OV", "-12.00"],
  ] as const
).map(([number, date, description, amount]) => {
  const row = importedRow(number, date, description, amount, {
    statement_import_id: mainOctoberImportId,
    state: "ACCEPTED",
  });
  return { ...row, transaction_id: acceptedTransactionId(row.imported_transaction_id) };
});

/** The Category of each Accepted row's Transaction on Main, by the row's description. */
const mainAcceptedCategories: Record<string, string> = {
  "Albert Heijn": "Groceries",
  Shell: "Transport",
  Jumbo: "Groceries",
  "Grand Café de Jaren": "Eating out",
  "Eetcafé de Jaren": "Food",
  "De Jaren Deli": "Groceries",
  "NS Reizigers OV": "Transport",
};

/** The seeded Rules' IDs. */
export const fixtureRuleIds = {
  bolHome: "0190f5f2-7c00-7000-8000-000000000a01",
  bol: "0190f5f2-7c00-7000-8000-000000000a02",
  online: "0190f5f2-7c00-7000-8000-000000000a03",
  salary: "0190f5f2-7c00-7000-8000-000000000a04",
} as const;

/**
 * Home's Rules, naming `categories`' IDs: two that disagree on Bol.com
 * (Housing, Groceries), one that agrees with the second (Online shops), and
 * the salary.
 */
function homeRules(categories: Category[]): Rule[] {
  const categoryId = (name: string) => {
    const found = categories.find((category) => category.name === name);
    if (found === undefined) {
      throw new Error(`No Category ${name}`);
    }
    return found.category_id;
  };
  const at = "2026-11-01T09:00:00Z";
  const rule = (
    rule_id: string,
    name: string,
    conditions: Rule["conditions"],
    category: string,
  ): Rule => ({
    rule_id,
    name,
    enabled: true,
    conditions,
    category_id: categoryId(category),
    created_at: at,
    updated_at: at,
  });
  return [
    rule(
      fixtureRuleIds.bolHome,
      "Bol.com household",
      { party: { operator: "EQUALS", value: "Bol.com" }, direction: "OUT" },
      "Housing",
    ),
    rule(
      fixtureRuleIds.bol,
      "Bol.com",
      { party: { operator: "CONTAINS", value: "bol" } },
      "Groceries",
    ),
    rule(
      fixtureRuleIds.online,
      "Online shops",
      { description: { operator: "CONTAINS", value: "order" }, direction: "OUT" },
      "Groceries",
    ),
    rule(
      fixtureRuleIds.salary,
      "Salary",
      {
        description: { operator: "STARTS_WITH", value: "salary" },
        account_id: mainAccountId,
        direction: "IN",
      },
      "Salary",
    ),
  ];
}

/** Ana, who joined Home and was removed again; she is no longer a member. */
const formerMember = { user_id: "0190f5f2-7c00-7000-8000-0000000000c1", display_name: "Ana" };

/** The seeded Rule applications' IDs, and the deleted Rule the first one applied. */
export const fixtureRuleApplicationIds = {
  jarenUndone: "0190f5f2-7c00-7000-8000-000000000b01",
  deletedRule: "0190f5f2-7c00-7000-8000-000000000a09",
} as const;

/**
 * Home's Rule applications: Ana (no longer a member) applied a Rule deleted
 * since to four of Main's rows, then undid it, with an item for each way an
 * undo ends: Grand Café de Jaren restored (Eating out again), Eetcafé de
 * Jaren left in Food as October is closed and it was Uncategorised, De Jaren
 * Deli left as recategorised since (Groceries), and the pending Jumbo left as
 * no longer Accepted.
 */
function homeRuleApplications(categories: Category[]): RuleApplicationRecord[] {
  const categoryId = (name: string) =>
    categories.find((category) => category.name === name)?.category_id ?? "";
  const food = categoryId("Food");
  const item = (
    number: number,
    previous: string,
    outcome: RuleApplicationItem["outcome"],
    previousSource?: RuleApplicationItem["previous_source"],
  ): RuleApplicationItem => {
    const importedTransactionId = `0190f5f2-7c00-7000-8000-000000000${String(500 + number)}`;
    return {
      imported_transaction_id: importedTransactionId,
      transaction_id: acceptedTransactionId(importedTransactionId),
      previous_category_id: categoryId(previous),
      ...(previousSource === undefined ? {} : { previous_source: previousSource }),
      applied_category_id: food,
      outcome,
    };
  };
  return [
    {
      rule_application_id: fixtureRuleApplicationIds.jarenUndone,
      rule_id: fixtureRuleApplicationIds.deletedRule,
      applied_at: "2026-11-05T19:20:00Z",
      applied_by: formerMember.user_id,
      count: 4,
      undone_at: "2026-11-06T08:10:00Z",
      undone_by: formerMember.user_id,
      items: [
        item(52, "Eating out", "RESTORED", { kind: "LEARNED" }),
        item(53, "Uncategorised", "SKIPPED_CLOSED_MONTH"),
        item(54, "Eating out", "SKIPPED_CHANGED"),
        item(5, "Uncategorised", "SKIPPED_REVERSED"),
      ],
    },
  ];
}

const savingsAccountId = "0190f5f2-7c00-7000-8000-000000000103";

/** Savings' one Connection, which its first import came through. */
export const savingsConnection: Connection = {
  connection_id: "0190f5f2-7c00-7000-8000-000000000204",
  name: "Savings statements",
  account_id: savingsAccountId,
  kind: "STATEMENT_FILE_IMPORT",
  csv_mapping: mockCsvMapping,
  csv_mapping_version: 1,
};

const savingsImport: StatementImport = {
  statement_import_id: "0190f5f2-7c00-7000-8000-000000000402",
  connection_id: savingsConnection.connection_id,
  account_id: savingsAccountId,
  export_balance: { amount: "1802.10", currency: "EUR" },
  rows_imported: 5,
  rows_skipped_as_certain_repeats: 0,
  suspected_duplicates: 0,
  rows_ignored_before_start_date: 0,
  rows_ignored_in_closed_months: 0,
  rows_total: { amount: "802.10", currency: "EUR" },
  opening_balance: { amount: "1000.00", currency: "EUR" },
  balance_check: "PASSED",
  imported_at: "2026-08-02T09:00:00Z",
  void_blocked_by: [],
};

/**
 * Savings' second Statement import, of a file overlapping the first: its one
 * row is a Suspected duplicate of November's deposit, so its Balance check
 * waits. November isn't open yet, but the Suspected duplicate can be decided.
 */
const savingsNovemberImport: StatementImport = {
  statement_import_id: "0190f5f2-7c00-7000-8000-000000000403",
  connection_id: savingsConnection.connection_id,
  account_id: savingsAccountId,
  export_balance: { amount: "1802.10", currency: "EUR" },
  rows_imported: 1,
  rows_skipped_as_certain_repeats: 0,
  suspected_duplicates: 1,
  rows_ignored_before_start_date: 0,
  rows_ignored_in_closed_months: 0,
  rows_total: { amount: "200.00", currency: "EUR" },
  balance_check: "WAITING",
  imported_at: "2026-11-21T09:00:00Z",
  void_blocked_by: [],
};

const savingsRowId = (n: number) =>
  `0190f5f2-7c00-7000-8000-0000000007${String(n).padStart(2, "0")}`;

function savingsRow(
  number: number,
  bookingDate: string,
  description: string,
  amount: string,
  extra: Partial<ImportedRow> = {},
): ImportedRow {
  return {
    imported_transaction_id: savingsRowId(number),
    statement_import_id: savingsImport.statement_import_id,
    state: "PENDING",
    line: number + 1,
    booking_date: bookingDate,
    transaction_date: bookingDate,
    amount: { amount: amount as ImportedRow["amount"]["amount"], currency: "EUR" },
    description,
    ...extra,
  };
}

const savingsTransactionId = (n: number) =>
  `0190f5f2-7c00-7000-8000-0000000008${String(n).padStart(2, "0")}`;

/**
 * Savings (start 2026-08-01): August and September closed, October open
 * (a deposit Accepted, Interest pending), November not open yet (a deposit
 * pending, and a Suspected duplicate of it from a second import). Its months are for the Month close flows.
 */
function savingsData(categories: Category[]) {
  const category = (name: string) => {
    const found = categories.find((candidate) => candidate.name === name);
    if (found === undefined) {
      throw new Error(`No mock Category ${name}`);
    }
    return { category_id: found.category_id, category_name: found.name };
  };
  const deposits = ["2026-08-25", "2026-09-25", "2026-10-25"];
  const rows: ImportedRow[] = [
    ...deposits.map((date, index) =>
      savingsRow(index + 1, date, "Transfer from Main", "200.00", {
        state: "ACCEPTED",
        transaction_id: savingsTransactionId(index + 1),
      }),
    ),
    savingsRow(4, "2026-10-31", "Interest", "2.10"),
    savingsRow(5, "2026-11-05", "Transfer from Main", "200.00"),
    savingsRow(6, "2026-11-05", "Transfer from Main", "200.00", {
      statement_import_id: savingsNovemberImport.statement_import_id,
      state: "SUSPECTED_DUPLICATE",
      line: 2,
      resembles_id: savingsRowId(5),
    }),
  ];
  const ledger: AccountTransaction[] = [
    {
      transaction_id: savingsTransactionId(0),
      booking_date: "2026-08-01",
      transaction_date: "2026-08-01",
      description: "Opening balance",
      amount: { amount: "1000.00", currency: "EUR" },
      ...category("Opening balance"),
    },
    ...deposits.map((date, index) => ({
      transaction_id: savingsTransactionId(index + 1),
      booking_date: date,
      transaction_date: date,
      description: "Transfer from Main",
      amount: { amount: "200.00" as const, currency: "EUR" },
      imported_transaction_id: rows[index]?.imported_transaction_id ?? "",
      ...category("Salary"),
    })),
  ];
  const closes: Record<string, MonthClose> = {
    "2026-08": {
      statement_balance: { amount: "1200.00", currency: "EUR" },
      closed_at: "2026-09-02T18:00:00Z",
    },
    "2026-09": {
      statement_balance: { amount: "1400.00", currency: "EUR" },
      closed_at: "2026-10-03T18:00:00Z",
    },
  };
  return { rows, ledger, closes };
}

/**
 * Main's closed months, January to October 2026, each closed on the 2nd of
 * the next month with its computed balance as the Statement balance.
 */
function mainCloses(ledger: AccountTransaction[]): Record<string, MonthClose> {
  const closes: Record<string, MonthClose> = {};
  let cents = 0;
  for (let month = 1; month <= 10; month += 1) {
    const mm = `2026-${String(month).padStart(2, "0")}`;
    for (const { booking_date, amount } of ledger) {
      if (booking_date.startsWith(mm)) {
        cents += Math.round(Number(amount.amount) * 100);
      }
    }
    const next = month === 12 ? "2027-01" : `2026-${String(month + 1).padStart(2, "0")}`;
    closes[mm] = {
      statement_balance: {
        amount: (cents / 100).toFixed(2) as AccountTransaction["amount"]["amount"],
        currency: "EUR",
      },
      closed_at: `${next}-02T18:00:00Z`,
    };
  }
  return closes;
}

/**
 * Home's Notifications, newest first (src/mocks/scheduled-fixtures.ts adds a
 * `MISSING_PAYMENT` one, dated relative to today): the mock User removed Ana (unread), a
 * member with no name left (unread), Ana joined (read), Main's latest import
 * found a Suspected duplicate (unread), a kind this build doesn't know
 * (unread), and an older Suspected duplicates one already read.
 */
export const homeNotifications: Notification[] = [
  {
    notification_id: "0190f5f2-7c00-7000-8000-000000000613",
    kind: "MEMBER_REMOVED",
    member: formerMember,
    removed_by: { user_id: mockUserId, display_name: mockDisplayName },
    created_at: "2026-11-24T18:05:00Z",
    read: false,
  },
  {
    notification_id: "0190f5f2-7c00-7000-8000-000000000612",
    kind: "MEMBER_LEFT",
    member: { user_id: "0190f5f2-7c00-7000-8000-0000000000c2" },
    created_at: "2026-11-23T12:00:00Z",
    read: false,
  },
  {
    notification_id: "0190f5f2-7c00-7000-8000-000000000611",
    kind: "MEMBER_JOINED",
    member: formerMember,
    created_at: "2026-11-22T20:15:00Z",
    read: true,
  },
  {
    notification_id: "0190f5f2-7c00-7000-8000-000000000601",
    kind: "SUSPECTED_DUPLICATES_FOUND",
    statement_import_id: mainStatementImport.statement_import_id,
    connection_id: mainStatementImport.connection_id,
    account_id: mainAccountId,
    suspected_duplicates: 1,
    created_at: "2026-11-21T09:30:01Z",
    read: false,
  },
  {
    notification_id: "0190f5f2-7c00-7000-8000-000000000602",
    kind: "BALANCE_CHECK_FAILED",
    statement_import_id: mainStatementImport.statement_import_id,
    connection_id: mainStatementImport.connection_id,
    account_id: mainAccountId,
    suspected_duplicates: 0,
    created_at: "2026-11-20T08:00:00Z",
    read: false,
  },
  {
    notification_id: "0190f5f2-7c00-7000-8000-000000000603",
    kind: "SUSPECTED_DUPLICATES_FOUND",
    statement_import_id: "0190f5f2-7c00-7000-8000-000000000400",
    connection_id: mainStatementImport.connection_id,
    account_id: mainAccountId,
    suspected_duplicates: 2,
    created_at: "2026-10-15T09:30:01Z",
    read: true,
  },
];

/**
 * The Examples' Notifications, newest first: the mock User became an Operator
 * with a recovery code (unread); before that they made Rui an Operator and
 * removed him again, and revoked the Admission of a User with no name (all
 * read).
 */
export function seededRealmNotifications(): Notification[] {
  const you = { user_id: mockUserId, display_name: mockDisplayName };
  const rui = { user_id: beachHouseMember.user_id, display_name: "Rui" };
  return [
    {
      notification_id: "0190f5f2-7c00-7000-8000-000000000704",
      kind: "OPERATOR_PROMOTED",
      member: you,
      created_at: "2026-11-25T09:00:00Z",
      read: false,
    },
    {
      notification_id: "0190f5f2-7c00-7000-8000-000000000703",
      kind: "OPERATOR_DEMOTED",
      member: rui,
      demoted_by: you,
      created_at: "2026-11-10T18:30:00Z",
      read: true,
    },
    {
      notification_id: "0190f5f2-7c00-7000-8000-000000000702",
      kind: "OPERATOR_PROMOTED",
      member: rui,
      promoted_by: you,
      created_at: "2026-11-01T12:00:00Z",
      read: true,
    },
    {
      notification_id: "0190f5f2-7c00-7000-8000-000000000701",
      kind: "ADMISSION_REVOKED",
      member: { user_id: "0190f5f2-7c00-7000-8000-0000000000c9" },
      revoked_by: you,
      created_at: "2026-10-20T08:15:00Z",
      read: true,
    },
  ];
}

/**
 * `seededRealm` as the mock User's, an Operator of it, with `households`. Rui
 * (Beach house's only member) and Ana (in no Household of it) are admitted too.
 */
function seededRealmRecord(households: Household[]): RealmRecord {
  return {
    ...seededRealm,
    realmNotifications: seededRealmNotifications(),
    isOperator: true,
    admissions: [
      {
        user_id: beachHouseMember.user_id,
        display_name: "Rui",
        admitted_at: "2026-05-02T16:00:00Z",
        is_operator: false,
      },
      {
        user_id: formerMember.user_id,
        display_name: formerMember.display_name,
        admitted_at: "2026-05-20T10:00:00Z",
        is_operator: false,
      },
    ],
    households,
  };
}

/**
 * Where a session starts. Each has the mock User an Operator of one Realm,
 * "The Examples", unless it says otherwise: `new-user` has signed in but not
 * redeemed an Invitation, `registered` has no Household yet, `household` (the
 * default) has "Home" with two Accounts and "Cabin" with none (its Scheduled
 * transactions dated relative to `today`), and `unnamed` is `household` for a
 * User who registered before display names (v0.4.0) and has none.
 * `multi-realm` is `household` and admitted to "The Neighbours" too, not as an
 * Operator, with its Household "Flat"; `member-only` is `household`, not an
 * Operator.
 */
const seededScenarios = {
  "new-user": () => ({
    realms: [],
    accounts: {},
    connections: {},
    categories: {},
    transactions: {},
  }),
  registered: () => ({
    realms: [seededRealmRecord([])],
    displayName: mockDisplayName,
    accounts: {},
    connections: {},
    categories: {},
    transactions: {},
  }),
  household: (today: string = todayUtc()) => {
    const home = homeCategories();
    const main = mainTransactions(home);
    const savings = savingsData(home);
    const state: MockState = {
      realms: [seededRealmRecord([seededHousehold, secondHousehold])],
      displayName: mockDisplayName,
      accounts: { [seededHousehold.household_id]: seededAccounts },
      connections: {
        [seededConnection.account_id]: [seededConnection],
        [mainAccountId]: mainConnections,
        [savingsAccountId]: [savingsConnection],
      },
      statementImports: {
        [mainStatementImport.connection_id]: [...mainEarlierImports, mainStatementImport],
        [savingsConnection.connection_id]: [savingsImport, savingsNovemberImport],
      },
      importedRows: {
        [mainAccountId]: [...mainHistory, ...mainImportedRows],
        [savingsAccountId]: savings.rows,
      },
      notifications: { [seededHousehold.household_id]: homeNotifications },
      rules: { [seededHousehold.household_id]: homeRules(home) },
      ruleApplications: { [seededHousehold.household_id]: homeRuleApplications(home) },
      budgets: { [seededHousehold.household_id]: homeBudgets(home) },
      foreignActuals: { [seededHousehold.household_id]: homeForeignActuals },
      categories: {
        [seededHousehold.household_id]: home,
        [secondHousehold.household_id]: internalCategories(),
      },
      transactions: { [mainAccountId]: main, [savingsAccountId]: savings.ledger },
      monthCloses: { [mainAccountId]: mainCloses(main), [savingsAccountId]: savings.closes },
    };
    return withHomeScheduled(state, seededHousehold.household_id, today);
  },
} satisfies Record<string, (today?: string) => MockState>;

export const scenarios = {
  ...seededScenarios,
  unnamed: (today: string = todayUtc()) => {
    const state: MockState = seededScenarios.household(today);
    delete state.displayName;
    return state;
  },
  "multi-realm": (today: string = todayUtc()) => {
    const state: MockState = seededScenarios.household(today);
    return {
      ...state,
      realms: [
        ...state.realms,
        { ...neighbourRealm, isOperator: false, households: [neighbourHousehold] },
      ],
      categories: { ...state.categories, [neighbourHousehold.household_id]: internalCategories() },
    };
  },
  "member-only": (today: string = todayUtc()) => {
    const state: MockState = seededScenarios.household(today);
    return withRealm(state, seededRealm.id, (realm) => ({ ...realm, isOperator: false }));
  },
} satisfies Record<string, (today?: string) => MockState>;

export type Scenario = keyof typeof scenarios;

export function isScenario(value: unknown): value is Scenario {
  return typeof value === "string" && Object.hasOwn(scenarios, value);
}

export interface MockDb {
  read: () => MockState;
  write: (state: MockState) => void;
  reset: (scenario?: Scenario) => void;
}

const storageKey = "mock-api.db";

/**
 * A mock db, kept in `storage` across reloads when one is given. Its
 * fixtures dated relative to today are seeded on `today()`: the UTC date,
 * unless tests pin it.
 */
export function createMockDb(storage?: Storage, today: () => string = () => todayUtc()): MockDb {
  const load = (): MockState | undefined => {
    const saved = storage?.getItem(storageKey);
    return saved === null || saved === undefined ? undefined : (JSON.parse(saved) as MockState);
  };
  let state: MockState = load() ?? scenarios.household(today());
  const write = (next: MockState) => {
    state = next;
    storage?.setItem(storageKey, JSON.stringify(next));
  };
  return {
    read: () => state,
    write,
    reset: (scenario = "household") => {
      write(scenarios[scenario](today()));
    },
  };
}

/**
 * `state` with `count` more Accepted rows of Main's October import, "Albert
 * Heijn 1" onwards, one a day from 2026-10-01 (wrapping after the 28th), each
 * booked in Groceries (`?mock-history=`, `src/mocks/browser.ts`): enough past
 * Transactions for a Rule's preview to have pages.
 */
export function withHistory(state: MockState, count: number): MockState {
  const groceries = (state.categories[seededHousehold.household_id] ?? []).find(
    ({ name }) => name === "Groceries",
  );
  if (groceries === undefined) {
    return state;
  }
  const rows: ImportedRow[] = [];
  const transactions: StoredTransaction[] = [];
  for (let number = 1; number <= count; number += 1) {
    const date = `2026-10-${String(((number - 1) % 28) + 1).padStart(2, "0")}`;
    const hex = (base: number) => (base + number).toString(16).padStart(12, "0");
    const row: ImportedRow = {
      ...importedRow(number, date, `Albert Heijn ${String(number)}`, "-10.00", {
        statement_import_id: mainOctoberImportId,
        state: "ACCEPTED",
        transaction_id: `0190f5f2-7c00-7000-8000-${hex(0xd00000)}`,
      }),
      imported_transaction_id: `0190f5f2-7c00-7000-8000-${hex(0xc00000)}`,
      line: 100 + number,
      bank_transaction_id: `NL-HISTORY-${String(number)}`,
    };
    rows.push(row);
    transactions.push({
      transaction_id: row.transaction_id ?? "",
      booking_date: date,
      transaction_date: date,
      description: row.description,
      amount: row.amount,
      category_id: groceries.category_id,
      category_name: groceries.name,
      imported_transaction_id: row.imported_transaction_id,
    });
  }
  return {
    ...state,
    importedRows: {
      ...state.importedRows,
      [mainAccountId]: [...(state.importedRows?.[mainAccountId] ?? []), ...rows],
    },
    transactions: {
      ...state.transactions,
      [mainAccountId]: [...(state.transactions[mainAccountId] ?? []), ...transactions].sort(
        (a, b) => a.booking_date.localeCompare(b.booking_date),
      ),
    },
  };
}
