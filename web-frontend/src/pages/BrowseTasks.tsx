import { useState, useMemo, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, SlidersHorizontal, Radar, X, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/store/AppStore";
import { useAuth } from "@/auth/AuthStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { PageTransition, Stagger, Reveal } from "@/components/motion";
import { PageHeader, TaskCard, EmptyState, LocationPrompt, money } from "@/components/common";
import type { TaskTag, WorkMode } from "@/lib/types";

const TAGS: TaskTag[] = [
  "Technical", "Creative", "Manual", "Tutoring",
  "Consultation", "Delivery", "Household", "Other",
];

type SortKey = "nearest" | "newest" | "budget_high" | "budget_low" | "urgent";

/**
 * The neighbourhood feed with filters on top.
 *
 * The 3 km cut is made on the server — nothing outside it ever reaches this
 * page — so the distance slider here only narrows further, it can never widen
 * past the rule.
 */
export default function BrowseTasks() {
  const [params, setParams] = useSearchParams();
  const { feed, loading, needsLocation, radiusKm, nearestKm, ownOpenCount, refreshFeed } = useApp();
  const { shareLocation } = useAuth();

  const [query, setQuery] = useState(params.get("q") ?? "");
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [workMode, setWorkMode] = useState<WorkMode | "any">("any");
  const [maxDistance, setMaxDistance] = useState(radiusKm);
  const [maxBudget, setMaxBudget] = useState(0);
  const [sort, setSort] = useState<SortKey>("nearest");
  const [showFilters, setShowFilters] = useState(false);
  const [locating, setLocating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => { setMaxDistance(radiusKm); }, [radiusKm]);

  // Keep ?q= in the URL so a search is shareable and survives a reload.
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (query) next.set("q", query); else next.delete("q");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const budgetCeiling = useMemo(
    () => Math.max(1000, ...feed.map((t) => t.budget)),
    [feed],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = feed.filter((task) => {
      if (q && ![task.title, task.description, ...task.skills, task.tag].some((v) => v.toLowerCase().includes(q)))
        return false;
      if (tags.length && !tags.includes(task.tag)) return false;
      if (workMode !== "any" && task.workMode !== workMode) return false;
      if (task.distanceKm != null && task.distanceKm > maxDistance) return false;
      if (maxBudget > 0 && task.budget > maxBudget) return false;
      return true;
    });

    const urgencyRank = { urgent: 0, soon: 1, flexible: 2 };
    return filtered.sort((a, b) => {
      switch (sort) {
        case "newest": return b.createdAt.localeCompare(a.createdAt);
        case "budget_high": return b.budget - a.budget;
        case "budget_low": return a.budget - b.budget;
        case "urgent": return urgencyRank[a.urgency] - urgencyRank[b.urgency];
        default: return (a.distanceKm ?? 99) - (b.distanceKm ?? 99);
      }
    });
  }, [feed, query, tags, workMode, maxDistance, maxBudget, sort]);

  const activeFilters =
    tags.length + (workMode !== "any" ? 1 : 0) + (maxDistance < radiusKm ? 1 : 0) + (maxBudget > 0 ? 1 : 0);

  const clearFilters = () => {
    setTags([]); setWorkMode("any"); setMaxDistance(radiusKm); setMaxBudget(0);
  };

  if (needsLocation) {
    return (
      <PageTransition>
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
          <PageHeader title="Browse tasks" subtitle="Tasks are scoped to where you are." />
          <LocationPrompt />
        </div>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow={`${feed.length} open within ${radiusKm} km`}
          title="Browse tasks"
          subtitle="Everything open around you right now. New posts appear here live."
          actions={
            <Button
              variant="outline"
              onClick={async () => { setRefreshing(true); await refreshFeed(); setRefreshing(false); }}
              disabled={refreshing}
            >
              <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> Refresh
            </Button>
          }
        />

        {/* Search + sort */}
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by title, skill or tag…"
              className="h-11 rounded-xl pl-9"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
            <SelectTrigger className="h-11 w-[170px] rounded-xl"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="nearest">Nearest first</SelectItem>
              <SelectItem value="newest">Newest first</SelectItem>
              <SelectItem value="budget_high">Budget: high to low</SelectItem>
              <SelectItem value="budget_low">Budget: low to high</SelectItem>
              <SelectItem value="urgent">Most urgent</SelectItem>
            </SelectContent>
          </Select>

          <Button
            variant={activeFilters ? "default" : "outline"}
            className="h-11 rounded-xl lg:hidden"
            onClick={() => setShowFilters((s) => !s)}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters{activeFilters > 0 && ` (${activeFilters})`}
          </Button>
        </div>

        <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
          {/* Filters */}
          <aside className={showFilters ? "block" : "hidden lg:block"}>
            <div className="sticky top-24 space-y-6 rounded-2xl border border-border bg-surface-1/60 p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-foreground">Filters</h2>
                {activeFilters > 0 && (
                  <button onClick={clearFilters} className="text-xs font-semibold text-primary hover:underline">
                    Clear all
                  </button>
                )}
              </div>

              <div>
                <Label className="mb-2 block">Tag</Label>
                <div className="space-y-2">
                  {TAGS.map((tag) => (
                    <label key={tag} className="flex cursor-pointer items-center gap-2.5 text-sm text-muted-foreground hover:text-foreground">
                      <Checkbox
                        checked={tags.includes(tag)}
                        onCheckedChange={(checked) =>
                          setTags((prev) => (checked ? [...prev, tag] : prev.filter((t) => t !== tag)))
                        }
                      />
                      {tag}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <Label className="mb-2 block">Work mode</Label>
                <Select value={workMode} onValueChange={(v) => setWorkMode(v as WorkMode | "any")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any</SelectItem>
                    <SelectItem value="in_person">In person</SelectItem>
                    <SelectItem value="online">Online</SelectItem>
                    <SelectItem value="hybrid">Hybrid</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="mb-2 flex items-center justify-between">
                  <span>Distance</span>
                  <span className="font-mono text-xs text-primary">{maxDistance.toFixed(1)} km</span>
                </Label>
                <Slider
                  value={[maxDistance]}
                  min={0.5}
                  max={radiusKm}
                  step={0.5}
                  onValueChange={([v]) => setMaxDistance(v)}
                />
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  {radiusKm} km is the hard limit — nothing further ever reaches you.
                </p>
              </div>

              <div>
                <Label className="mb-2 flex items-center justify-between">
                  <span>Max budget</span>
                  <span className="font-mono text-xs text-primary">
                    {maxBudget > 0 ? money(maxBudget) : "Any"}
                  </span>
                </Label>
                <Slider
                  value={[maxBudget]}
                  min={0}
                  max={budgetCeiling}
                  step={100}
                  onValueChange={([v]) => setMaxBudget(v)}
                />
              </div>
            </div>
          </aside>

          {/* Results */}
          <div>
            {loading ? (
              <div className="flex items-center justify-center py-20 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : visible.length === 0 ? (
              <EmptyState
                icon={Radar}
                title={feed.length === 0 ? "Nothing posted nearby yet" : "No tasks match those filters"}
                description={
                  feed.length === 0
                    ? [
                        `No open tasks within ${radiusKm} km.`,
                        // Naming the real reason beats a blank shrug: without these
                        // two lines an empty feed looks like the app is broken.
                        nearestKm != null && `The closest one is about ${nearestKm} km away — just outside the radius.`,
                        ownOpenCount > 0 &&
                          `Your own ${ownOpenCount === 1 ? "task is" : `${ownOpenCount} tasks are`} not shown here — find ${ownOpenCount === 1 ? "it" : "them"} under My Tasks.`,
                      ]
                        .filter(Boolean)
                        .join(" ")
                    : "Try widening the distance or clearing a filter."
                }
                action={
                  activeFilters > 0 ? <Button variant="outline" onClick={clearFilters}>Clear filters</Button> : undefined
                }
              />
            ) : (
              <>
                <p className="mb-4 text-sm text-muted-foreground">
                  {visible.length} task{visible.length === 1 ? "" : "s"}
                </p>
                <Stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {visible.map((task) => (
                    <Reveal key={task.id}><TaskCard task={task} /></Reveal>
                  ))}
                </Stagger>
              </>
            )}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
