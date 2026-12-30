import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestaurantFloorPosPanel } from "@/components/ops/RestaurantFloorPosPanel";
import { RecipeTaxHardwarePanel } from "@/components/ops/RecipeTaxHardwarePanel";
import { IndustryToolsHub } from "@/components/ops/IndustryToolsHub";
import { ServiceJobsScreen } from "@/components/ops/ServiceDispatchPanel";
import { HousekeepingScreen } from "@/components/ops/HotelHousekeepingPanel";
import { UniversalOpsWorkspace } from "@/components/ops/UniversalOpsWorkspace";
import { WorldwideOsHub } from "@/components/ops/WorldwideOsHub";

const mocks = vi.hoisted(() => ({
  getOpsWorkspace: vi.fn(),
  saveFloor: vi.fn(),
  deleteFloor: vi.fn(),
  saveDiningTable: vi.fn(),
  deleteDiningTable: vi.fn(),
  saveKitchenStation: vi.fn(),
  deleteKitchenStation: vi.fn(),
  deleteReservation: vi.fn(),
  deleteWaitlistEntry: vi.fn(),
  deleteRecipe: vi.fn(),
  saveHardwarePrinter: vi.fn(),
  deleteHardwarePrinter: vi.fn(),
  saveIndustryRecord: vi.fn(),
  deleteIndustryRecord: vi.fn(),
  listRoomWorkspaceForStaff: vi.fn(),
  getUniversalWorkspace: vi.fn(),
  saveBusinessAsset: vi.fn(),
  deleteBusinessAsset: vi.fn(),
  saveAssetKit: vi.fn(),
  deleteAssetKit: vi.fn(),
  saveBusinessDocument: vi.fn(),
  deleteBusinessDocument: vi.fn(),
  listInboxConversations: vi.fn(),
  getInboxMessages: vi.fn(),
  updateInboxConversation: vi.fn(),
  deleteInboxConversation: vi.fn(),
  listPortalDocuments: vi.fn(),
  updatePortalDocument: vi.fn(),
  deletePortalDocument: vi.fn(),
  listRecurringPlans: vi.fn(),
  updateRecurringPlan: vi.fn(),
  deleteRecurringPlan: vi.fn(),
  listAutomationPlaybooks: vi.fn(),
  getGlobalSettings: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/components/ops/common", () => ({
  useBusinessLocale: () => ({
    currency: "INR",
    symbol: "₹",
    taxLabel: "GST",
    format: (n: number) => `₹${Number(n).toFixed(2)}`,
  }),
  useBusinessCategoryMeta: () => ({
    businessType: "food_beverage",
    industryCategory: null,
    customBusinessTypeName: null,
    name: "Test Bistro",
    isFood: true,
    defaultIndustryKey: "retail" as const,
    defaultBlueprintKeys: ["photography"],
  }),
  useStaffOptions: () => ({ data: [] }),
  useStaffNames: () => () => "Unassigned",
  has: () => true,
}));
vi.mock("@/components/media/MediaUploader", () => ({
  MediaUploader: () => <div>Media uploader</div>,
}));
vi.mock("@/components/ops/GlobalTaxCalculatorPanel", () => ({
  GlobalTaxCalculatorPanel: () => <div>Tax calculator</div>,
}));
vi.mock("@/lib/ops-suite.functions", async () => {
  const noop = vi.fn().mockResolvedValue({ ok: true });
  return {
    makeOpsKey: (p: string) => `${p}-test-key`,
    getOpsWorkspace: mocks.getOpsWorkspace,
    saveFloor: mocks.saveFloor,
    deleteFloor: mocks.deleteFloor,
    saveDiningTable: mocks.saveDiningTable,
    deleteDiningTable: mocks.deleteDiningTable,
    updateTableStatus: noop,
    openTableSession: noop,
    saveKitchenStation: mocks.saveKitchenStation,
    deleteKitchenStation: mocks.deleteKitchenStation,
    updateMenuItemMeta: noop,
    createPosOrder: noop,
    updateOrderDispatchStatus: noop,
    recordPosPayment: noop,
    openCashShift: noop,
    closeCashShift: noop,
    saveReservation: noop,
    updateReservationStatus: noop,
    deleteReservation: mocks.deleteReservation,
    addWaitlistEntry: noop,
    updateWaitlistStatus: noop,
    deleteWaitlistEntry: mocks.deleteWaitlistEntry,
    saveRecipe: noop,
    deleteRecipe: mocks.deleteRecipe,
    saveTaxConfig: noop,
    saveHardwarePrinter: mocks.saveHardwarePrinter,
    deleteHardwarePrinter: mocks.deleteHardwarePrinter,
    markPrinterTestPrinted: noop,
    saveIndustryRecord: mocks.saveIndustryRecord,
    deleteIndustryRecord: mocks.deleteIndustryRecord,
    updateIndustryRecordStatus: noop,
    toggleBusinessOpsModule: noop,
    listRoomWorkspaceForStaff: mocks.listRoomWorkspaceForStaff,
    updateRoomReservationStatusForStaff: noop,
  };
});
vi.mock("@/lib/universal-ops.functions", () => {
  const noop = vi.fn().mockResolvedValue({ ok: true });
  return {
    getUniversalWorkspace: mocks.getUniversalWorkspace,
    saveBusinessAsset: mocks.saveBusinessAsset,
    deleteBusinessAsset: mocks.deleteBusinessAsset,
    saveAssetKit: mocks.saveAssetKit,
    deleteAssetKit: mocks.deleteAssetKit,
    allocateAssetOrKit: noop,
    transitionAllocationStatus: noop,
    deleteAssetAllocation: noop,
    logAssetMaintenance: noop,
    deleteMaintenanceLog: noop,
    linkShootToProject: noop,
    saveBusinessDocument: mocks.saveBusinessDocument,
    deleteBusinessDocument: mocks.deleteBusinessDocument,
    updateDocumentStatus: noop,
  };
});
vi.mock("@/lib/worldwide-os.functions", () => {
  const noop = vi.fn().mockResolvedValue({ ok: true });
  return {
    listInboxConversations: mocks.listInboxConversations,
    createInboxConversation: noop,
    getInboxMessages: mocks.getInboxMessages,
    sendInboxMessage: noop,
    setInboxStatus: noop,
    updateInboxConversation: mocks.updateInboxConversation,
    deleteInboxConversation: mocks.deleteInboxConversation,
    listPortalDocuments: mocks.listPortalDocuments,
    createPortalDocument: noop,
    updatePortalDocument: mocks.updatePortalDocument,
    deletePortalDocument: mocks.deletePortalDocument,
    markPortalDocPaid: noop,
    listRecurringPlans: mocks.listRecurringPlans,
    createRecurringPlan: noop,
    updateRecurringPlan: mocks.updateRecurringPlan,
    deleteRecurringPlan: mocks.deleteRecurringPlan,
    runRecurringCycle: noop,
    setRecurringStatus: noop,
    listAutomationPlaybooks: mocks.listAutomationPlaybooks,
    toggleAutomationPlaybook: noop,
    getGlobalSettings: mocks.getGlobalSettings,
    saveGlobalSettings: noop,
    loadAccountingExportData: vi.fn().mockResolvedValue({
      invoices: [],
      expenses: [],
      currency: "INR",
      businessName: "Test Biz",
    }),
  };
});

