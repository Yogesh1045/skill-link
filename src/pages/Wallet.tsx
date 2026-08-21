import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Wallet as WalletIcon, ArrowDownLeft, ArrowUpRight, Lock, ShieldAlert,
  Building2, Plus, Loader2, Info,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useApp } from "@/store/AppStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageTransition, Stagger, Reveal } from "@/components/motion";
import { PageHeader, StatCard, EmptyState, money, timeAgo } from "@/components/common";
import { cn } from "@/lib/utils";
import type { WalletTransaction } from "@/lib/types";

/**
 * The in-app wallet behind the escrow flow.
 *
 * No real money moves: this is a ledger on the local server so the trust
 * sequence in the blueprint — poster funds, work approved, acceptor paid —
 * works end to end without a payment gateway.
 */
export default function Wallet() {
  const { wallet, refreshWallet, myTasks, assignedTasks } = useApp();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  const held = [...myTasks].filter((t) => t.escrow?.funded && !t.escrow.releasedAt);
  const heldTotal = held.reduce((sum, t) => sum + t.escrow.amount, 0);
  const incoming = assignedTasks
    .filter((t) => t.escrow?.funded && !t.escrow.releasedAt)
    .reduce((sum, t) => sum + t.escrow.amount, 0);

  const topUp = async () => {
    const value = Number(amount);
    if (!value || value <= 0) return;
    setBusy(true);
    try {
      await api.users.topUp(value);
      await refreshWallet();
      setAmount("");
      toast.success(`${money(value)} added`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't top up.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageTransition>
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Money"
          title="Wallet"
          subtitle="Fund escrow before work starts; it only reaches the other side once every step is approved."
        />

        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-primary/25 bg-primary/[0.06] px-4 py-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p className="text-sm text-muted-foreground">
            This wallet is simulated — no real money moves anywhere. It exists so the
            escrow flow can be demonstrated end to end on your own server.
          </p>
        </div>

        <Stagger className="grid gap-4 sm:grid-cols-3">
          <Reveal><StatCard label="Balance" value={wallet.balance} icon={WalletIcon} /></Reveal>
          <Reveal><StatCard label="Held in escrow" value={heldTotal} icon={Lock} hue="var(--warning)" /></Reveal>
          <Reveal><StatCard label="Coming to you" value={incoming} icon={ArrowDownLeft} hue="var(--success)" /></Reveal>
        </Stagger>

        {/* Fines */}
        {wallet.finesOwed > 0 && (
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/30 bg-destructive/[0.07] px-5 py-4">
            <ShieldAlert className="h-5 w-5 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-foreground">
                {money(wallet.finesOwed)} in fines outstanding
              </p>
              <p className="text-xs text-muted-foreground">
                Fines come from strikes and grow with each one.
              </p>
            </div>
            <Button
              variant="destructive"
              disabled={wallet.balance < wallet.finesOwed}
              onClick={async () => {
                try {
                  await api.users.payFine();
                  await refreshWallet();
                  toast.success("Fines cleared");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Couldn't pay that.");
                }
              }}
            >
              Pay {money(wallet.finesOwed)}
            </Button>
          </div>
        )}

        {/* Top up */}
        <section className="mt-6 card-interactive p-6">
          <h2 className="font-display text-lg font-bold text-foreground">Add money</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Top up so you can hold a task's budget in escrow.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {[500, 1000, 2500, 5000].map((preset) => (
              <button
                key={preset}
                onClick={() => setAmount(String(preset))}
                className="rounded-xl border border-border bg-surface-2 px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                {money(preset)}
              </button>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <Input
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
              placeholder="Amount"
              className="h-11"
            />
            <Button variant="gradient" className="h-11" onClick={topUp} disabled={!amount || busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add
            </Button>
          </div>
        </section>

        {/* Escrow in flight */}
        {held.length > 0 && (
          <section className="mt-6 card-interactive p-6">
            <h2 className="font-display text-lg font-bold text-foreground">Held in escrow</h2>
            <ul className="mt-4 space-y-2">
              {held.map((task) => (
                <li key={task.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface-1/50 p-4">
                  <Lock className="h-4 w-4 shrink-0 text-warning" />
                  <div className="min-w-0 flex-1">
                    <Link to={`/task/${task.id}`} className="truncate font-medium text-foreground hover:text-primary">
                      {task.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {task.progress}% approved · releases to {task.acceptor?.name}
                    </p>
                  </div>
                  <span className="shrink-0 font-display font-bold text-warning">{money(task.escrow.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Ledger */}
        <section className="mt-6">
          <h2 className="mb-4 font-display text-lg font-bold text-foreground">Transactions</h2>
          {wallet.transactions.length === 0 ? (
            <EmptyState
              icon={WalletIcon}
              title="No transactions yet"
              description="Top-ups, escrow holds, payouts and fines all show up here."
            />
          ) : (
            <ul className="card-interactive divide-y divide-border p-0">
              {wallet.transactions.map((txn) => (
                <TransactionRow key={txn.id} txn={txn} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageTransition>
  );
}

const txnMeta: Record<WalletTransaction["type"], { label: string; icon: typeof ArrowUpRight }> = {
  topup: { label: "Wallet top-up", icon: ArrowDownLeft },
  escrow_hold: { label: "Held in escrow", icon: Lock },
  payout: { label: "Payment received", icon: ArrowDownLeft },
  fine: { label: "Fine paid", icon: ShieldAlert },
  listing_fee: { label: "Team listing fee", icon: Building2 },
};

function TransactionRow({ txn }: { txn: WalletTransaction }) {
  const meta = txnMeta[txn.type] ?? { label: txn.type, icon: ArrowUpRight };
  const Icon = meta.icon;
  const positive = txn.amount > 0;

  return (
    <li className="flex items-center gap-3 px-5 py-3.5">
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
          positive ? "bg-success/12 text-success" : "bg-surface-2 text-muted-foreground",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{meta.label}</p>
        <p className="truncate text-xs text-muted-foreground">{txn.note}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("font-display font-bold", positive ? "text-success" : "text-foreground")}>
          {positive ? "+" : "−"}{money(Math.abs(txn.amount))}
        </p>
        <p className="text-[11px] text-muted-foreground">{timeAgo(txn.createdAt)}</p>
      </div>
    </li>
  );
}
