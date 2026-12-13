import { describe, expect, it } from "vitest";
import { decodePolyline, encodePolyline, haversineMeters } from "@/lib/geo";
import { AI_IMPORT_PROMPT, parseAiItinerary } from "@/lib/import/ai";
import { countPlaces, importPlanSchema } from "@/lib/import/plan";
import { wanderlogToPlan, extractWanderlogTrip } from "@/lib/import/wanderlog";
import { deltaToDoc, docToText, textToDoc } from "@/lib/rich";
import { hoursWarning } from "@/lib/trip/hours";
import { optimizeOrder, pathCost } from "@/lib/trip/optimize";
import type { OpeningPeriod } from "@/lib/trip/types";

const daily = (open: number, close: number, closed: number[] = []): OpeningPeriod[] =>
  [0, 1, 2, 3, 4, 5, 6].filter((d) => !closed.includes(d)).map((d) => ({ open: { day: d, hour: open, minute: 0 }, close: { day: d, hour: close, minute: 0 } }));

describe("opening hours", () => {
  // 2027-03-09 is a Tuesday.
  it("flags a closed weekday", () => {
    expect(hoursWarning(daily(9, 18, [2]), "2027-03-09")).toEqual({ kind: "closedDay" });
    expect(hoursWarning(daily(9, 18, [2]), "2027-03-10")).toBeNull();
  });
  it("flags a visit outside opening times", () => {
    expect(hoursWarning(daily(9, 18), "2027-03-10", "20:00")).toEqual({ kind: "closedAtTime" });
    expect(hoursWarning(daily(9, 18), "2027-03-10", "10:00", "11:00")).toBeNull();
  });
  it("handles late-night and round-the-clock hours", () => {
    const bar: OpeningPeriod[] = [{ open: { day: 1, hour: 18, minute: 0 }, close: { day: 2, hour: 2, minute: 0 } }];
    expect(hoursWarning(bar, "2027-03-08", "23:30")).toBeNull(); // Monday night
    expect(hoursWarning(bar, "2027-03-09")).toEqual({ kind: "closedDay" }); // Tuesday: only the spill-over
    expect(hoursWarning([{ open: { day: 0, hour: 0, minute: 0 } }], "2027-03-09", "03:00")).toBeNull();
    expect(hoursWarning(undefined, "2027-03-09")).toBeNull();
  });
});

describe("route optimiser", () => {
  const line = (xs: number[]) => xs.map((a) => xs.map((b) => Math.abs(a - b)));
  it("finds the shortest order with the first stop fixed", () => {
    const m = line([0, 9, 2, 7, 4]);
    const order = optimizeOrder(m);
    expect(order).toEqual([0, 2, 4, 3, 1]);
  });
  it("respects a fixed last stop", () => {
    const order = optimizeOrder(line([0, 9, 2, 7, 1]), { fixEnd: true });
    expect(order[0]).toBe(0);
    expect(order[order.length - 1]).toBe(4);
  });
  it("is never worse than the given order, including for many stops", () => {
    const xs = Array.from({ length: 16 }, (_, i) => (i * 37) % 23);
    const m = line(xs);
    const order = optimizeOrder(m);
    expect([...order].sort((a, b) => a - b)).toEqual(xs.map((_, i) => i));
    expect(pathCost(m, order)).toBeLessThanOrEqual(pathCost(m, xs.map((_, i) => i)));
  });
});

describe("geo", () => {
  it("round-trips polylines", () => {
    const pts = [{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }];
    expect(encodePolyline(pts)).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(decodePolyline(encodePolyline(pts))).toEqual(pts);
  });
  it("measures distance", () => {
    const d = haversineMeters({ lat: 48.8584, lng: 2.2945 }, { lat: 48.8606, lng: 2.3376 });
    expect(d).toBeGreaterThan(3000);
    expect(d).toBeLessThan(3400);
  });
});

describe("rich text", () => {
  it("converts Quill deltas", () => {
    const doc = deltaToDoc({
      ops: [
        { insert: "Took the Metro to " },
        { insert: "Etoile", attributes: { italic: true } },
        { insert: "\nFirst" },
        { insert: "\n", attributes: { list: "bullet" } },
        { insert: "Second" },
        { insert: "\n", attributes: { list: "bullet" } },
      ],
    })!;
    expect(doc.content!.map((n) => n.type)).toEqual(["paragraph", "bulletList"]);
    expect(doc.content![0].content![1].marks).toEqual([{ type: "italic" }]);
    expect(doc.content![1].content).toHaveLength(2);
    expect(deltaToDoc('{"ops":[{"insert":"\\n"}]}')).toBeNull();
    expect(docToText(textToDoc("a\nb"))).toBe("a\nb");
  });
});

