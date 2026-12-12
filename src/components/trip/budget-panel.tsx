"use client";

import { useEffect, useMemo, useState } from "react";
import { Banknote, Bed, Bus, Car, Fuel, GlassWater, Landmark, Pencil, Plane, Plus, ShoppingBag, ShoppingBasket, Ticket, Trash2, Utensils, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";
import { api } from "@/lib/client/http";
import { CURRENCIES, currencyFlag, fmtMoney, fmtShort } from "@/lib/format";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, type Expense, type ExpenseCategory } from "@/lib/trip/types";
import { newId, useTrip } from "./store";

interface Fx {
  base: string;
  day: string;
  rates: Record<string, number>;
}

const CATEGORY_ITEMS = EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABEL[c] }));

const CATEGORY_ICON: Record<ExpenseCategory, LucideIcon> = {
  flights: Plane,
  lodging: Bed,
  carRental: Car,
  transit: Bus,
  food: Utensils,
  drinks: GlassWater,
  sightseeing: Landmark,
  activities: Ticket,
  shopping: ShoppingBag,
  fuel: Fuel,
  groceries: ShoppingBasket,
  other: Banknote,
};

function CurrencySelect({ value, onChange, id, disabled, extra = [] }: { value: string; onChange: (v: string) => void; id?: string; disabled?: boolean; extra?: string[] }) {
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

export function BudgetPanel() {
  const trip = useTrip((s) => s.trip);
  const expenses = useTrip((s) => s.expenses);
  const members = useTrip((s) => s.members);
  const canEdit = useTrip((s) => s.canEdit);
  const isMember = useTrip((s) => !s.shareToken);
  const dispatch = useTrip((s) => s.dispatch);
  const [fx, setFx] = useState<Fx | null>(null);
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);

  const foreign = expenses.some((e) => e.currency !== trip.currency);
  useEffect(() => {
    if (!foreign || !isMember) return;
    let live = true;
    api<{ fx: Fx | null }>(`/api/fx?base=${trip.currency}`)
      .then((r) => live && setFx(r.fx))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [foreign, trip.currency, isMember]);

  /** Amount in the trip's currency, or null when no exchange rate is available. */
  const convert = (e: Expense) => {
    if (e.currency === trip.currency) return e.amount;
    const rate = fx?.base === trip.currency ? fx.rates[e.currency] : undefined;
    return rate ? e.amount / rate : null;
  };

  const { total, byCategory, unconverted } = useMemo(() => {
    let sum = 0;
    let missing = 0;
    const cats = new Map<ExpenseCategory, number>();
    for (const e of expenses) {
      const v = convert(e);
      if (v === null) {
        missing++;
        continue;
      }
      sum += v;
      cats.set(e.category, (cats.get(e.category) ?? 0) + v);
    }
    return { total: sum, byCategory: [...cats].sort((a, b) => b[1] - a[1]), unconverted: missing };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, fx, trip.currency]);

  const sorted = useMemo(() => [...expenses].sort((a, b) => ((b.date ?? "") < (a.date ?? "") ? -1 : (b.date ?? "") > (a.date ?? "") ? 1 : 0)), [expenses]);
  const budget = trip.budgetAmount;
  const pct = budget ? Math.min(100, (total / budget) * 100) : 0;
  const over = budget !== null && total > budget;
  const memberName = (id: string | null) => members.find((m) => m.userId === id)?.name;

  const saveBudget = () => {
    if (budgetDraft === null) return;
    const n = Number(budgetDraft);
    dispatch([{ t: "trip.update", patch: { budgetAmount: budgetDraft.trim() && Number.isFinite(n) && n > 0 ? n : null } }]);
    setBudgetDraft(null);
  };

  return (
    <div className="space-y-6 p-4 pb-28 lg:pb-10">
      <section aria-label="Budget summary" className="space-y-4 rounded-[22px] bg-primary p-5 text-primary-foreground">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Spent so far</p>
            <p className="font-heading text-4xl font-bold tracking-tight tabular-nums">{fmtMoney(total, trip.currency)}</p>
            {budget !== null ? <p className="text-[15px]">of {fmtMoney(budget, trip.currency)} budget</p> : null}
          </div>
          {canEdit ? (
            <div className="w-32 shrink-0 text-foreground">
              <CurrencySelect value={trip.currency} onChange={(currency) => dispatch([{ t: "trip.update", patch: { currency } }])} />
            </div>
          ) : null}
        </div>
        {budget !== null ? (
          <div className="space-y-2.5">
            <Progress
              value={pct}
              aria-label="Share of budget spent"
              className={cn("[&_[data-slot=progress-track]]:h-2.5 [&_[data-slot=progress-track]]:bg-primary-foreground/25", over ? "[&_[data-slot=progress-indicator]]:bg-coral" : "[&_[data-slot=progress-indicator]]:bg-sun")}
            />
            <p className="flex justify-between gap-3 text-sm font-semibold">
              <span>{Math.round(pct)}% used</span>
              {over ? <span>{fmtMoney(total - budget, trip.currency)} over</span> : <span>{fmtMoney(budget - total, trip.currency)} left</span>}
            </p>
          </div>
        ) : null}
        {canEdit ? (
          budgetDraft !== null ? (
            <form
              className="flex flex-wrap items-end gap-2 rounded-[18px] bg-card p-3 text-foreground"
              onSubmit={(e) => {
                e.preventDefault();
                saveBudget();
              }}
            >
              <div className="min-w-0 flex-1 basis-40 space-y-1.5">
                <Label htmlFor="budget-amount">Budget ({trip.currency})</Label>
                <Input id="budget-amount" type="number" inputMode="decimal" min="0" step="any" value={budgetDraft} onChange={(e) => setBudgetDraft(e.target.value)} autoFocus />
              </div>
              <Button type="submit" className="h-12 px-6 text-base font-semibold">
                Save
              </Button>
              <Button type="button" variant="secondary" className="h-12 px-5 text-base font-semibold" onClick={() => setBudgetDraft(null)}>
                Cancel
              </Button>
            </form>
          ) : (
            <Button variant="secondary" className="h-11 px-5 text-sm font-semibold" onClick={() => setBudgetDraft(budget !== null ? String(budget) : "")}>
              <Wallet /> {budget !== null ? "Change budget" : "Set a budget"}
            </Button>
          )
        ) : null}
        {unconverted ? (
          <p className="text-[13px] text-primary-foreground/85">
            {unconverted} {unconverted === 1 ? "expense isn't" : "expenses aren't"} in the total because no exchange rate to {trip.currency} is available right now.
          </p>
        ) : foreign && fx ? (
          <p className="text-[13px] text-primary-foreground/85">Other currencies converted at European Central Bank rates from {fmtShort(fx.day)}.</p>
        ) : null}
      </section>

      {byCategory.length ? (
        <section className="space-y-3">
          <h2 className="font-heading text-[22px] font-bold tracking-tight">By category</h2>
          <ul className="space-y-3.5 rounded-[22px] border bg-card p-4">
            {byCategory.map(([cat, amount]) => (
              <li key={cat} className="space-y-1.5">
                <div className="flex justify-between gap-3 text-[15px] font-semibold">
                  <span>{EXPENSE_CATEGORY_LABEL[cat]}</span>
                  <span className="tabular-nums">{fmtMoney(amount, trip.currency)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${total ? (amount / total) * 100 : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 className="font-heading text-[22px] font-bold tracking-tight">Expenses</h2>
          {canEdit ? (
            <Button className="h-11 px-[18px] text-[15px] font-semibold" onClick={() => setEditing("new")}>
              <Plus /> Add expense
            </Button>
          ) : null}
        </div>
        {sorted.length === 0 ? (
          <p className="rounded-[22px] border border-dashed border-dash p-6 text-center text-[15px] text-muted-foreground">No expenses yet.</p>
        ) : (
          <ul className="overflow-hidden rounded-[22px] border bg-card">
            {sorted.map((e) => {
              const converted = convert(e);
              const Icon = CATEGORY_ICON[e.category];
              return (
                <li key={e.id} className="flex min-h-16 items-center gap-3 border-t border-border/70 py-2 pr-2 pl-3.5 first:border-t-0">
                  <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-primary-soft text-primary-strong" aria-hidden>
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold">{e.description || EXPENSE_CATEGORY_LABEL[e.category]}</p>
                    <p className="truncate text-[13.5px] text-muted-foreground">
                      {[EXPENSE_CATEGORY_LABEL[e.category], e.date ? fmtShort(e.date) : null, memberName(e.paidBy) ? `paid by ${memberName(e.paidBy)}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-base font-bold tabular-nums">{fmtMoney(e.amount, e.currency)}</p>
                    {e.currency !== trip.currency && converted !== null ? (
                      <p className="text-[13px] text-muted-foreground tabular-nums">≈ {fmtMoney(converted, trip.currency)}</p>
                    ) : null}
                  </div>
                  {canEdit ? (
                    <>
                      <Button variant="ghost" size="icon-sm" className="size-11 text-muted-foreground" aria-label={`Edit ${e.description || "expense"}`} onClick={() => setEditing(e)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="size-11 text-muted-foreground"
                        aria-label={`Delete ${e.description || "expense"}`}
                        onClick={() => dispatch([{ t: "expense.delete", id: e.id }])}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editing ? <ExpenseDialog expense={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function ExpenseDialog({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const trip = useTrip((s) => s.trip);
  const members = useTrip((s) => s.members);
  const userId = useTrip((s) => s.userId);
  const dispatch = useTrip((s) => s.dispatch);
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [currency, setCurrency] = useState(expense?.currency ?? trip.currency);
  const [category, setCategory] = useState<ExpenseCategory>(expense?.category ?? "food");
  const [date, setDate] = useState(expense?.date ?? "");
  const [paidBy, setPaidBy] = useState<string>(expense?.paidBy ?? userId ?? "");
  const value = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(value) && value >= 0;
  const memberItems = members.map((m) => ({ value: m.userId, label: m.name }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const fields = { description: description.trim(), amount: value, currency, category, date: date || null, paidBy: paidBy || null };
    dispatch([expense ? { t: "expense.update", id: expense.id, patch: fields } : { t: "expense.create", expense: { id: newId(), ...fields } }]);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{expense ? "Edit expense" : "Add expense"}</DialogTitle>
            <DialogDescription>Amounts in other currencies are converted to {trip.currency} for the total.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-6 gap-4">
            <div className="col-span-3 space-y-1.5 sm:col-span-4">
              <Label htmlFor="exp-amount">Amount</Label>
              <Input id="exp-amount" type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
            </div>
            <div className="col-span-6 space-y-1.5 sm:col-span-4">
              <Label htmlFor="exp-currency">Currency</Label>
              <CurrencySelect id="exp-currency" value={currency} onChange={setCurrency} extra={[trip.currency]} />
            </div>
            <div className="col-span-6 space-y-1.5">
              <Label htmlFor="exp-desc">What was it for?</Label>
              <Input id="exp-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="e.g. Dinner at Ichiran" />
            </div>
            <div className="col-span-6 space-y-1.5 sm:col-span-4">
              <Label htmlFor="exp-category">Category</Label>
              <Select items={CATEGORY_ITEMS} value={category} onValueChange={(v) => v && setCategory(v as ExpenseCategory)}>
                <SelectTrigger id="exp-category" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {CATEGORY_ITEMS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-6 space-y-1.5 sm:col-span-2">
              <Label htmlFor="exp-date">Date</Label>
              <Input id="exp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            {members.length > 1 ? (
              <div className="col-span-6 space-y-1.5">
                <Label htmlFor="exp-paid">Paid by</Label>
                <Select items={memberItems} value={paidBy} onValueChange={(v) => v && setPaidBy(String(v))}>
                  <SelectTrigger id="exp-paid" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {memberItems.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid}>
              {expense ? "Save" : "Add expense"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
