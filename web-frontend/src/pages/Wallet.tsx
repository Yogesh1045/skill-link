import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  Wallet as WalletIcon, ArrowDownLeft, ArrowUpRight, Lock, ShieldAlert,
  Building2, Plus, Loader2, Info,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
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
  const { account } = useAuth();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  /** Set while the built-in test gateway is on screen waiting to be confirmed. */
  const [pending, setPending] = useState<{ orderId: string; amount: number } | null>(null);
  const [config, setConfig] = useState<Awaited<ReturnType<typeof api.users.paymentConfig>> | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.users
      .paymentConfig()
      .then((next) => { if (!cancelled) setConfig(next); })
      .catch(() => { /* the top-up button still works; it just won't name the mode */ });
    return () => { cancelled = true; };
  }, []);

  const held = [...myTasks].filter((t) => t.escrow?.funded && !t.escrow.releasedAt);
  const heldTotal = held.reduce((sum, t) => sum + t.escrow.amount, 0);
  const incoming = assignedTasks
    .filter((t) => t.escrow?.funded && !t.escrow.releasedAt)
    .reduce((sum, t) => sum + t.escrow.amount, 0);

  /**
   * Top up through Razorpay.
   *
   * Three steps, and the same three whether this server has real keys or none:
   * ask the server for an order, get that order paid, hand the receipt back to
   * be verified. Only the middle step differs — Razorpay's own checkout when
   * keys are configured, the built-in test gateway when they are not — so the
   * code that matters is exercised either way.
   *
   * The balance is never set from anything the browser computed. It comes back
   * from the server after it has checked the signature.
   */
  const topUp = async () => {
    const value = Number(amount);
    if (!value || value <= 0) return;
    setBusy(true);

    try {
      const order = await api.users.createOrder(value);

      if (order.useRealCheckout) {
        await payWithRazorpay(order, account?.name, account?.email);
        // Razorpay calls back into the handler, which finishes the flow.
        return;
      }

      // No keys configured: show the test gateway and let the person confirm.
      setPending({ orderId: order.orderId, amount: order.amountRupees });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start the payment.");
      setBusy(false);
    }
  };

  /** Hands a completed payment to the server, which is the only thing that counts. */
  const finishPayment = async (payment: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => {
    try {
      const result = await api.users.verifyPayment(payment);
      await refreshWallet();
      setAmount("");
      setPending(null);
      if (result.alreadyCredited) {
        toast.info("That payment was already credited.");
      } else {
        toast.success(`${money(result.amount ?? Number(amount))} added`, {
          description: `Payment ${result.paymentId ?? ""}`.trim(),
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That payment couldn't be verified.");
    } finally {
      setBusy(false);
    }
  };

  /** The test gateway's "Pay now". */
  const payOnTestGateway = async () => {
    if (!pending) return;
    try {
      const payment = await api.users.simulatePayment(pending.orderId);
      await finishPayment(payment);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The test gateway refused.");
      setBusy(false);
    }
  };

  /** Loads Razorpay's script once and opens the real checkout. */
  const payWithRazorpay = (
    order: { orderId: string; amount: number; currency: string; keyId: string },
    name?: string,
    email?: string,
  ) =>
    new Promise<void>((resolve, reject) => {
      const open = () => {
        const RazorpayCheckout = (window as unknown as { Razorpay?: new (o: unknown) => { open: () => void } }).Razorpay;
        if (!RazorpayCheckout) return reject(new Error("Razorpay's checkout didn't load."));

        new RazorpayCheckout({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency,
          order_id: order.orderId,
          name: "SKILL LINK",
          description: "Wallet top-up",
          prefill: { name: name ?? "", email: email ?? "" },
          theme: { color: "#2563EB" },
          handler: (payment: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => { void finishPayment(payment); },
          modal: {
            // Closing the sheet is a decision, not an error worth shouting about.
            ondismiss: () => { setBusy(false); toast.info("Payment cancelled."); },
          },
        }).open();
        resolve();
      };

      if ((window as unknown as { Razorpay?: unknown }).Razorpay) return open();

      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = open;
      script.onerror = () => reject(new Error("Couldn't reach Razorpay."));
      document.body.appendChild(script);
    });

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
              Pay with Razorpay
            </Button>
          </div>

          {/*
            Say which gateway this is. Somebody testing needs to know no money
            is moving; somebody on a live key needs to know it is.
          */}
          {config && (
            <p className="mt-3 text-xs text-muted-foreground">
              {config.mode === "dummy"
                ? "Test gateway — no card is charged and no money moves. Add Razorpay keys to backend/.env to use the real checkout."
                : config.mode === "test"
                  ? "Razorpay test mode — use a test card; no money moves."
                  : "Razorpay live mode — this charges a real card."}
            </p>
          )}
        </section>

        {/*
          The built-in test gateway.

          Deliberately looks like a checkout rather than a plain confirm box:
          the whole point is to exercise the same sequence a real payment takes,
          including the moment where somebody can still back out.
        */}
        {pending && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Test payment gateway"
          >
            <div className="w-full max-w-sm rounded-2xl border border-border bg-surface-1 p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-foreground">Razorpay</h3>
                <span className="rounded-full bg-warning/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-warning">
                  Test mode
                </span>
              </div>

              <p className="mt-4 text-sm text-muted-foreground">Paying</p>
              <p className="font-display text-3xl font-black text-foreground">{money(pending.amount)}</p>
              <p className="mt-1 break-all text-[11px] text-muted-foreground">{pending.orderId}</p>

              {!!config?.testCards?.length && (
                <div className="mt-4 rounded-xl border border-border bg-surface-2 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Razorpay test cards
                  </p>
                  <ul className="mt-2 space-y-1">
                    {config.testCards.map((card) => (
                      <li key={card.number} className="flex justify-between gap-3 text-xs">
                        <span className="font-mono text-foreground">{card.number}</span>
                        <span className="text-muted-foreground">{card.outcome}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Shown for realism — this gateway accepts the payment without one.
                  </p>
                </div>
              )}

              <div className="mt-5 flex gap-2">
                <Button
                  variant="outline"
                  className="h-11 flex-1"
                  onClick={() => { setPending(null); setBusy(false); }}
                  disabled={busy && false}
                >
                  Cancel
                </Button>
                <Button variant="gradient" className="h-11 flex-1" onClick={payOnTestGateway} disabled={busy && !pending}>
                  Pay {money(pending.amount)}
                </Button>
              </div>
            </div>
          </div>
        )}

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