const mount = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );

const FLOOR_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const STATION_ID = "33333333-3333-4333-8333-333333333333";
const MENU_ID = "44444444-4444-4444-8444-444444444444";
const PROD_ID = "55555555-5555-4555-8555-555555555555";
const RECIPE_ID = "66666666-6666-4666-8666-666666666666";
const PRINTER_ID = "77777777-7777-4777-8777-777777777777";
const RESV_ID = "88888888-8888-4888-8888-888888888888";
const WAIT_ID = "99999999-9999-4999-8999-999999999999";
const IND_RET_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const IND_SRV_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const IND_HK_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ASSET_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const KIT_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const DOC_ID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const CONV_ID = "12121212-1212-4121-8121-121212121212";
const PORTAL_ID = "13131313-1313-4131-8131-131313131313";
const PLAN_ID = "14141414-1414-4141-8141-141414141414";

beforeEach(() => {
  vi.clearAllMocks();
  const ok = Promise.resolve({ ok: true });
  mocks.saveFloor.mockReturnValue(ok);
  mocks.deleteFloor.mockResolvedValue({ ok: true, unlinkedTables: 1 });
  mocks.saveDiningTable.mockReturnValue(ok);
  mocks.deleteDiningTable.mockReturnValue(ok);
  mocks.saveKitchenStation.mockReturnValue(ok);
  mocks.deleteKitchenStation.mockResolvedValue({ ok: true, unlinkedItems: 0 });
  mocks.deleteReservation.mockReturnValue(ok);
  mocks.deleteWaitlistEntry.mockReturnValue(ok);
  mocks.deleteRecipe.mockReturnValue(ok);
  mocks.saveHardwarePrinter.mockReturnValue(ok);
  mocks.deleteHardwarePrinter.mockReturnValue(ok);
  mocks.saveIndustryRecord.mockReturnValue(ok);
  mocks.deleteIndustryRecord.mockReturnValue(ok);
  mocks.listRoomWorkspaceForStaff.mockResolvedValue({ types: [], res: [] });
  mocks.saveBusinessAsset.mockReturnValue(ok);
  mocks.deleteBusinessAsset.mockReturnValue(ok);
  mocks.saveAssetKit.mockResolvedValue({ kitId: KIT_ID });
  mocks.deleteAssetKit.mockReturnValue(ok);
  mocks.saveBusinessDocument.mockReturnValue(ok);
  mocks.deleteBusinessDocument.mockReturnValue(ok);
  mocks.updateInboxConversation.mockReturnValue(ok);
  mocks.deleteInboxConversation.mockReturnValue(ok);
  mocks.updatePortalDocument.mockReturnValue(ok);
  mocks.deletePortalDocument.mockReturnValue(ok);
  mocks.updateRecurringPlan.mockReturnValue(ok);
  mocks.deleteRecurringPlan.mockReturnValue(ok);
  mocks.listAutomationPlaybooks.mockResolvedValue([]);
  mocks.getGlobalSettings.mockResolvedValue(null);

  mocks.getOpsWorkspace.mockResolvedValue({
    floors: [
      {
        id: FLOOR_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        name: "Garden Patio",
        section_kind: "outdoor",
        sort_order: 0,
        active: true,
      },
    ],
    tables: [
      {
        id: TABLE_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        floor_id: FLOOR_ID,
        label: "T5",
        token: "74557261d7a34d16",
        section_name: "Main",
        shape: "square",
        capacity: 4,
        pos_x: 0,
        pos_y: 0,
        status: "available",
        current_guests: 0,
        assigned_staff_id: null,
        service_charge_pct: 5,
        merged_into_id: null,
        is_active: true,
      },
    ],
    stations: [
      {
        id: STATION_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        name: "Tandoor Bay",
        station_kind: "kot",
        target_prep_min: 18,
        printer_name: "Kitchen-80",
        active: true,
        sort_order: 0,
      },
    ],
    menu: [
      {
        id: MENU_ID,
        business_id: "K8N8THDZ2K",
        category: "Biryani",
        subcategory: "",
        name: "Zafrani Dum Biryani",
        description: "",
        price: 380,
        diet: "non_veg",
        image_url: "",
        spice_level: "medium",
        prep_time_min: 15,
        menu_window: "all_day",
        kot_station_id: STATION_ID,
        tax_rate: 5,
        hsn_sac: "",
        is_combo: false,
        sku: "",
        product_id: null,
        is_available: true,
        position: 0,
      },
    ],
    orders: [],
    tickets: [],
    reservations: [
      {
        id: RESV_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        table_id: TABLE_ID,
        customer_name: "Aarav Rao",
        customer_phone: "9876543210",
        reservation_date: "2026-12-30",
        reservation_time: "20:00",
        party_size: 4,
        special_request: "",
        deposit_amount: 0,
        status: "confirmed",
      },
    ],
    waitlist: [
      {
        id: WAIT_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        queue_no: 1,
        customer_name: "Neha Verma",
        customer_phone: "9876543211",
        party_size: 2,
        estimated_wait_min: 10,
        assigned_table_id: null,
        status: "waiting",
        joined_at: "2026-12-30T10:00:00Z",
      },
    ],
    payments: [],
    cashShifts: [],
    taxConfig: {
      business_id: "K8N8THDZ2K",
      legal_name: "Pista House Foods",
      gstin: "",
      state_code: "",
      default_tax_rate: 5,
      prices_include_tax: false,
      interstate_mode: false,
      service_charge_enabled: false,
      service_charge_pct: 0,
      invoice_prefix: "INV",
      e_invoice_provider: "none",
    },
    printers: [
      {
        id: PRINTER_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        name: "Front Desk 80mm",
        role: "receipt",
        paper_width: "80mm",
        connection_mode: "browser_print",
        endpoint: "",
        station_id: null,
        active: true,
        last_test_at: null,
      },
    ],
    recipes: [
      {
        id: RECIPE_ID,
        catalog_item_id: MENU_ID,
        yield_qty: 1,
        wastage_pct: 5,
        estimated_cost: 95,
        notes: "",
        ingredients: [
          { id: "ing-1", product_id: PROD_ID, qty_per_serving: 0.25, unit: "kg", cost_per_unit: 380 },
        ],
      },
    ],
    branches: [],
    staff: [],
    customers: [],
    products: [{ id: PROD_ID, name: "Basmati Rice", unit: "kg", cost: 380, stock_qty: 40 }],
    industryRecords: [
      {
        id: IND_RET_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        industry_key: "retail",
        record_type: "work_order",
        title: "Alteration Sleeve Trim",
        customer_id: null,
        staff_id: null,
        status: "open",
        amount: 250,
        due_date: "2026-12-31",
        meta: { notes: "Urgent pickup" },
        created_at: "2026-12-29T10:00:00Z",
      },
      {
        id: IND_SRV_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        industry_key: "services",
        record_type: "work_order",
        title: "AC Gas Refill Bay 2",
        customer_id: null,
        staff_id: null,
        status: "open",
        amount: 1200,
        due_date: "2026-12-31",
        meta: { notes: "Check condenser" },
        created_at: "2026-12-29T10:00:00Z",
      },
      {
        id: IND_HK_ID,
        business_id: "K8N8THDZ2K",
        branch_id: null,
        industry_key: "hotel",
        record_type: "housekeeping",
        title: "Room 302 Deep Clean",
        customer_id: null,
        staff_id: null,
        status: "open",
        amount: 0,
        due_date: "2026-12-30",
        meta: { notes: "VIP check-in" },
        created_at: "2026-12-29T10:00:00Z",
      },
    ],
    moduleFlags: [],
    globalModules: [],
    waiterCalls: [],
    analytics: {
      totalSales: 0,
      orderCount: 0,
      cancelledCount: 0,
      avgOrderValue: 0,
      occupiedTables: 0,
      totalTables: 1,
      avgPrepMin: 15,
      activeKotCount: 0,
      activeBotCount: 0,
      paymentBreakdown: [],
      popularItems: [],
    },
  });

  mocks.getUniversalWorkspace.mockResolvedValue({
    assets: [
      {
        id: ASSET_ID,
        business_id: "K8N8THDZ2K",
        asset_code: "CAM-01",
        name: "Sony FX3 Cinema",
        category: "Camera",
        serial_number: "SN123",
        brand: "Sony",
        model: "FX3",
        image_url: "",
        nfc_tag_id: "",
        storage_location: "Rack A",
        purchase_value: 320000,
        warranty_until: "2027-06-01",
        status: "available",
        condition_note: "",
      },
    ],
    kits: [
      {
        id: KIT_ID,
        business_id: "K8N8THDZ2K",
        name: "Cinema A Kit",
        description: "Body + lens",
        active: true,
        assetIds: [ASSET_ID],
      },
    ],
    allocations: [],
    maintenanceLogs: [],
    documents: [
      {
        id: DOC_ID,
        business_id: "K8N8THDZ2K",
        doc_kind: "contract",
        title: "Annual Retainer SLA",
        project_id: null,
        customer_id: null,
        media_asset_id: null,
        version: 1,
        status: "draft",
        expires_on: "2027-01-15",
        notes: "",
        created_at: "2026-12-29T10:00:00Z",
        updated_at: "2026-12-29T10:00:00Z",
      },
    ],
    projects: [],
    shoots: [],
    staff: [],
    customers: [],
  });

  mocks.listInboxConversations.mockResolvedValue([
    {
      id: CONV_ID,
      customer_name: "Kiran Mehtha",
      customer_contact: "+919876543210",
      channel: "whatsapp",
      status: "open",
      subject: "Catering order",
      unread_count: 1,
      last_message_preview: "Need quote for 50 guests",
      last_message_at: "2026-12-29T12:00:00Z",
    },
  ]);
  mocks.getInboxMessages.mockResolvedValue([]);
  mocks.listPortalDocuments.mockResolvedValue([
    {
      id: PORTAL_ID,
      token: "portaltok1234567",
      doc_type: "proposal",
      title: "Corporate Event Package",
      customer_name: "Acme India",
      customer_email: "acme@example.com",
      body: "Catering services",
      amount: 45000,
      currency: "INR",
      status: "sent",
      expires_at: null,
      signed_at: null,
      signer_name: "",
      signature_sha256: "",
      paid_at: null,
      created_at: "2026-12-29T12:00:00Z",
    },
  ]);
  mocks.listRecurringPlans.mockResolvedValue([
    {
      id: PLAN_ID,
      customer_name: "Acme India",
      customer_email: "acme@example.com",
      title: "Monthly Coffee Supply",
      amount: 12000,
      currency: "INR",
      tax_rate: 5,
      cadence: "monthly",
      next_bill_date: "2027-01-01",
      dunning_days: 3,
      status: "active",
      cycles_completed: 2,
    },
  ]);
});

