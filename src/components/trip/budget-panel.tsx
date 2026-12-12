"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDownUp, Banknote, Bed, Bus, Car, Fuel, GlassWater, Landmark, Plane, Plus, ShoppingBag, ShoppingBasket, Ticket, Trash2, Utensils, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";
import { api } from "@/lib/client/http";
import { fmtDayHead, fmtMoney, fmtShort } from "@/lib/format";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, type Expense, type ExpenseCategory } from "@/lib/trip/types";
import { CostDialog, CurrencySelect } from "./money";
import { planCosts } from "./reservations";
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

type View = "all" | "day" | "category";
const VIEWS: { id: View; label: string }[] = [
  { id: "all", label: "All" },
  { id: "day", label: "By day" },
  { id: "category", label: "By category" },
];
type Sort = "newest" | "oldest" | "highest" | "lowest";
const SORTS: { value: Sort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "highest", label: "Highest amount" },
  { value: "lowest", label: "Lowest amount" },
];

/** One line of spending: an expense, or a cost entered on a booking or place (then `expense` is null and `id` is the block's). */
interface Row {
  key: string;
  id: string;
  description: string;
  amount: number;
  currency: string;
  category: ExpenseCategory;
  date: string | null;
  paidBy: string | null;
  expense: Expense | null;
}
interface Group {
  key: string;
  title: string | null;
  icon: LucideIcon | null;
  total: number;
  rows: Row[];
}

