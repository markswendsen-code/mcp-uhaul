#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, Tool } from "@modelcontextprotocol/sdk/types.js";
import { chromium, Browser, BrowserContext, Page } from "playwright";

const EMAIL = process.env.UHAUL_EMAIL ?? "";
const PASSWORD = process.env.UHAUL_PASSWORD ?? "";
const HEADLESS = process.env.UHAUL_HEADLESS !== "false";
const BASE_URL = "https://www.uhaul.com";

let browser: Browser | null = null;
let context: BrowserContext | null = null;
let page: Page | null = null;
let loggedIn = false;

async function getPage(): Promise<Page> {
  if (!browser) {
    browser = await chromium.launch({ headless: HEADLESS });
    context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 900 },
    });
    page = await context.newPage();
  }
  return page!;
}

async function ensureLoggedIn(p: Page): Promise<void> {
  if (loggedIn) return;
  if (!EMAIL || !PASSWORD) throw new Error("UHAUL_EMAIL and UHAUL_PASSWORD required");
  
  await p.goto(`${BASE_URL}/signin`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(2000);
  
  await p.fill('input[type="email"], input[name="email"], #email', EMAIL);
  await p.fill('input[type="password"], input[name="password"], #password', PASSWORD);
  await p.click('button[type="submit"], button:has-text("Sign In")');
  
  try { await p.waitForNavigation({ timeout: 15000 }); } catch {}
  await p.waitForTimeout(3000);
  loggedIn = true;
}

async function searchLocations(args: { query: string; type?: string }): Promise<object> {
  const p = await getPage();
  
  await p.goto(`${BASE_URL}/Locations`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(2000);
  
  await p.fill('input[name*="location"], input[placeholder*="City"], #location-search', args.query);
  try { await p.click('button:has-text("Search"), button[type="submit"]'); await p.waitForTimeout(3000); } catch {}
  
  const locations = await p.evaluate(() => {
    const results: Array<{ id: string; name: string; address: string; phone: string; hours: string; services: string[] }> = [];
    const cards = document.querySelectorAll('[class*="location-card"], [class*="store-card"], .location-result');
    cards.forEach((card, i) => {
      const services: string[] = [];
      card.querySelectorAll('[class*="service"] li, [class*="amenity"]').forEach(s => {
        const t = s.textContent?.trim();
        if (t) services.push(t);
      });
      results.push({
        id: `loc-${i}`,
        name: card.querySelector('[class*="name"], h3, h4')?.textContent?.trim() ?? '',
        address: card.querySelector('[class*="address"]')?.textContent?.trim() ?? '',
        phone: card.querySelector('[class*="phone"], a[href^="tel"]')?.textContent?.trim() ?? '',
        hours: card.querySelector('[class*="hours"]')?.textContent?.trim() ?? '',
        services: services.slice(0, 8),
      });
    });
    return results.slice(0, 15);
  });
  
  return { query: args.query, locations, count: locations.length, url: p.url() };
}

async function getTruckAvailability(args: { pickup_location: string; pickup_date: string; return_location?: string; return_date?: string }): Promise<object> {
  const p = await getPage();
  
  await p.goto(`${BASE_URL}/Trucks`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(2000);
  
  await p.fill('input[name*="pickup"], input[placeholder*="Pick Up"], #pickup-location', args.pickup_location);
  await p.waitForTimeout(1000);
  try { await p.click('.autocomplete-suggestion:first-child, [role="option"]:first-child'); } catch {}
  
  if (args.return_location && args.return_location !== args.pickup_location) {
    try {
      await p.fill('input[name*="return"], input[placeholder*="Drop Off"]', args.return_location);
      await p.waitForTimeout(1000);
      try { await p.click('.autocomplete-suggestion:first-child, [role="option"]:first-child'); } catch {}
    } catch {}
  }
  
  try {
    await p.fill('input[name*="date"], input[type="date"]', args.pickup_date);
  } catch {}
  
  try { await p.click('button:has-text("Get Rates"), button:has-text("Search"), button[type="submit"]'); await p.waitForTimeout(4000); } catch {}
  
  const trucks = await p.evaluate(() => {
    const results: Array<{ id: string; name: string; size: string; capacity: string; price_per_day: string; mileage_rate: string; image: string }> = [];
    const cards = document.querySelectorAll('[class*="truck-card"], [class*="vehicle-card"], [class*="equipment-card"]');
    cards.forEach((card, i) => {
      results.push({
        id: `truck-${i}`,
        name: card.querySelector('[class*="name"], h3, h4')?.textContent?.trim() ?? '',
        size: card.querySelector('[class*="size"]')?.textContent?.trim() ?? '',
        capacity: card.querySelector('[class*="capacity"], [class*="rooms"]')?.textContent?.trim() ?? '',
        price_per_day: card.querySelector('[class*="price"], [class*="rate"]')?.textContent?.trim() ?? '',
        mileage_rate: card.querySelector('[class*="mileage"], [class*="mile"]')?.textContent?.trim() ?? '',
        image: (card.querySelector('img') as HTMLImageElement)?.src ?? '',
      });
    });
    return results.slice(0, 10);
  });
  
  return { pickup_location: args.pickup_location, pickup_date: args.pickup_date, trucks, count: trucks.length, url: p.url() };
}

async function getPricing(args: { truck_size: string; pickup_location: string; return_location?: string; pickup_date: string; return_date?: string }): Promise<object> {
  const p = await getPage();
  
  const truckResult = await getTruckAvailability({
    pickup_location: args.pickup_location,
    pickup_date: args.pickup_date,
    return_location: args.return_location,
    return_date: args.return_date
  }) as { trucks: Array<{ name: string; price_per_day: string; mileage_rate: string }> };
  
  const matchingTruck = truckResult.trucks.find(t => 
    t.name.toLowerCase().includes(args.truck_size.toLowerCase()) ||
    t.size?.toLowerCase().includes(args.truck_size.toLowerCase())
  );
  
  if (matchingTruck) {
    return {
      truck: matchingTruck.name,
      price_per_day: matchingTruck.price_per_day,
      mileage_rate: matchingTruck.mileage_rate,
      pickup_location: args.pickup_location,
      pickup_date: args.pickup_date,
      url: p.url(),
    };
  }
  
  return { error: `No ${args.truck_size} truck found`, available_trucks: truckResult.trucks, url: p.url() };
}

async function makeReservation(args: { truck_size: string; pickup_location: string; return_location?: string; pickup_date: string; pickup_time?: string; return_date?: string; first_name: string; last_name: string; email: string; phone: string }): Promise<object> {
  const p = await getPage();
  
  await getTruckAvailability({ pickup_location: args.pickup_location, pickup_date: args.pickup_date, return_location: args.return_location });
  
  try {
    const clicked = await p.evaluate((size) => {
      const cards = document.querySelectorAll('[class*="truck-card"], [class*="vehicle-card"]');
      for (const card of cards) {
        if (card.textContent?.toLowerCase().includes(size.toLowerCase())) {
          const btn = card.querySelector('button, a:has-text("Reserve"), a:has-text("Select")');
          if (btn) { (btn as HTMLElement).click(); return true; }
        }
      }
      return false;
    }, args.truck_size);
    if (clicked) await p.waitForTimeout(3000);
  } catch {}
  
  // Fill contact info
  try {
    await p.fill('input[name*="firstName"]', args.first_name);
    await p.fill('input[name*="lastName"]', args.last_name);
    await p.fill('input[type="email"]', args.email);
    await p.fill('input[type="tel"], input[name*="phone"]', args.phone);
  } catch {}
  
  return { status: "reservation_started", message: "Please complete reservation on the page", url: p.url() };
}

async function modifyReservation(args: { confirmation_number: string; new_pickup_date?: string; new_return_date?: string; new_pickup_location?: string }): Promise<object> {
  const p = await getPage();
  await ensureLoggedIn(p);
  
  await p.goto(`${BASE_URL}/Orders/ModifyReservation`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(2000);
  
  try {
    await p.fill('input[name*="confirmation"], input[name*="order"]', args.confirmation_number);
    await p.click('button:has-text("Find"), button[type="submit"]');
    await p.waitForTimeout(3000);
  } catch {}
  
  if (args.new_pickup_date) {
    try { await p.fill('input[name*="pickup"][type="date"]', args.new_pickup_date); } catch {}
  }
  
  return { confirmation_number: args.confirmation_number, status: "modify_page_loaded", url: p.url() };
}

async function cancelReservation(args: { confirmation_number: string; email?: string }): Promise<object> {
  const p = await getPage();
  
  await p.goto(`${BASE_URL}/Orders/CancelReservation`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(2000);
  
  try {
    await p.fill('input[name*="confirmation"], input[name*="order"]', args.confirmation_number);
    if (args.email) await p.fill('input[type="email"]', args.email);
    await p.click('button:has-text("Find"), button:has-text("Look Up")');
    await p.waitForTimeout(3000);
    await p.click('button:has-text("Cancel"), button:has-text("Confirm Cancel")');
    await p.waitForTimeout(2000);
    return { confirmation_number: args.confirmation_number, status: "cancelled", url: p.url() };
  } catch {
    return { confirmation_number: args.confirmation_number, status: "manual_required", url: p.url() };
  }
}

async function getMovingSupplies(args: { category?: string; location?: string }): Promise<object> {
  const p = await getPage();
  
  await p.goto(`${BASE_URL}/Moving-Supplies`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(2000);
  
  if (args.category) {
    try { await p.click(`a:has-text("${args.category}"), [class*="category"]:has-text("${args.category}")`); await p.waitForTimeout(2000); } catch {}
  }
  
  const supplies = await p.evaluate(() => {
    const results: Array<{ id: string; name: string; price: string; description: string; image: string }> = [];
    const cards = document.querySelectorAll('[class*="product-card"], [class*="supply-card"], .product-item');
    cards.forEach((card, i) => {
      results.push({
        id: `supply-${i}`,
        name: card.querySelector('[class*="name"], h3, h4')?.textContent?.trim() ?? '',
        price: card.querySelector('[class*="price"]')?.textContent?.trim() ?? '',
        description: card.querySelector('[class*="description"], p')?.textContent?.trim() ?? '',
        image: (card.querySelector('img') as HTMLImageElement)?.src ?? '',
      });
    });
    return results.slice(0, 20);
  });
  
  return { category: args.category ?? "all", supplies, count: supplies.length, url: p.url() };
}

async function getStorageUnits(args: { location: string; size?: string }): Promise<object> {
  const p = await getPage();
  
  await p.goto(`${BASE_URL}/Self-Storage`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await p.waitForTimeout(2000);
  
  await p.fill('input[name*="location"], input[placeholder*="City"]', args.location);
  try { await p.click('button:has-text("Search"), button[type="submit"]'); await p.waitForTimeout(3000); } catch {}
  
  const units = await p.evaluate(() => {
    const results: Array<{ id: string; location: string; size: string; price: string; features: string[]; availability: string }> = [];
    const cards = document.querySelectorAll('[class*="storage-card"], [class*="unit-card"]');
    cards.forEach((card, i) => {
      const features: string[] = [];
      card.querySelectorAll('[class*="feature"] li').forEach(f => {
        const t = f.textContent?.trim();
        if (t) features.push(t);
      });
      results.push({
        id: `unit-${i}`,
        location: card.querySelector('[class*="location"], [class*="address"]')?.textContent?.trim() ?? '',
        size: card.querySelector('[class*="size"], [class*="dimensions"]')?.textContent?.trim() ?? '',
        price: card.querySelector('[class*="price"]')?.textContent?.trim() ?? '',
        features: features.slice(0, 5),
        availability: card.querySelector('[class*="avail"]')?.textContent?.trim() ?? 'Available',
      });
    });
    return results.slice(0, 15);
  });
  
  return { location: args.location, units, count: units.length, url: p.url() };
}

const TOOLS: Tool[] = [
  { name: "search_locations", description: "Search U-Haul locations by city, address, or zip code", inputSchema: { type: "object", properties: { query: { type: "string" }, type: { type: "string", description: "Filter by type: truck, storage, dealer" } }, required: ["query"] } },
  { name: "get_truck_availability", description: "Check available trucks for rental by location and date", inputSchema: { type: "object", properties: { pickup_location: { type: "string" }, pickup_date: { type: "string", description: "YYYY-MM-DD" }, return_location: { type: "string" }, return_date: { type: "string" } }, required: ["pickup_location", "pickup_date"] } },
  { name: "get_pricing", description: "Get pricing for a specific truck size and route", inputSchema: { type: "object", properties: { truck_size: { type: "string", description: "10ft, 15ft, 20ft, 26ft, cargo van, pickup" }, pickup_location: { type: "string" }, return_location: { type: "string" }, pickup_date: { type: "string" }, return_date: { type: "string" } }, required: ["truck_size", "pickup_location", "pickup_date"] } },
  { name: "make_reservation", description: "Reserve a U-Haul truck", inputSchema: { type: "object", properties: { truck_size: { type: "string" }, pickup_location: { type: "string" }, return_location: { type: "string" }, pickup_date: { type: "string" }, pickup_time: { type: "string" }, return_date: { type: "string" }, first_name: { type: "string" }, last_name: { type: "string" }, email: { type: "string" }, phone: { type: "string" } }, required: ["truck_size", "pickup_location", "pickup_date", "first_name", "last_name", "email", "phone"] } },
  { name: "modify_reservation", description: "Modify an existing U-Haul reservation", inputSchema: { type: "object", properties: { confirmation_number: { type: "string" }, new_pickup_date: { type: "string" }, new_return_date: { type: "string" }, new_pickup_location: { type: "string" } }, required: ["confirmation_number"] } },
  { name: "cancel_reservation", description: "Cancel a U-Haul reservation", inputSchema: { type: "object", properties: { confirmation_number: { type: "string" }, email: { type: "string" } }, required: ["confirmation_number"] } },
  { name: "get_moving_supplies", description: "Browse moving supplies (boxes, tape, blankets, etc.)", inputSchema: { type: "object", properties: { category: { type: "string", description: "boxes, tape, packing, furniture, dollies" }, location: { type: "string" } } } },
  { name: "get_storage_units", description: "Search for U-Haul self-storage units", inputSchema: { type: "object", properties: { location: { type: "string" }, size: { type: "string", description: "5x5, 5x10, 10x10, 10x15, 10x20, etc." } }, required: ["location"] } },
];

const server = new Server({ name: "mcp-uhaul", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  try {
    let result: object;
    switch (name) {
      case "search_locations": result = await searchLocations(args as any); break;
      case "get_truck_availability": result = await getTruckAvailability(args as any); break;
      case "get_pricing": result = await getPricing(args as any); break;
      case "make_reservation": result = await makeReservation(args as any); break;
      case "modify_reservation": result = await modifyReservation(args as any); break;
      case "cancel_reservation": result = await cancelReservation(args as any); break;
      case "get_moving_supplies": result = await getMovingSupplies(args as any); break;
      case "get_storage_units": result = await getStorageUnits(args as any); break;
      default: return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
    }
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : error}` }], isError: true };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.on("SIGINT", async () => { if (browser) await browser.close(); process.exit(0); });
}
main().catch(console.error);
