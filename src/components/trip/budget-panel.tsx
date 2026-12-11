"use client";

import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/client/http";
import { CURRENCIES, fmtMoney, fmtShort } from "@/lib/format";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, type Expense, type ExpenseCategory } from "@/lib/trip/types";
import { newId, useTrip } from "./store";

interface Fx {
  base: string;
  day: string;
  rates: Record<string, number>;
}

const CATEGORY_ITEMS = EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABEL[c] }));

function CurrencySelect({ value, onChange, id, disabled, extra = [] }: { value: string; onChange: (v: string) => void; id?: string; disabled?: boolean; extra?: string[] }) {
  const items = [...new Set([value, ...extra, ...CURRENCIES])];
  return (
    <Select value={value} onValueChange={(v) => v && onChange(String(v))} disabled={disabled}>
      <SelectTrigger id={id} className="w-full data-[size=default]:h-10" aria-label="Currency">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {items.map((c) => (
          <SelectItem key={c} value={c}>
            {c}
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
      <section className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Spent so far</p>
            <p className="font-heading text-3xl font-semibold tabular-nums">{fmtMoney(total, trip.currency)}</p>
          </div>
          {canEdit ? (
            <div className="w-24">
              <CurrencySelect value={trip.currency} onChange={(currency) => dispatch([{ t: "trip.update", patch: { currency } }])} />
            </div>
          ) : null}
        </div>
        {budget !== null ? (
          <div className="space-y-1.5">
            <Progress value={pct} aria-label="Share of budget spent" className={over ? "[&_[data-slot=progress-indicator]]:bg-destructive" : undefined} />
            <p className="text-sm text-muted-foreground">
              {over ? (
                <span className="text-destructive">{fmtMoney(total - budget, trip.currency)} over</span>
              ) : (
                <>{fmtMoney(budget - total, trip.currency)} left</>
              )}{" "}
              of {fmtMoney(budget, trip.currency)}
            </p>
          </div>
        ) : null}
        {canEdit ? (
          budgetDraft !== null ? (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                saveBudget();
              }}
            >
              <div className="flex-1 space-y-1">
                <Label htmlFor="budget-amount">Budget ({trip.currency})</Label>
                <Input id="budget-amount" type="number" inputMode="decimal" min="0" step="any" value={budgetDraft} onChange={(e) => setBudgetDraft(e.target.value)} autoFocus className="h-10" />
              </div>
              <Button type="submit" className="h-10">
                Save
              </Button>
              <Button type="button" variant="ghost" className="h-10" onClick={() => setBudgetDraft(null)}>
                Cancel
              </Button>
            </form>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setBudgetDraft(budget !== null ? String(budget) : "")}>
              <Wallet /> {budget !== null ? "Change budget" : "Set a budget"}
            </Button>
          )
        ) : null}
        {unconverted ? (
          <p className="text-xs text-muted-foreground">
            {unconverted} {unconverted === 1 ? "expense isn't" : "expenses aren't"} in the total because no exchange rate to {trip.currency} is available right now.
          </p>
        ) : foreign && fx ? (
          <p className="text-xs text-muted-foreground">Other currencies converted at European Central Bank rates from {fmtShort(fx.day)}.</p>
        ) : null}
      </section>

      {byCategory.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">By category</h2>
          <ul className="space-y-2">
            {byCategory.map(([cat, amount]) => (
              <li key={cat} className="space-y-1">
                <div className="flex justify-between gap-3 text-sm">
                  <span>{EXPENSE_CATEGORY_LABEL[cat]}</span>
                  <span className="tabular-nums">{fmtMoney(amount, trip.currency)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-foreground/70" style={{ width: `${total ? (amount / total) * 100 : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-muted-foreground">Expenses</h2>
          {canEdit ? (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus /> Add expense
            </Button>
          ) : null}
        </div>
        {sorted.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No expenses yet.</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {sorted.map((e) => {
              const converted = convert(e);
              return (
                <li key={e.id} className="flex items-center gap-2 py-2 pr-1.5 pl-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{e.description || EXPENSE_CATEGORY_LABEL[e.category]}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[EXPENSE_CATEGORY_LABEL[e.category], e.date ? fmtShort(e.date) : null, memberName(e.paidBy) ? `paid by ${memberName(e.paidBy)}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-medium tabular-nums">{fmtMoney(e.amount, e.currency)}</p>
                    {e.currency !== trip.currency && converted !== null ? (
                      <p className="text-xs text-muted-foreground tabular-nums">≈ {fmtMoney(converted, trip.currency)}</p>
                    ) : null}
                  </div>
                  {canEdit ? (
                    <>
                      <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Edit ${e.description || "expense"}`} onClick={() => setEditing(e)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-muted-foreground"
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
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="exp-amount">Amount</Label>
              <Input id="exp-amount" type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required className="h-10" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-currency">Currency</Label>
              <CurrencySelect id="exp-currency" value={currency} onChange={setCurrency} extra={[trip.currency]} />
            </div>
            <div className="col-span-3 space-y-1.5">
              <Label htmlFor="exp-desc">What was it for?</Label>
              <Input id="exp-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="e.g. Dinner at Ichiran" className="h-10" />
            </div>
            <div className="col-span-3 space-y-1.5 sm:col-span-2">
              <Label htmlFor="exp-category">Category</Label>
              <Select items={CATEGORY_ITEMS} value={category} onValueChange={(v) => v && setCategory(v as ExpenseCategory)}>
                <SelectTrigger id="exp-category" className="w-full data-[size=default]:h-10">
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
            <div className="col-span-3 space-y-1.5 sm:col-span-1">
              <Label htmlFor="exp-date">Date</Label>
              <Input id="exp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10" />
            </div>
            {members.length > 1 ? (
              <div className="col-span-3 space-y-1.5">
                <Label htmlFor="exp-paid">Paid by</Label>
                <Select items={memberItems} value={paidBy} onValueChange={(v) => v && setPaidBy(String(v))}>
                  <SelectTrigger id="exp-paid" className="w-full data-[size=default]:h-10">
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
            <Button type="button" variant="outline" className="h-10" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="h-10" disabled={!valid}>
              {expense ? "Save" : "Add expense"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