describe("AI chat import", () => {
  const reply = `Here you go!\n\`\`\`json\n${JSON.stringify({
    trippy: 1,
    title: "Tokyo",
    startDate: "2027-03-10",
    endDate: "2027-03-11",
    currency: "jpy",
    days: [
      { date: "2027-03-10", title: "Asakusa", items: [{ place: "Sensō-ji", city: "Tokyo, Japan", start: "9:00", end: "10:30", note: "Go early" }, { note: "Train to Ueno" }] },
      { title: "Shibuya", items: [{ place: "Shibuya Crossing", city: "Tokyo, Japan" }, { checklist: ["Buy Suica", ""] }] },
    ],
    lists: [{ title: "Food", items: [{ place: "Ichiran", city: "Tokyo, Japan" }] }],
  })}\n\`\`\`\nEnjoy.`;
  it("parses a chatbot reply into a valid plan", () => {
    const { plan, warnings } = parseAiItinerary(reply);
    expect(warnings).toEqual([]);
    expect(importPlanSchema.safeParse(plan).success).toBe(true);
    expect(plan).toMatchObject({ title: "Tokyo", startDate: "2027-03-10", endDate: "2027-03-11", currency: "JPY" });
    expect(plan.sections.map((s) => [s.kind, s.date])).toEqual([["list", null], ["day", "2027-03-10"], ["day", "2027-03-11"]]);
    expect(plan.sections[1].items[0]).toMatchObject({ type: "place", query: "Sensō-ji, Tokyo, Japan", startTime: "09:00", endTime: "10:30" });
    expect(plan.sections[2].items[1]).toEqual({ type: "checklist", items: [{ text: "Buy Suica" }] });
  });
  it("imports undated days as lists and says so", () => {
    const { plan, warnings } = parseAiItinerary('{"title":"X","days":[{"title":"Old town","items":[{"place":"Castle","city":"Prague"}]}]}');
    expect(plan.startDate).toBeNull();
    expect(plan.sections[0]).toMatchObject({ kind: "list", title: "Day 1: Old town" });
    expect(warnings).toHaveLength(1);
  });
  it("rejects junk with a readable message", () => {
    expect(() => parseAiItinerary("hello")).toThrow(/JSON/);
    expect(() => parseAiItinerary('{"title": "x", ')).toThrow();
    expect(() => parseAiItinerary('{"title":"x","days":[]}')).toThrow(/no places/);
    expect(AI_IMPORT_PROMPT).toContain('"trippy": 1');
  });
});

