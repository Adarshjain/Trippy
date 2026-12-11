import { BedDouble, Bus, Car, Plane, Sailboat, Ship, TrainFront, type LucideIcon } from "lucide-react";
import { fmtDateTime, fmtShort } from "@/lib/format";
import type { Block, FlightData, LodgingData, RentalCarData, ReservationType, TransitData } from "@/lib/trip/types";

export const RESERVATION_META: Record<ReservationType, { label: string; icon: LucideIcon }> = {
  flight: { label: "Flight", icon: Plane },
  lodging: { label: "Lodging", icon: BedDouble },
  rentalCar: { label: "Rental car", icon: Car },
  train: { label: "Train", icon: TrainFront },
  bus: { label: "Bus", icon: Bus },
  ferry: { label: "Ferry", icon: Ship },
  cruise: { label: "Cruise", icon: Sailboat },
};

/** Title and detail lines for a reservation card. */
export function summarize(block: Block): { title: string; lines: string[]; confirmation?: string; notes?: string } {
  const type = block.type as ReservationType;
  const label = RESERVATION_META[type].label;
  if (type === "flight") {
    const d = block.data as FlightData;
    const route = d.from && d.to ? `${d.from.iata} → ${d.to.iata}` : d.from ? `From ${d.from.iata}` : d.to ? `To ${d.to.iata}` : "";
    const name = [d.airline, d.flightNumber].filter(Boolean).join(" ");
    return {
      title: [name || label, route].filter(Boolean).join(" · "),
      lines: [
        d.departAt ? `Departs ${fmtDateTime(d.departAt)}${d.from ? ` · ${d.from.city || d.from.name}` : ""}` : "",
        d.arriveAt ? `Arrives ${fmtDateTime(d.arriveAt)}${d.to ? ` · ${d.to.city || d.to.name}` : ""}` : "",
      ].filter(Boolean),
      confirmation: d.confirmation,
      notes: d.notes,
    };
  }
  if (type === "lodging") {
    const d = block.data as LodgingData;
    const stay = d.checkIn && d.checkOut ? `${fmtShort(d.checkIn)} – ${fmtShort(d.checkOut)}` : d.checkIn ? `Check-in ${fmtShort(d.checkIn)}` : "";
    return { title: d.name || label, lines: [stay, d.address ?? ""].filter(Boolean), confirmation: d.confirmation, notes: d.notes };
  }
  if (type === "rentalCar") {
    const d = block.data as RentalCarData;
    return {
      title: d.company || label,
      lines: [
        d.pickUpAt || d.pickUpLocation ? `Pick-up ${[fmtDateTime(d.pickUpAt), d.pickUpLocation].filter(Boolean).join(" · ")}` : "",
        d.dropOffAt || d.dropOffLocation ? `Drop-off ${[fmtDateTime(d.dropOffAt), d.dropOffLocation].filter(Boolean).join(" · ")}` : "",
      ].filter(Boolean),
      confirmation: d.confirmation,
      notes: d.notes,
    };
  }
  const d = block.data as TransitData;
  const route = d.from && d.to ? `${d.from} → ${d.to}` : (d.from ?? d.to ?? "");
  const name = [d.carrier, d.number].filter(Boolean).join(" ");
  return {
    title: [name || label, route].filter(Boolean).join(" · "),
    lines: [d.departAt ? `Departs ${fmtDateTime(d.departAt)}` : "", d.arriveAt ? `Arrives ${fmtDateTime(d.arriveAt)}` : ""].filter(Boolean),
    confirmation: d.confirmation,
    notes: d.notes,
  };
}