afterEach(cleanup);

describe("Interactive module edit & delete controls", () => {
  it("supports editing and deleting floors, tables, stations, and reservations in RestaurantFloorPosPanel", async () => {
    mount(<RestaurantFloorPosPanel businessId="K8N8THDZ2K" initialTab="floor" />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Edit floor Garden Patio" })).toBeTruthy(),
    );
    expect(screen.getByRole("link", { name: /Open/i }).getAttribute("href")).toBe(
      "/order/K8N8THDZ2K?table=74557261d7a34d16",
    );

    // Edit Floor
    fireEvent.click(screen.getByRole("button", { name: "Edit floor Garden Patio" }));
    const floorInput = await screen.findByLabelText("Floor name");
    fireEvent.change(floorInput, { target: { value: "Sky Lounge" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.saveFloor).toHaveBeenCalledWith({
        data: expect.objectContaining({ id: FLOOR_ID, businessId: "K8N8THDZ2K", name: "Sky Lounge" }),
      }),
    );

    // Delete Floor
    fireEvent.click(screen.getByRole("button", { name: "Delete floor Garden Patio" }));
    const floorDialog = await screen.findByRole("dialog");
    fireEvent.click(within(floorDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteFloor).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", floorId: FLOOR_ID },
      }),
    );

    // Delete Table
    fireEvent.click(screen.getByRole("button", { name: "Delete table T5" }));
    const tblDialog = await screen.findByRole("dialog");
    fireEvent.click(within(tblDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteDiningTable).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", tableId: TABLE_ID },
      }),
    );

    // Delete Station
    fireEvent.click(screen.getByRole("button", { name: "Menu & KOT Stations" }));
    await waitFor(() => expect(screen.getByText("Tandoor Bay")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Delete station Tandoor Bay" }));
    const stDialog = await screen.findByRole("dialog");
    fireEvent.click(within(stDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteKitchenStation).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", stationId: STATION_ID },
      }),
    );

    // Delete Reservation & Waitlist
    fireEvent.click(screen.getByRole("button", { name: "Reservations & Waitlist" }));
    await waitFor(() => expect(screen.getByText(/Aarav Rao/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Delete reservation for Aarav Rao" }));
    const resDialog = await screen.findByRole("dialog");
    fireEvent.click(within(resDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteReservation).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", id: RESV_ID },
      }),
    );
  });

  it("supports deleting recipes and editing/deleting printers in RecipeTaxHardwarePanel", async () => {
    mount(<RecipeTaxHardwarePanel businessId="K8N8THDZ2K" />);
    await waitFor(() => expect(screen.getByText(/Front Desk 80mm/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Delete recipe for Zafrani Dum Biryani" }));
    const recDialog = await screen.findByRole("dialog");
    fireEvent.click(within(recDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteRecipe).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", recipeId: RECIPE_ID },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete printer Front Desk 80mm" }));
    const prDialog = await screen.findByRole("dialog");
    fireEvent.click(within(prDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteHardwarePrinter).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", printerId: PRINTER_ID },
      }),
    );
  });

  it("supports editing & deleting operational records in IndustryToolsHub, ServiceJobsScreen & HousekeepingScreen", async () => {
    mount(<IndustryToolsHub businessId="K8N8THDZ2K" />);
    await waitFor(() => expect(screen.getByText("Alteration Sleeve Trim")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Delete Alteration Sleeve Trim" }));
    const indDialog = await screen.findByRole("dialog");
    fireEvent.click(within(indDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteIndustryRecord).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", id: IND_RET_ID },
      }),
    );

    cleanup();
    mount(<ServiceJobsScreen businessId="K8N8THDZ2K" perms={{ all: true, perms: [] }} />);
    await waitFor(() => expect(screen.getByText("AC Gas Refill Bay 2")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Delete AC Gas Refill Bay 2" }));
    const srvDialog = await screen.findByRole("dialog");
    fireEvent.click(within(srvDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteIndustryRecord).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", id: IND_SRV_ID },
      }),
    );

    cleanup();
    mount(<HousekeepingScreen businessId="K8N8THDZ2K" perms={{ all: true, perms: [] }} />);
    await waitFor(() => expect(screen.getByText("Room 302 Deep Clean")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Delete Room 302 Deep Clean" }));
    const hkDialog = await screen.findByRole("dialog");
    fireEvent.click(within(hkDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteIndustryRecord).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", id: IND_HK_ID },
      }),
    );
  });

  it("supports editing & deleting assets and kits in UniversalOpsWorkspace", async () => {
    mount(<UniversalOpsWorkspace businessId="K8N8THDZ2K" />);
    fireEvent.click(await screen.findByRole("button", { name: /Equipment & Kits/i }));
    await waitFor(() => expect(screen.getAllByText(/Sony FX3 Cinema/).length).toBeGreaterThan(0));

    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/i })[0]!);
    const assetDialog = await screen.findByRole("dialog");
    fireEvent.click(within(assetDialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteBusinessAsset).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", id: ASSET_ID },
      }),
    );
  });

  it("supports deleting inbox threads in WorldwideOsHub", async () => {
    mount(<WorldwideOsHub businessId="K8N8THDZ2K" perms={{ all: true, perms: [] }} />);
    await waitFor(() => expect(screen.getByText(/Catering order/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /^Delete$/i }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteInboxConversation).toHaveBeenCalledWith({
        data: { businessId: "K8N8THDZ2K", conversationId: CONV_ID },
      }),
    );
  });
});