describe("Wanderlog import", () => {
  const trip = {
    title: "Paris",
    startDate: "2027-05-01",
    endDate: "2027-05-02",
    itinerary: {
      budget: { amount: { amount: 900, currencyCode: "EUR" }, expenses: [{ amount: { amount: 12.5, currencyCode: "EUR" }, category: "food", description: "Crêpes", date: "2027-05-01" }] },
      sections: [
        { type: "textOnly", mode: "placeList", heading: "About", text: { ops: [{ insert: "Intro text\n" }] }, blocks: [] },
        { type: "normal", mode: "placeList", heading: "Ideas", text: '{"ops":[{"insert":"\\n"}]}', placeMarkerColor: "#e23e57", blocks: [
          { type: "place", place: { name: "Louvre", place_id: "ChIJ123", geometry: { location: { lat: 48.86, lng: 2.33 } }, formatted_address: "Paris" }, text: { ops: [{ insert: "Book ahead\n" }] }, startTime: "10:00", endTime: "12:00" },
          { type: "note", text: { ops: [{ insert: "A note\n" }] } },
        ] },
        { type: "normal", mode: "dayPlan", date: "2027-05-01", heading: "", blocks: [{ type: "checklist", items: [{ text: "Tickets", checked: true }] }] },
        { type: "attachments", mode: "placeList", blocks: [{ type: "attachment" }] },
        { type: "normal", mode: "dayPlan", date: "2027-05-02", heading: "", blocks: [{ type: "story" }] },
      ],
    },
  };
  it("converts a trip and reports what it skipped", () => {
    const { plan, warnings } = wanderlogToPlan(trip);
    expect(importPlanSchema.safeParse(plan).success).toBe(true);
    expect(plan).toMatchObject({ title: "Paris", startDate: "2027-05-01", endDate: "2027-05-02", currency: "EUR", budgetAmount: 900 });
    expect(plan.sections.map((s) => [s.kind, s.title, s.items.length])).toEqual([
      ["list", "About", 0], ["list", "Ideas", 2], ["day", "", 1], ["day", "", 0],
    ]);
    expect(plan.sections[1].items[0]).toMatchObject({ type: "place", placeId: "ChIJ123", name: "Louvre", lat: 48.86, startTime: "10:00" });
    expect(plan.sections[2].items[0]).toEqual({ type: "checklist", title: undefined, items: [{ text: "Tickets", done: true }] });
    expect(plan.expenses).toHaveLength(1);
    expect(warnings.sort()).toEqual(["Skipped 1 attachments section (not supported by the importer yet).", "Skipped 1 story item (not supported by the importer yet)."]);
  });
  describe("bookings", () => {
    const place = (name: string, id: string) => ({ name, place_id: id, geometry: { location: { lat: 1.5, lng: 2.5 } }, formatted_address: `${name} street` });
    const bookings = {
      title: "Trip",
      itinerary: {
        sections: [
          { type: "hotels", mode: "placeList", heading: "Where we stay", blocks: [
            { type: "place", place: place("Hotel Aurora", "p1"), hotel: { checkIn: "2027-05-01", checkOut: "2027-05-03", confirmationNumber: "ABC123", travelerNames: ["Ann", "Bo"] }, text: { ops: [{ insert: "Late arrival\n" }] } },
            { type: "place", place: { name: "Bare Inn" } },
            { type: "place", place: {} },
          ] },
          { type: "transit", mode: "placeList", heading: "", blocks: [
            { type: "train", carrier: "Rail Co", depart: { place: place("Alpha", "s1"), time: "08:15", date: "2027-05-01" }, arrive: { place: { name: "Beta" }, time: "11:40", date: "2027-05-01" }, confirmationNumber: "T9", text: { ops: [{ insert: "\n" }] } },
            { type: "bus", carrier: null, depart: { place: { name: "Beta" }, date: "2027-05-02" }, arrive: {}, confirmationNumber: "" },
            { type: "ferry" },
            { type: "attachment" },
          ] },
        ],
      },
    };
    it("turns hotels and transit into reservation items", () => {
      const { plan, warnings } = wanderlogToPlan(bookings);
      expect(importPlanSchema.safeParse(plan).success).toBe(true);
      expect(plan.sections.map((s) => [s.kind, s.title, s.items.length])).toEqual([["list", "Where we stay", 2], ["list", "Transit", 3]]);
      expect(plan.sections[0].items[0]).toMatchObject({
        type: "reservation", kind: "lodging", name: "Hotel Aurora", placeId: "p1", address: "Hotel Aurora street", lat: 1.5, lng: 2.5,
        checkIn: "2027-05-01", checkOut: "2027-05-03", confirmation: "ABC123", notes: "Traveler names: Ann, Bo\nLate arrival",
      });
      expect(plan.sections[0].items[1]).toMatchObject({ kind: "lodging", name: "Bare Inn", checkIn: null, checkOut: null, confirmation: undefined, notes: undefined });
      expect(plan.sections[1].items[0]).toMatchObject({
        kind: "train", carrier: "Rail Co", from: "Alpha", to: "Beta", departAt: "2027-05-01T08:15", arriveAt: "2027-05-01T11:40", confirmation: "T9", notes: undefined,
      });
      // A stop that was picked as a place keeps its spot on the map; one that is only a name has none.
      expect(plan.sections[1].items[0]).toMatchObject({ fromPlace: { placeId: "s1", name: "Alpha", address: "Alpha street", lat: 1.5, lng: 2.5 }, toPlace: null });
      // A date without a time is kept in the notes rather than given an invented time.
      expect(plan.sections[1].items[1]).toMatchObject({ kind: "bus", from: "Beta", departAt: null, arriveAt: null, carrier: undefined, notes: "Departs on 2027-05-02 (time not set)" });
      expect(plan.sections[1].items[2]).toMatchObject({ kind: "ferry", from: undefined, departAt: null });
      expect(warnings).toEqual(["Skipped 1 attachment item (not supported by the importer yet)."]);
      expect(countPlaces(plan)).toBe(0);
    });
    it("drops empty hotel and transit sections", () => {
      const t = { title: "T", itinerary: { sections: [{ type: "hotels", blocks: [] }, { type: "transit", blocks: [{ type: "story" }] }, { type: "normal", mode: "placeList", heading: "A", blocks: [{ type: "note", text: { ops: [{ insert: "x\n" }] } }] }] } };
      const { plan, warnings } = wanderlogToPlan(t);
      expect(plan.sections.map((s) => s.title)).toEqual(["A"]);
      expect(warnings).toEqual(["Skipped 1 story item (not supported by the importer yet)."]);
    });
    it("brings over flights, rental cars and cruises", () => {
      const port = (name: string) => ({ place: { name }, date: "2027-06-01", time: "17:00" });
      const t = {
        title: "T",
        itinerary: {
          sections: [
            { type: "flights", heading: "", blocks: [
              {
                type: "flight", flightInfo: { airline: { iata: "6e", name: "IndiGo" }, number: 5321 },
                depart: { type: "depart", airport: { iata: "MAA", cityName: "Chennai" }, date: "2027-05-01", time: "06:15" },
                arrive: { type: "arrive", airport: { iata: "GOI", cityName: "Goa" }, date: "2027-05-01T00:00:00.000Z", time: "2027-05-01T07:50:00" },
                confirmationNumber: " QX7K2P ", travelerNames: ["Ann"], text: { ops: [{ insert: "Window seat\n" }] },
              },
              { type: "flight", flightInfo: { airline: { iata: "AI" }, number: "AI 101" }, depart: { airport: null, date: "2027-05-09", time: null }, arrive: {} },
            ] },
            { type: "rentalCars", heading: "Wheels", blocks: [
              { type: "rentalCar", pickUp: { place: { name: "Goa Airport desk" }, date: "2027-05-01", time: "09:00" }, dropOff: { place: { formatted_address: "Panaji, Goa" }, date: "2027-05-04", time: "18:30:00" }, confirmationNumber: "RC1" },
            ] },
            { type: "cruise", heading: "", blocks: [
              { type: "cruise", shipName: "Sea Star", cruiseLine: "Blue Line", voyageNumber: "V12", depart: port("Mumbai"), arrive: { place: { name: "Kochi" }, date: "2027-06-04" }, portsOfCall: [port("Goa"), port("Mangaluru"), {}] },
            ] },
            { type: "normal", mode: "dayPlan", date: "2027-05-01", heading: "", blocks: [{ type: "flight", flightInfo: { number: "" } }] },
          ],
        },
      };
      const { plan, warnings } = wanderlogToPlan(t);
      expect(warnings).toEqual([]);
      expect(importPlanSchema.safeParse(plan).success).toBe(true);
      expect(plan.sections.map((s) => [s.kind, s.title, s.items.length])).toEqual([["list", "Flights", 2], ["list", "Wheels", 1], ["list", "Cruises", 1], ["day", "", 1]]);
      expect(plan.sections[0].items[0]).toEqual({
        type: "reservation", kind: "flight", carrier: "IndiGo", number: "6E 5321", fromCode: "MAA", toCode: "GOI", from: "Chennai", to: "Goa",
        departAt: "2027-05-01T06:15", arriveAt: "2027-05-01T07:50", confirmation: "QX7K2P", notes: "Traveler names: Ann\nWindow seat",
      });
      // No airports and no time: the number and date still come over, the date in the notes.
      expect(plan.sections[0].items[1]).toMatchObject({ kind: "flight", carrier: undefined, number: "AI 101", fromCode: undefined, departAt: null, arriveAt: null, notes: "Departs on 2027-05-09 (time not set)" });
      expect(plan.sections[1].items[0]).toMatchObject({ kind: "rentalCar", from: "Goa Airport desk", to: "Panaji, Goa", departAt: "2027-05-01T09:00", arriveAt: "2027-05-04T18:30", confirmation: "RC1", notes: undefined });
      expect(plan.sections[2].items[0]).toMatchObject({
        kind: "cruise", carrier: "Blue Line", number: "V12", from: "Mumbai", to: "Kochi", departAt: "2027-06-01T17:00", arriveAt: null,
        notes: "Ship: Sea Star\nStopping in Goa, Mangaluru\nArrives on 2027-06-04 (time not set)",
      });
      expect(plan.sections[3].items[0]).toMatchObject({ type: "reservation", kind: "flight", number: undefined });
    });
  });
  it("reads the trip out of a saved page", () => {
    const html = `<html><script>\n window.__MOBX_STATE__ = ${JSON.stringify({ a: { s: "}</x>{" }, tripPlanStore: { data: { tripPlan: trip } } })};\n window.__OTHER__ = {};</script></html>`;
    expect(extractWanderlogTrip(html).title).toBe("Paris");
    expect(() => extractWanderlogTrip("<html></html>")).toThrow(/Wanderlog/);
  });
});