export function BudgetPanel() {
  const trip = useTrip((s) => s.trip);
  const expenses = useTrip((s) => s.expenses);
  const members = useTrip((s) => s.members);
  const canEdit = useTrip((s) => s.canEdit);
  const isMember = useTrip((s) => !s.shareToken);
  const dispatch = useTrip((s) => s.dispatch);
  const [fx, setFx] = useState<Fx | null>(null);
  const sections = useTrip((s) => s.sections);
  const blocks = useTrip((s) => s.blocks);
  const places = useTrip((s) => s.places);
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [costOn, setCostOn] = useState<Row | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const [view, setView] = useState<View>("all");
  const [sort, setSort] = useState<Sort>("newest");

  /** Everything that counts towards the total: expenses, plus costs entered on bookings and places. */
  const rows = useMemo<Row[]>(
    () => [
      ...expenses.map((e): Row => ({ ...e, key: e.id, expense: e })),
      ...planCosts(sections, blocks, places).map((c): Row => ({ key: `plan:${c.blockId}`, id: c.blockId, description: c.description, amount: c.amount, currency: c.currency, category: c.category, date: c.date, paidBy: null, expense: null })),
    ],
    [expenses, sections, blocks, places],
  );

  const foreign = rows.some((e) => e.currency !== trip.currency);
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
  const convert = (e: { amount: number; currency: string }) => {
    if (e.currency === trip.currency) return e.amount;
    const rate = fx?.base === trip.currency ? fx.rates[e.currency] : undefined;
    return rate ? e.amount / rate : null;
  };

  const { total, unconverted, groups } = useMemo(() => {
    let sum = 0;
    let missing = 0;
    const value = new Map<string, number>();
    for (const r of rows) {
      const v = convert(r);
      if (v === null) missing++;
      else {
        sum += v;
        value.set(r.key, v);
      }
    }
    const worth = (r: Row) => value.get(r.key) ?? 0;
    const byDate = (a: Row, b: Row) => ((a.date ?? "9") < (b.date ?? "9") ? -1 : (a.date ?? "9") > (b.date ?? "9") ? 1 : 0);
    const order: Record<Sort, (a: Row, b: Row) => number> = {
      newest: (a, b) => ((b.date ?? "") < (a.date ?? "") ? -1 : (b.date ?? "") > (a.date ?? "") ? 1 : 0),
      oldest: byDate,
      highest: (a, b) => worth(b) - worth(a),
      lowest: (a, b) => worth(a) - worth(b),
    };
    const sum_ = (list: Row[]) => list.reduce((n, r) => n + worth(r), 0);
    let out: Group[];
    if (view === "all") {
      out = rows.length ? [{ key: "all", title: null, icon: null, total: sum, rows: [...rows].sort(order[sort]) }] : [];
    } else {
      const keyOf = (r: Row) => (view === "day" ? (r.date ?? "") : r.category);
      const map = new Map<string, Row[]>();
      for (const r of rows) map.set(keyOf(r), [...(map.get(keyOf(r)) ?? []), r]);
      out = [...map].map(([key, list]) => ({
        key,
        title: view === "day" ? (key ? fmtDayHead(key) : "No date") : EXPENSE_CATEGORY_LABEL[key as ExpenseCategory],
        icon: view === "category" ? CATEGORY_ICON[key as ExpenseCategory] : null,
        total: sum_(list),
        rows: list.sort(view === "day" ? order.highest : order.oldest),
      }));
      // Days run in trip order with undated spending last; categories run from the biggest down.
      out.sort((a, b) => (view === "day" ? ((a.key || "9") < (b.key || "9") ? -1 : 1) : b.total - a.total));
    }
    return { total: sum, unconverted: missing, groups: out };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, fx, trip.currency, view, sort]);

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

      <section className="space-y-3">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 className="font-heading text-[22px] font-bold tracking-tight">Expenses</h2>
          {canEdit ? (
            <Button className="h-11 px-[18px] text-[15px] font-semibold" onClick={() => setEditing("new")}>
              <Plus /> Add expense
            </Button>
          ) : null}
        </div>
        {rows.length ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 rounded-full bg-secondary p-1" role="tablist" aria-label="Group expenses">
              {VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={view === v.id}
                  onClick={() => setView(v.id)}
                  className={cn(
                    "h-9 rounded-full px-3.5 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    view === v.id ? "bg-card font-bold text-foreground shadow-sm" : "font-semibold text-muted-foreground",
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>
            {view === "all" ? (
              <Select items={SORTS} value={sort} onValueChange={(v) => v && setSort(v as Sort)}>
                <SelectTrigger className="h-11 w-auto gap-2 rounded-full pr-3 pl-3.5 text-sm font-semibold" aria-label="Sort expenses">
                  <ArrowDownUp className="size-4 text-muted-foreground" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {SORTS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>
        ) : null}
        {groups.length === 0 ? (
          <p className="rounded-[22px] border border-dashed border-dash p-6 text-center text-[15px] text-muted-foreground">
            No expenses yet. Costs you add to bookings and places on the plan show up here too.
          </p>
        ) : (
          groups.map((g) => (
            <div key={g.key} className="space-y-2">
              {g.title ? (
                <div className="space-y-1.5 px-1 pt-1.5">
                  <div className="flex items-center gap-2 text-[15px] font-bold">
                    {g.icon ? <g.icon className="size-[18px] text-primary-strong" /> : null}
                    <h3 className="min-w-0 flex-1 truncate">{g.title}</h3>
                    <span className="tabular-nums">{fmtMoney(g.total, trip.currency)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${total ? (g.total / total) * 100 : 0}%` }} />
                  </div>
                </div>
              ) : null}
              <ul className="overflow-hidden rounded-[22px] border bg-card">
                {g.rows.map((e) => {
                  const converted = convert(e);
                  const Icon = CATEGORY_ICON[e.category];
                  const label = e.description || EXPENSE_CATEGORY_LABEL[e.category];
                  const Body = canEdit ? "button" : "div";
                  return (
                    <li key={e.key} className="flex min-h-16 items-center border-t border-border/70 pr-1 first:border-t-0">
                      <Body
                        {...(canEdit
                          ? { type: "button" as const, "aria-label": `Edit ${label}`, onClick: () => (e.expense ? setEditing(e.expense) : setCostOn(e)) }
                          : {})}
                        className={cn(
                          "flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3.5 text-left outline-none",
                          canEdit && "rounded-l-[22px] transition-colors hover:bg-secondary/60 focus-visible:bg-secondary/60",
                          !canEdit && "pr-3",
                        )}
                      >
                        <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-primary-soft text-primary-strong" aria-hidden>
                          <Icon className="size-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-base leading-snug font-semibold break-words">{label}</span>
                          <span className="block text-[13.5px] text-muted-foreground">
                            {[
                              view === "category" ? null : EXPENSE_CATEGORY_LABEL[e.category],
                              view === "day" ? null : e.date ? fmtShort(e.date) : null,
                              memberName(e.paidBy) ? `paid by ${memberName(e.paidBy)}` : null,
                              e.expense ? null : "from the plan",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-base font-bold tabular-nums">{fmtMoney(e.amount, e.currency)}</span>
                          {e.currency !== trip.currency && converted !== null ? (
                            <span className="block text-[13px] text-muted-foreground tabular-nums">≈ {fmtMoney(converted, trip.currency)}</span>
                          ) : null}
                        </span>
                      </Body>
                      {canEdit ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-11 shrink-0 text-muted-foreground"
                          aria-label={`Delete ${label}`}
                          onClick={() =>
                            dispatch([e.expense ? { t: "expense.delete", id: e.id } : { t: "block.update", id: e.id, patch: { data: { cost: null } } }])
                          }
                        >
                          <Trash2 />
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </section>

      {costOn ? (
        <CostDialog
          title={costOn.description}
          cost={{ amount: costOn.amount, currency: costOn.currency }}
          tripCurrency={trip.currency}
          onSave={(cost) => dispatch([{ t: "block.update", id: costOn.id, patch: { data: { cost } } }])}
          onClose={() => setCostOn(null)}
        />
      ) : null}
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
