"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CURRENCIES, currencyFlag } from "@/lib/format";
import type { Cost } from "@/lib/trip/types";

export function CurrencySelect({ value, onChange, id, disabled, extra = [] }: { value: string; onChange: (v: string) => void; id?: string; disabled?: boolean; extra?: string[] }) {
  // Rupees first, then the currencies this trip already uses, then the rest.
  const items = [...new Set([CURRENCIES[0], value, ...extra, ...CURRENCIES])];
  const label = (c: string) => (
    <>
      <span aria-hidden="true">{currencyFlag(c)}</span>
      {c}
    </>
  );
  return (
    <Select value={value} onValueChange={(v) => v && onChange(String(v))} disabled={disabled}>
      <SelectTrigger id={id} className="w-full" aria-label="Currency">
        <SelectValue>{(v) => label(String(v ?? value))}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {items.map((c) => (
          <SelectItem key={c} value={c}>
            {label(c)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Amount and currency side by side. The amount is kept as typed; use `parseCost` to read it. */
export function CostFields({
  idPrefix,
  amount,
  currency,
  tripCurrency,
  onAmount,
  onCurrency,
  autoFocus,
}: {
  idPrefix: string;
  amount: string;
  currency: string;
  tripCurrency: string;
  onAmount: (v: string) => void;
  onCurrency: (v: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <div className="grid grid-cols-5 gap-3">
      <div className="col-span-3 space-y-1.5">
        <Label htmlFor={`${idPrefix}-amount`}>Cost</Label>
        <Input
          id={`${idPrefix}-amount`}
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          placeholder="0"
          value={amount}
          onChange={(e) => onAmount(e.target.value)}
          autoFocus={autoFocus}
        />
      </div>
      <div className="col-span-2 space-y-1.5">
        <Label htmlFor={`${idPrefix}-currency`}>Currency</Label>
        <CurrencySelect id={`${idPrefix}-currency`} value={currency} onChange={onCurrency} extra={[tripCurrency]} />
      </div>
    </div>
  );
}

/** The cost a pair of form values stands for, or null when the amount is empty or not a number. */
export function parseCost(amount: string, currency: string): Cost | null {
  const n = Number(amount);
  return amount.trim() !== "" && Number.isFinite(n) && n >= 0 ? { amount: n, currency } : null;
}

/** Set, change or remove what one thing on the plan costs. */
export function CostDialog({
  title,
  cost,
  tripCurrency,
  onSave,
  onClose,
}: {
  title: string;
  cost: Cost | null;
  tripCurrency: string;
  /** null removes the cost. */
  onSave: (cost: Cost | null) => void;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(cost ? String(cost.amount) : "");
  const [currency, setCurrency] = useState(cost?.currency ?? tripCurrency);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(parseCost(amount, currency));
            onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>Cost</DialogTitle>
            <DialogDescription>{title}. It is added to the trip budget.</DialogDescription>
          </DialogHeader>
          <CostFields idPrefix="cost" amount={amount} currency={currency} tripCurrency={tripCurrency} onAmount={setAmount} onCurrency={setCurrency} autoFocus />
          <DialogFooter>
            {cost ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive sm:mr-auto"
                onClick={() => {
                  onSave(null);
                  onClose();
                }}
              >
                Remove cost
              </Button>
            ) : null}
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
